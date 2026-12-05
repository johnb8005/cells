// What Desk's web apps ask the Android app about notifications, through the
// web view's bridge (packages/platform/appBridge.ts is the other side).
// Every request carries an id; the answer goes back with the same id.
import {
  pathOf,
  askPermission,
  dismiss,
  permission,
  show,
  type Channel,
} from "./notify";
import { isMailWatch, markSeen } from "./mailCheck";
import { startMailWatch, stopMailWatch } from "./background";
import { loadWatch, updateWatch } from "./store";

export { pathOf };

export interface NotificationStatus {
  permission: "granted" | "denied" | "undetermined";
  /** What the phone watches for mail; null when it doesn't. */
  mail: {
    addresses: string[];
    tokenId: string;
    expiresAt: number;
    previews: boolean;
    paused: boolean;
  } | null;
}

type Request = { type: string; id?: string; [key: string]: unknown };

async function status(): Promise<NotificationStatus> {
  const watch = await loadWatch();
  return {
    permission: await permission(),
    mail: watch && {
      addresses: watch.mailboxes.map((m) => m.address),
      tokenId: watch.tokenId,
      expiresAt: watch.expiresAt,
      previews: watch.mailboxes.some((m) => !!m.secret),
      paused: !!watch.paused,
    },
  };
}

const CHANNELS: Channel[] = ["mail", "messages"];

/**
 * Handles one bridge message if it's about notifications (types start with
 * "notifications:"). Returns false for anything else.
 */
export function handleNotificationMessage(
  msg: Request,
  reply: (answer: Record<string, unknown>) => void,
): boolean {
  if (typeof msg.type !== "string" || !msg.type.startsWith("notifications:"))
    return false;
  const answer = (work: () => Promise<Record<string, unknown>>) => {
    work()
      .then((a) => msg.id && reply({ id: msg.id, ok: true, ...a }))
      .catch(
        (e: unknown) =>
          msg.id &&
          reply({
            id: msg.id,
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          }),
      );
  };
  switch (msg.type) {
    case "notifications:status":
      answer(async () => ({ status: await status() }));
      break;
    case "notifications:ask":
      answer(async () => {
        await askPermission();
        return { status: await status() };
      });
      break;
    case "notifications:mail-watch":
      answer(async () => {
        if (!isMailWatch(msg.watch)) throw new Error("Not a mail watch");
        await startMailWatch(msg.watch);
        return { status: await status() };
      });
      break;
    case "notifications:mail-off":
      answer(async () => {
        await stopMailWatch();
        await dismiss("mail");
        return { status: await status() };
      });
      break;
    case "notifications:mail-seen":
      // Mail is on screen and took this mail in: nothing to notify up to here
      answer(async () => {
        const seen = msg.seen as Record<string, number> | undefined;
        if (seen && typeof seen === "object")
          await updateWatch((w) =>
            Object.entries(seen).reduce(
              (acc, [address, at]) =>
                typeof at === "number" ? markSeen(acc, address, at) : acc,
              w,
            ),
          );
        if (msg.dismiss !== false) await dismiss("mail");
        return {};
      });
      break;
    case "notifications:show":
      answer(async () => {
        const channel = msg.channel as Channel;
        if (
          !CHANNELS.includes(channel) ||
          typeof msg.key !== "string" ||
          typeof msg.title !== "string" ||
          typeof msg.body !== "string"
        )
          throw new Error("Not a notification");
        if ((await permission()) !== "granted") return { shown: false };
        await show({
          id: `${channel}:${msg.key}`,
          channel,
          title: msg.title.slice(0, 200),
          body: msg.body.slice(0, 1000),
          path:
            typeof msg.path === "string" && msg.path.startsWith("/")
              ? msg.path
              : `/${channel}`,
        });
        return { shown: true };
      });
      break;
    case "notifications:dismiss":
      answer(async () => {
        const channel = msg.channel as Channel;
        if (CHANNELS.includes(channel)) await dismiss(channel);
        return {};
      });
      break;
    default:
      return false;
  }
  return true;
}
