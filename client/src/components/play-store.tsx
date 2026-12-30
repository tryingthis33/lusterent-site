import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { PLAY_BADGE, PLAY_URL, isAndroidPhone, showPlayLinks } from "@/lib/play-store";

/** Google's own "Get it on Google Play" badge, linked to the store listing. */
export function GetItOnGooglePlay({ className = "" }: { className?: string }) {
  if (!showPlayLinks()) return null;
  return (
    <a href={PLAY_URL} target="_blank" rel="noopener" className={`inline-block ${className}`} aria-label="Get it on Google Play">
      {/* Google's badge art has built-in padding; 60px tall shows the badge at about 40px. */}
      <img src={PLAY_BADGE} alt="Get it on Google Play" className="h-[60px] w-auto" loading="lazy" />
    </a>
  );
}

const KEY = "lent_play_banner_closed";

/** On Android phones, a small banner at the top of the website pointing to the app. */
export function PlayAppBanner() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!showPlayLinks() || !isAndroidPhone()) return;
    try {
      const closed = Number(localStorage.getItem(KEY) || 0);
      if (closed && Date.now() - closed < 14 * 864e5) return;
    } catch {
      /* storage blocked: show it */
    }
    setOpen(true);
  }, []);
  if (!open) return null;
  const close = () => {
    setOpen(false);
    try { localStorage.setItem(KEY, String(Date.now())); } catch { /* ignore */ }
  };
  return (
    <div className="fixed top-0 inset-x-0 z-[70] flex items-center gap-3 bg-black border-b border-[#D4AF37]/30 px-3 py-2">
      <button onClick={close} aria-label="Close" className="p-1 text-[#D4AF37]/60"><X className="h-4 w-4" /></button>
      <img src="/app-icon-192.png" alt="" className="h-10 w-10 rounded-xl border border-[#D4AF37]/30" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#D4AF37] leading-tight">Luster Ent</p>
        <p className="text-xs text-[#999] leading-tight">Free on Google Play</p>
      </div>
      <a href={PLAY_URL} target="_blank" rel="noopener" onClick={close} className="rounded-full bg-[#D4AF37] px-4 py-1.5 text-sm font-semibold text-black">Get the app</a>
    </div>
  );
}
