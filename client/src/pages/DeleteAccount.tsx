import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";

const EMAIL = "lusterent@gmail.com";

async function post(url: string, body: unknown) {
  const r = await fetch(url, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.message || "Something went wrong. Please try again.");
  return data;
}

const field =
  "w-full rounded-xl bg-[#0A0A0A] border border-[#D4AF37]/25 px-4 py-3 text-white placeholder:text-[#666] focus:outline-none focus:border-[#D4AF37]/70";
const dangerBtn =
  "rounded-full bg-red-600 hover:bg-red-500 disabled:opacity-40 px-6 py-3 text-sm font-semibold text-white transition-colors";

/** Account deletion, on the website and inside the Android app (a Google Play requirement). */
export default function DeleteAccount() {
  const { user, isLoading } = useAuth();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"" | "deleted" | "requested">("");

  useEffect(() => {
    const previous = document.title;
    document.title = "Delete Your Account | Luster Entertainment Inc.";
    return () => {
      document.title = previous;
    };
  }, []);

  const deleteNow = async () => {
    setBusy(true);
    setError("");
    try {
      await post("/api/account/delete", { confirm });
      queryClient.setQueryData(["/api/auth/user"], null);
      setDone("deleted");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const request = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post("/api/account/delete-request", { email, note, website });
      setDone("requested");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white px-6 py-24">
      <main className="max-w-2xl mx-auto space-y-8">
        <Link href="/" className="text-[#D4AF37] underline text-sm" data-site-chrome>
          ← Back to Luster Ent
        </Link>
        <div>
          <h1 className="text-4xl md:text-5xl font-serif text-gold-shiny mt-2 mb-4">Delete your Luster Ent account</h1>
          <p className="text-[#bbb] leading-relaxed">
            You can delete your Luster Ent account and the data tied to it at any time, here on lusterent.com or in the Luster Ent app.
          </p>
        </div>

        <section className="rounded-3xl border border-[#D4AF37]/20 bg-[#050505] p-6 space-y-3 text-sm text-[#bbb]">
          <h2 className="text-xl font-serif text-[#D4AF37]">What gets deleted</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Your account, name, email address and profile photo</li>
            <li>Your password and saved sign-in sessions</li>
          </ul>
          <h2 className="text-xl font-serif text-[#D4AF37] pt-2">What we keep</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>LENT Credit applications, accounts, payments, statements and credit-bureau reports, which we must keep for as long as the law requires</li>
            <li>Inquiries you sent through the contact form, so we can answer them (ask us and we delete those too)</li>
          </ul>
          <p>Deleting your account can't be undone. If you have an open LENT Credit account or membership, email us to close it first.</p>
        </section>

        {done === "deleted" && (
          <section className="rounded-3xl border border-[#D4AF37]/20 bg-[#050505] p-6 space-y-4">
            <p className="text-white font-medium">Your account has been deleted.</p>
            <Link href="/" className="inline-block rounded-full bg-[#D4AF37] px-6 py-3 text-sm font-semibold text-black">Back to Home</Link>
          </section>
        )}

        {done === "requested" && (
          <section className="rounded-3xl border border-[#D4AF37]/20 bg-[#050505] p-6 text-[#ddd]">
            We got your request. We'll confirm it with you at that email address and delete the account within 30 days.
          </section>
        )}

        {!done && !isLoading && user && (
          <section className="rounded-3xl border border-[#D4AF37]/20 bg-[#050505] p-6 space-y-4">
            <h2 className="text-xl font-serif text-[#D4AF37]">Delete now</h2>
            <p className="text-sm text-[#bbb]">
              You're signed in as <span className="font-medium text-white">{user.email}</span>. Type DELETE to confirm.
            </p>
            <input className={field} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" autoComplete="off" aria-label="Type DELETE to confirm" data-testid="input-delete-confirm" />
            {error && <p className="text-sm text-red-400">{error}</p>}
            <button className={dangerBtn} disabled={confirm !== "DELETE" || busy} onClick={deleteNow} data-testid="button-delete-account">
              {busy ? "Deleting..." : "Delete my account"}
            </button>
          </section>
        )}

        {!done && !isLoading && !user && (
          <section className="rounded-3xl border border-[#D4AF37]/20 bg-[#050505] p-6 space-y-4">
            <h2 className="text-xl font-serif text-[#D4AF37]">Delete your account</h2>
            <p className="text-sm text-[#bbb]">
              <Link href="/login" className="text-[#D4AF37] underline">Sign in</Link> to delete your account right away. If you can't sign in, send a request with the email address on your account.
            </p>
            <form onSubmit={request} className="space-y-3">
              <input className={field} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email on your account" aria-label="Email on your account" data-testid="input-delete-email" />
              <textarea className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything we should know (optional)" maxLength={1000} rows={3} />
              <input className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
              {error && <p className="text-sm text-red-400">{error}</p>}
              <button type="submit" className={dangerBtn} disabled={busy} data-testid="button-delete-request">{busy ? "Sending..." : "Request deletion"}</button>
            </form>
            <p className="text-xs text-[#777]">You can also email <a href={`mailto:${EMAIL}`} className="underline">{EMAIL}</a>.</p>
          </section>
        )}
      </main>
    </div>
  );
}
