// Browser side of the PWA: per-app <head> tags, service worker registration
// with an update prompt, and the install prompt for the current app.
import { useSyncExternalStore } from "react";
import { BASE_PATH } from "../config";
import { IS_DESKTOP } from "../desktop";
import { IN_SHELL } from "../shellHost";
import {
  APPLE_TOUCH_SIZE,
  faviconFile,
  iconFile,
  manifestFile,
  type PwaApp,
  type PwaAppId,
} from "./apps";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface PwaState {
  currentApp: PwaAppId | null;
  // The browser's install prompt, for the app whose manifest it fired for
  installPrompt: { event: BeforeInstallPromptEvent; appId: PwaAppId } | null;
  // A new version is installed and waiting for the page to reload into it
  updateReady: boolean;
  standalone: boolean;
  // iOS has no install prompt; the button explains Add to Home Screen instead
  iosInstallHint: boolean;
}

let state: PwaState = {
  currentApp: null,
  installPrompt: null,
  updateReady: false,
  standalone: false,
  iosInstallHint: false,
};
const listeners = new Set<() => void>();

function setState(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function getPwaState(): PwaState {
  return state;
}

export function subscribePwa(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePwa(): PwaState {
  return useSyncExternalStore(subscribePwa, getPwaState, getPwaState);
}

function setHeadTag(
  tag: "link" | "meta",
  key: "rel" | "name",
  value: string,
  attr: "href" | "content",
  content: string,
) {
  let el = document.head.querySelector<HTMLElement>(
    `${tag}[${key}="${value}"]`,
  );
  if (!el) {
    el = document.createElement(tag);
    el.setAttribute(key, value);
    document.head.appendChild(el);
  }
  if (el.getAttribute(attr) !== content) el.setAttribute(attr, content);
}

// Point the manifest, icons, theme colour and title at the app on screen,
// so installing from /cells installs Cells rather than the whole Desk.
export function applyAppHead(app: PwaApp) {
  if (state.currentApp === app.id) return;
  setHeadTag("link", "rel", "manifest", "href", BASE_PATH + manifestFile(app));
  setHeadTag("link", "rel", "icon", "href", BASE_PATH + faviconFile(app));
  setHeadTag(
    "link",
    "rel",
    "apple-touch-icon",
    "href",
    BASE_PATH + iconFile(app, "apple", APPLE_TOUCH_SIZE),
  );
  setHeadTag("meta", "name", "theme-color", "content", app.themeColor);
  setHeadTag("meta", "name", "application-name", "content", app.name);
  setHeadTag("meta", "name", "apple-mobile-web-app-title", "content", app.name);
  document.title = app.id === "desk" ? "Desk" : `${app.name} · Desk`;
  // A prompt captured for another app's manifest would install that app
  setState({
    currentApp: app.id,
    installPrompt:
      state.installPrompt?.appId === app.id ? state.installPrompt : null,
  });
}

export async function promptInstall(): Promise<boolean> {
  const prompt = state.installPrompt;
  if (!prompt) return false;
  setState({ installPrompt: null });
  await prompt.event.prompt();
  const { outcome } = await prompt.event.userChoice;
  return outcome === "accepted";
}

let registration: ServiceWorkerRegistration | null = null;
let updateRequested = false;

export function applyUpdate() {
  const waiting = registration?.waiting;
  if (waiting) {
    updateRequested = true;
    waiting.postMessage({ type: "SKIP_WAITING" });
  } else {
    // Another tab already activated the new worker
    window.location.reload();
  }
}

export function dismissUpdate() {
  setState({ updateReady: false });
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

const UPDATE_CHECK_MS = 60 * 60 * 1000;

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;

  sw.addEventListener("controllerchange", () => {
    // The first install claims the page without a reload; an update this tab
    // asked for reloads into the new bundle; other tabs keep the toast up.
    if (updateRequested) window.location.reload();
  });

  try {
    registration = await sw.register(`${BASE_PATH}sw.js`, {
      scope: BASE_PATH,
    });
  } catch (error) {
    console.warn("Service worker registration failed", error);
    return;
  }
  const reg = registration;

  const watch = (worker: ServiceWorker | null) => {
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && sw.controller) {
        setState({ updateReady: true });
      }
    });
  };
  if (reg.waiting && sw.controller) setState({ updateReady: true });
  watch(reg.installing);
  reg.addEventListener("updatefound", () => watch(reg.installing));

  const check = () => reg.update().catch(() => {});
  setInterval(check, UPDATE_CHECK_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
}

export function initPwa() {
  // An app in a Desk shell tab: the shell page installs and updates Desk
  if (IN_SHELL) {
    setState({ standalone: true });
    return;
  }
  // The desktop app is installed already and ships its files in the bundle:
  // no install button, and no service worker (updates come with the app)
  if (IS_DESKTOP) {
    setState({ standalone: true });
    return;
  }
  const standalone = isStandalone();
  setState({ standalone, iosInstallHint: isIos() && !standalone });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    if (!state.currentApp) return;
    setState({
      installPrompt: {
        event: event as BeforeInstallPromptEvent,
        appId: state.currentApp,
      },
    });
  });
  window.addEventListener("appinstalled", () => {
    setState({ installPrompt: null });
  });

  // The dev server has no sw.js, and HMR and a precache don't mix.
  // Wait for the page to load: the install precaches every app's chunks for
  // offline use, which must not compete with the chunk of the app on screen.
  if (import.meta.hot) return;
  if (document.readyState === "complete") void registerServiceWorker();
  else {
    window.addEventListener("load", () => void registerServiceWorker(), {
      once: true,
    });
  }
}
