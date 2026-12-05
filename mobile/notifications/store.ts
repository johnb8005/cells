// Where the phone keeps the mail watch: expo-secure-store, which encrypts
// it with a key held in the Android keystore. Only this app reads it.
import * as SecureStore from "expo-secure-store";
import { isMailWatch, type MailWatch } from "./mailCheck";

const KEY = "desk.mailWatch";

export async function loadWatch(): Promise<MailWatch | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isMailWatch(value) ? value : null;
  } catch {
    return null;
  }
}

export async function saveWatch(watch: MailWatch): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(watch));
}

export async function clearWatch(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}

// The background task and the app both change the watch: one change at a time
let queue: Promise<unknown> = Promise.resolve();

/** Read, change and save the watch, after any change already under way. */
export function updateWatch(
  change: (watch: MailWatch) => MailWatch | Promise<MailWatch>,
): Promise<MailWatch | null> {
  const run = queue.then(async () => {
    const watch = await loadWatch();
    if (!watch) return null;
    const next = await change(watch);
    await saveWatch(next);
    return next;
  });
  queue = run.catch(() => {});
  return run;
}
