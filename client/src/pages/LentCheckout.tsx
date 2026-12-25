import { useMemo, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";

interface CheckoutInfo {
  orderId: string;
  site: string;
  siteName: string;
  label: string | null;
  amountCents: number;
  account: { spendable: boolean; availableCents: number; limitCents: number; balanceCents: number } | null;
}

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

// Crypto Access sends the buyer here with a signed link to one order. The buyer confirms, we charge
// the LENT line, and Crypto Access marks the order paid on the site they're buying from.
export default function LentCheckout() {
  const { isAuthenticated, isLoading } = useAuth();
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const linkFields = useMemo(() => Object.fromEntries(["o", "s", "a", "e", "sig", "l"].filter((k) => params.get(k)).map((k) => [k, params.get(k)!])), [params]);
  const [done, setDone] = useState<{ returnUrl: string | null } | null>(null);
  const [agreed, setAgreed] = useState(false);

  const info = useQuery<CheckoutInfo, Error>({
    queryKey: ["/api/lent-credit/checkout", params.toString()],
    enabled: isAuthenticated,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`/api/lent-credit/checkout?${new URLSearchParams(linkFields).toString()}`, { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? "This checkout link isn't valid.");
      return json as CheckoutInfo;
    },
  });

  const confirm = useMutation<{ status: string; returnUrl: string | null }, Error>({
    mutationFn: async () => {
      const res = await fetch("/api/lent-credit/checkout/confirm", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(linkFields),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? "Checkout failed.");
      return json;
    },
    onSuccess: (r) => setDone({ returnUrl: r.returnUrl }),
  });

  const shell = (body: React.ReactNode) => (
    <div className="min-h-screen bg-black flex items-center justify-center p-6">
      <Card className="bg-[#050505] border-[#D4AF37]/30 rounded-3xl p-8 max-w-md w-full">
        <CardHeader className="p-0 mb-6"><CardTitle className="text-2xl font-serif text-white">Pay with LENT Credit</CardTitle></CardHeader>
        <CardContent className="p-0 space-y-4 text-[#ccc]">{body}</CardContent>
      </Card>
    </div>
  );

  if (isLoading) return shell(<p>Loading...</p>);
  if (!isAuthenticated) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    return shell(<><p>Sign in to your Luster Ent account to use your LENT Credit line.</p><Button asChild className="w-full bg-[#D4AF37] text-black rounded-full"><a href={`/login?next=${next}`}>Sign in</a></Button></>);
  }
  if (info.isLoading) return shell(<p>Loading your order...</p>);
  if (info.error) return shell(<p className="text-red-400">{info.error.message}</p>);
  const o = info.data!;
  if (done) {
    return shell(<>
      <p className="text-emerald-400">Paid {usd(o.amountCents)} at {o.siteName}.</p>
      <p className="text-sm">It's on your LENT Credit line with 0% interest. Your statement shows the minimum due each month.</p>
      {done.returnUrl ? <Button asChild className="w-full bg-[#D4AF37] text-black rounded-full"><a href={done.returnUrl}>Back to {o.siteName}</a></Button> : null}
    </>);
  }
  if (!o.account) return shell(<p>You don't have a LENT Credit line yet. <a className="text-[#D4AF37] underline" href="/lent-credit">Apply here</a>.</p>);
  if (!o.account.spendable) return shell(<p>Your LENT Credit line can't be used right now. Bring it current from your <a className="text-[#D4AF37] underline" href="/lent-credit/dashboard">dashboard</a>.</p>);
  const enough = o.account.availableCents >= o.amountCents;

  return shell(<>
    <div className="flex justify-between"><span>{o.label ?? "Order"} · {o.siteName}</span><b className="text-white">{usd(o.amountCents)}</b></div>
    <div className="flex justify-between text-sm"><span>Available credit</span><span>{usd(o.account.availableCents)}</span></div>
    <div className="flex justify-between text-sm"><span>Interest</span><span>0%</span></div>
    {!enough ? <p className="text-red-400 text-sm">This order is more than your available credit.</p> : (
      <label className="flex gap-2 text-sm items-start">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
        <span>Charge {usd(o.amountCents)} to my LENT Credit line under my <a className="text-[#D4AF37] underline" href="/terms" target="_blank" rel="noreferrer">credit agreement</a>. Late payments may be reported to credit bureaus.</span>
      </label>
    )}
    {confirm.error ? <p className="text-red-400 text-sm">{confirm.error.message}</p> : null}
    <Button onClick={() => confirm.mutate()} disabled={!enough || !agreed || confirm.isPending} className="w-full bg-[#D4AF37] text-black hover:bg-[#B8860B] rounded-full font-bold uppercase tracking-widest">
      {confirm.isPending ? "Paying..." : `Pay ${usd(o.amountCents)}`}
    </Button>
  </>);
}
