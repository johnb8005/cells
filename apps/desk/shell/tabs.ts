// The Desk shell's tabs: plain state and the rules for changing it, kept
// apart from React so they're tested on their own (__tests__/tabs.test.ts).
//
// A tab is a route of the Desk build ("/cells?id=1", "/mail#compose", …)
// shown in an iframe, or the launcher (the new tab page, route "/apps").
import {
  PWA_APPS,
  pwaAppForRoute,
  type PwaAppId,
} from "@desk/platform/pwa/apps";

/** The route of the new tab page. */
export const LAUNCHER_ROUTE = "/apps";

export interface Tab {
  id: string;
  /** Route relative to the deployment base, with query and hash. */
  url: string;
  /** Last title the tab's page showed ("" until it loads). */
  title: string;
}

export interface TabsState {
  tabs: Tab[];
  active: string;
  /** Most recently closed first, for "Reopen closed tab" and the launcher. */
  closed: Tab[];
}

/** How many closed tabs are remembered. */
export const MAX_CLOSED = 10;

let counter = 0;
export function newTabId(): string {
  counter += 1;
  return `t${Date.now().toString(36)}${counter.toString(36)}`;
}

/** The path part of a route, without query or hash. */
export function pathOf(url: string): string {
  return url.replace(/[?#].*$/, "") || "/";
}

/** The route without its #fragment. */
export function withoutHash(url: string): string {
  const i = url.indexOf("#");
  return i < 0 ? url : url.slice(0, i);
}

export function isLauncher(url: string): boolean {
  const path = pathOf(url);
  return path === "/" || path === LAUNCHER_ROUTE;
}

/** The app a route opens; null for the launcher. */
export function appOf(url: string): PwaAppId | null {
  if (isLauncher(url)) return null;
  const app = pwaAppForRoute(pathOf(url));
  return app.id === "desk" ? null : app.id;
}

/**
 * Whether a route is one the shell can show in a tab: a Desk page on this
 * origin ("//host/…" would load another site in the frame).
 */
export function isTabRoute(url: string): boolean {
  if (!url.startsWith("/") || url.startsWith("//") || url.includes("\\"))
    return false;
  return isLauncher(url) || appOf(url) !== null;
}

/** The app's display name for a route ("New tab" for the launcher). */
export function appName(url: string): string {
  const id = appOf(url);
  return id ? PWA_APPS.find((a) => a.id === id)!.name : "New tab";
}

/**
 * The tab's label: the page's own title without the " · Desk" suffix the
 * apps add, else the app's name.
 */
export function tabLabel(tab: Tab): string {
  if (isLauncher(tab.url)) return "New tab";
  // "Budget · Cells · Desk", "Letter - Letters": the name before the app's
  const suffix = new RegExp(`\\s+[·|–-]\\s+(Desk|${appName(tab.url)})$`);
  let title = tab.title.replace(/^\*\s*/, "").trim();
  while (suffix.test(title)) title = title.replace(suffix, "");
  title = title.trim();
  return title || appName(tab.url);
}

/** Whether the tab's page says it has unsaved changes ("* name" titles). */
export function tabIsDirty(tab: Tab): boolean {
  return /^\*\s/.test(tab.title);
}

/** An unread count the page shows in its title, like "(3) Messages". */
export function tabBadge(tab: Tab): number {
  const m = tab.title.match(/^\((\d+)\)/);
  return m ? Number(m[1]) : 0;
}

export function launcherTab(): Tab {
  return { id: newTabId(), url: LAUNCHER_ROUTE, title: "" };
}

export function emptyState(): TabsState {
  const tab = launcherTab();
  return { tabs: [tab], active: tab.id, closed: [] };
}

export function activeTab(state: TabsState): Tab {
  return state.tabs.find((t) => t.id === state.active) ?? state.tabs[0]!;
}

/** Add a tab for `url` right after the active one. */
export function openTab(
  state: TabsState,
  url: string,
  options: { background?: boolean; focusApp?: boolean } = {},
): TabsState {
  if (!isTabRoute(url)) url = LAUNCHER_ROUTE;
  if (options.focusApp) {
    const app = appOf(url);
    const existing = app && state.tabs.find((t) => appOf(t.url) === app);
    if (existing) return { ...state, active: existing.id };
  }
  const tab: Tab = { id: newTabId(), url, title: "" };
  const at = state.tabs.findIndex((t) => t.id === state.active) + 1;
  const tabs = [...state.tabs.slice(0, at), tab, ...state.tabs.slice(at)];
  return {
    ...state,
    tabs,
    active: options.background ? state.active : tab.id,
  };
}

/**
 * Show `url` when the shell loads with it in the address bar: the tab
 * already showing it (the hash, such as a share link, still goes to it),
 * else a new tab. The launcher route only brings back the saved tabs.
 */
export function openFromAddress(state: TabsState, url: string): TabsState {
  // The root and /apps (where the installed apps start) bring back the tabs
  if (isLauncher(url) || !isTabRoute(url)) return state;
  const key = withoutHash(url);
  const same = state.tabs.find((t) => withoutHash(t.url) === key);
  if (same) {
    const tabs = state.tabs.map((t) => (t === same ? { ...t, url } : t));
    return { ...state, tabs, active: same.id };
  }
  // A new tab page left open becomes the tab, as a browser's does
  const current = activeTab(state);
  if (isLauncher(current.url)) return navigateTab(state, current.id, url);
  return openTab(state, url);
}

/** Point a tab at another route (the launcher opening an app, say). */
export function navigateTab(
  state: TabsState,
  id: string,
  url: string,
): TabsState {
  if (!isTabRoute(url)) url = LAUNCHER_ROUTE;
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === id ? { ...t, url, title: "" } : t)),
    active: id,
  };
}

/**
 * Close a tab. The next tab to the right becomes active (else the one to
 * the left), like a browser; closing the last tab leaves a new tab page.
 */
export function closeTab(state: TabsState, id: string): TabsState {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) return state;
  const tab = state.tabs[i]!;
  const tabs = state.tabs.filter((t) => t.id !== id);
  const closed = isLauncher(tab.url)
    ? state.closed
    : [tab, ...state.closed.filter((t) => t.url !== tab.url)].slice(
        0,
        MAX_CLOSED,
      );
  if (tabs.length === 0) {
    const fresh = launcherTab();
    return { tabs: [fresh], active: fresh.id, closed };
  }
  const active =
    state.active === id ? tabs[Math.min(i, tabs.length - 1)]!.id : state.active;
  return { tabs, active, closed };
}

/** Reopen the most recently closed tab (or `id`, one of them). */
export function reopenClosed(state: TabsState, id?: string): TabsState {
  const tab = id ? state.closed.find((t) => t.id === id) : state.closed[0];
  if (!tab) return state;
  const closed = state.closed.filter((t) => t !== tab);
  const next = openTab({ ...state, closed }, tab.url);
  return next;
}

export function activate(state: TabsState, id: string): TabsState {
  return state.tabs.some((t) => t.id === id) ? { ...state, active: id } : state;
}

/** The tab `step` places right (positive) or left of the active one, wrapping. */
export function cycle(state: TabsState, step: number): TabsState {
  const n = state.tabs.length;
  const i = state.tabs.findIndex((t) => t.id === state.active);
  return { ...state, active: state.tabs[(((i + step) % n) + n) % n]!.id };
}

/** Ctrl+1…8 picks that tab, Ctrl+9 the last one, as in browsers. */
export function activateIndex(state: TabsState, digit: number): TabsState {
  const tab =
    digit === 9 ? state.tabs[state.tabs.length - 1] : state.tabs[digit - 1];
  return tab ? { ...state, active: tab.id } : state;
}

/** Move tab `id` to position `to` (dragging in the strip). */
export function moveTab(state: TabsState, id: string, to: number): TabsState {
  const from = state.tabs.findIndex((t) => t.id === id);
  if (from < 0) return state;
  const tabs = [...state.tabs];
  const [tab] = tabs.splice(from, 1);
  tabs.splice(Math.max(0, Math.min(to, tabs.length)), 0, tab!);
  return { ...state, tabs };
}

/** What a tab's page reported: where it is now, and its title. */
export function updateTab(
  state: TabsState,
  id: string,
  patch: Partial<Pick<Tab, "url" | "title">>,
): TabsState {
  const tab = state.tabs.find((t) => t.id === id);
  if (!tab) return state;
  if (
    (patch.url === undefined || patch.url === tab.url) &&
    (patch.title === undefined || patch.title === tab.title)
  )
    return state;
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  };
}

/**
 * The address a tab's frame loads: the one it started on, kept in `starts`
 * (by tab id) until the tab shows the launcher again. The app moves on its
 * own after that (pushState; the shell follows it with updateTab), so the
 * frame's src must not follow `tab.url`: a new src reloads the page, which
 * threw away what was being typed and, in the desktop app, could load the
 * page on a nested route (/notes/<id>) where it came up blank.
 */
export function frameStart(starts: Map<string, string>, tab: Tab): string {
  let url = starts.get(tab.id);
  if (url === undefined) {
    url = tab.url;
    starts.set(tab.id, url);
  }
  return url;
}

/** Forget the start of tabs that are gone or back on the launcher. */
export function pruneFrameStarts(
  starts: Map<string, string>,
  tabs: Tab[],
): void {
  const framed = new Set(
    tabs.filter((t) => !isLauncher(t.url)).map((t) => t.id),
  );
  for (const id of starts.keys()) if (!framed.has(id)) starts.delete(id);
}

// ---------- saved between visits ----------

export const STORAGE_KEY = "desk-shell-tabs";

function validTab(value: unknown): value is Tab {
  const t = value as Tab;
  return (
    !!t &&
    typeof t.id === "string" &&
    typeof t.url === "string" &&
    typeof t.title === "string" &&
    isTabRoute(t.url)
  );
}

/** The saved tabs, or a single new tab page when there are none. */
export function parseSaved(json: string | null): TabsState {
  try {
    const raw = JSON.parse(json ?? "null");
    const tabs: Tab[] = Array.isArray(raw?.tabs)
      ? raw.tabs.filter(validTab)
      : [];
    const closed: Tab[] = Array.isArray(raw?.closed)
      ? raw.closed.filter(validTab).slice(0, MAX_CLOSED)
      : [];
    if (!tabs.length) return { ...emptyState(), closed };
    const active = tabs.some((t) => t.id === raw.active)
      ? raw.active
      : tabs[0]!.id;
    return { tabs, active, closed };
  } catch {
    return emptyState();
  }
}

/** What's saved: share links and sign-in answers in a hash are not kept. */
export function serialize(state: TabsState): string {
  const clean = (t: Tab): Tab => ({ ...t, url: withoutHash(t.url) });
  return JSON.stringify({
    tabs: state.tabs.map(clean),
    active: state.active,
    closed: state.closed.map(clean),
  });
}
