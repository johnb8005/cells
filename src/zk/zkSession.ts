// Shared ZK Store session for every app (https://zk.nexys.io).
//
// ZK Store is zero-knowledge encrypted storage: files are encrypted in the
// browser before upload and the server only ever holds ciphertext. A vault is
// opened with its 12-word recovery phrase. This module owns the one vault
// session a page may have (the SDK keeps a single session token), so Drawers,
// and later Cells, Letter and Boards, all share it.
import {
  configure,
  createVault,
  ensureCryptoReady,
  fromBase64,
  toBase64,
  unlockWithKey,
  unlockWithRecoveryPhrase,
  type Vault,
  type WasmSource,
} from "@nexys/zk-store";
import { assetPath } from "../config";

export const ZK_DEFAULT_SERVER = "https://zk.nexys.io";
const SERVER_KEY = "zk-server";
/** The raw vault key, base64. In sessionStorage unless the user chose "remember". */
const KEY_STORAGE = "zk-vault-key";

export type ZkStatus = "locked" | "busy" | "unlocked";

export interface ZkState {
  status: ZkStatus;
  vaultId: string | null;
  error: string | null;
  server: string;
  /** Whether the key is kept across browser restarts on this device. */
  remembered: boolean;
}

/** Where the session keeps its settings and key. Swappable for tests. */
export interface ZkEnvironment {
  wasm?: () => WasmSource;
  fetch?: (request: Request) => Promise<Response>;
  local?: Storage | null;
  session?: Storage | null;
}

type Listener = () => void;

function safeStorage(get: () => Storage): Storage | null {
  try {
    return typeof window === "undefined" && typeof localStorage === "undefined"
      ? null
      : get();
  } catch {
    return null;
  }
}

export class ZkSession {
  private vault: Vault | null = null;
  private state: ZkState;
  private listeners = new Set<Listener>();
  private ready: Promise<void> | null = null;
  private restoring: Promise<boolean> | null = null;
  private env: ZkEnvironment;

  constructor(env: ZkEnvironment = {}) {
    this.env = {
      wasm: () => assetPath("zk_store_crypto_bg.wasm"),
      local: safeStorage(() => localStorage),
      session: safeStorage(() => sessionStorage),
      ...env,
    };
    const server = this.read(this.env.local, SERVER_KEY) || ZK_DEFAULT_SERVER;
    this.state = {
      status: "locked",
      vaultId: null,
      error: null,
      server,
      remembered: !!this.read(this.env.local, KEY_STORAGE),
    };
  }

  // ---- State ----

  getState(): ZkState {
    return this.state;
  }

  /** The unlocked vault, or null while locked. */
  getVault(): Vault | null {
    return this.vault;
  }

  /** Whether a key is stored on this device, so `restore()` can unlock without the phrase. */
  hasStoredKey(): boolean {
    return !!(
      this.read(this.env.session, KEY_STORAGE) ||
      this.read(this.env.local, KEY_STORAGE)
    );
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ---- Server ----

  /** Point at another ZK Store server (self-hosted). Locks the current vault. */
  setServer(url: string): void {
    const server = url.trim().replace(/\/+$/, "") || ZK_DEFAULT_SERVER;
    if (server === this.state.server) return;
    this.lock();
    if (server === ZK_DEFAULT_SERVER) this.remove(this.env.local, SERVER_KEY);
    else this.write(this.env.local, SERVER_KEY, server);
    this.ready = null;
    this.set({ server });
  }

  private init(): Promise<void> {
    if (!this.ready) {
      configure({
        baseUrl: this.state.server,
        ...(this.env.fetch ? { fetch: this.env.fetch } : {}),
      });
      this.ready = ensureCryptoReady(this.env.wasm?.()).catch((e) => {
        this.ready = null;
        throw e;
      });
    }
    return this.ready;
  }

  // ---- Unlocking ----

  /** Make a new vault. Returns its recovery phrase, which must be shown to the user once. */
  async create(remember = false): Promise<string> {
    return this.run(async () => {
      const { vault, recoveryPhrase } = await createVault();
      this.opened(vault, remember);
      return recoveryPhrase;
    });
  }

  async unlock(phrase: string, remember = false): Promise<void> {
    await this.run(async () => {
      this.opened(await unlockWithRecoveryPhrase(phrase), remember);
    });
  }

  /** Unlock with the key kept on this device, if any. Returns whether it worked. */
  restore(): Promise<boolean> {
    if (this.vault) return Promise.resolve(true);
    // Several callers (an app and a file it opens) may ask at once: open once
    this.restoring ??= this.restoreOnce().finally(() => {
      this.restoring = null;
    });
    return this.restoring;
  }

  private async restoreOnce(): Promise<boolean> {
    const remembered = !!this.read(this.env.local, KEY_STORAGE);
    const saved =
      this.read(this.env.session, KEY_STORAGE) ||
      this.read(this.env.local, KEY_STORAGE);
    if (!saved) return false;
    try {
      await this.run(async () => {
        this.opened(await unlockWithKey(fromBase64(saved)), remembered);
      });
      return true;
    } catch {
      // A rotated or revoked key: forget it so we stop retrying
      this.forgetKey();
      return false;
    }
  }

  /** Lock the vault and forget its key on this device. */
  lock(): void {
    this.vault?.lock();
    this.vault = null;
    this.forgetKey();
    this.set({
      status: "locked",
      vaultId: null,
      error: null,
      remembered: false,
    });
  }

  private opened(vault: Vault, remember: boolean): void {
    // No lock() on a previous vault: the SDK has one session per page, and
    // locking would end the one just opened
    this.vault = vault;
    const key = toBase64(vault.exportKey());
    this.forgetKey();
    this.write(this.env.session, KEY_STORAGE, key);
    if (remember) this.write(this.env.local, KEY_STORAGE, key);
    this.set({
      status: "unlocked",
      vaultId: vault.id,
      error: null,
      remembered: remember,
    });
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    this.set({ status: "busy", error: null });
    try {
      await this.init();
      return await fn();
    } catch (e) {
      const message = describeError(e, this.state.server);
      this.set({
        status: this.vault ? "unlocked" : "locked",
        error: message,
      });
      throw new Error(message);
    }
  }

  private forgetKey(): void {
    this.remove(this.env.session, KEY_STORAGE);
    this.remove(this.env.local, KEY_STORAGE);
  }

  // ---- Helpers ----

  private set(patch: Partial<ZkState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private read(store: Storage | null | undefined, key: string): string | null {
    try {
      return store?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(store: Storage | null | undefined, key: string, value: string) {
    try {
      store?.setItem(key, value);
    } catch {
      // Storage full or blocked: the session still works for this page
    }
  }

  private remove(store: Storage | null | undefined, key: string) {
    try {
      store?.removeItem(key);
    } catch {
      // ignore
    }
  }
}

/** Turn SDK and network errors into something a person can act on. */
export function describeError(e: unknown, server = ZK_DEFAULT_SERVER): string {
  const message = e instanceof Error ? e.message : String(e);
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message))
    return `Couldn't reach ${server.replace(/^https?:\/\//, "")}. Check your connection.`;
  if (/Invalid recovery phrase/i.test(message))
    return "That isn't a valid recovery phrase. Check the 12 words and their order.";
  if (
    /No vault for this recovery phrase|Recovery phrase not found/i.test(message)
  )
    return "No vault uses this recovery phrase.";
  return message;
}

export const zkSession = new ZkSession();
