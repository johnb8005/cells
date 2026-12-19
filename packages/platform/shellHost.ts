// Desk runs every app inside one page, the Desk shell (apps/desk/shell): a
// browser-like strip of tabs where each tab is an <iframe> of the app's own
// route (/cells?id=…, /mail, …). The frames are on the same origin, so an
// app inside a tab reaches the shell directly through `window.parent`.
//
// This module is the app side of that: whether this page is a tab, and the
// few things a tab asks of the shell (open another tab, close this one, sign
// in at the top of the window, show the vault dialog). Nothing here imports
// the shell itself.

export interface OpenOptions {
  /** Open the tab without switching to it. */
  background?: boolean;
  /** Switch to a tab already showing this app instead, if there is one. */
  focusApp?: boolean;
}

/** What the shell page puts on its window for the tabs it hosts. */
export interface DeskShellApi {
  /** Open a Desk route (relative to the base, e.g. "/cells?id=1") in a tab. */
  open(path: string, options?: OpenOptions): void;
  /** Close the tab whose frame is `frame` (after asking about unsaved work). */
  closeFrame(frame: Window): void;
  /** Sign in with ZK Store from the top of the window (it leaves the page). */
  signInWithZkStore(remember: boolean, appName: string): Promise<void>;
  /**
   * Show the vault dialog over the whole window, for `appName`. Every app
   * connects through this one dialog (see @desk/zk/ui/VaultConnect).
   * Optional: a shell from before it existed leaves the tab to show its own.
   */
  openVault?(appName: string): void;
}

declare global {
  interface Window {
    __deskShell?: DeskShellApi;
    /** Set by a tab: asked before the tab (or the shell's window) closes. */
    __deskBeforeClose?: Set<() => Promise<boolean>>;
  }
}

/** The shell hosting this page, or null when this page is not in a tab. */
export function shellApi(): DeskShellApi | null {
  if (typeof window === "undefined" || window.parent === window) return null;
  try {
    return window.parent.__deskShell ?? null;
  } catch {
    // A cross-origin parent (Desk embedded in someone else's page)
    return null;
  }
}

/** Whether this page is an app inside a Desk shell tab. */
export const IN_SHELL = shellApi() !== null;

/**
 * Globals the desktop and Android apps inject into the top page only:
 * Tauri's IPC and the Android web view's bridge. A tab borrows the shell's,
 * so `IS_DESKTOP`, file dialogs and the sign-in handoff work in every tab.
 */
const INHERITED = [
  "__TAURI_INTERNALS__",
  "__DESK_ANDROID__",
  "__DESK_IOS__",
  "ReactNativeWebView",
] as const;

export function inheritShellGlobals(): void {
  if (!IN_SHELL) return;
  const own = window as unknown as Record<string, unknown>;
  const parent = window.parent as unknown as Record<string, unknown>;
  for (const key of INHERITED) {
    if (!(key in own) && key in parent) own[key] = parent[key];
  }
}

/** The route of `url` (absolute, or a path with the base) without the base. */
export function routeOf(url: string, base: string): string {
  const u = new URL(url, "http://desk.invalid");
  const path =
    base && (u.pathname === base || u.pathname.startsWith(`${base}/`))
      ? u.pathname.slice(base.length) || "/"
      : u.pathname;
  return path + u.search + u.hash;
}

/**
 * Open `url` in a new shell tab. Returns false outside a shell, where the
 * caller navigates or opens a window as before.
 */
export function openInShell(
  url: string,
  base: string,
  options?: OpenOptions,
): boolean {
  const shell = shellApi();
  if (!shell) return false;
  shell.open(routeOf(url, base), options);
  return true;
}

/** Ask the shell to close this tab. False outside a shell. */
export function closeThisTab(): boolean {
  const shell = shellApi();
  if (!shell) return false;
  shell.closeFrame(window);
  return true;
}

/**
 * In a tab, run `beforeClose` before the tab closes; it returns false to keep
 * the tab open. Returns a function that stops listening.
 */
export function onTabClose(beforeClose: () => Promise<boolean>): () => void {
  const handlers = (window.__deskBeforeClose ??= new Set());
  handlers.add(beforeClose);
  return () => handlers.delete(beforeClose);
}

/** Ask a tab's page whether it may close (unsaved changes and the like). */
export async function frameMayClose(frame: Window | null): Promise<boolean> {
  let handlers: Set<() => Promise<boolean>> | undefined;
  try {
    handlers = frame?.__deskBeforeClose;
  } catch {
    return true;
  }
  for (const handler of handlers ?? []) {
    try {
      if (!(await handler())) return false;
    } catch (e) {
      console.error("A tab failed to get ready to close:", e);
    }
  }
  return true;
}
