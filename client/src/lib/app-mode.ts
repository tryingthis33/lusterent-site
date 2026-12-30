// "App mode" = the site is running inside the Luster Ent Android app (a Trusted Web Activity).
// The app opens /?source=twa; we remember that for the whole visit so every page shows the app layout.
// On the normal website nothing here changes anything.

const KEY = "lent_app_mode";

function detect(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("source") === "twa" || params.get("app") === "1") {
      sessionStorage.setItem(KEY, "1");
      return true;
    }
    if (sessionStorage.getItem(KEY) === "1") return true;
    if (document.referrer.startsWith("android-app://")) {
      sessionStorage.setItem(KEY, "1");
      return true;
    }
  } catch {
    /* storage blocked: fall through */
  }
  return false;
}

export const APP_MODE = detect();
export const isAppMode = () => APP_MODE;

/** The parts of the home page that each app tab shows. */
export type AppSection = "home" | "portfolio" | "news" | "partner";

/**
 * Features Google Play doesn't allow in the app; they stay on the website.
 * LENT Credit is a credit and credit-reporting service (Play's Financial Services policy).
 */
export const WEB_ONLY_PATHS = ["/lent-credit"];
export const isWebOnlyPath = (path: string) =>
  WEB_ONLY_PATHS.some((p) => path === p || path.startsWith(p + "/"));

/**
 * Portfolio cards left out of the app view only (the website still shows them).
 * Play doesn't allow apps to promote or link to real-money or crypto gambling without approval.
 */
const APP_HIDDEN_HOSTS = ["pccasino.online"];
export function isHiddenInApp(url: string | null | undefined) {
  if (!url) return false;
  try {
    const host = new URL(url.startsWith("http") ? url : `https://${url}`).hostname.replace(/^www\./, "");
    return APP_HIDDEN_HOSTS.some((h) => host === h || host.endsWith("." + h));
  } catch {
    return false;
  }
}

export function initAppMode() {
  if (!APP_MODE) return;
  document.documentElement.classList.add("app-mode");
  const theme = document.querySelector('meta[name="theme-color"]') || document.head.appendChild(Object.assign(document.createElement("meta"), { name: "theme-color" }));
  theme.setAttribute("content", "#000000");
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/app-sw.js", { scope: "/" }).catch(() => {});
    });
  }
}

export function tapFeedback() {
  try {
    navigator.vibrate?.(8);
  } catch {
    /* ignore */
  }
}
