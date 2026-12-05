import { requireOptionalNativeModule } from "expo";

// The background mail check (android/…/MailWatch.kt): a WorkManager job that
// runs about every 15 minutes, with Desk open or closed, and notifies new
// mail itself. Missing in Expo Go, which has no custom native code.
interface DeskMailWatchModule {
  /** Start (or update) watching; resolves to the status. */
  start(watchJson: string): Promise<string | null>;
  stop(): Promise<void>;
  /** JSON of what it watches, or null when it doesn't. */
  status(): Promise<string | null>;
  /** `{ address: unix seconds }` Desk already took in. */
  markSeen(seenJson: string): Promise<void>;
  /** Clear the notifications whose tag starts with `prefix` ("mail:"). */
  dismiss(prefix: string): Promise<void>;
  checkNow(): Promise<string>;
}

export interface MailWatchStatus {
  addresses: string[];
  tokenId: string;
  /** Unix seconds. */
  expiresAt: number;
  previews: boolean;
  paused: boolean;
}

const native =
  requireOptionalNativeModule<DeskMailWatchModule>("DeskMailWatch");

function need(): DeskMailWatchModule {
  if (!native) throw new Error("This build can't check mail in the background");
  return native;
}

const parse = (s: string | null): MailWatchStatus | null =>
  s ? (JSON.parse(s) as MailWatchStatus) : null;

export async function startMailWatch(
  watch: unknown,
): Promise<MailWatchStatus | null> {
  return parse(await need().start(JSON.stringify(watch)));
}

export async function stopMailWatch(): Promise<void> {
  await native?.stop();
}

export async function mailWatchStatus(): Promise<MailWatchStatus | null> {
  return native ? parse(await native.status()) : null;
}

export async function markMailSeen(
  seen: Record<string, number>,
): Promise<void> {
  await native?.markSeen(JSON.stringify(seen));
}

export async function dismissTagged(prefix: string): Promise<void> {
  await native?.dismiss(prefix);
}
