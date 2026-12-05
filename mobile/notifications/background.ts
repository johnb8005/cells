// The background mail check. Android's WorkManager runs it about every 15
// minutes (its shortest period; Doze and battery saver can stretch it),
// even when Desk isn't open, and after a restart.
//
// The task has to be defined when the JavaScript starts, before the app
// renders: index.ts imports this file first.
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { checkMail } from "./mailCheck";
import { show, showMail } from "./notify";
import { clearWatch, loadWatch, saveWatch, updateWatch } from "./store";
import type { MailWatch } from "./mailCheck";

export const MAIL_TASK = "desk-mail-check";

/** Run one check: notify new mail, remember what was seen. */
export async function runMailCheck(): Promise<void> {
  let paused = false;
  let wasPaused = false;
  const next = await updateWatch(async (watch) => {
    wasPaused = !!watch.paused;
    const result = await checkMail(watch);
    paused = !!result.watch.paused;
    if (result.mail.length) await showMail(result.mail);
    return result.watch;
  });
  if (next && paused && !wasPaused)
    await show({
      id: "mail:paused",
      channel: "mail",
      title: "Mail notifications paused",
      body: "Open Mail in Desk to turn them back on.",
      path: "/mail",
    });
}

TaskManager.defineTask(MAIL_TASK, async () => {
  try {
    await runMailCheck();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    console.warn("Desk mail check failed:", e);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/**
 * Start watching (or watch again with a renewed token or other addresses).
 * What the phone already saw of an address it keeps watching stays.
 */
export async function startMailWatch(watch: MailWatch): Promise<void> {
  const before = await loadWatch();
  const seen = { ...watch.seen };
  for (const m of watch.mailboxes)
    if (before?.seen[m.address] !== undefined)
      seen[m.address] = Math.max(seen[m.address] ?? 0, before.seen[m.address]!);
  await saveWatch({
    ...watch,
    seen,
    notified: [...(before?.notified ?? []), ...watch.notified].slice(-200),
    paused: false,
  });
  if (!(await TaskManager.isTaskRegisteredAsync(MAIL_TASK)))
    await BackgroundTask.registerTaskAsync(MAIL_TASK, { minimumInterval: 15 });
}

export async function stopMailWatch(): Promise<void> {
  await clearWatch();
  if (await TaskManager.isTaskRegisteredAsync(MAIL_TASK))
    await BackgroundTask.unregisterTaskAsync(MAIL_TASK);
}
