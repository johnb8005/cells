// Links people can paste into WhatsApp, Signal, mail… and the phone's own
// share sheet to send them with.
//
// A link always opens on the public site (desk.nexys.io), wherever it was
// made: the Android app serves Desk from 127.0.0.1 and the desktop app from
// its own scheme, neither of which means anything on someone else's phone.
// On the site, a phone with the Android app gets an "Open in the Desk app"
// button (an intent: link that falls back to downloading the app); iPhones
// and computers carry on in the browser.
import { ROUTE_BASE } from "./config";
import { IS_DESKTOP } from "./desktop";
import { inAndroidApp, tellApp } from "./appNotifications";

/** Where Desk is published. */
export const PUBLIC_ORIGIN = "https://desk.nexys.io";

/** Where to get the apps: the home page's download section. */
export const DOWNLOAD_URL = `${PUBLIC_ORIGIN}/#download`;

/** The Android app's package (mobile/app.config.ts). */
export const ANDROID_PACKAGE = "com.johnb8005.desk";

interface Where {
  origin: string;
  routeBase: string;
  /** The desktop or Android app, whose own address isn't reachable by others. */
  inApp: boolean;
}

function here(): Where {
  if (typeof location === "undefined")
    return { origin: PUBLIC_ORIGIN, routeBase: "", inApp: false };
  return {
    origin: location.origin,
    routeBase: ROUTE_BASE,
    inApp: IS_DESKTOP || inAndroidApp(),
  };
}

/**
 * The address of one of the apps (`drawers`, `cells`…) that someone else can
 * open: this site's own in a browser, the public site from the apps.
 */
export function publicAppUrl(app: string, where: Where = here()): string {
  if (where.inApp || !/^https?:/.test(where.origin))
    return `${PUBLIC_ORIGIN}/${app}`;
  // A dev server's or preview's links stay on it, so they can be tried out
  return `${where.origin}${where.routeBase}/${app}`;
}

/**
 * An address that opens `url` (a Desk page, with its #hash) in the Android
 * app when it's installed, and `fallback` (getting the app) when it isn't.
 * Chrome and most Android browsers follow intent: links from a tap.
 */
export function androidAppLink(
  url: string,
  fallback: string = DOWNLOAD_URL,
): string {
  const u = new URL(url);
  const path = u.pathname + u.search + u.hash;
  return (
    `intent://open?path=${encodeURIComponent(path)}` +
    `#Intent;scheme=desk;package=${ANDROID_PACKAGE};` +
    `S.browser_fallback_url=${encodeURIComponent(fallback)};end`
  );
}

/** Whether this visitor is on an Android phone's browser (not in the app). */
export function onAndroidBrowser(
  nav: { userAgent: string } | undefined = typeof navigator === "undefined"
    ? undefined
    : navigator,
): boolean {
  if (!nav || inAndroidApp()) return false;
  return /android/i.test(nav.userAgent);
}

export interface ShareContent {
  title: string;
  text: string;
  url: string;
}

/** Whether `shareNatively` can open a share sheet here. */
export function canShareNatively(): boolean {
  if (inAndroidApp()) return true;
  return typeof navigator !== "undefined" && "share" in navigator;
}

/**
 * Open the phone's (or computer's) share sheet with a link: the Android
 * app's, or the browser's (Web Share). Resolves false when there is none
 * or the person closed it without sharing.
 */
export async function shareNatively(content: ShareContent): Promise<boolean> {
  if (inAndroidApp()) {
    tellApp({ type: "share", ...content });
    return true;
  }
  if (typeof navigator === "undefined" || !navigator.share) return false;
  try {
    await navigator.share(content);
    return true;
  } catch {
    // Closed, or not allowed here
    return false;
  }
}
