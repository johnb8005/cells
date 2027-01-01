// New-message notifications, like a phone's chat app: one per
// conversation, with who wrote and what (or just "New message"), gone again
// once you've read it.
//
// They're made on this device from the decrypted message: no push service
// sees them. So they come while Desk is open, in front or in the
// background, and not after it's closed.
//
// - In the Android app, the app shows them (packages/platform/appNotifications).
// - In a browser, an installed app or the desktop app, the system's
//   notifications (the Notification API), once you allow them.
//
// In the Desk shell the shell watches for them (desk/shell runs
// watchMessages), so they come whichever tab is open; a Messages tab inside
// it leaves them to the shell, so nothing rings twice.
import {
  askNotificationPermission,
  dismissNotifications,
  inAndroidApp,
  notificationPrefs,
  notify,
  setNotificationPrefs,
  tellApp,
} from "@desk/platform/appNotifications";
import { ROUTE_BASE } from "@desk/platform/config";
import { unreadCount } from "./chat";
import type { IncomingMessage, MessagesStore } from "./messagesStore";

// ---- What you chose, kept on this device ----

const MUTED_KEY = "desk.messages.muted";
const PREVIEWS_KEY = "desk.messages.previews";
/** Local storage keys that change whether notifications run. */
export const NOTIFICATION_KEYS = ["desk.phoneNotifications", MUTED_KEY];

export type NotifySupport = "android" | "system" | "none";

/** How this device can notify. */
export function notifySupport(): NotifySupport {
  if (inAndroidApp()) return "android";
  if (typeof Notification !== "undefined") return "system";
  return "none";
}

/** Notifications are on, and allowed, on this device. */
export function notificationsOn(): boolean {
  if (!notificationPrefs().messages) return false;
  const support = notifySupport();
  if (support === "system") return Notification.permission === "granted";
  return support === "android";
}

/** Show who wrote and what, or only "New message". */
export function previewsOn(): boolean {
  try {
    return localStorage.getItem(PREVIEWS_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setPreviews(on: boolean): void {
  try {
    if (on) localStorage.removeItem(PREVIEWS_KEY);
    else localStorage.setItem(PREVIEWS_KEY, "off");
  } catch {
    /* blocked storage: lasts until reload */
  }
}

function mutedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(MUTED_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.map(String) : []);
  } catch {
    return new Set();
  }
}

/** A conversation you've silenced on this device (by its document id). */
export const isMuted = (docId: string) => mutedSet().has(docId);

export function setMuted(docId: string, muted: boolean): void {
  const set = mutedSet();
  if (muted) set.add(docId);
  else set.delete(docId);
  try {
    localStorage.setItem(MUTED_KEY, JSON.stringify([...set]));
  } catch {
    /* blocked storage */
  }
  window.dispatchEvent(new Event("desk-messages-muted"));
}

export const ANDROID_BLOCKED =
  "Android blocks Desk's notifications: allow them in Settings › Apps › Desk › Notifications, then try again.";
export const SYSTEM_BLOCKED =
  "Notifications are blocked for this site: allow them in the browser's site settings, then try again.";

/** Turn notifications on: asks for permission first. Throws when refused. */
export async function turnOnNotifications(): Promise<void> {
  const support = notifySupport();
  if (support === "android") {
    const status = await askNotificationPermission();
    if (status.permission !== "granted") throw new Error(ANDROID_BLOCKED);
  } else if (support === "system") {
    const answer =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (answer !== "granted") throw new Error(SYSTEM_BLOCKED);
  } else {
    throw new Error("This browser can't show notifications.");
  }
  setNotificationPrefs({ messages: true });
}

export function turnOffNotifications(): void {
  setNotificationPrefs({ messages: false });
}

// ---- Showing them ----

/** The address of a conversation (what a tap opens). */
export const conversationPath = (fileId: string) =>
  `/messages/${encodeURIComponent(fileId)}`;

export interface WatchOptions {
  /** Whether the person is looking at this conversation (or the list) now. */
  onScreen(fileId: string): boolean;
  /** Open a conversation, from a tapped notification. */
  open(path: string): void;
}

interface Shown {
  close(): void;
}

/** The text of a notification for the newest message in a conversation. */
export function notificationText(
  m: IncomingMessage,
  unread: number,
  previews: boolean,
): { title: string; body: string } {
  if (!previews)
    return {
      title: "Messages",
      body: unread > 1 ? `${unread} new messages` : "New message",
    };
  const who =
    m.name && m.conversation && m.name !== m.conversation
      ? `${m.name} · ${m.conversation}`
      : m.name || m.conversation || "New message";
  const text = m.text.length > 300 ? `${m.text.slice(0, 300)}…` : m.text;
  return {
    title: unread > 1 ? `${who} (${unread} messages)` : who,
    body: text,
  };
}

async function showSystem(
  tag: string,
  title: string,
  body: string,
  path: string,
  open: (path: string) => void,
): Promise<Shown | null> {
  const icon = `${ROUTE_BASE}/pwa/messages-192.png`;
  const options: NotificationOptions & { renotify?: boolean } = {
    body,
    tag,
    icon,
    renotify: true,
    data: { path },
  };
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      open(path);
      n.close();
    };
    return n;
  } catch {
    // Chrome on Android only lets a service worker show them
    const reg = await navigator.serviceWorker
      ?.getRegistration()
      .catch(() => undefined);
    if (!reg) return null;
    await reg.showNotification(title, options).catch(() => {});
    return {
      close: () =>
        void reg
          .getNotifications({ tag })
          .then((list) => list.forEach((n) => n.close()))
          .catch(() => {}),
    };
  }
}

/**
 * Ring for messages other people send, unless you're looking at that
 * conversation, it's muted here or notifications are off; clear a
 * conversation's notification once it's read. Returns a stop function.
 */
export function watchMessages(
  store: MessagesStore,
  options: WatchOptions,
): () => void {
  const shown = new Map<string, Shown>();
  const support = notifySupport();

  const clear = (fileId: string) => {
    const note = shown.get(fileId);
    if (!note) return;
    shown.delete(fileId);
    note.close();
  };

  const stopIncoming = store.onIncoming((m) => {
    if (!notificationsOn()) return;
    const c = store.get(m.fileId);
    if (!c || isMuted(c.docId)) return;
    // Already read (a replay), or you're looking at it
    if ((c.chat.read[c.me]?.at ?? 0) >= m.at) return;
    if (options.onScreen(m.fileId)) return;
    const unread = Math.max(1, unreadCount(c.chat, c.me));
    const { title, body } = notificationText(m, unread, previewsOn());
    const path = conversationPath(m.fileId);
    if (support === "android") {
      notify({ channel: "messages", key: m.fileId, title, body, path });
      shown.set(m.fileId, {
        close: () =>
          tellApp({
            type: "notifications:dismiss",
            channel: "messages",
            key: m.fileId,
          }),
      });
    } else if (support === "system") {
      shown.get(m.fileId)?.close();
      void showSystem(m.fileId, title, body, path, options.open).then(
        (note) => note && shown.set(m.fileId, note),
      );
    }
  });

  // Read here or on another of your devices: its notification goes
  let badge = -1;
  const onChange = () => {
    const { conversations } = store.getState();
    for (const fileId of [...shown.keys()]) {
      const c = conversations.find((x) => x.fileId === fileId);
      if (!c || unreadCount(c.chat, c.me) === 0) clear(fileId);
    }
    const unread = conversations.filter(
      (c) => !isMuted(c.docId) && unreadCount(c.chat, c.me) > 0,
    ).length;
    if (unread !== badge) {
      badge = unread;
      setBadge(unread);
    }
  };
  const stopChange = store.subscribe(onChange);

  // A tapped notification shown by the service worker
  const onWorkerMessage = (e: MessageEvent) => {
    const data = e.data as { type?: string; path?: string } | null;
    if (data?.type === "desk-notification-click" && data.path)
      options.open(data.path);
  };
  navigator.serviceWorker?.addEventListener("message", onWorkerMessage);

  return () => {
    stopIncoming();
    stopChange();
    navigator.serviceWorker?.removeEventListener("message", onWorkerMessage);
    for (const fileId of [...shown.keys()]) clear(fileId);
    if (support === "android") dismissNotifications("messages");
  };
}

/** The number on the app's icon, where the system has one. */
function setBadge(count: number) {
  const nav = navigator as Navigator & {
    setAppBadge?: (n?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (count > 0) void nav.setAppBadge?.(count).catch(() => {});
  else void nav.clearAppBadge?.().catch(() => {});
}

/** This page is a tab of the Desk shell, which watches for messages itself. */
export function shellWatches(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      window.top !== window &&
      !!(window.top as Window & { __deskShell?: unknown }).__deskShell
    );
  } catch {
    return false;
  }
}
