// Messages notifications for the whole Desk shell (apps/desk/shell): while
// they're on, the shell keeps its own connection to your conversations, so
// a message rings whichever tab you're in, or with no Messages tab open at
// all. Turned off, nothing is loaded or connected.
import { zkSession } from "@desk/zk/zkSession";
import { NOTIFICATION_KEYS, notificationsOn } from "./notifications";

export interface ShellWatchOptions {
  /** The route of the tab on screen ("/messages/<id>", "/cells"…). */
  activeRoute(): string;
  /** Open a route in a tab. */
  open(path: string): void;
}

export function startShellWatch(options: ShellWatchOptions): () => void {
  let running: Promise<() => void> | null = null;
  let stopped = false;

  const onScreen = (fileId: string) => {
    if (document.visibilityState !== "visible" || !document.hasFocus())
      return false;
    const route = options.activeRoute().split(/[?#]/)[0]!;
    if (route === "/messages" || route === "/messages/") return true;
    const match = route.match(/^\/messages\/([^/]+)/);
    return !!match && decodeURIComponent(match[1]!) === fileId;
  };

  const sync = () => {
    if (stopped) return;
    const on = notificationsOn();
    if (on && !running) {
      running = (async () => {
        const [{ messagesStore }, { watchMessages }] = await Promise.all([
          import("./messagesStore"),
          import("./notifications"),
        ]);
        if (zkSession.hasStoredKey()) await zkSession.restore().catch(() => {});
        messagesStore.start();
        const stopWatch = watchMessages(messagesStore, {
          onScreen,
          open: options.open,
        });
        return () => {
          stopWatch();
          messagesStore.stop();
        };
      })();
      running.catch((e) => {
        console.warn("Couldn't watch for messages:", e);
        running = null;
      });
    } else if (!on && running) {
      const was = running;
      running = null;
      void was.then((stop) => stop()).catch(() => {});
    }
  };

  // Turned on or off in a Messages tab (same origin, so "storage" fires here)
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || NOTIFICATION_KEYS.includes(e.key)) sync();
  };
  window.addEventListener("storage", onStorage);
  // A permission changed in the browser's own settings
  window.addEventListener("focus", sync);
  sync();

  return () => {
    stopped = true;
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", sync);
    void running?.then((stop) => stop()).catch(() => {});
    running = null;
  };
}
