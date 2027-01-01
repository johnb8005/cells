import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Home as HomeIcon,
  Lock,
  LockOpen,
  Monitor,
  Moon,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sun,
  User,
  X,
} from "lucide-react";
import { ROUTE_BASE } from "@desk/platform/config";
import { IS_DESKTOP } from "@desk/platform/desktop";
import {
  onLaunchFiles,
  onWindowClose,
  setWindowTitle,
} from "@desk/platform/desktopFiles";
import { faviconFile, getPwaApp } from "@desk/platform/pwa/apps";
import { applyAppHead, usePwa } from "@desk/platform/pwa/client";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import {
  frameMayClose,
  routeOf,
  type DeskShellApi,
  type OpenOptions,
} from "@desk/platform/shellHost";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { APP_RELEASE, APP_VERSION } from "@desk/platform/version";
import { zkSession } from "@desk/zk/zkSession";
import {
  VaultButton,
  VaultDialogHost,
  openVault,
  useZkState,
  vaultLabel,
} from "@desk/zk/ui/VaultConnect";
import { Launcher, openFiles } from "../router/Launcher";
import { SearchPalette } from "./SearchPalette";
import {
  LAUNCHER_ROUTE,
  STORAGE_KEY,
  activate,
  activateIndex,
  activeTab,
  appOf,
  closeTab,
  cycle,
  isLauncher,
  moveTab,
  frameStart,
  navigateTab,
  pruneFrameStarts,
  openFromAddress,
  openTab,
  parseSaved,
  reopenClosed,
  serialize,
  tabBadge,
  tabIsDirty,
  tabLabel,
  updateTab,
  withoutHash,
  type Tab,
  type TabsState,
} from "./tabs";
import "./Shell.css";

// The Desk shell: one window, a strip of tabs, each tab an app in an iframe
// (see @desk/platform/shellHost for the app side). On phones the strip
// becomes a bottom bar and a tab overview.

/** How often the shell reads each open tab's address and title. */
const WATCH_MS = 400;
const PHONE_QUERY = "(max-width: 720px)";

function iconUrl(url: string): string {
  const app = appOf(url);
  return `${ROUTE_BASE}/${faviconFile(getPwaApp(app ?? "desk"))}`;
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

function loadState(): TabsState {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage blocked: start fresh
  }
  let address = routeOf(window.location.href, ROUTE_BASE);
  // Back from signing in with ZK Store: the shell finishes it, not the tab
  if (zkSession.hasSignInAnswer()) address = withoutHash(address);
  return openFromAddress(parseSaved(saved), address);
}

/** The page's own route (base removed), or null when it can't be read. */
function frameRoute(frame: HTMLIFrameElement): string | null {
  try {
    const loc = frame.contentWindow?.location;
    if (!loc || loc.href === "about:blank") return null;
    return routeOf(loc.href, ROUTE_BASE);
  } catch {
    return null;
  }
}

function frameTitle(frame: HTMLIFrameElement): string | null {
  try {
    return frame.contentDocument?.title ?? null;
  } catch {
    return null;
  }
}

export function Shell() {
  const [state, setState] = useState<TabsState>(loadState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const phone = useMediaQuery(PHONE_QUERY);
  const { standalone } = usePwa();
  /** Keys the browser keeps for itself (Ctrl+T, Ctrl+W) work in the apps. */
  const ownsWindowKeys = standalone || IS_DESKTOP;
  const [searchOpen, setSearchOpen] = useState(false);
  const [overview, setOverview] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const frames = useRef(new Map<string, HTMLIFrameElement>());
  /** Tabs whose page has been loaded this visit; the others wait for a click. */
  const [loaded, setLoaded] = useState<Set<string>>(
    () => new Set([state.active]),
  );
  const active = activeTab(state);

  // Load a tab's page the first time it's shown
  useEffect(() => {
    if (loaded.has(state.active)) return;
    setLoaded((prev) => new Set(prev).add(state.active));
  }, [state.active, loaded]);

  // Saved for the next visit
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, serialize(state));
    } catch {
      // Storage full or blocked: tabs just won't come back
    }
  }, [state]);

  // The window's address and title follow the active tab
  useEffect(() => {
    const url = isLauncher(active.url) ? LAUNCHER_ROUTE : active.url;
    const full = ROUTE_BASE + url;
    const current =
      window.location.pathname + window.location.search + window.location.hash;
    // (A ZK Store answer in the hash is read, and cleared, by restore())
    if (current !== full && !zkSession.hasSignInAnswer())
      history.replaceState(history.state, "", full);
    const label = tabLabel(active);
    const title = isLauncher(active.url) ? "Desk" : `${label} · Desk`;
    if (IS_DESKTOP)
      void setWindowTitle(title).catch(() => (document.title = title));
    else document.title = title;
  }, [active.url, active.title]);

  useLayoutEffect(() => {
    applyAppHead(getPwaApp("desk"));
  }, []);

  // ---- actions ----

  const open = useCallback((path: string, options: OpenOptions = {}) => {
    // A conversation (a tapped notification): Messages' own tab moves to it
    const existing =
      options.focusApp && /^\/messages\/[^/?#]+/.test(path)
        ? stateRef.current.tabs.find((t) => appOf(t.url) === "messages")
        : undefined;
    const win = existing && frames.current.get(existing.id)?.contentWindow;
    if (existing && win) {
      try {
        win.history.pushState({}, "", ROUTE_BASE + path);
        win.dispatchEvent(new PopStateEvent("popstate"));
        setState((s) => activate(s, existing.id));
        setOverview(false);
        return;
      } catch {
        // Not reachable: open it the usual way
      }
    } else if (existing) {
      // Not loaded yet this visit: it starts on the conversation
      setState((s) => navigateTab(s, existing.id, path));
      setLoaded((prev) => new Set(prev).add(existing.id));
      setOverview(false);
      return;
    }
    setState((s) => openTab(s, path, options));
    setOverview(false);
  }, []);

  const newTab = useCallback(() => {
    setState((s) => openTab(s, LAUNCHER_ROUTE));
    setOverview(false);
  }, []);

  const close = useCallback(async (id: string) => {
    const frame = frames.current.get(id);
    if (frame && !(await frameMayClose(frame.contentWindow))) return;
    setState((s) => closeTab(s, id));
    setLoaded((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const select = useCallback((id: string) => {
    setState((s) => activate(s, id));
    setOverview(false);
  }, []);

  const goHome = useCallback(() => {
    setOverview(false);
    setState((s) => {
      const launcher = s.tabs.find((t) => isLauncher(t.url));
      return launcher ? activate(s, launcher.id) : openTab(s, LAUNCHER_ROUTE);
    });
  }, []);

  /** The launcher in tab `id` opening an app or a file. */
  const launch = useCallback((id: string, path: string) => {
    setState((s) => navigateTab(s, id, path));
    setLoaded((prev) => new Set(prev).add(id));
  }, []);

  const openUrls = useCallback((id: string, urls: string[]) => {
    const [first, ...rest] = urls.map((u) => routeOf(u, ROUTE_BASE));
    setState((s) => {
      let next = navigateTab(s, id, first!);
      for (const url of rest) next = openTab(next, url, { background: true });
      return next;
    });
    setLoaded((prev) => new Set(prev).add(id));
  }, []);

  // ---- what the apps in the tabs ask for ----

  useLayoutEffect(() => {
    const api: DeskShellApi = {
      open: (path, options) => open(path, options),
      closeFrame: (win) => {
        for (const [id, frame] of frames.current)
          if (frame.contentWindow === win) void close(id);
      },
      signInWithZkStore: (remember, appName) =>
        zkSession.signInWithZkStore(remember, appName),
      // One vault dialog for the window, whichever tab asks
      openVault: (appName) => openVault(appName),
    };
    window.__deskShell = api;
    return () => {
      if (window.__deskShell === api) delete window.__deskShell;
    };
  }, [open, close]);

  // New messages ring whichever tab is open (apps/messages/shellWatch.ts);
  // loaded only once notifications are on
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import("@desk/messages/shellWatch")
      .then(({ startShellWatch }) => {
        if (cancelled) return;
        stop = startShellWatch({
          activeRoute: () => activeTab(stateRef.current).url,
          open: (path) => {
            window.focus();
            open(path, { focusApp: true });
          },
        });
      })
      .catch((e) => console.warn("Couldn't watch for messages:", e));
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [open]);

  // Back from signing in with ZK Store: finish it here; the tabs follow
  useEffect(() => {
    if (zkSession.hasSignInAnswer()) void zkSession.restore();
  }, []);

  // Files from the system ("Open with Desk", a double-click in the file
  // manager), at start and while Desk runs: a tab each
  useEffect(() => {
    if (!IS_DESKTOP) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    onLaunchFiles(
      (paths) =>
        void openFiles(paths, (urls) =>
          urls.forEach((u) => open(routeOf(u, ROUTE_BASE))),
        ),
    ).then(
      (unlisten) => (cancelled ? unlisten() : (stop = unlisten)),
      (e) => console.error("Couldn't watch for files to open:", e),
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [open]);

  // Desktop app: closing the window asks every tab about unsaved work
  useEffect(() => {
    if (!IS_DESKTOP) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    onWindowClose(async () => {
      for (const frame of frames.current.values())
        if (!(await frameMayClose(frame.contentWindow))) return false;
      return true;
    }).then(
      (unlisten) => (cancelled ? unlisten() : (stop = unlisten)),
      (e) => console.error("Couldn't watch the window closing:", e),
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  // Follow each tab's page: its address (the apps change it as you work)
  // and its title. Same origin, so it's read straight off the frame.
  useEffect(() => {
    const watch = () => {
      for (const [id, frame] of frames.current) {
        const route = frameRoute(frame);
        const title = frameTitle(frame);
        if (route === null) continue;
        if (isLauncher(route)) {
          // The app went back to the Desk home: that's the new tab page
          setState((s) => navigateTab(s, id, LAUNCHER_ROUTE));
          continue;
        }
        setState((s) =>
          updateTab(s, id, {
            url: route,
            ...(title !== null ? { title } : {}),
          }),
        );
      }
    };
    const timer = setInterval(watch, WATCH_MS);
    return () => clearInterval(timer);
  }, []);

  // ---- keyboard ----

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      let handled = true;
      if (key === "k" && !e.shiftKey) setSearchOpen(true);
      else if (key === "tab" || key === "pagedown" || key === "pageup")
        setState((s) =>
          cycle(s, key === "pageup" || (key === "tab" && e.shiftKey) ? -1 : 1),
        );
      else if (!ownsWindowKeys) handled = false;
      else if (key === "t" && e.shiftKey) setState((s) => reopenClosed(s));
      else if (key === "t") newTab();
      else if (key === "w" && !e.shiftKey) void close(stateRef.current.active);
      else if (/^[1-9]$/.test(key) && !e.shiftKey)
        setState((s) => activateIndex(s, Number(key)));
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [ownsWindowKeys, newTab, close],
  );

  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  /** A tab's page loaded: catch the shell's keys there too. */
  const frameLoaded = useCallback(
    (frame: HTMLIFrameElement) => {
      try {
        const win = frame.contentWindow as
          (Window & { __deskKeys?: (e: KeyboardEvent) => void }) | null;
        if (!win) return;
        if (win.__deskKeys) win.removeEventListener("keydown", win.__deskKeys);
        win.__deskKeys = onKey;
        win.addEventListener("keydown", onKey);
      } catch {
        // Not our origin (shouldn't happen): its keys stay its own
      }
    },
    [onKey],
  );

  useEffect(() => {
    for (const frame of frames.current.values()) frameLoaded(frame);
  }, [frameLoaded]);

  // ---- drag to reorder ----
  const dragged = useRef<string | null>(null);

  // ---- render ----

  const zk = useZkState();

  // Where each tab's frame started; its src stays there as the app moves
  const starts = useRef(new Map<string, string>()).current;
  pruneFrameStarts(starts, state.tabs);

  const tabFrames = state.tabs.map((tab) => {
    const shown = tab.id === state.active && !overview;
    if (isLauncher(tab.url)) {
      return shown ? (
        <div key={tab.id} className="shell-page">
          <Launcher
            onNavigate={(path) => launch(tab.id, path)}
            onOpenUrls={(urls) => openUrls(tab.id, urls)}
            top={
              <>
                {phone && (
                  <div className="shell-home-head">
                    <img
                      src={`${ROUTE_BASE}/${faviconFile(getPwaApp("desk"))}`}
                      alt=""
                    />
                    <span>Desk</span>
                    <button
                      className={`shell-vault ${zk.status}`}
                      onClick={() => openVault("Desk")}
                    >
                      {zk.status === "unlocked" ? (
                        <LockOpen size={14} />
                      ) : (
                        <Lock size={14} />
                      )}
                      <span>{vaultLabel(zk)}</span>
                    </button>
                  </div>
                )}
                <button
                  className="shell-launcher-search"
                  onClick={() => setSearchOpen(true)}
                >
                  <Search size={18} />
                  <span>Search apps, tabs and files</span>
                </button>
              </>
            }
          >
            <ClosedTabs
              closed={state.closed}
              onReopen={(id) => setState((s) => reopenClosed(s, id))}
            />
          </Launcher>
        </div>
      ) : null;
    }
    if (!loaded.has(tab.id)) return null;
    return (
      <iframe
        key={tab.id}
        ref={(el) => {
          if (el) frames.current.set(tab.id, el);
          else frames.current.delete(tab.id);
        }}
        className={`shell-frame${shown ? " shell-frame-active" : ""}`}
        // The address it starts on; after that the app moves on its own
        src={ROUTE_BASE + frameStart(starts, tab)}
        title={tabLabel(tab)}
        allow="clipboard-read; clipboard-write; fullscreen; publickey-credentials-get *; publickey-credentials-create *"
        onLoad={(e) => frameLoaded(e.currentTarget)}
      />
    );
  });

  return (
    <div className={`shell${phone ? " shell-phone" : ""}`}>
      {!phone && (
        <header className="shell-strip">
          <button
            className="shell-desk-btn"
            onClick={goHome}
            title="Desk home"
            aria-label="Desk home"
          >
            <img
              src={`${ROUTE_BASE}/${faviconFile(getPwaApp("desk"))}`}
              alt=""
            />
          </button>
          <div className="shell-tabs" role="tablist">
            {state.tabs.map((tab, i) => (
              <div
                key={tab.id}
                role="tab"
                aria-selected={tab.id === state.active}
                tabIndex={0}
                className={`shell-tab${tab.id === state.active ? " active" : ""}`}
                title={tabLabel(tab)}
                draggable
                onDragStart={() => (dragged.current = tab.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragged.current)
                    setState((s) => moveTab(s, dragged.current!, i));
                  dragged.current = null;
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) void close(tab.id);
                }}
                onClick={() => select(tab.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") select(tab.id);
                }}
              >
                <img src={iconUrl(tab.url)} alt="" />
                <span className="shell-tab-title">{tabLabel(tab)}</span>
                {tabBadge(tab) > 0 && (
                  <span className="shell-tab-badge">{tabBadge(tab)}</span>
                )}
                {tabIsDirty(tab) && (
                  <span className="shell-tab-dirty" title="Unsaved changes" />
                )}
                <button
                  className="shell-tab-close"
                  aria-label={`Close ${tabLabel(tab)}`}
                  title="Close tab"
                  onClick={(e) => {
                    e.stopPropagation();
                    void close(tab.id);
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <button
              className="shell-new-tab"
              onClick={newTab}
              title={ownsWindowKeys ? "New tab (Ctrl+T)" : "New tab"}
              aria-label="New tab"
            >
              <Plus size={18} />
            </button>
          </div>
          <div className="shell-actions">
            <button
              className="shell-search"
              onClick={() => setSearchOpen(true)}
              title="Search (Ctrl+K)"
            >
              <Search size={15} />
              <span>Search Desk</span>
              <kbd>Ctrl K</kbd>
            </button>
            <InstallButton appId="desk" variant="header" />
            <VaultButton appName="Desk" />
            <button
              className="shell-icon-btn"
              onClick={() => setMenuOpen(true)}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={18} />
            </button>
          </div>
        </header>
      )}

      <main className="shell-content">
        {tabFrames}
        {overview && (
          <TabOverview
            state={state}
            frames={frames}
            onSelect={select}
            onClose={(id) => void close(id)}
            onNew={newTab}
            onDone={() => setOverview(false)}
          />
        )}
      </main>

      {phone && (
        <nav className="shell-bar" aria-label="Desk">
          <button
            className={isLauncher(active.url) && !overview ? "on" : ""}
            onClick={goHome}
          >
            <span className="shell-bar-icon">
              <HomeIcon size={22} />
            </span>
            <span>Home</span>
          </button>
          <button
            className={searchOpen ? "on" : ""}
            onClick={() => setSearchOpen(true)}
          >
            <span className="shell-bar-icon">
              <Search size={22} />
            </span>
            <span>Search</span>
          </button>
          <button
            className={overview ? "on" : ""}
            onClick={() => setOverview((v) => !v)}
            aria-label={`${state.tabs.length} tabs`}
          >
            <span className="shell-bar-icon">
              <span className="shell-bar-count">
                {state.tabs.length > 99 ? ":)" : state.tabs.length}
              </span>
            </span>
            <span>Tabs</span>
          </button>
          <button
            className={menuOpen ? "on" : ""}
            onClick={() => setMenuOpen(true)}
          >
            <span className="shell-bar-icon">
              <User size={22} />
            </span>
            <span>Me</span>
          </button>
        </nav>
      )}

      {searchOpen && (
        <SearchPalette
          tabs={state.tabs}
          closed={state.closed}
          onClose={() => setSearchOpen(false)}
          onSelectTab={(id) => select(id)}
          onOpen={(path) => {
            // From the new tab page, open it right there
            if (isLauncher(activeTab(stateRef.current).url))
              launch(stateRef.current.active, path);
            else open(path);
          }}
          onReopen={(id) => setState((s) => reopenClosed(s, id))}
        />
      )}

      {menuOpen && (
        <SettingsMenu
          phone={phone}
          vaultLabel={vaultLabel(zk)}
          onVault={() => {
            setMenuOpen(false);
            openVault("Desk");
          }}
          onClose={() => setMenuOpen(false)}
        />
      )}

      <VaultDialogHost />
    </div>
  );
}

function ClosedTabs({
  closed,
  onReopen,
}: {
  closed: Tab[];
  onReopen: (id: string) => void;
}) {
  if (!closed.length) return null;
  return (
    <section
      className="launcher-recent shell-closed"
      aria-label="Recently closed"
    >
      <div className="launcher-recent-head">
        <h2>Recently closed</h2>
      </div>
      <ul>
        {closed.slice(0, 6).map((tab) => (
          <li key={tab.id}>
            <button
              className="launcher-recent-file"
              onClick={() => onReopen(tab.id)}
              title={tab.url}
            >
              <img src={iconUrl(tab.url)} alt="" width={18} height={18} />
              <span className="launcher-recent-name">{tabLabel(tab)}</span>
              <span className="launcher-recent-folder">
                {withoutHash(tab.url)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The phone's tab switcher: a card per tab. A tab whose page is loaded shows
 * the page itself, shrunk into its card: the frame is moved and scaled over
 * the card (and clipped to it), so the preview is live and costs nothing.
 */
function TabOverview({
  state,
  frames,
  onSelect,
  onClose,
  onNew,
  onDone,
}: {
  state: TabsState;
  frames: React.RefObject<Map<string, HTMLIFrameElement>>;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  onDone: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const previews = useRef(new Map<string, HTMLElement>());

  useLayoutEffect(() => {
    const el = scroller.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const place = () => {
      const box = host.getBoundingClientRect();
      const view = el.getBoundingClientRect();
      const headBottom =
        el.querySelector(".shell-overview-head")?.getBoundingClientRect()
          .bottom ?? view.top;
      for (const [id, frame] of frames.current) {
        const card = previews.current.get(id);
        if (!card) {
          frame.style.cssText = "";
          continue;
        }
        const r = card.getBoundingClientRect();
        const scale = r.width / box.width;
        const top = Math.max(r.top, headBottom);
        const bottom = Math.min(r.bottom, view.bottom);
        if (bottom <= top) {
          frame.style.visibility = "hidden";
          continue;
        }
        const clipTop = (top - r.top) / scale;
        const clipBottom = box.height - (bottom - r.top) / scale;
        Object.assign(frame.style, {
          visibility: "visible",
          zIndex: "6",
          pointerEvents: "none",
          transformOrigin: "0 0",
          transform: `translate(${r.left - box.left}px, ${r.top - box.top}px) scale(${scale})`,
          clipPath: `inset(${clipTop}px 0 ${Math.max(0, clipBottom)}px 0)`,
        });
      }
    };
    place();
    el.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      el.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      for (const frame of frames.current.values()) frame.style.cssText = "";
    };
  }, [state.tabs, frames]);

  return (
    <div className="shell-overview" ref={scroller}>
      <div className="shell-overview-head">
        <h2>
          {state.tabs.length} {state.tabs.length === 1 ? "tab" : "tabs"}
        </h2>
        <button className="shell-overview-new" onClick={onNew}>
          <Plus size={18} />
          <span>New tab</span>
        </button>
        <button className="shell-overview-done" onClick={onDone}>
          Done
        </button>
      </div>
      <ul className="shell-overview-grid">
        {state.tabs.map((tab) => {
          const app = getPwaApp(appOf(tab.url) ?? "desk");
          const live = frames.current.has(tab.id);
          return (
            <li
              key={tab.id}
              className={tab.id === state.active ? "active" : ""}
            >
              <div className="shell-card-head">
                <img src={iconUrl(tab.url)} alt="" />
                <span>{tabLabel(tab)}</span>
                <button
                  aria-label={`Close ${tabLabel(tab)}`}
                  onClick={() => onClose(tab.id)}
                >
                  <X size={16} />
                </button>
              </div>
              <button
                className="shell-card-body"
                aria-label={`Show ${tabLabel(tab)}`}
                onClick={() => onSelect(tab.id)}
                ref={(el) => {
                  if (el && live) previews.current.set(tab.id, el);
                  else previews.current.delete(tab.id);
                }}
                style={
                  live
                    ? undefined
                    : {
                        background: `linear-gradient(160deg, ${app.gradient[0]}22, ${app.gradient[1]}44)`,
                      }
                }
              >
                {!live && (
                  <>
                    <img src={iconUrl(tab.url)} alt="" />
                    <span>{isLauncher(tab.url) ? "New tab" : app.name}</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SettingsMenu({
  phone,
  vaultLabel,
  onVault,
  onClose,
}: {
  phone: boolean;
  vaultLabel: string;
  onVault: () => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const choices = [
    { id: "light", label: "Light", icon: <Sun size={16} /> },
    { id: "dark", label: "Dark", icon: <Moon size={16} /> },
    { id: "system", label: "System", icon: <Monitor size={16} /> },
  ] as const;
  const menu = (
    <div
      className={`shell-menu${phone ? " shell-menu-sheet" : ""}`}
      ref={ref}
      role="dialog"
      aria-label="Settings"
    >
      {phone && <div className="shell-sheet-handle" aria-hidden="true" />}
      <h3>Settings</h3>
      <button className="shell-menu-row" onClick={onVault}>
        <Lock size={16} />
        <span>{vaultLabel}</span>
      </button>
      <div className="shell-menu-label">Theme</div>
      <div className="shell-menu-themes">
        {choices.map((c) => (
          <button
            key={c.id}
            className={theme === c.id ? "on" : ""}
            onClick={() => themeStore.setTheme(c.id)}
          >
            {c.icon}
            <span>{c.label}</span>
          </button>
        ))}
      </div>
      {phone && (
        <div className="shell-menu-install">
          <InstallButton appId="desk" variant="header" />
        </div>
      )}
      <div className="shell-menu-foot">
        <RotateCcw size={12} /> Desk {APP_RELEASE} · {APP_VERSION}
      </div>
    </div>
  );
  return phone ? <div className="shell-sheet-backdrop">{menu}</div> : menu;
}
