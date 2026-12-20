// Updates for the desktop app (Tauri). Every deploy publishes
// https://desk.nexys.io/health.json (see ci.yml): the semver tag of the
// release the site runs, its git sha and the deploy time. On launch the app
// reads it and, when that release is newer than itself, offers to download
// the new installer for its own system: the .deb on Linux, the .dmg on macOS,
// the setup .exe on Windows. Installing it stays with the user, then Desk
// restarts on the new version.
//
// The fetch goes through Tauri's http plugin, since the site doesn't send
// CORS headers to the app's own origin. The Tauri modules are loaded on first
// use, so the web build never downloads them. The flow takes its I/O as a
// parameter, so it's tested without Tauri (see __tests__/desktopUpdate.test.ts).
import { useSyncExternalStore } from "react";

export const HEALTH_URL = "https://desk.nexys.io/health.json";
const RELEASES_URL = "https://github.com/johnb8005/cells/releases";

/** What health.json holds. */
export interface Health {
  /** Release tag, "v0.14.20" */
  tag: string;
  /** The same without the v, "0.14.20" */
  version: string;
  /** Full git sha of the deployed commit */
  sha: string;
  /** ISO time of the deploy */
  deployedAt: string;
}

export interface DesktopUpdateState {
  /** The newer release on offer, or null when there is nothing to show */
  available: { version: string; tag: string; downloadUrl: string } | null;
  /** The version running now */
  currentVersion: string | null;
}

/** The systems the desktop app is built for (ci.yml) */
export type DesktopOs = "linux" | "macos" | "windows";

export interface UpdateSource {
  /** The running app's version, "0.14.13" */
  currentVersion(): Promise<string>;
  /** The system Desk runs on; Linux when left out */
  os?(): DesktopOs;
  fetchHealth(): Promise<Health>;
  openInBrowser(url: string): Promise<void>;
}

// ---------- semver ----------

/** [major, minor, patch] for "1.2.3" or "v1.2.3"; null for anything else. */
export function parseSemver(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** True when `candidate` is a newer semver than `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]!;
  }
  return false;
}

/** The Linux .deb of a release, as ci.yml attaches it to the GitHub release. */
export function debUrl(tag: string): string {
  return installerUrl(tag, "linux");
}

/**
 * The installer of a release for one system, as ci.yml attaches it to the
 * GitHub release: Tauri's own file names for the .deb, the universal .dmg
 * (Apple silicon and Intel) and the NSIS setup .exe.
 */
export function installerUrl(tag: string, os: DesktopOs): string {
  const v = tag.replace(/^v/, "");
  const file = {
    linux: `Desk_${v}_amd64.deb`,
    macos: `Desk_${v}_universal.dmg`,
    windows: `Desk_${v}_x64-setup.exe`,
  }[os];
  return `${RELEASES_URL}/download/${tag}/${file}`;
}

/** The system a desktop webview runs on, from its user agent. */
export function desktopOsFromUserAgent(ua: string): DesktopOs {
  if (/windows/i.test(ua)) return "windows";
  if (/mac os x|macintosh/i.test(ua)) return "macos";
  return "linux";
}

// ---------- store ----------

const NOTHING: DesktopUpdateState = { available: null, currentVersion: null };

let state = NOTHING;
let checking: Promise<void> | null = null;
let source: UpdateSource | null = null;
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

/** The real source: the app's version, health.json, the default browser. */
export const tauriSource: UpdateSource = {
  async currentVersion() {
    const { getVersion } = await import("@tauri-apps/api/app");
    return getVersion();
  },
  // WebView2 says Windows, WKWebView says Macintosh, WebKitGTK says X11/Linux
  os() {
    return desktopOsFromUserAgent(navigator.userAgent);
  },
  async fetchHealth() {
    const { fetch } = await import("@tauri-apps/plugin-http");
    const res = await fetch(HEALTH_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`health.json answered HTTP ${res.status}`);
    return (await res.json()) as Health;
  },
  async openInBrowser(url) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("open_in_browser", { url });
  },
};

/**
 * Asks once per launch whether a newer release is deployed. Being offline,
 * or an answer that isn't semver, just means no prompt.
 */
export function checkForDesktopUpdate(
  using: UpdateSource = tauriSource,
): Promise<void> {
  source = using;
  checking ??= (async () => {
    try {
      const [current, health] = await Promise.all([
        using.currentVersion(),
        using.fetchHealth(),
      ]);
      set({ currentVersion: current });
      if (!parseSemver(health.tag) || !isNewerVersion(health.tag, current))
        return;
      const tag = health.tag.startsWith("v") ? health.tag : `v${health.tag}`;
      set({
        available: {
          version: tag.slice(1),
          tag,
          downloadUrl: installerUrl(tag, using.os?.() ?? "linux"),
        },
      });
    } catch (e) {
      console.warn("Desk: could not check for updates", e);
    }
  })();
  return checking;
}

/** Opens the new installer in the browser, which downloads it. */
export async function downloadDesktopUpdate(): Promise<void> {
  const offer = state.available;
  if (!offer || !source) return;
  await source.openInBrowser(offer.downloadUrl);
}

/** "Later": hides the offer until the next launch. */
export function dismissDesktopUpdate(): void {
  set({ available: null });
}

/** Tests only: back to a fresh launch. */
export function resetDesktopUpdateForTests(): void {
  state = NOTHING;
  checking = null;
  source = null;
  listeners.clear();
}
