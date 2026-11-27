// A ZK Store test bed: an in-memory fake server and "devices" (browser
// profiles with their own storage) running the real SDK against it.
import {
  ZkSession,
  type SessionChannel,
  type SessionMessage,
} from "../packages/zk/zkSession";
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
  device(
    local?: Storage,
    session?: Storage,
    webauthn?: WebAuthnApi,
    channel?: SessionChannel | null,
  ): ZkSession;
}

export function zkTestbed(): ZkTestbed {
  const bed: ZkTestbed = {
    server: fakeZkServer(),
    reset() {
      bed.server = fakeZkServer();
    },
    device(
      local = memoryStorage(),
      session = memoryStorage(),
      webauthn,
      channel = null,
    ) {
      return new ZkSession({
        wasm: () => zkWasm,
        fetch: bed.server.fetch,
        local,
        session,
        webauthn,
        channel,
      });
    },
  };
  return bed;
}

/**
 * A BroadcastChannel stand-in: pages on one origin, each with its own end.
 * Like the real one, a message reaches every other end, a moment later.
 */
export function sessionChannels() {
  const ends = new Set<{
    listeners: ((e: { data: unknown }) => void)[];
  }>();
  return {
    /** Every message sent, oldest first. */
    sent: [] as SessionMessage[],
    end(): SessionChannel & { close(): void } {
      const self = { listeners: [] as ((e: { data: unknown }) => void)[] };
      ends.add(self);
      const sent = this.sent;
      return {
        postMessage(message) {
          sent.push(message);
          const data = structuredClone(message);
          for (const other of ends)
            if (other !== self)
              setTimeout(() => other.listeners.forEach((l) => l({ data })));
        },
        addEventListener(_type, listener) {
          self.listeners.push(listener);
        },
        close() {
          ends.delete(self);
        },
      };
    },
  };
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
