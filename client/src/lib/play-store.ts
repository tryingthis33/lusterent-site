// Google Play listing for the Luster Ent Android app.
// Keep PLAY_PUBLISHED false until the app is live on Google Play; the badge and the phone banner
// stay hidden until then, because the store link doesn't work before the listing is published.
import { isAppMode } from "./app-mode";

export const PLAY_PACKAGE = "com.lusterent.app";
export const PLAY_PUBLISHED = false;
export const PLAY_URL = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}`;
export const PLAY_BADGE = "https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png";

/** Show store links only on the website (never inside the app) and only once the listing is live. */
export const showPlayLinks = () => PLAY_PUBLISHED && !isAppMode();

export const isAndroidPhone = () =>
  typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent) && /Mobile/i.test(navigator.userAgent);
