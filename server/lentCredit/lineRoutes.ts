// Routes for spendable LENT lines: checkout draws from Crypto Access, card repayments (Stripe),
// crypto repayments (Solana $Pc and dollar stablecoins through Crypto Access), and FCRA disputes.
//
// Env (test copy first; nothing here talks to a bureau):
//   LENT_SHARED_SECRET          shared with Crypto Access, signs checkout links and confirms
//   CRYPTO_ACCESS_URL           e.g. https://crypto-access.example
//   LENT_CRYPTO_SITE_SECRET     this site's secret as Crypto Access site "lent-credit"
//   STRIPE_SECRET_KEY           sk_test_... (a live key is refused unless LENT_STRIPE_LIVE=true)
//   STRIPE_WEBHOOK_SECRET       whsec_...
//   PUBLIC_BASE_URL             https://lusterent.com (or the preview URL)
import crypto from "node:crypto";
import type { Express, Request, RequestHandler, Response } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { audit, actorFromReq } from "./audit";
import { drawOnLine, fileDispute, recordPayment, resolveDispute, reverseDraw, LentError } from "./service";
import { adminResolveDisputeSchema, cryptoPaymentSchema, fileDisputeSchema, makePaymentSchema } from "@shared/schema";

// Repayments in crypto: Solana $Pc and dollar stablecoins only. $DIG, $Ru and Ethereum $Pc are not taken.
export const LENT_REPAYMENT_COINS = ["pc-sol", "usdc-sol", "usdt-sol", "usdc-eth", "usdt-eth", "usdc-pol", "usdt-pol"];
const NEVER_SITES = new Set(["king-engine", "weparlay", "weparlay-io", "pc-casino", "casino"]);
const DEFAULT_ALLOWED = ["vapptv", "structify-me", "mock-me", "business-card"];
const SITE_NAMES: Record<string, string> = { vapptv: "VappTV", "structify-me": "Structify Me", "mock-me": "Mock Me", "business-card": "Business Card" };

const env = (k: string) => (process.env[k] ?? "").trim();
const baseUrl = () => env("PUBLIC_BASE_URL").replace(/\/$/, "");

export function lentAllowedSites(): string[] {
  const raw = process.env.LENT_ALLOWED_SITES;
  const list = raw === undefined ? DEFAULT_ALLOWED : raw.split(",").map((s) => s.trim()).filter(Boolean);
  return list.filter((s) => !NEVER_SITES.has(s));
}

const hmac = (secret: string, data: string) => crypto.createHmac("sha256", secret).update(data).digest("hex");
const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---- checkout link from Crypto Access ---------------------------------------------------------------------

const checkoutLinkSchema = z.object({
  o: z.string().regex(/^ord_[a-f0-9]{24}$/),
  s: z.string().max(60),
  a: z.coerce.number().int().positive(),
  e: z.coerce.number().int().positive(),
  sig: z.string().regex(/^[a-f0-9]{64}$/),
  l: z.string().max(80).optional(),
});
type CheckoutLink = z.infer<typeof checkoutLinkSchema>;

export function verifyCheckoutLink(q: unknown): CheckoutLink {
  const link = checkoutLinkSchema.parse(q);
  const secret = env("LENT_SHARED_SECRET");
  if (secret.length < 32) throw new LentError("not_configured", "LENT checkout is not set up.", 503);
  if (link.e < Date.now() / 1000) throw new LentError("expired", "This checkout link has expired. Go back and try again.", 410);
  const expected = hmac(secret, `lent-checkout|${link.o}|${link.s}|${link.a}|${link.e}`);
  if (!safeEqual(expected, link.sig)) throw new LentError("bad_link", "This checkout link isn't valid.", 400);
  if (!lentAllowedSites().includes(link.s)) throw new LentError("site_not_allowed", "LENT Credit can't be used on this site.", 403);
  return link;
}

async function signedPost(url: string, secret: string, payload: unknown, site?: string): Promise<{ ok: boolean; status: number; json: any }> {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Timestamp": ts, "X-Signature": hmac(secret, `${ts}.${body}`) };
  if (site) headers["X-Site"] = site;
  const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(15_000) });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

// ---- Stripe (REST, test mode) -----------------------------------------------------------------------------

function stripeKey(): string {
  const key = env("STRIPE_SECRET_KEY");
  if (!key) throw new LentError("stripe_not_configured", "Card payments are not set up yet.", 503);
  if (!key.startsWith("sk_test_") && process.env.LENT_STRIPE_LIVE !== "true") {
    throw new LentError("stripe_live_blocked", "Live card payments are off until LENT Credit goes live.", 503);
  }
  return key;
}

async function stripeCreateCheckout(params: Record<string, string>): Promise<{ id: string; url: string }> {
  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${stripeKey()}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const json: any = await res.json();
  if (!res.ok) throw new LentError("stripe_error", json?.error?.message ?? "Card checkout failed.", 502);
  return { id: json.id, url: json.url };
}

/** Stripe-Signature: t=<ts>,v1=<hex HMAC of "<ts>.<raw body>">. Rejects anything older than 5 minutes. */
export function verifyStripeSignature(rawBody: string, header: string, secret: string, toleranceSec = 300): boolean {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]).filter((p) => p.length === 2));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = hmac(secret, `${t}.${rawBody}`);
  return header.split(",").filter((p) => p.startsWith("v1=")).some((p) => safeEqual(p.slice(3), expected));
}

// ---- routes -----------------------------------------------------------------------------------------------

interface Deps {
  requireAdmin: RequestHandler;
  isAuthenticated: RequestHandler;
  requireLentOpen: RequestHandler;
  requireUserId: (req: Express.Request) => string;
}

function sendError(res: Response, err: unknown, fallback: string) {
  if (err instanceof LentError) return res.status(err.status).json({ code: err.code, message: err.message });
  if (err instanceof z.ZodError) return res.status(400).json({ message: "Validation failed", errors: err.errors });
  console.error(fallback, err);
  return res.status(500).json({ message: fallback });
}

const rawBodyOf = (req: Request) => (req.rawBody instanceof Buffer ? req.rawBody.toString("utf8") : "");

export function registerLentLineRoutes(app: Express, d: Deps) {
  // What the buyer is about to pay, and how much credit they have. Read-only.
  app.get("/api/lent-credit/checkout", d.isAuthenticated, d.requireLentOpen, async (req, res) => {
    try {
      const link = verifyCheckoutLink(req.query);
      const account = await storage.getCreditAccountByUser(d.requireUserId(req));
      res.json({
        orderId: link.o,
        site: link.s,
        siteName: SITE_NAMES[link.s] ?? link.s,
        label: link.l ?? null,
        amountCents: link.a,
        account: account
          ? { spendable: account.accountModel === "spend" && account.status === "active" && account.daysPastDue === 0, availableCents: Math.max(0, account.limitCents - account.balanceCents), limitCents: account.limitCents, balanceCents: account.balanceCents }
          : null,
      });
    } catch (err) {
      sendError(res, err, "Could not load checkout");
    }
  });

  // The buyer confirms: charge the line, then tell Crypto Access to mark the order paid. If that fails, undo the charge.
  app.post("/api/lent-credit/checkout/confirm", d.isAuthenticated, d.requireLentOpen, async (req, res) => {
    try {
      const link = verifyCheckoutLink(req.body);
      const userId = d.requireUserId(req);
      const ref = `${link.s}:${link.o}`;
      const draw = await drawOnLine({ userId, amountCents: link.a, site: link.s, externalRef: ref, merchantName: SITE_NAMES[link.s] ?? link.s, description: link.l ? `${link.l} (${link.s})` : undefined });

      const caUrl = env("CRYPTO_ACCESS_URL").replace(/\/$/, "");
      let confirmed = false;
      let returnUrl: string | null = null;
      try {
        const r = await signedPost(`${caUrl}/lent/confirm`, env("LENT_SHARED_SECRET"), { orderId: link.o, site: link.s, usdCents: link.a, lentTxId: String(draw.transactionId) });
        confirmed = r.ok && r.json?.status === "paid";
        returnUrl = typeof r.json?.returnUrl === "string" ? r.json.returnUrl : null;
        if (!confirmed) console.error("LENT checkout confirm refused:", r.status, r.json?.error ?? r.json?.message);
      } catch (e) {
        console.error("LENT checkout confirm failed:", e);
      }
      if (!confirmed) {
        if (!draw.duplicate) await reverseDraw(ref);
        return res.status(502).json({ code: "confirm_failed", message: "We couldn't finish this checkout, so nothing was charged. Please try again." });
      }
      const { ipAddress } = actorFromReq(req);
      await audit({ actorId: userId, actorType: "user", action: "lent.checkout", entityType: "credit_transaction", entityId: draw.transactionId, metadata: { site: link.s, orderId: link.o, amountCents: link.a }, ipAddress });
      res.json({ status: "paid", availableCents: draw.availableCents, returnUrl: returnUrl && /^https?:\/\//.test(returnUrl) ? returnUrl : null });
    } catch (err) {
      sendError(res, err, "Checkout failed");
    }
  });

  // Pay the balance by card: a Stripe Checkout Session. The payment is recorded only when Stripe's webhook says it's paid.
  app.post("/api/lent-credit/pay/card", d.isAuthenticated, d.requireLentOpen, async (req, res) => {
    try {
      const { amountCents } = makePaymentSchema.parse(req.body);
      const userId = d.requireUserId(req);
      const account = await storage.getCreditAccountByUser(userId);
      if (!account || account.accountModel !== "spend") throw new LentError("no_account", "No LENT Credit line on this account.", 404);
      if (amountCents > account.balanceCents) throw new LentError("over_balance", "That's more than you owe.");
      if (amountCents < 100) throw new LentError("too_small", "The smallest card payment is $1.");
      const base = baseUrl();
      const session = await stripeCreateCheckout({
        mode: "payment",
        "line_items[0][price_data][currency]": "usd",
        "line_items[0][price_data][product_data][name]": "LENT Credit payment",
        "line_items[0][price_data][unit_amount]": String(amountCents),
        "line_items[0][quantity]": "1",
        "metadata[lent_account_id]": String(account.id),
        "payment_intent_data[metadata][lent_account_id]": String(account.id),
        client_reference_id: String(account.id),
        success_url: `${base}/lent-credit/dashboard?paid=1`,
        cancel_url: `${base}/lent-credit/dashboard`,
      });
      res.json({ url: session.url });
    } catch (err) {
      sendError(res, err, "Could not start card payment");
    }
  });

  app.post("/api/lent-credit/stripe/webhook", async (req, res) => {
    const raw = rawBodyOf(req);
    if (!verifyStripeSignature(raw, String(req.headers["stripe-signature"] ?? ""), env("STRIPE_WEBHOOK_SECRET"))) return res.status(400).json({ message: "bad signature" });
    try {
      const event = JSON.parse(raw);
      if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
        const s = event.data?.object ?? {};
        const accountId = Number(s.metadata?.lent_account_id);
        if (s.payment_status === "paid" && accountId && s.currency === "usd" && Number(s.amount_total) > 0) {
          await recordPayment({ accountId, amountCents: Number(s.amount_total), source: "stripe", externalRef: `stripe:${s.id}`, description: "Card payment" });
        }
      }
      res.json({ received: true });
    } catch (err) {
      sendError(res, err, "Webhook failed");
    }
  });

  // Pay the balance in crypto: Solana $Pc or dollar stablecoins, valued in dollars at the moment it's paid.
  app.post("/api/lent-credit/pay/crypto", d.isAuthenticated, d.requireLentOpen, async (req, res) => {
    try {
      const { amountCents } = cryptoPaymentSchema.parse(req.body);
      const userId = d.requireUserId(req);
      const account = await storage.getCreditAccountByUser(userId);
      if (!account || account.accountModel !== "spend") throw new LentError("no_account", "No LENT Credit line on this account.", 404);
      if (amountCents > account.balanceCents) throw new LentError("over_balance", "That's more than you owe.");
      const caUrl = env("CRYPTO_ACCESS_URL").replace(/\/$/, "");
      const secret = env("LENT_CRYPTO_SITE_SECRET");
      if (!caUrl || !secret) throw new LentError("crypto_not_configured", "Crypto payments are not set up yet.", 503);
      const r = await signedPost(`${caUrl}/v1/orders`, secret, {
        userRef: `lent-${account.id}`,
        usdAmount: amountCents / 100,
        reference: `lent-pay:${account.id}:${crypto.randomBytes(6).toString("hex")}`,
        label: "LENT Credit payment",
        returnUrl: baseUrl() ? `${baseUrl()}/lent-credit/dashboard` : undefined,
        coins: LENT_REPAYMENT_COINS,
        noDiscount: true, // a payment counts for exactly its dollar value
      }, "lent-credit");
      if (!r.ok) throw new LentError("crypto_error", r.json?.error ?? "Crypto checkout failed.", 502);
      res.json({ url: r.json.checkoutUrl, orderId: r.json.orderId });
    } catch (err) {
      sendError(res, err, "Could not start crypto payment");
    }
  });

  // Crypto Access calls this when a repayment order is paid on chain (signed with this site's secret).
  app.post("/api/lent-credit/crypto/callback", async (req, res) => {
    const raw = rawBodyOf(req);
    const ts = String(req.headers["x-timestamp"] ?? "");
    const sig = String(req.headers["x-signature"] ?? "");
    const secret = env("LENT_CRYPTO_SITE_SECRET");
    if (!secret || String(req.headers["x-site"]) !== "lent-credit" || !ts || Math.abs(Date.now() / 1000 - Number(ts)) > 300 || !safeEqual(hmac(secret, `${ts}.${raw}`), sig)) {
      return res.status(401).json({ message: "unauthorized" });
    }
    try {
      const ev = JSON.parse(raw);
      if (ev.event !== "payment.confirmed") return res.json({ ok: true });
      const m = /^lent-pay:(\d+):/.exec(String(ev.reference ?? ""));
      if (!m || !LENT_REPAYMENT_COINS.includes(String(ev.coin))) return res.status(400).json({ message: "not a LENT payment" });
      const usdCents = Math.round(Number(ev.usd) * 100);
      if (!(usdCents > 0)) return res.status(400).json({ message: "bad amount" });
      await recordPayment({ accountId: Number(m[1]), amountCents: usdCents, source: String(ev.coin), externalRef: `crypto:${ev.orderId}`, description: `Crypto payment (${ev.coin})` });
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, "Callback failed");
    }
  });

  // FCRA direct disputes.
  app.post("/api/lent-credit/disputes", d.isAuthenticated, async (req, res) => {
    try {
      const body = fileDisputeSchema.parse(req.body);
      const dispute = await fileDispute({ userId: d.requireUserId(req), reasonCode: body.reasonCode, description: body.description });
      res.status(201).json(dispute);
    } catch (err) {
      sendError(res, err, "Could not file dispute");
    }
  });

  app.get("/api/lent-credit/disputes/mine", d.isAuthenticated, async (req, res) => {
    const account = await storage.getCreditAccountByUser(d.requireUserId(req));
    res.json(account ? await storage.listCreditDisputesByAccount(account.id) : []);
  });

  app.patch("/api/admin/lent-credit/disputes/:id", d.requireAdmin, async (req, res) => {
    try {
      const patch = adminResolveDisputeSchema.parse(req.body);
      const { actorId } = actorFromReq(req);
      res.json(await resolveDispute(actorId, Number(req.params.id), patch));
    } catch (err) {
      sendError(res, err, "Could not update dispute");
    }
  });
}
