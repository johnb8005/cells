// Updates for the desktop app (Tauri): on launch Desk asks the updater plugin
// whether a newer build is published, and if so offers to install it and
// restart. The plugin reads the endpoint and public key from
// src-tauri/tauri.conf.json; ci.yml publishes latest.json and the signed .deb
// with every release. The Tauri modules are loaded on first use, so the web
// build never downloads them.
//
// The state lives in a small store that DesktopUpdateToast renders. The
// updater is passed in, so the flow is tested without Tauri (see
// __tests__/desktopUpdate.test.ts).
import { useSyncExternalStore } from "react";

export type DesktopUpdatePhase =
  | "idle"
  | "available"
  | "downloading"
  | "restarting"
  /** Installed, but Desk couldn't restart itself */
  | "installed"
  | "failed";

export interface DesktopUpdateState {
  phase: DesktopUpdatePhase;
  /** The new version, e.g. "0.15.0" */
  version: string | null;
  /** The version running now */
  currentVersion: string | null;
  /** Download progress from 0 to 1; null while the size is unknown */
  progress: number | null;
  /** Why the last install failed */
  error: string | null;
}

/** What the store needs from an update (the plugin's Update class fits). */
export interface PendingUpdate {
  version: string;
  currentVersion: string;
  downloadAndInstall(onEvent?: (event: DownloadEvent) => void): Promise<void>;
}

export type DownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

export interface Updater {
  check(): Promise<PendingUpdate | null>;
  relaunch(): Promise<void>;
}

const IDLE: DesktopUpdateState = {
  phase: "idle",
  version: null,
  currentVersion: null,
  progress: null,
  error: null,
};

let state = IDLE;
let pending: PendingUpdate | null = null;
let checking: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<DesktopUpdateState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function getDesktopUpdateState(): DesktopUpdateState {
  return state;
}

export function subscribeDesktopUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDesktopUpdate(): DesktopUpdateState {
  return useSyncExternalStore(
    subscribeDesktopUpdate,
    getDesktopUpdateState,
    getDesktopUpdateState,
  );
}

/** The real updater: Tauri's updater and process plugins. */
export const tauriUpdater: Updater = {
  async check() {
    const { check } = await import("@tauri-apps/plugin-updater");
    return check();
  },
  async relaunch() {
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  },
};

let updater: Updater = tauriUpdater;

/**
 * Asks once per launch whether a newer version is published. Being offline,
 * or a release that hasn't published its update yet, just means no prompt.
 */
export function checkForDesktopUpdate(using: Updater = updater): Promise<void> {
  updater = using;
  checking ??= (async () => {
    try {
      const update = await using.check();
      if (!update) return;
      pending = update;
      set({
        phase: "available",
        version: update.version,
        currentVersion: update.currentVersion,
      });
    } catch (e) {
      console.warn("Desk: could not check for updates", e);
    }
  })();
  return checking;
}

/** Downloads and installs the update, then restarts Desk on it. */
export async function installDesktopUpdate(): Promise<void> {
  const update = pending;
  if (!update || state.phase === "downloading") return;
  set({ phase: "downloading", progress: null, error: null });
  let total = 0;
  let received = 0;
  try {
    await update.downloadAndInstall((e) => {
      if (e.event === "Started") {
        total = e.data.contentLength ?? 0;
      } else if (e.event === "Progress") {
        received += e.data.chunkLength;
        if (total > 0) set({ progress: Math.min(1, received / total) });
      } else {
        set({ progress: 1 });
      }
    });
  } catch (e) {
    set({ phase: "failed", error: errorText(e) });
    return;
  }
  set({ phase: "restarting" });
  try {
    await updater.relaunch();
  } catch (e) {
    // Installed, but the restart didn't happen: the new version starts next time
    console.warn("Desk: could not restart after the update", e);
    set({ phase: "installed" });
  }
}

/** "Later": hides the prompt until the next launch. */
export function dismissDesktopUpdate(): void {
  if (state.phase === "downloading" || state.phase === "restarting") return;
  if (state.phase === "installed") return set({ phase: "idle" });
  set({ phase: "idle" });
}

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return typeof e === "string" ? e : "Unknown error";
}

/** Tests only: back to a fresh launch. */
export function resetDesktopUpdateForTests(): void {
  state = IDLE;
  pending = null;
  checking = null;
  updater = tauriUpdater;
  listeners.clear();
}
