// Local notifications: the phone makes them itself, from what it decrypted
// on the phone. No push service is involved, so nothing passes through
// Google or anyone else.
import * as Notifications from "expo-notifications";
import type { NewMail } from "./mailCheck";

export type Channel = "mail" | "messages";

const CHANNELS: Record<Channel, string> = {
  mail: "Mail",
  messages: "Messages",
};

/** Most notifications one check posts: more than that become one summary. */
const MAX_SHOWN = 5;

let ready: Promise<void> | null = null;

/** The notification channels (Android settings show them by name). */
export function setUpNotifications(): Promise<void> {
  ready ??= (async () => {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    for (const [id, name] of Object.entries(CHANNELS))
      await Notifications.setNotificationChannelAsync(id, {
        name,
        importance: Notifications.AndroidImportance.HIGH,
      });
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

export async function permission(): Promise<
  "granted" | "denied" | "undetermined"
> {
  return (await Notifications.getPermissionsAsync()).status;
}

/** Asks Android for permission to notify (only asks once; after that it's in Settings). */
export async function askPermission(): Promise<
  "granted" | "denied" | "undetermined"
> {
  await setUpNotifications();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted || !current.canAskAgain) return current.status;
  return (await Notifications.requestPermissionsAsync()).status;
}

export interface Note {
  /** Same id, same notification: a repeat replaces it. */
  id: string;
  channel: Channel;
  title: string;
  body: string;
  /** The Desk route a tap opens, such as /mail */
  path: string;
}

export async function show(note: Note): Promise<void> {
  await setUpNotifications();
  await Notifications.scheduleNotificationAsync({
    identifier: note.id,
    content: {
      title: note.title,
      body: note.body,
      data: { path: note.path },
    },
    trigger: { channelId: note.channel },
  });
}

/** New mail, newest first: one notification each, a summary past a handful. */
export async function showMail(mail: NewMail[]): Promise<void> {
  for (const m of mail.slice(0, MAX_SHOWN).reverse())
    await show({
      id: `mail:${m.id}`,
      channel: "mail",
      title: m.title,
      body: m.body,
      path: "/mail",
    });
  if (mail.length > MAX_SHOWN)
    await show({
      id: "mail:more",
      channel: "mail",
      title: "New email",
      body: `${mail.length - MAX_SHOWN} more new emails`,
      path: "/mail",
    });
}

/** Clears the notifications of one channel (Mail was opened, say). */
export async function dismiss(channel: Channel): Promise<void> {
  const shown = await Notifications.getPresentedNotificationsAsync();
  for (const n of shown)
    if (n.request.identifier.startsWith(`${channel}:`))
      await Notifications.dismissNotificationAsync(n.request.identifier);
}

/** The Desk route of a tapped notification, if it carries one. */
export function pathOf(
  response: Notifications.NotificationResponse | null,
): string | null {
  const path = response?.notification.request.content.data?.path;
  return typeof path === "string" && path.startsWith("/") ? path : null;
}
