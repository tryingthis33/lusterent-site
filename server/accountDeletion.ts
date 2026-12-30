/**
 * Account deletion (Google Play requires it on the web and inside the app).
 *
 * POST /api/account/delete          a signed-in member deletes their own account right away.
 *                                   Body: { confirm: "DELETE" }.
 * POST /api/account/delete-request  someone who can't sign in asks for deletion by email.
 *                                   Saved for the owner to handle and emailed to the service inbox.
 *
 * What is removed: the account (name, email, photo, role), its password and sign-in tokens and
 * its saved sessions. LENT Credit records (applications, accounts, payments, statements,
 * credit-bureau reports, disputes, consents and the audit log) are financial records the
 * business has to keep, so they stay. A member with an open LENT Credit account is asked to
 * close it by email first, because closing it has to be reported to the credit bureaus.
 */
import type { Express, Request } from "express";
import { pool } from "./db";
import { sendEmail } from "./email";

const INBOX = process.env.EMAIL_USER || "service@lusterent.com";
const CONTACT = "lusterent@gmail.com";

const recent = new Map<string, number[]>();
function tooMany(key: string, max = 5, windowMs = 60 * 60 * 1000) {
  const now = Date.now();
  const hits = (recent.get(key) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  recent.set(key, hits);
  return hits.length > max;
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

async function tableExists(client: { query: typeof pool.query }, name: string) {
  const r = await client.query(`SELECT to_regclass($1) AS t`, [name]);
  return !!r.rows[0]?.t;
}

const userIdOf = (req: Request) =>
  (req.user as { claims?: { sub?: string } } | undefined)?.claims?.sub ?? null;

export function registerAccountDeletion(app: Express) {
  app.post("/api/account/delete", async (req, res) => {
    const signedIn = typeof (req as any).isAuthenticated === "function" && (req as any).isAuthenticated();
    const userId = signedIn ? userIdOf(req) : null;
    if (!userId) return res.status(401).json({ message: "Sign in to delete your account." });
    if (req.body?.confirm !== "DELETE") return res.status(400).json({ message: "Type DELETE to confirm." });
    if (tooMany(`del:${userId}`)) return res.status(429).json({ message: "Too many tries. Try again later." });

    const client = await pool.connect();
    let email = "";
    try {
      await client.query("BEGIN");
      const u = await client.query(`SELECT email FROM users WHERE id = $1`, [userId]);
      if (!u.rows.length) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Account not found." });
      }
      email = u.rows[0].email || "";
      if (await tableExists(client, "credit_accounts")) {
        const open = await client.query(
          `SELECT 1 FROM credit_accounts WHERE user_id = $1 AND COALESCE(status, '') NOT IN ('closed', 'charged_off', 'canceled') LIMIT 1`,
          [userId],
        );
        const member = (await tableExists(client, "credit_memberships"))
          ? await client.query(`SELECT 1 FROM credit_memberships WHERE user_id = $1 AND status IN ('active', 'past_due') LIMIT 1`, [userId])
          : { rows: [] as unknown[] };
        if (open.rows.length || member.rows.length) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            message: `You have an open LENT Credit account or membership. Email ${CONTACT} to close it first, then you can delete your account.`,
          });
        }
      }
      if (await tableExists(client, "user_credentials")) await client.query(`DELETE FROM user_credentials WHERE user_id = $1`, [userId]);
      if (await tableExists(client, "sessions")) {
        await client.query(`DELETE FROM sessions WHERE sess->'passport'->'user'->'claims'->>'sub' = $1`, [userId]);
      }
      await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
      await client.query("COMMIT");
    } catch (e: any) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("Account delete failed:", e?.message);
      return res.status(500).json({ message: "We couldn't delete your account just now. Please try again." });
    } finally {
      client.release();
    }

    sendEmail({
      to: INBOX,
      subject: "Account deleted",
      text: `A member deleted their Luster Ent account (${email || "no email on file"}).`,
    }).catch(() => {});
    const done = () => res.json({ success: true });
    if (typeof (req as any).logout === "function") (req as any).logout(() => req.session?.destroy?.(() => done()) ?? done());
    else req.session?.destroy?.(() => done()) ?? done();
  });

  app.post("/api/account/delete-request", async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const note = String(req.body?.note || "").slice(0, 1000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
      return res.status(400).json({ message: "Enter the email address on your account." });
    }
    if (String(req.body?.website || "")) return res.json({ success: true }); // honeypot
    if (tooMany(`req:${req.ip}`, 3)) return res.status(429).json({ message: "Too many requests. Try again later." });
    try {
      await pool.query(`CREATE TABLE IF NOT EXISTS account_deletion_requests (
        id serial PRIMARY KEY,
        email varchar(320) NOT NULL,
        note text,
        created_at timestamptz NOT NULL DEFAULT now(),
        handled_at timestamptz)`);
      await pool.query(`INSERT INTO account_deletion_requests (email, note) VALUES ($1, $2)`, [email, note || null]);
    } catch (e: any) {
      console.error("Deletion request save failed:", e?.message);
      return res.status(500).json({ message: `We couldn't save your request. Email ${CONTACT} instead.` });
    }
    sendEmail({
      to: INBOX,
      subject: "Account deletion request",
      text: `Someone asked to delete the Luster Ent account for ${email}.${note ? ` Note: ${note}` : ""}\n\nCheck that the request came from the account owner, then delete it within 30 days.`,
      html: `<p>Someone asked to delete the Luster Ent account for <b>${escapeHtml(email)}</b>.</p>${note ? `<p>Note: ${escapeHtml(note)}</p>` : ""}<p>Check that the request came from the account owner, then delete it within 30 days.</p>`,
    }).catch(() => {});
    res.json({ success: true });
  });
}
