// A ZK Store test bed: an in-memory fake server and "devices" (browser
// profiles with their own storage) running the real SDK against it.
import { ZkSession } from "../packages/zk/zkSession";
import type { WebAuthnApi } from "../packages/zk/zkPasskey";
import { fakeZkServer, type FakeZkServer } from "./fakeZkServer";

export const zkWasm = await Bun.file(
  "node_modules/@nexys/zk-store-crypto/pkg/zk_store_crypto_bg.wasm",
).arrayBuffer();

export function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
    clear: () => items.clear(),
    key: (i) => [...items.keys()][i] ?? null,
    get length() {
      return items.size;
    },
  };
}

export interface ZkTestbed {
  server: FakeZkServer;
  /** A fresh server; call before each test. */
  reset(): void;
  /** A browser profile: its own storage, talking to the shared fake server. */
  device(local?: Storage, session?: Storage, webauthn?: WebAuthnApi): ZkSession;
}

export function zkTestbed(): ZkTestbed {
  const bed: ZkTestbed = {
    server: fakeZkServer(),
    reset() {
      bed.server = fakeZkServer();
    },
    device(local = memoryStorage(), session = memoryStorage(), webauthn) {
      return new ZkSession({
        wasm: () => zkWasm,
        fetch: bed.server.fetch,
        local,
        session,
        webauthn,
      });
    },
  };
  return bed;
}

/** Whether the bytes contain this text in clear. */
export function contains(haystack: Uint8Array, needle: string): boolean {
  const n = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= haystack.length - n.length; i++) {
    for (let j = 0; j < n.length; j++)
      if (haystack[i + j] !== n[j]) continue outer;
    return true;
  }
  return false;
}
