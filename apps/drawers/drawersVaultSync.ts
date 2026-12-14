// The app's one DrawersSync: files kept in this browser, synced to the vault
// the shared session has unlocked. Syncs again when the vault connects, the
// network comes back, the tab is shown again, a synced file changes here,
// and every minute while Drawers is open.
import { useSyncExternalStore } from "react";
import { zkSession } from "@desk/zk/zkSession";
import { drawersStore } from "./drawersStore";
import { stayInBrowserOnUnlock } from "./drawersBackend";
import { DrawersSync, type SyncState } from "./drawersSync";
import type { DriveFile } from "./types";

export const drawersSync = new DrawersSync({
  local: {
    available: () =>
      drawersStore.getStorageKind() === "local" && drawersStore.isReady(),
    getAllFiles: () => drawersStore.getAllFiles(),
    getFile: (id) => drawersStore.getFile(id),
    getBlob: (id) => drawersStore.getBlob(id),
    replaceContent: (id, blob, changes) =>
      drawersStore.replaceContent(id, blob, changes),
  },
  // Online only: there's nothing to sync with without a server session
  vaultKey: () => (zkSession.getVault() ? zkSession.getUserKey() : null),
});

/** Files picked to sync while the vault was locked: synced once it's unlocked. */
let pending: string[] = [];

const SYNC_EVERY_MS = 60_000;

/** Changes to synced files here, to sync only when one of them changed. */
function linkedSignature(): string {
  return drawersSync
    .linkedIds()
    .map((id) => {
      const f = drawersStore.getFile(id);
      return f ? `${id}:${f.updatedAt}:${f.size}:${f.trashedAt ?? ""}` : id;
    })
    .join("|");
}

let started = false;

export function startDrawersSync(): void {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const later = (ms = 800) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void drawersSync.syncNow();
    }, ms);
  };

  let online = !!zkSession.getVault();
  zkSession.subscribe(() => {
    const now = !!zkSession.getVault();
    if (now === online) return;
    online = now;
    if (now && pending.length) {
      const ids = pending;
      pending = [];
      // After the store has switched (or stayed) and loaded
      setTimeout(() => void syncToVault(ids), 0);
    }
    later(0);
  });

  let signature = "";
  let kind = drawersStore.getStorageKind();
  drawersStore.subscribe(() => {
    if (!drawersStore.isReady()) return;
    const next = linkedSignature();
    const nextKind = drawersStore.getStorageKind();
    if (next === signature && nextKind === kind) return;
    // First look at this browser's files: check them all against the vault
    const quick = nextKind === "local" && kind !== "local";
    signature = next;
    kind = nextKind;
    later(quick ? 0 : 1500);
  });

  window.addEventListener("online", () => later(1000));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") later(0);
  });
  setInterval(() => {
    if (
      document.visibilityState === "visible" &&
      drawersSync.linkedIds().length
    )
      void drawersSync.syncNow();
  }, SYNC_EVERY_MS);
  later(0);
}

/**
 * "Sync to vault" on files kept here. When the vault isn't connected,
 * `connect` opens it, and the files sync once it's unlocked.
 */
export async function syncToVault(
  ids: string[],
  connect?: () => void,
): Promise<void> {
  if (!zkSession.getVault()) {
    if (zkSession.getUserKey()) {
      drawersStore.showNotice(
        "error",
        "You're offline. Files sync to your vault once you're back online.",
      );
      return;
    }
    pending = [...new Set([...pending, ...ids])];
    stayInBrowserOnUnlock();
    connect?.();
    return;
  }
  const count = ids.length;
  const one = count === 1 ? drawersStore.getFile(ids[0]) : null;
  try {
    const synced = await drawersSync.syncFiles(ids);
    const failed = ids.some((id) => drawersSync.getState(id) === "error");
    if (failed) {
      drawersStore.showNotice("error", "Some files couldn't be synced");
    } else {
      drawersStore.showNotice(
        "success",
        one?.type === "file"
          ? `"${one.name}" is synced to your vault`
          : `${synced} ${synced === 1 ? "file" : "files"} synced to your vault`,
      );
    }
  } catch (e) {
    drawersStore.showNotice(
      "error",
      `Couldn't sync to your vault: ${e instanceof Error ? e.message : e}`,
    );
  }
}

export async function keepCopy(
  file: DriveFile,
  side: "local" | "vault",
): Promise<void> {
  try {
    await drawersSync.keep(file.id, side);
    drawersStore.showNotice(
      "success",
      side === "local"
        ? `Kept this browser's "${file.name}"`
        : `Kept the vault's "${file.name}"`,
    );
  } catch (e) {
    drawersStore.showNotice(
      "error",
      `Couldn't sync "${file.name}": ${e instanceof Error ? e.message : e}`,
    );
  }
}

/** Re-render when sync states change. */
export function useDrawersSync(): number {
  return useSyncExternalStore(
    (l) => drawersSync.subscribe(l),
    () => drawersSync.getVersion(),
  );
}

/** Whether Drawers shows files kept here, where "Sync to vault" applies. */
export function canSyncHere(): boolean {
  return (
    drawersStore.getStorageKind() === "local" && !drawersStore.isTrashView()
  );
}

export const SYNC_LABELS: Record<SyncState, string> = {
  synced: "Synced to your vault",
  syncing: "Syncing…",
  "local-changes": "Changes here not synced yet",
  "vault-changes": "Newer copy in your vault",
  conflict: "Changed here and in your vault: pick one",
  missing: "Not in your vault anymore",
  paused: "Syncs when your vault is connected",
  error: "Couldn't sync",
};
