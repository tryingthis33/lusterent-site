// End-to-end test of spendable LENT lines on a local test database, with a real Crypto Access
// server running beside it. Moves no money and talks to no bureau.
//
//   DATABASE_URL=postgres://.../lusterent_test CRYPTO_DATABASE_URL=postgres://.../crypto_test \
//   CRYPTO_ACCESS_DIR=../crypto-access npx tsx script/lent-e2e.ts
import crypto from "node:crypto";
import http from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import express from "express";

const LENT_SHARED_SECRET = crypto.randomBytes(32).toString("hex");
const LENT_SITE_SECRET = crypto.randomBytes(32).toString("hex");
const VAPPTV_SECRET = crypto.randomBytes(32).toString("hex");
const STRIPE_WHSEC = "whsec_test_" + crypto.randomBytes(16).toString("hex");
const LENT_PORT = 5198, CA_PORT = 5199, SITE_PORT = 5197;

Object.assign(process.env, {
  LENT_CREDIT_OPEN: "true",
  LENT_SHARED_SECRET,
  LENT_CRYPTO_SITE_SECRET: LENT_SITE_SECRET,
  CRYPTO_ACCESS_URL: `http://127.0.0.1:${CA_PORT}`,
  STRIPE_WEBHOOK_SECRET: STRIPE_WHSEC,
  PUBLIC_BASE_URL: `http://127.0.0.1:${LENT_PORT}`,
  METRO2_IDENTIFICATION_NUMBER: "TESTFURNISHER01",
  LENT_CREDIT_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
});

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? " " + JSON.stringify(detail) : ""}`);
};
const hmac = (secret: string, data: string) => crypto.createHmac("sha256", secret).update(data).digest("hex");

async function main() {
  const { db, pool } = await import("../server/db");
  const { sql } = await import("drizzle-orm");
  const { storage } = await import("../server/storage");
  const { encrypt } = await import("../server/lentCredit/encryption");
  const svc = await import("../server/lentCredit/service");
  const { registerLentLineRoutes, LENT_REPAYMENT_COINS } = await import("../server/lentCredit/lineRoutes");
  const { validateMetro2File } = await import("../server/lentCredit/metro2");
  const { creditAccounts } = await import("@shared/schema");

  await db.execute(sql`truncate credit_transactions, credit_accounts, credit_applications, credit_statements, credit_disputes, metro2_reports, credit_audit_log restart identity cascade`);

  // ---- a site that receives Crypto Access callbacks ----
  const siteEvents: any[] = [];
  const siteServer = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { siteEvents.push(JSON.parse(b)); } catch {} res.end("{}"); }); }).listen(SITE_PORT);

  // ---- lusterent API (only the LENT routes, with a test sign-in) ----
  const app = express();
  app.use(express.json({ verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  const isAuthenticated: express.RequestHandler = (req: any, res, next) => { const u = req.headers["x-test-user"]; if (!u) return res.status(401).end(); req.user = { claims: { sub: String(u) } }; next(); };
  const requireAdmin: express.RequestHandler = (req: any, _res, next) => { req.user = { claims: { sub: "admin" } }; next(); };
  const requireLentOpen: express.RequestHandler = (_req, _res, next) => next();
  registerLentLineRoutes(app, { isAuthenticated, requireAdmin, requireLentOpen, requireUserId: (req: any) => req.user.claims.sub });
  const lentServer = app.listen(LENT_PORT);

  // ---- Crypto Access, real code, local test database ----
  const caDir = process.env.CRYPTO_ACCESS_DIR ?? "../crypto-access";
  const ca: ChildProcess = spawn("npx", ["tsx", "src/dev.ts"], {
    cwd: caDir,
    env: {
      ...process.env,
      PORT: String(CA_PORT),
      DATABASE_URL: process.env.CRYPTO_DATABASE_URL!,
      SITES_JSON: JSON.stringify([
        { slug: "vapptv", secret: VAPPTV_SECRET, callbackUrl: `http://127.0.0.1:${SITE_PORT}/cb` },
        { slug: "weparlay", secret: VAPPTV_SECRET, callbackUrl: `http://127.0.0.1:${SITE_PORT}/cb` },
        { slug: "lent-credit", secret: LENT_SITE_SECRET, callbackUrl: `http://127.0.0.1:${LENT_PORT}/api/lent-credit/crypto/callback` },
      ]),
      LENT_CREDIT_URL: `http://127.0.0.1:${LENT_PORT}`,
      LENT_ALLOWED_SITES: "vapptv,weparlay", // weparlay must still be refused: gambling sites are always blocked
      CRYPTO_WALLET_SOL: "11111111111111111111111111111111",
      CRYPTO_WALLET_EVM: "0x1111111111111111111111111111111111111111",
      GECKO_BASE: "http://127.0.0.1:9", DEX_BASE: "http://127.0.0.1:9",
      CASHAPP_TAG: "", ZELLE_CONTACT: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  ca.stderr?.on("data", (d) => process.env.E2E_VERBOSE && process.stderr.write(d));
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${CA_PORT}/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

  const caPost = async (path: string, secret: string, site: string, body: unknown) => {
    const raw = JSON.stringify(body), ts = String(Math.floor(Date.now() / 1000));
    const r = await fetch(`http://127.0.0.1:${CA_PORT}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Site": site, "X-Timestamp": ts, "X-Signature": hmac(secret, `${ts}.${raw}`) }, body: raw });
    return { status: r.status, json: await r.json().catch(() => ({})) as any };
  };
  const lent = async (method: string, path: string, user: string | null, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(`http://127.0.0.1:${LENT_PORT}${path}`, { method, headers: { "Content-Type": "application/json", ...(user ? { "x-test-user": user } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => ({})) as any };
  };

  try {
    // ---- an approved $2,500 line ----
    const opened = new Date(Date.now() - 100 * 86_400_000);
    const appRow = await storage.createCreditApplication({ userId: "u1", firstName: "Jane", lastName: "Doe", email: "jane@example.com", phone: "3145550100", dateOfBirth: encrypt("1990-04-02"), ssn: encrypt("123456789"), addressLine1: "1 Main St", city: "Saint Louis", state: "MO", zipCode: "63101", employmentStatus: "employed", annualIncome: 50000, requestedTier: "bronze", requestedLimitCents: 500000 } as any);
    await storage.updateCreditApplication(appRow.id, { status: "approved" } as any);
    const account = await storage.createCreditAccount({ userId: "u1", accountModel: "spend", tier: "bronze", limitCents: 250000, balanceCents: 0, rewardsPc: 0, status: "active", openedDate: opened, externalAccountId: null } as any);
    check("account opens at 0% APR", account.aprBasisPoints === 0);

    // ---- Pay with LENT Credit at a site's checkout ----
    const order = await caPost("/v1/orders", VAPPTV_SECRET, "vapptv", { userRef: "buyer1", usdAmount: 400, label: "Pro plan", returnUrl: `http://127.0.0.1:${SITE_PORT}/done` });
    check("site creates an order", order.status === 201, order.json?.error);
    const pub = await (await fetch(`http://127.0.0.1:${CA_PORT}/pub/orders/${order.json.orderId}`)).json() as any;
    check("checkout offers Pay with LENT Credit on an allowed site", typeof pub.lentUrl === "string" && pub.lentUrl.includes("/lent-credit/checkout?"));
    const linkQuery = pub.lentUrl.split("?")[1];
    const link = Object.fromEntries(new URLSearchParams(linkQuery));

    const view = await lent("GET", `/api/lent-credit/checkout?${linkQuery}`, "u1");
    check("lusterent shows the order and available credit", view.status === 200 && view.json.amountCents === 40000 && view.json.account.availableCents === 250000, view.json);
    const tampered = await lent("GET", `/api/lent-credit/checkout?${linkQuery.replace(/a=\d+/, "a=1")}`, "u1");
    check("a changed amount breaks the link", tampered.status === 400);

    const paid = await lent("POST", "/api/lent-credit/checkout/confirm", "u1", link);
    check("buyer pays with their line", paid.status === 200 && paid.json.status === "paid", paid.json);
    check("buyer is sent back to the site", paid.json.returnUrl === `http://127.0.0.1:${SITE_PORT}/done`);
    const orderAfter = await (await fetch(`http://127.0.0.1:${CA_PORT}/pub/orders/${order.json.orderId}`)).json() as any;
    check("order is paid with coin lent", orderAfter.status === "paid" && orderAfter.coin === "lent", { status: orderAfter.status, coin: orderAfter.coin });
    await new Promise((r) => setTimeout(r, 300));
    const ev = siteEvents.find((e) => e.orderId === order.json.orderId);
    check("site gets payment.confirmed for the full price", ev?.event === "payment.confirmed" && ev.usd === 400 && ev.coin === "lent", ev);
    let acct = (await storage.getCreditAccount(account.id))!;
    check("line balance is $400 and highest balance tracked", acct.balanceCents === 40000 && acct.highestBalanceCents === 40000);
    const again = await lent("POST", "/api/lent-credit/checkout/confirm", "u1", link);
    acct = (await storage.getCreditAccount(account.id))!;
    check("paying the same order twice charges once", acct.balanceCents === 40000, { status: again.status, json: again.json });

    // ---- gambling site is refused on both sides ----
    const bet = await caPost("/v1/orders", VAPPTV_SECRET, "weparlay", { userRef: "buyer2", usdAmount: 50 });
    const betPub = await (await fetch(`http://127.0.0.1:${CA_PORT}/pub/orders/${bet.json.orderId}`)).json() as any;
    check("no LENT button on a gambling site", bet.status === 201 && !betPub.lentUrl);
    const exp = Math.floor(Date.now() / 1000) + 600;
    const forged = { o: bet.json.orderId, s: "weparlay", a: "5000", e: String(exp), sig: hmac(LENT_SHARED_SECRET, `lent-checkout|${bet.json.orderId}|weparlay|5000|${exp}`) };
    const betTry = await lent("POST", "/api/lent-credit/checkout/confirm", "u1", forged);
    check("lusterent refuses a gambling site even with a valid signature", betTry.status === 403, betTry.json);

    // ---- over the limit ----
    const big = await caPost("/v1/orders", VAPPTV_SECRET, "vapptv", { userRef: "buyer1", usdAmount: 2200 });
    const bigPub = await (await fetch(`http://127.0.0.1:${CA_PORT}/pub/orders/${big.json.orderId}`)).json() as any;
    const bigTry = await lent("POST", "/api/lent-credit/checkout/confirm", "u1", Object.fromEntries(new URLSearchParams(bigPub.lentUrl.split("?")[1])));
    check("an order over available credit is refused", bigTry.status === 402, bigTry.json);

    // ---- if Crypto Access can't confirm, the charge is undone ----
    const small = await caPost("/v1/orders", VAPPTV_SECRET, "vapptv", { userRef: "buyer1", usdAmount: 10 });
    const smallPub = await (await fetch(`http://127.0.0.1:${CA_PORT}/pub/orders/${small.json.orderId}`)).json() as any;
    process.env.CRYPTO_ACCESS_URL = "http://127.0.0.1:9";
    const lost = await lent("POST", "/api/lent-credit/checkout/confirm", "u1", Object.fromEntries(new URLSearchParams(smallPub.lentUrl.split("?")[1])));
    process.env.CRYPTO_ACCESS_URL = `http://127.0.0.1:${CA_PORT}`;
    acct = (await storage.getCreditAccount(account.id))!;
    check("failed confirm reverses the charge", lost.status === 502 && acct.balanceCents === 40000, { status: lost.status, balance: acct.balanceCents });

    // ---- statement 1: no interest, $25 minimum ----
    const day = (n: number) => new Date(Date.now() + n * 86_400_000);
    await svc.generateStatements(null, day(1));
    acct = (await storage.getCreditAccount(account.id))!;
    check("statement: balance $400, minimum $25, no interest", acct.statementBalanceCents === 40000 && acct.minimumDueCents === 2500 && acct.aprBasisPoints === 0 && acct.paymentHistory === "0", { min: acct.minimumDueCents, hist: acct.paymentHistory });

    // ---- pay $25 by card (Stripe webhook, test signature) ----
    const evBody = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_test_1", payment_status: "paid", currency: "usd", amount_total: 2500, metadata: { lent_account_id: String(account.id) } } } });
    const t = Math.floor(Date.now() / 1000);
    const hook = await lent("POST", "/api/lent-credit/stripe/webhook", null, evBody, { "Stripe-Signature": `t=${t},v1=${hmac(STRIPE_WHSEC, `${t}.${evBody}`)}` });
    const hook2 = await lent("POST", "/api/lent-credit/stripe/webhook", null, evBody, { "Stripe-Signature": `t=${t},v1=${hmac(STRIPE_WHSEC, `${t}.${evBody}`)}` });
    const badHook = await lent("POST", "/api/lent-credit/stripe/webhook", null, evBody, { "Stripe-Signature": `t=${t},v1=${"0".repeat(64)}` });
    acct = (await storage.getCreditAccount(account.id))!;
    check("card payment recorded once from Stripe's webhook", hook.status === 200 && hook2.status === 200 && acct.balanceCents === 37500, { balance: acct.balanceCents });
    check("a forged Stripe webhook is refused", badHook.status === 400);
    const noKey = await lent("POST", "/api/lent-credit/pay/card", "u1", { amountCents: 1000 });
    check("card checkout waits for a Stripe test key", noKey.status === 503, noKey.json);
    process.env.STRIPE_SECRET_KEY = "sk_live_xxx";
    const live = await lent("POST", "/api/lent-credit/pay/card", "u1", { amountCents: 1000 });
    delete process.env.STRIPE_SECRET_KEY;
    check("a live Stripe key is refused", live.status === 503 && live.json.code === "stripe_live_blocked");

    // ---- statement 2: paid, still current ----
    await db.execute(sql`update credit_transactions set created_at = ${day(2)} where external_ref = 'stripe:cs_test_1'`);
    await svc.generateStatements(null, day(31));
    acct = (await storage.getCreditAccount(account.id))!;
    check("on-time payment keeps it current", acct.daysPastDue === 0 && acct.metro2Status === "11" && acct.paymentHistory === "00", { dpd: acct.daysPastDue, hist: acct.paymentHistory });

    // ---- statement 3: missed, 30 days late ----
    await svc.generateStatements(null, day(61));
    acct = (await storage.getCreditAccount(account.id))!;
    check("missed minimum: 30 days late, status 71, amount past due", acct.daysPastDue === 30 && acct.metro2Status === "71" && acct.pastDueCents === 2500 && acct.paymentHistory === "100", { dpd: acct.daysPastDue, past: acct.pastDueCents, hist: acct.paymentHistory });
    const blocked = await svc.drawOnLine({ userId: "u1", amountCents: 100, site: "vapptv", externalRef: "vapptv:late", merchantName: "VappTV" }).then(() => null, (e) => e.code);
    check("a late line can't take new purchases", blocked === "past_due");

    // ---- pay with Solana $Pc / stablecoins through Crypto Access ----
    const cp = await lent("POST", "/api/lent-credit/pay/crypto", "u1", { amountCents: 5000 });
    check("crypto repayment order created", cp.status === 200 && typeof cp.json.url === "string", cp.json);
    const cpPub = await (await fetch(`http://127.0.0.1:${CA_PORT}/pub/orders/${cp.json.orderId}`)).json() as any;
    const coins = (cpPub.options ?? []).map((o: any) => o.coin);
    check("only Solana $Pc and stablecoins offered (no DIG, Ru, ETH $Pc, BTC)", coins.length > 0 && coins.every((c: string) => LENT_REPAYMENT_COINS.includes(c)), coins);
    check("no own-coin discount on repayments", (cpPub.options ?? []).every((o: any) => !o.discountPct));
    check("no LENT button on a LENT repayment", !cpPub.lentUrl);
    // Crypto Access's callback once the coins arrive (signed as Crypto Access does it).
    const cbBody = JSON.stringify({ eventId: "evt_x", event: "payment.confirmed", orderId: cp.json.orderId, userRef: `lent-${account.id}`, reference: `lent-pay:${account.id}:abc`, usd: 50, coin: "pc-sol", txId: "sig1", credited: "1" });
    const ts = String(Math.floor(Date.now() / 1000));
    const cb = await lent("POST", "/api/lent-credit/crypto/callback", null, cbBody, { "X-Site": "lent-credit", "X-Timestamp": ts, "X-Signature": hmac(LENT_SITE_SECRET, `${ts}.${cbBody}`) });
    await lent("POST", "/api/lent-credit/crypto/callback", null, cbBody, { "X-Site": "lent-credit", "X-Timestamp": ts, "X-Signature": hmac(LENT_SITE_SECRET, `${ts}.${cbBody}`) });
    acct = (await storage.getCreditAccount(account.id))!;
    check("$50 in Solana $Pc counted once at its dollar value", cb.status === 200 && acct.balanceCents === 32500, { balance: acct.balanceCents });
    const digBody = cbBody.replace('"pc-sol"', '"dig-pol"').replace(cp.json.orderId, "ord_other");
    const dig = await lent("POST", "/api/lent-credit/crypto/callback", null, digBody, { "X-Site": "lent-credit", "X-Timestamp": ts, "X-Signature": hmac(LENT_SITE_SECRET, `${ts}.${digBody}`) });
    check("a $DIG payment is refused", dig.status === 400);
    const fakeCb = await lent("POST", "/api/lent-credit/crypto/callback", null, cbBody, { "X-Site": "lent-credit", "X-Timestamp": ts, "X-Signature": "0".repeat(64) });
    check("an unsigned crypto callback is refused", fakeCb.status === 401);

    await db.execute(sql`update credit_transactions set created_at = ${day(62)} where external_ref = ${"crypto:" + cp.json.orderId}`);
    await svc.generateStatements(null, day(91));
    acct = (await storage.getCreditAccount(account.id))!;
    check("paying what was owed brings it current", acct.daysPastDue === 0 && acct.pastDueCents === 0 && acct.paymentHistory === "0100", { dpd: acct.daysPastDue, hist: acct.paymentHistory });

    // ---- dispute ----
    const filed = await lent("POST", "/api/lent-credit/disputes", "u1", { reasonCode: "wrong_status", description: "I paid on time in that month." });
    check("customer files a dispute with a 30-day deadline", filed.status === 201 && !!filed.json.fcraDueDate);
    let report = await svc.generateMetro2Report(null);
    let base = report.content.split("\r\n")[1];
    check("open dispute reports XB", base.slice(152, 154) === "XB", base.slice(152, 154));
    const noOutcome = await lent("PATCH", `/api/admin/lent-credit/disputes/${filed.json.id}`, null, { status: "resolved" });
    check("resolving needs an outcome", noOutcome.status === 400);
    const resolved = await lent("PATCH", `/api/admin/lent-credit/disputes/${filed.json.id}`, null, { status: "resolved", outcome: "verified", resolution: "Payment history checked." });
    check("admin resolves it", resolved.status === 200 && resolved.json.status === "resolved");
    report = await svc.generateMetro2Report(null);
    base = report.content.split("\r\n")[1];
    check("resolved dispute reports XH", base.slice(152, 154) === "XH");

    // ---- the Metro 2 file ----
    const v = validateMetro2File(report.content);
    check("Metro 2 file passes its checks", v.valid && report.status === "generated", v.errors);
    check("file holds 1 account, SSN and DOB in place", report.recordCount === 1 && base.slice(297, 306) === "123456789" && base.slice(306, 314) === "04021990");
    check("history profile in the file", base.slice(126, 150) === "0100BBBBBBBBBBBBBBBBBBBB", base.slice(126, 150));
    check("SSN never stored in plain text", !(await storage.getCreditApplication(appRow.id))!.ssn.includes("123456789"));
  } finally {
    ca.kill();
    lentServer.close();
    siteServer.close();
    await pool.end().catch(() => {});
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}


main().catch((e) => { console.error(e); process.exit(1); });
