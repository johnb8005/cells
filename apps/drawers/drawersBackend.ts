// Chooses where Drawers keeps files: this browser (IndexedDB) or the user's
// ZK Store vault, and keeps the store in step with the shared vault session.
import { zkSession } from "@desk/zk/zkSession";
import {
  browserPersistence,
  drawersStore,
  DRAWERS_BACKEND_KEY,
  savedBackend,
  type DrawersStore,
} from "./drawersStore";
import { zkPersistence } from "./drawersZk";

export type DrawersBackend = "local" | "zk";

/**
 * "This browser" picked while the vault is unlocked: just for this page,
 * until the vault is unlocked again.
 */
let browserChosen = false;

/** Unlocking next keeps showing this browser's files (unlocked to sync one). */
let stayOnUnlock = false;

/** The next unlock is to sync files kept here: keep showing them. */
export function stayInBrowserOnUnlock(): void {
  stayOnUnlock = getBackend() === "local";
}

/**
 * Where Drawers keeps files now. The vault whenever it's connected, from
 * any app (one connection is shared by all of them), or when Drawers was
 * switched to it and it's locked; otherwise this browser.
 */
export function getBackend(): DrawersBackend {
  if (browserChosen) return "local";
  return savedBackend() === "zk" ||
    zkSession.getUserKey() ||
    zkSession.hasStoredKey()
    ? "zk"
    : "local";
}

function saveBackend(backend: DrawersBackend): void {
  try {
    if (backend === "zk") localStorage.setItem(DRAWERS_BACKEND_KEY, "zk");
    else localStorage.removeItem(DRAWERS_BACKEND_KEY);
  } catch {
    // Falls back to this browser next time
  }
}

/** The session key and mode the store is wired to, to rewire only on change. */
let wiredVault: unknown = null;

/** Point the store at whatever the backend and vault session say now. */
function sync(store: DrawersStore): void {
  if (getBackend() === "local") {
    if (store.getStorageKind() !== "local" || wiredVault) {
      wiredVault = null;
      void store.setPersistence(browserPersistence);
    }
    return;
  }
  // Online: the Vault. Offline: just its key (there is no server session)
  const vault = zkSession.getVault() ?? zkSession.getUserKey();
  const userKey = zkSession.getUserKey();
  if (vault && userKey && vault !== wiredVault) {
    wiredVault = vault;
    void store.setPersistence(
      zkPersistence(userKey, browserPersistence, {
        offline: !zkSession.getVault(),
      }),
    );
  } else if (!vault && store.getStatus() !== "locked") {
    wiredVault = null;
    void store.setPersistence(null);
  }
}

let started = false;

/** Call once when Drawers opens: reconnects a remembered vault and follows lock/unlock. */
export function startDrawersBackend(store: DrawersStore = drawersStore): void {
  if (started) return;
  started = true;
  let unlocked = zkSession.getState().status === "unlocked";
  zkSession.subscribe(() => {
    // Unlocked again (here or in another app): back to the vault
    const now = zkSession.getState().status === "unlocked";
    if (now && !unlocked) {
      browserChosen = stayOnUnlock;
      stayOnUnlock = false;
    }
    unlocked = now;
    sync(store);
  });
  // Back from signing in on ZK Store: that was a switch to the vault
  if (zkSession.hasSignInAnswer()) saveBackend("zk");
  if (getBackend() === "zk") void zkSession.restore();
  sync(store);
  // Back online with a live session: leave the offline copy for the server's.
  // (A session that started offline reconnects itself and rewires above.)
  window.addEventListener("online", () => {
    if (store.getStorageKind() === "zk" && zkSession.getVault())
      void store.reload();
  });
  // Pick up changes made on other devices when coming back to the tab
  document.addEventListener("visibilitychange", () => {
    if (
      document.visibilityState === "visible" &&
      store.getStorageKind() === "zk" &&
      store.isReady()
    )
      void store.reload();
  });
}

/** Keep files in the vault. Locked until the vault is unlocked. */
export function switchToVault(store: DrawersStore = drawersStore): void {
  browserChosen = false;
  saveBackend("zk");
  sync(store);
}

/** Keep files in this browser again. The vault stays unlocked for other apps. */
export function switchToLocal(store: DrawersStore = drawersStore): void {
  browserChosen = !!(zkSession.getUserKey() || zkSession.hasStoredKey());
  saveBackend("local");
  sync(store);
}
