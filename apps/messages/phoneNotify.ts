// New-message notifications on the Android app, while Desk is open there
// (Messages has a conversation's live channel open only then). The phone
// shows them itself from the decrypted message: no push service sees it.
// Mail's settings turn them on (apps/mail/phoneNotify.ts).
import {
  dismissNotifications,
  inAndroidApp,
  notificationPrefs,
  notify,
  onScreen,
} from "@desk/platform/appNotifications";
import type { IncomingMessage, MessagesStore } from "./messagesStore";

export function followMessages(store: MessagesStore): () => void {
  if (!inAndroidApp()) return () => {};
  const stop = store.onIncoming((m: IncomingMessage) => {
    if (!notificationPrefs().messages) return;
    if (onScreen()) return;
    const title =
      m.name && m.conversation && m.name !== m.conversation
        ? `${m.name} · ${m.conversation}`
        : m.name || m.conversation || "New message";
    notify({
      channel: "messages",
      key: m.fileId,
      title,
      body: m.text.length > 300 ? `${m.text.slice(0, 300)}…` : m.text,
      path: "/messages",
    });
  });
  // Messages on screen: its notifications go
  const seen = () => {
    if (notificationPrefs().messages && onScreen())
      dismissNotifications("messages");
  };
  seen();
  document.addEventListener("visibilitychange", seen);
  window.addEventListener("focus", seen);
  return () => {
    stop();
    document.removeEventListener("visibilitychange", seen);
    window.removeEventListener("focus", seen);
  };
}
