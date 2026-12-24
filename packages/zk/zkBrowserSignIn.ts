// "Continue with ZK Store" from the desktop and Android apps.
//
// The apps show Desk in a built-in web view, which has no passkeys
// (navigator.credentials), so the ZK Store sign-in page can't run inside it.
// Instead the app opens that page in the computer's or phone's own browser,
// where the user's passkeys are, and listens on http://127.0.0.1 for the
// answer, the same way the ZK Store CLI does:
//
//   app (web view)                        user's browser
//   ─────────────────────────────────     ──────────────────────────────────
//   one-time ECDH key pair, request  →    zk.nexys.io/#connect:{request}
//   (origin and returnTo on 127.0.0.1)    sign in with the passkey, approve
//                                          ↓
//   local listener gets the answer   ←    127.0.0.1:{port}/connect-return
//   (POSTed by that page's script)          #zk-store:{answer}
//   decrypts the vault key, unlocks
//
// Same protocol and crypto as @nexys/zk-store's sign-in, as a "Link a
// device" request (`device: true`): ZK Store gives the whole vault only to
// Desk's own addresses (desk.nexys.io, and 127.0.0.1 for these apps), on a
// screen of its own. The vault key only travels encrypted to a key that
// exists in this web view.
import { IS_DESKTOP } from "@desk/platform/desktop";

const REQUEST_PREFIX = "#connect:";
const HKDF_INFO = new TextEncoder().encode("zk-store-connect-v1");
const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;

/** How one app shell hands the sign-in to the system browser and back. */
export interface BrowserHandoff {
  /** Where the answer comes back to: http://127.0.0.1:{port} */
  origin: string;
  /** Opens a URL in the system browser. */
  open(url: string): Promise<void>;
  /** The answer the browser posted back (`#zk-store:…`), once it has. */
  poll(): Promise<string | null>;
}

declare global {
  interface Window {
    /** Set by the Android app (mobile/App.tsx) before the page loads. */
    __DESK_ANDROID__?: boolean;
    /** react-native-webview's bridge to the Android app. */
    ReactNativeWebView?: { postMessage(message: string): void };
  }
}

/** Whether this page runs in a Desk app shell rather than a browser. */
export function inAppShell(): boolean {
  return (
    IS_DESKTOP || (typeof window !== "undefined" && !!window.__DESK_ANDROID__)
  );
}

/** The handoff for this shell; null in a plain browser. */
export async function shellHandoff(): Promise<BrowserHandoff | null> {
  if (typeof window === "undefined") return null;
  if (window.__DESK_ANDROID__) {
    // The app's own server (mobile/modules/desk-server) is this page's
    // origin. Leaving the origin is caught by the app, which opens the URL
    // in the phone's browser instead.
    return {
      origin: location.origin,
      open: async (url) => {
        // The app opens it with the phone's browser (mobile/App.tsx)
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(
            JSON.stringify({ type: "open-url", url }),
          );
        } else window.location.assign(url);
      },
      poll: async () => {
        const res = await fetch("/connect-answer", { cache: "no-store" });
        return res.status === 200 ? await res.text() : null;
      },
    };
  }
  if (IS_DESKTOP) {
    const { invoke } = await import("@tauri-apps/api/core");
    const port = await invoke<number>("connect_listen");
    return {
      origin: `http://127.0.0.1:${port}`,
      open: (url) => invoke("open_in_browser", { url }),
      poll: () => invoke<string | null>("connect_answer"),
    };
  }
  return null;
}

// ---------- the one-time key exchange (as in @nexys/zk-store) ----------

function bytesToB64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlToBytes(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function encodeJson(value: unknown): string {
  return bytesToB64url(new TextEncoder().encode(JSON.stringify(value)));
}

async function sharedKey(
  privateKey: CryptoKey,
  peerRaw: Uint8Array,
  nonce: string,
): Promise<CryptoKey> {
  const peer = await crypto.subtle.importKey(
    "raw",
    peerRaw as BufferSource,
    ECDH,
    false,
    [],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: peer },
    privateKey,
    256,
  );
  const hkdf = await crypto.subtle.importKey("raw", bits, "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new TextEncoder().encode(nonce),
      info: HKDF_INFO,
    },
    hkdf,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
}

export interface SignInRequest {
  /** Open this in the user's browser. */
  url: string;
  /** Decrypts the vault key from the answer (`…#zk-store:…` or just its body). */
  finish(answer: string): Promise<Uint8Array>;
}

/** Decrypts the vault key from ZK Store's answer to the request `nonce`. */
async function openAnswer(
  raw: string,
  nonce: string,
  privateKey: CryptoKey,
): Promise<Uint8Array> {
  const at = raw.indexOf("zk-store:");
  const body = at >= 0 ? raw.slice(at + "zk-store:".length) : raw;
  const answer = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))) as
    | { nonce: string; publicKey: string; key: string }
    | { nonce: string; error: string };
  if (answer.nonce !== nonce)
    throw new Error("This sign-in answer is not for this request");
  if ("error" in answer) throw new Error(answer.error);
  const key = await sharedKey(
    privateKey,
    b64urlToBytes(answer.publicKey),
    nonce,
  );
  const sealed = b64urlToBytes(answer.key);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: sealed.slice(0, 12) },
      key,
      sealed.slice(12),
    ),
  );
}

/**
 * A "Link a device" request (`device: true`): Desk asks for the whole
 * vault, which ZK Store only gives to desk.nexys.io and to apps answering
 * on 127.0.0.1, on its own screen. Other apps only get scoped access keys.
 */
async function newRequest(
  appUrl: string,
  origin: string,
  returnTo: string,
  appName: string,
  extractable: boolean,
): Promise<{ url: string; nonce: string; privateKey: CryptoKey }> {
  const pair = (await crypto.subtle.generateKey(ECDH, extractable, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const publicKey = bytesToB64url(
    new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
  );
  const nonce = bytesToB64url(crypto.getRandomValues(new Uint8Array(24)));
  const request = { origin, returnTo, nonce, publicKey, appName, device: true };
  const url = `${appUrl.replace(/\/+$/, "")}/${REQUEST_PREFIX}${encodeJson(request)}`;
  return { url, nonce, privateKey: pair.privateKey };
}

/** A sign-in request whose answer goes to `origin`/connect-return. */
export async function newSignInRequest(
  appUrl: string,
  origin: string,
  appName: string,
): Promise<SignInRequest> {
  const { url, nonce, privateKey } = await newRequest(
    appUrl,
    origin,
    `${origin}/connect-return`,
    appName,
    false,
  );
  return { url, finish: (raw) => openAnswer(raw, nonce, privateKey) };
}

// ---------- in a browser: redirect to ZK Store and back ----------

/** The one-time key of a redirect sign-in, kept in the tab while away. */
const REDIRECT_STORAGE = "desk-zk-connect";
const ANSWER_PREFIX = "#zk-store:";

/**
 * Leaves this page for ZK Store to sign in there; it comes back to this
 * page with the answer, which `finishRedirectSignIn` opens. The one-time
 * private key waits in `storage` (the tab's sessionStorage).
 */
export async function startRedirectSignIn(
  appUrl: string,
  appName: string,
  storage: Storage | null | undefined,
): Promise<void> {
  if (!storage) throw new Error("This browser can't keep the sign-in.");
  const returnTo = `${location.origin}${location.pathname}${location.search}`;
  const { url, nonce, privateKey } = await newRequest(
    appUrl,
    location.origin,
    returnTo,
    appName,
    true,
  );
  const privateJwk = await crypto.subtle.exportKey("jwk", privateKey);
  storage.setItem(REDIRECT_STORAGE, JSON.stringify({ nonce, privateJwk }));
  location.assign(url);
}

/** Whether this page was opened by ZK Store sending the user back. */
export function hasRedirectAnswer(): boolean {
  return (
    typeof location !== "undefined" && location.hash.startsWith(ANSWER_PREFIX)
  );
}

/**
 * On a page ZK Store sent the user back to: the vault key, or null when
 * there is no answer here. Cleans the address. Rejects when the user
 * declined or the answer is for another tab.
 */
export async function finishRedirectSignIn(
  storage: Storage | null | undefined,
): Promise<Uint8Array | null> {
  if (!hasRedirectAnswer()) return null;
  const raw = location.hash.slice(ANSWER_PREFIX.length);
  history.replaceState(null, "", `${location.pathname}${location.search}`);
  const pending = storage?.getItem(REDIRECT_STORAGE);
  storage?.removeItem(REDIRECT_STORAGE);
  if (!pending) throw new Error("No sign-in was started in this tab");
  const { nonce, privateJwk } = JSON.parse(pending);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    ECDH,
    false,
    ["deriveBits"],
  );
  return openAnswer(raw, nonce, privateKey);
}

/**
 * Opens the ZK Store sign-in in the system browser and resolves to the
 * vault key once the user approved there. Gives up after `timeoutMs` or
 * when `signal` aborts.
 */
export async function signInThroughBrowser(
  handoff: BrowserHandoff,
  appUrl: string,
  appName: string,
  signal?: AbortSignal,
  timeoutMs = 10 * 60 * 1000,
): Promise<Uint8Array> {
  const request = await newSignInRequest(appUrl, handoff.origin, appName);
  await handoff.open(request.url);
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (signal?.aborted) throw new Error("Sign-in cancelled.");
    const answer = await handoff.poll().catch(() => null);
    if (answer) return request.finish(answer);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("The sign-in in your browser timed out. Try again.");
}
