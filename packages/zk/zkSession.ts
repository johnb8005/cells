// Shared ZK Store session for every app (https://zk.nexys.io).
//
// ZK Store is zero-knowledge encrypted storage: files are encrypted in the
// browser before upload and the server only ever holds ciphertext. A vault is
// opened with its 12-word recovery phrase. This module owns the one vault
// session a page may have (the SDK keeps a single session token), so every
// app in the page shares it.
//
// Every Desk page on the same origin also shares it: other tabs, the windows
// of installed apps and of the desktop app. Unlocking in one (phrase, passkey
// or ZK Store sign-in) unlocks the others, a page that opens later asks an
// open one for the key, and locking in one locks them all. "Keep unlocked"
// still decides whether the key outlives the last open Desk page.
import {
  configure,
  createTree,
  createVault,
  deriveRecoveryKey,
  generateRecoveryPhrase,
  generateUserKey,
  getRecoveryId,
  openVault,
  putRecoveryBlob,
  vaultProof,
  wrapKey,
  ensureCryptoReady,
  fromBase64,
  importKey,
  toBase64,
  unlockWithKey,
  unlockWithRecoveryPhrase,
  type Vault,
  type WasmSource,
  handleSignInRedirect,
  signInWithZkStore,
} from "@nexys/zk-store";
import { assetPath } from "@desk/platform/config";
import { decodeBase64 } from "./zkTree";
import {
  inAppShell,
  shellHandoff,
  signInThroughBrowser,
} from "./zkBrowserSignIn";
import { shellApi } from "@desk/platform/shellHost";
import {
  browserWebAuthn,
  describePasskeyError,
  registerPasskey,
  signInWithPasskey,
  storeWrappedKey,
  type PasskeySignIn,
  type WebAuthnApi,
} from "./zkPasskey";

export const ZK_DEFAULT_SERVER = "https://zk.nexys.io";
const SERVER_KEY = "zk-server";
/** The raw vault key, base64. In sessionStorage unless the user chose "remember". */
const KEY_STORAGE = "zk-vault-key";
/** "Keep unlocked" chosen before going to ZK Store to sign in. */
const CONNECT_REMEMBER = "zk-connect-remember";
/** What ZK Store puts in the URL fragment when it sends the user back. */
const CONNECT_ANSWER = "#zk-store:";
/** The channel Desk pages on this origin share the session on. */
export const SESSION_CHANNEL = "desk-zk-session";
/** How long a page that opens locked waits for another page to answer. */
const ASK_TIMEOUT = 300;
/**
 * ZK Store's vault tokens last a day (SESSION_TTL). A page that holds the
 * key opens a fresh session well before that, so an app left open (or
 * asleep in the background on a phone) never finds its token expired.
 */
export const RENEW_AFTER = 6 * 3600_000;
/** How often an open page checks whether its session needs renewing. */
const RENEW_CHECK = 15 * 60_000;

export type ZkStatus = "locked" | "busy" | "unlocked";

export interface ZkState {
  status: ZkStatus;
  vaultId: string | null;
  error: string | null;
  server: string;
  /** Whether the key is kept across browser restarts on this device. */
  remembered: boolean;
  /**
   * Unlocked with the key kept on this device but the server is unreachable:
   * apps can read what they cached, and the session reconnects when the
   * browser is back online.
   */
  offline: boolean;
}

/** Where the session keeps its settings and key. Swappable for tests. */
export interface ZkEnvironment {
  wasm?: () => WasmSource;
  fetch?: (request: Request) => Promise<Response>;
  local?: Storage | null;
  session?: Storage | null;
  webauthn?: WebAuthnApi;
  /**
   * Shares the session with the other Desk pages on this origin; a
   * BroadcastChannel by default, null for none.
   */
  channel?: SessionChannel | null;
  /** The clock, in milliseconds (tests). */
  now?: () => number;
}

/** The part of BroadcastChannel the session uses. */
export interface SessionChannel {
  postMessage(message: SessionMessage): void;
  addEventListener(
    type: "message",
    listener: (event: { data: unknown }) => void,
  ): void;
}

/** What Desk pages tell each other about the vault session. */
export type SessionMessage =
  /** A page opened locked: does any page have the key? */
  | { type: "ask"; server: string }
  /** The vault is unlocked here (an answer, or just unlocked). */
  | { type: "key"; server: string; key: string }
  /** The vault was locked: lock everywhere. */
  | { type: "locked"; server: string };

type Listener = () => void;

function defaultChannel(): SessionChannel | null {
  try {
    if (
      typeof window === "undefined" ||
      typeof BroadcastChannel === "undefined"
    )
      return null;
    const channel = new BroadcastChannel(SESSION_CHANNEL);
    // Don't keep a test runner alive (Bun)
    (channel as { unref?: () => void }).unref?.();
    return channel;
  } catch {
    return null;
  }
}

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
  /** The vault key while offline (no server session, so no `Vault`). */
  private offlineKey: CryptoKey | null = null;
  private state: ZkState;
  private listeners = new Set<Listener>();
  private ready: Promise<void> | null = null;
  private restoring: Promise<boolean> | null = null;
  /** A passkey sign-in that still needs the phrase once (no PRF or no stored key). */
  private pendingPasskey: PasskeySignIn | null = null;
  private env: ZkEnvironment;
  private channel: SessionChannel | null;
  /** Restores waiting for another page to answer "ask". */
  private askWaiters = new Set<() => void>();
  /** When the open vault's server session (its token) was issued. */
  private sessionSince = 0;
  private renewing: Promise<void> | null = null;

  constructor(env: ZkEnvironment = {}) {
    this.env = {
      wasm: () => assetPath("zk_store_crypto_bg.wasm"),
      local: safeStorage(() => localStorage),
      session: safeStorage(() => sessionStorage),
      ...env,
    };
    this.channel = env.channel !== undefined ? env.channel : defaultChannel();
    const server = this.read(this.env.local, SERVER_KEY) || ZK_DEFAULT_SERVER;
    this.state = {
      status: "locked",
      vaultId: null,
      error: null,
      server,
      remembered: !!this.read(this.env.local, KEY_STORAGE),
      offline: false,
    };
    if (typeof window !== "undefined" && window.addEventListener) {
      // Reconnect an offline session as soon as the network is back
      window.addEventListener("online", () => void this.keepAlive());
      // Back on screen (a phone waking the app, a laptop lid opening):
      // timers were frozen meanwhile, so check the session now
      if (typeof document !== "undefined")
        document.addEventListener?.("visibilitychange", () => {
          if (document.visibilityState === "visible") void this.keepAlive();
        });
      const timer = setInterval(() => void this.keepAlive(), RENEW_CHECK);
      (timer as { unref?: () => void }).unref?.();
      // Another page pointed Desk at another server (and locked)
      window.addEventListener("storage", (e) => {
        if (e.key !== SERVER_KEY) return;
        const server = e.newValue || ZK_DEFAULT_SERVER;
        if (server === this.state.server) return;
        this.lockHere();
        this.ready = null;
        this.set({ server });
      });
    }
    this.channel?.addEventListener("message", (e) => this.onPeer(e.data));
    // Opened locked: another open page may have the key. Its answer
    // unlocks this page by itself, whichever app asked.
    if (!this.hasStoredKey() && !this.hasSignInAnswer())
      this.post({ type: "ask", server: this.state.server });
  }

  // ---- Other Desk pages ----

  private post(message: SessionMessage): void {
    try {
      this.channel?.postMessage(message);
    } catch {
      // Closed channel: this page keeps its own session
    }
  }

  private onPeer(data: unknown): void {
    const message = data as SessionMessage | null;
    if (!message || typeof message !== "object") return;
    if (message.server !== this.state.server) return;
    switch (message.type) {
      case "ask": {
        const key = this.read(this.env.session, KEY_STORAGE);
        if (key && this.getUserKey())
          this.post({
            type: "key",
            server: this.state.server,
            key,
          });
        return;
      }
      case "key":
        if (typeof message.key === "string") this.adopt(message.key);
        return;
      case "locked":
        if (this.getUserKey() || this.hasStoredKey()) this.lockHere();
        return;
    }
  }

  /** Another page unlocked (or answered): unlock here with its key. */
  private adopt(key: string): void {
    if (this.read(this.env.session, KEY_STORAGE) === key && this.getUserKey())
      return;
    // A passkey sign-in waiting for the phrase here is done elsewhere
    this.pendingPasskey = null;
    // The other page already kept it on this device (or not) as chosen
    this.write(this.env.session, KEY_STORAGE, key);
    if (this.askWaiters.size) {
      // restore() is waiting for this answer and opens the vault itself
      this.askWaiters.forEach((done) => done());
      return;
    }
    // Another vault than the one open here: switch to it (no lock(): the
    // SDK has one session per page, and the new unlock replaces it)
    this.vault = null;
    this.offlineKey = null;
    const after = this.restoring ?? Promise.resolve(false);
    void after.then(() => {
      if (!this.getUserKey()) void this.restore();
    });
  }

  /** Ask the other pages for the key; resolves once one answers or after a moment. */
  private askPeers(): Promise<void> {
    if (!this.channel) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.askWaiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ASK_TIMEOUT);
      this.askWaiters.add(done);
      this.post({ type: "ask", server: this.state.server });
    });
  }

  // ---- State ----

  getState(): ZkState {
    return this.state;
  }

  /** The unlocked vault, or null while locked or offline. */
  getVault(): Vault | null {
    return this.vault;
  }

  /** The vault key, online or offline; null while locked. */
  getUserKey(): CryptoKey | null {
    return this.vault?.userKey ?? this.offlineKey;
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

  /** Load the crypto and point the SDK at the server, without unlocking. */
  prepare(): Promise<void> {
    return this.init();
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
      const vault = await unlockWithRecoveryPhrase(phrase);
      // Finishing a passkey sign-in: tie the passkey to this vault and, when
      // it supports PRF, let it unlock by itself from now on
      const pending = this.pendingPasskey;
      this.pendingPasskey = null;
      if (pending) await this.bindPasskey(pending, vault.exportKey());
      this.opened(vault, remember);
    });
  }

  // ---- Sign in with ZK Store ----

  /** Whether this page was just opened by ZK Store sending the user back. */
  hasSignInAnswer(): boolean {
    return (
      typeof location !== "undefined" &&
      location.hash.startsWith(CONNECT_ANSWER)
    );
  }

  /**
   * Sign in with the ZK Store account the user already has, like SSO: this
   * page goes to ZK Store, the user signs in there with their passkey and
   * approves this site, and comes back here, where `restore()` finishes.
   * No new passkey or key on this device. The vault key comes back
   * encrypted to a one-time key that only this tab holds.
   */
  async signInWithZkStore(remember = false, appName = "Desk"): Promise<void> {
    // In a Desk shell tab the browser leaves the whole window for ZK Store
    // (it can't be framed), so the shell page signs in and comes back
    const shell = shellApi();
    if (shell && !inAppShell())
      return shell.signInWithZkStore(remember, appName);
    if (remember) this.write(this.env.session, CONNECT_REMEMBER, "1");
    else this.remove(this.env.session, CONNECT_REMEMBER);
    await this.run(async () => {
      // The desktop and Android apps have no passkeys in their web view:
      // sign in in the system browser and get the answer back on 127.0.0.1
      const handoff = await shellHandoff();
      if (handoff) {
        this.remove(this.env.session, CONNECT_REMEMBER);
        this.browserSignIn?.abort();
        const abort = new AbortController();
        this.browserSignIn = abort;
        try {
          const userKeyRaw = await signInThroughBrowser(
            handoff,
            this.state.server,
            appName,
            abort.signal,
          );
          // Coming back from the browser, the phone may need a moment
          // before the network answers again
          this.opened(
            await withRetry(() => unlockWithKey(userKeyRaw)),
            remember,
          );
        } finally {
          if (this.browserSignIn === abort) this.browserSignIn = null;
        }
        return;
      }
      await signInWithZkStore({ appName });
    });
  }

  private browserSignIn: AbortController | null = null;

  /** Whether a sign-in is waiting on the system browser (desktop and Android apps). */
  waitingForBrowser(): boolean {
    return !!this.browserSignIn;
  }

  /** Stop waiting for the browser sign-in. */
  cancelBrowserSignIn(): void {
    this.browserSignIn?.abort();
  }

  private async finishSignIn(): Promise<boolean> {
    const remember = this.read(this.env.session, CONNECT_REMEMBER) === "1";
    this.remove(this.env.session, CONNECT_REMEMBER);
    try {
      await this.run(async () => {
        const vault = await handleSignInRedirect();
        if (vault) this.opened(vault, remember);
      });
    } catch {
      // Declined or not for this tab: shown from state.error
    }
    return !!this.vault;
  }

  // ---- Passkeys ----

  /** Whether the last passkey sign-in is waiting for the recovery phrase. */
  needsPhraseForPasskey(): boolean {
    return !!this.pendingPasskey;
  }

  /**
   * Make a new vault tied to a new passkey on this device. Returns the
   * recovery phrase (still the way in on other devices) and whether the
   * passkey can unlock the vault by itself (PRF support).
   */
  async createWithPasskey(
    remember = false,
  ): Promise<{ recoveryPhrase: string; passkeyUnlocks: boolean }> {
    return this.run(async () => {
      const webauthn = this.env.webauthn ?? browserWebAuthn;
      const passkey = await registerPasskey(webauthn);
      const userKeyRaw = generateUserKey();
      await openVault(vaultProof(userKeyRaw), passkey.token);
      const recoveryPhrase = generateRecoveryPhrase();
      const recoveryId = await getRecoveryId(recoveryPhrase);
      await putRecoveryBlob(
        recoveryId,
        await wrapKey(userKeyRaw, await deriveRecoveryKey(recoveryPhrase)),
      );
      await createTree(await importKey(userKeyRaw), {
        files: {},
        recoveryId,
      });
      let passkeyUnlocks = false;
      if (passkey.prf) {
        // A second touch: PRF output is only given when signing in
        const signIn = await signInWithPasskey(webauthn, passkey.credentialId);
        passkeyUnlocks = await storeWrappedKey(signIn, userKeyRaw);
      }
      this.opened(await unlockWithKey(userKeyRaw), remember);
      return { recoveryPhrase, passkeyUnlocks };
    });
  }

  /**
   * Sign in with a passkey. Returns false when the vault opened; true when
   * this passkey can't unlock by itself yet and the phrase is needed once
   * (then call `unlock(phrase)`).
   */
  async unlockWithPasskey(remember = false): Promise<boolean> {
    return this.run(async () => {
      const signIn = await signInWithPasskey(
        this.env.webauthn ?? browserWebAuthn,
      );
      if (!signIn.userKeyRaw) {
        this.pendingPasskey = signIn;
        return true;
      }
      const vault = await unlockWithKey(signIn.userKeyRaw);
      await openVault(vaultProof(signIn.userKeyRaw), signIn.token);
      this.opened(vault, remember);
      return false;
    });
  }

  /** Add a passkey on this device to the unlocked vault. Returns whether it unlocks by itself. */
  async addPasskey(): Promise<boolean> {
    const vault = this.vault;
    if (!vault) throw new Error("Unlock the vault first.");
    const remembered = this.state.remembered;
    return this.run(async () => {
      const webauthn = this.env.webauthn ?? browserWebAuthn;
      const userKeyRaw = vault.exportKey();
      const passkey = await registerPasskey(webauthn);
      await openVault(vaultProof(userKeyRaw), passkey.token);
      let unlocks = false;
      if (passkey.prf) {
        const signIn = await signInWithPasskey(webauthn, passkey.credentialId);
        unlocks = await storeWrappedKey(signIn, userKeyRaw);
      }
      this.set({ remembered });
      return unlocks;
    });
  }

  private async bindPasskey(signIn: PasskeySignIn, userKeyRaw: Uint8Array) {
    await openVault(vaultProof(userKeyRaw), signIn.token);
    await storeWrappedKey(signIn, userKeyRaw).catch(() => false);
  }

  /**
   * Keeps the vault connected while the key is here: reconnects an offline
   * session and renews the server session before its token runs out. The
   * key is all it takes, so this never asks the user anything.
   */
  keepAlive(): Promise<void> {
    if (this.state.offline) return this.restore().then(() => {});
    if (!this.vault || this.now() - this.sessionSince < RENEW_AFTER)
      return Promise.resolve();
    this.renewing ??= this.renew().finally(() => {
      this.renewing = null;
    });
    return this.renewing;
  }

  private async renew(): Promise<void> {
    const vault = this.vault;
    if (!vault) return;
    try {
      await openVault(vaultProof(vault.exportKey()));
      if (this.vault === vault) this.sessionSince = this.now();
    } catch (e) {
      // The key itself was turned away (rotated elsewhere): stop here.
      // Anything else (network, a server hiccup) is retried on the next check.
      if (this.vault === vault && isKeyRejected(e)) this.lockHere();
    }
  }

  private now(): number {
    return this.env.now?.() ?? Date.now();
  }

  /** Unlock with the key kept on this device, if any. Returns whether it worked. */
  restore(): Promise<boolean> {
    if (this.vault) return Promise.resolve(true);
    // Offline and already holding the key: only retry when the network is back
    if (this.offlineKey && !isOnline()) return Promise.resolve(true);
    // Several callers (an app and a file it opens) may ask at once: open once
    this.restoring ??= this.restoreOnce().finally(() => {
      this.restoring = null;
    });
    return this.restoring;
  }

  private async restoreOnce(): Promise<boolean> {
    if (this.hasSignInAnswer()) return this.finishSignIn();
    // Nothing kept here: another open Desk page may be unlocked
    if (!this.hasStoredKey()) await this.askPeers();
    const remembered = !!this.read(this.env.local, KEY_STORAGE);
    const saved =
      this.read(this.env.session, KEY_STORAGE) ||
      this.read(this.env.local, KEY_STORAGE);
    if (!saved) return false;
    try {
      // Offline, skip the server (and the WASM fetch, which the SDK would
      // remember as failed for the rest of the page's life)
      if (!isOnline()) throw new TypeError("Failed to fetch");
      await this.run(async () => {
        this.opened(await unlockWithKey(fromBase64(saved)), remembered);
      });
      return true;
    } catch (e) {
      // Keep the key unless it was turned away: the vault is still ours,
      // just unreachable right now (offline, or the server failing or busy:
      // a 502 during a deploy must not sign the device out)
      const keep = !isKeyRejected(e);
      if (keep)
        this.offlineKey ??= await importKey(decodeBase64(saved)).catch(
          () => null,
        );
      if (keep && this.offlineKey) {
        this.set({
          status: "unlocked",
          offline: true,
          error: null,
          remembered,
        });
        return true;
      }
      // A rotated key, a vault that is gone, or a kept key that isn't one:
      // forget it so we stop retrying
      this.offlineKey = null;
      this.forgetKey();
      this.set({ status: "locked", offline: false });
      return false;
    }
  }

  /** Lock the vault and forget its key on this device, in every Desk page. */
  lock(): void {
    const server = this.state.server;
    this.lockHere();
    this.post({ type: "locked", server });
  }

  private lockHere(): void {
    this.pendingPasskey = null;
    this.browserSignIn?.abort();
    this.vault?.lock();
    this.vault = null;
    this.offlineKey = null;
    this.forgetKey();
    this.set({
      status: "locked",
      vaultId: null,
      error: null,
      remembered: false,
      offline: false,
    });
  }

  private opened(vault: Vault, remember: boolean): void {
    // No lock() on a previous vault: the SDK has one session per page, and
    // locking would end the one just opened
    this.vault = vault;
    this.offlineKey = null;
    this.sessionSince = this.now();
    const key = toBase64(vault.exportKey());
    this.forgetKey();
    this.write(this.env.session, KEY_STORAGE, key);
    if (remember) this.write(this.env.local, KEY_STORAGE, key);
    this.set({
      status: "unlocked",
      vaultId: vault.id,
      error: null,
      remembered: remember,
      offline: false,
    });
    // Unlock the other Desk pages too
    this.post({
      type: "key",
      server: this.state.server,
      key,
    });
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    this.set({ status: "busy", error: null });
    try {
      await this.init();
      const result = await fn();
      // Calls that don't open a vault (passkey awaiting the phrase, adding a passkey)
      if (this.state.status === "busy")
        this.set({
          status: this.vault || this.offlineKey ? "unlocked" : "locked",
        });
      return result;
    } catch (e) {
      const message =
        e instanceof DOMException
          ? describePasskeyError(e)
          : describeError(e, this.state.server);
      this.set({
        status: this.vault || this.offlineKey ? "unlocked" : "locked",
        error: message,
      });
      const error = new Error(message);
      if (isNetworkError(e)) error.cause = e;
      throw error;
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

function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

/** Whether an error means the server couldn't be reached (offline, DNS, CORS). */
export function isNetworkError(e: unknown): boolean {
  if (e instanceof Error && e.cause && isNetworkError(e.cause)) return true;
  const message = e instanceof Error ? e.message : String(e);
  return (
    (e instanceof TypeError && /fetch|network|load failed/i.test(message)) ||
    /Failed to fetch|NetworkError|Load failed|fetch failed|Unable to connect|ECONNREFUSED/i.test(
      message,
    ) ||
    !isOnline()
  );
}

/**
 * Whether ZK Store turned the vault key itself away, for good: the key was
 * replaced by a rotation (410), or no vault has it any more (403, sign-ups
 * closed). Only then is a kept key forgotten.
 */
export function isKeyRejected(e: unknown): boolean {
  if (isNetworkError(e)) return false;
  const message = e instanceof Error ? e.message : String(e);
  return /key rotation|vaults are closed/i.test(message);
}

/** Retries a call that failed on the network, twice, a second apart. */
async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries || !isNetworkError(e)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

/** Turn SDK and network errors into something a person can act on. */
export function describeError(e: unknown, server = ZK_DEFAULT_SERVER): string {
  const message = e instanceof Error ? e.message : String(e);
  if (isNetworkError(e)) {
    // The browser's own words help tell DNS, TLS and offline apart
    const detail =
      message && !/^(Failed to fetch|Load failed|fetch failed)$/i.test(message)
        ? ` (${message})`
        : "";
    return `Couldn't reach ${server.replace(/^https?:\/\//, "")}. Check your connection.${detail}`;
  }
  if (/Invalid recovery phrase/i.test(message))
    return "That isn't a valid recovery phrase. Check the 12 words and their order.";
  if (
    /No vault for this recovery phrase|Recovery phrase not found/i.test(message)
  )
    return "No vault uses this recovery phrase.";
  return message;
}

export const zkSession = new ZkSession();
