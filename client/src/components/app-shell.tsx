import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Home, LayoutGrid, Newspaper, Handshake, Menu, ChevronLeft, ChevronRight, RefreshCw, Smartphone } from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { isAppMode, isWebOnlyPath, tapFeedback } from "@/lib/app-mode";

const TABS = [
  { to: "/", label: "Home", icon: Home },
  { to: "/app/portfolio", label: "Portfolio", icon: LayoutGrid },
  { to: "/app/news", label: "News", icon: Newspaper },
  { to: "/app/partner", label: "Partner", icon: Handshake },
  { to: "/app-more", label: "More", icon: Menu },
];

const TITLES: Record<string, string> = {
  "/app/portfolio": "Portfolio",
  "/app/news": "News & careers",
  "/app/partner": "Partner with us",
  "/app-more": "More",
  "/portal": "Partner Portal",
  "/login": "Sign in",
  "/forgot-password": "Reset password",
  "/reset-password": "Reset password",
  "/verify-email": "Verify email",
  "/privacy": "Privacy",
  "/terms": "Terms",
  "/refund-policy": "Refunds",
  "/delete-account": "Delete account",
};

const titleFor = (path: string) => TITLES[path] || "Luster Ent";
const isTabRoot = (path: string) => TABS.some((t) => t.to === path);

function AppHeader({ path }: { path: string }) {
  const root = isTabRoot(path);
  return (
    <header className="app-header">
      {root ? (
        <img src="/app-icon-192.png" alt="" className="h-8 w-8 rounded-lg" />
      ) : (
        <button aria-label="Back" className="app-back" onClick={() => { tapFeedback(); history.length > 1 ? history.back() : (location.href = "/"); }}>
          <ChevronLeft className="h-6 w-6" />
        </button>
      )}
      <h1 className="app-title">{path === "/" ? "Luster Ent" : titleFor(path)}</h1>
    </header>
  );
}

function TabBar({ path }: { path: string }) {
  return (
    <nav className="app-tabbar" aria-label="App">
      {TABS.map(({ to, label, icon: Icon }) => {
        const active = to === "/" ? path === "/" : path.startsWith(to);
        return (
          <Link key={to} href={to} onClick={tapFeedback} className={`app-tab${active ? " is-active" : ""}`}>
            <Icon className="h-6 w-6" />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function usePullToRefresh() {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<number | null>(null);
  useEffect(() => {
    const down = (e: TouchEvent) => { start.current = window.scrollY <= 0 ? e.touches[0].clientY : null; };
    const move = (e: TouchEvent) => {
      if (start.current === null || busy) return;
      const d = e.touches[0].clientY - start.current;
      setPull(d > 0 ? Math.min(d / 2.5, 110) : 0);
    };
    const up = async () => {
      if (start.current === null) return;
      start.current = null;
      if (pull >= 70 && !busy) {
        setBusy(true);
        tapFeedback();
        await queryClient.invalidateQueries();
        await new Promise((r) => setTimeout(r, 400));
        setBusy(false);
      }
      setPull(0);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
    };
  }, [pull, busy]);
  return { pull, busy };
}

function WebOnly() {
  return (
    <div className="app-webonly">
      <Smartphone className="h-10 w-10 text-[#D4AF37]/60" />
      <h2 className="text-lg font-semibold text-white">Not available in the app</h2>
      <p className="text-[#999] text-sm">This part of Luster Ent is only on the website.</p>
      <Link href="/" className="app-button">Back to Home</Link>
    </div>
  );
}

export function AppMore() {
  const { user, logout } = useAuth();
  const rows: { to: string; label: string; external?: boolean }[] = user
    ? [{ to: "/portal", label: "Partner Portal" }]
    : [{ to: "/login", label: "Sign in" }];
  rows.push(
    { to: "/privacy", label: "Privacy policy" },
    { to: "/terms", label: "Terms of use" },
    { to: "/refund-policy", label: "Refunds & payments" },
    { to: "mailto:lusterent@gmail.com", label: "Contact us", external: true },
    { to: "/delete-account", label: "Delete account" },
  );
  return (
    <div className="app-list">
      {user?.email && <p className="app-list-note">Signed in as {user.email}</p>}
      {rows.map((r) =>
        r.external ? (
          <a key={r.to} href={r.to} onClick={tapFeedback} className="app-list-row">{r.label}<ChevronRight className="h-4 w-4 opacity-40" /></a>
        ) : (
          <Link key={r.to} href={r.to} onClick={tapFeedback} className="app-list-row">{r.label}<ChevronRight className="h-4 w-4 opacity-40" /></Link>
        ),
      )}
      {user && (
        <button className="app-list-row text-red-400" onClick={() => { tapFeedback(); logout(); }}>
          Log out
        </button>
      )}
      <p className="app-list-note">© 2026 Luster Ent Inc. Holding company. Portfolio sites run under their own terms.</p>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const { pull, busy } = usePullToRefresh();
  useEffect(() => { if (isAppMode()) window.scrollTo(0, 0); }, [path]);
  if (!isAppMode()) return <>{children}</>;
  return (
    <div className="app-root">
      <AppHeader path={path} />
      {(pull > 0 || busy) && (
        <div className="app-ptr" style={{ height: busy ? 48 : pull * 0.6 }}>
          <RefreshCw className={`h-5 w-5 ${busy ? "animate-spin" : ""}`} style={{ transform: `rotate(${pull * 3}deg)` }} />
        </div>
      )}
      <main key={path} className="app-page">{isWebOnlyPath(path) ? <WebOnly /> : children}</main>
      <TabBar path={path} />
    </div>
  );
}
