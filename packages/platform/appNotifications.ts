// Notifications on the Android app (mobile/notifications/bridge.ts is the
// other side). Desk pages ask the app through the web view's bridge; the
// app answers with a "desk-app" event on the top window. Everything here is
// a no-op outside the Android app.
//
// The app shows notifications itself, from what Desk decrypted on the
// phone: nothing goes through a push service.

export type Permission = "granted" | "denied" | "undetermined";

/** What the Android app says about notifications. */
export interface AppNotificationStatus {
  permission: Permission;
  /** The app's background mail check; null when it doesn't run. */
  mail: {
    addresses: string[];
    tokenId: string;
    /** Unix seconds. */
    expiresAt: number;
    previews: boolean;
    paused: boolean;
  } | null;
}

interface Bridge {
  postMessage(message: string): void;
}

function topWindow(): Window | null {
  if (typeof window === "undefined") return null;
  try {
    // A tab is a same-origin frame of the shell, which holds the bridge
    void window.top!.location.href;
    return window.top;
  } catch {
    return window;
  }
}

function bridge(): Bridge | null {
  const top = topWindow() as
    | (Window & { __DESK_ANDROID__?: boolean; ReactNativeWebView?: Bridge })
    | null;
  return top?.__DESK_ANDROID__ && top.ReactNativeWebView
    ? top.ReactNativeWebView
    : null;
}

/** Whether this page runs in the phone app (Android or iOS), which can notify. */
export function inAndroidApp(): boolean {
  return bridge() !== null;
}

/** Whether this page runs in the iOS app (mobile/App.tsx sets __DESK_IOS__). */
export function inIosApp(): boolean {
  const top = topWindow() as (Window & { __DESK_IOS__?: boolean }) | null;
  return bridge() !== null && top?.__DESK_IOS__ === true;
}

/** Tell the app something; no answer expected. */
export function tellApp(message: { type: string; [key: string]: unknown }) {
  bridge()?.postMessage(JSON.stringify(message));
}

/** Ask the app; resolves with its answer (rejects if it fails or doesn't answer). */
export function askApp<T extends Record<string, unknown>>(
  message: { type: string; [key: string]: unknown },
  timeout = 20_000,
): Promise<T> {
  const b = bridge();
  const top = topWindow();
  if (!b || !top) return Promise.reject(new Error("Not in the Android app"));
  const id = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      top.removeEventListener("desk-app", listener);
    };
    const listener = (e: Event) => {
      const answer = (e as CustomEvent).detail as
        ({ id?: string; ok?: boolean; error?: string } & T) | null;
      if (answer?.id !== id) return;
      done();
      if (answer.ok) resolve(answer);
      else reject(new Error(answer.error || "The app refused"));
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error("The app didn't answer"));
    }, timeout);
    top.addEventListener("desk-app", listener);
    b.postMessage(JSON.stringify({ ...message, id }));
  });
}

export async function notificationStatus(): Promise<AppNotificationStatus | null> {
  if (!inAndroidApp()) return null;
  const { status } = await askApp<{ status: AppNotificationStatus }>({
    type: "notifications:status",
  });
  return status;
}

/** Ask Android for permission to notify; resolves with what it says now. */
export async function askNotificationPermission(): Promise<AppNotificationStatus> {
  // Android's prompt waits for the person, so no timeout to speak of
  const { status } = await askApp<{ status: AppNotificationStatus }>(
    { type: "notifications:ask" },
    10 * 60_000,
  );
  return status;
}

/**
 * Whether the person sees this page now: the app is in front and, in the
 * Desk shell, this is the tab on screen.
 */
export function onScreen(): boolean {
  if (typeof document === "undefined" || document.visibilityState !== "visible")
    return false;
  try {
    const frame = window.frameElement;
    if (frame && !frame.classList.contains("shell-frame-active")) return false;
    return topWindow()?.document.visibilityState === "visible";
  } catch {
    return true;
  }
}

/** Show a notification from the app (when it's allowed to). */
export function notify(note: {
  channel: "mail" | "messages";
  /** Same key, same notification: a repeat replaces it. */
  key: string;
  title: string;
  body: string;
  /** The Desk route a tap opens. */
  path: string;
}): void {
  tellApp({ type: "notifications:show", ...note });
}

/** Clear a channel's notifications (its app is on screen). */
export function dismissNotifications(channel: "mail" | "messages"): void {
  tellApp({ type: "notifications:dismiss", channel });
}

// ---- What the person chose, kept on this phone ----

const PREFS_KEY = "desk.phoneNotifications";

export interface NotificationPrefs {
  mail: boolean;
  /** Show the sender and subject (the phone keeps the mailbox keys). */
  previews: boolean;
  messages: boolean;
  /** The "get notified" offer was answered. */
  offered: boolean;
}

const DEFAULT_PREFS: NotificationPrefs = {
  mail: false,
  previews: true,
  messages: false,
  offered: false,
};

export function notificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setNotificationPrefs(
  patch: Partial<NotificationPrefs>,
): NotificationPrefs {
  const next = { ...notificationPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* private mode: it lasts this session */
  }
  return next;
}
