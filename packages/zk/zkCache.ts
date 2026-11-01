// Offline copy of a vault on this device, still encrypted: the tree is
// sealed with the vault key and file bodies are kept as the same ciphertext
// the server stores. Without the key it is as unreadable as the server copy.
import { decrypt, encrypt, type Tree } from "@nexys/zk-store";

const DB_NAME = "DeskZkCache";
const STORE = "items";

/** Swappable for tests (no IndexedDB there). */
export interface ZkCacheStore {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, value: Uint8Array): Promise<void>;
  delete(keys: string[]): Promise<void>;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE))
          request.result.createObjectStore(STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
  }
  return dbPromise;
}

function run<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request ? request.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

const indexedDbStore: ZkCacheStore = {
  async get(key) {
    const value = await run<Uint8Array>("readonly", (s) => s.get(key));
    return value ?? null;
  },
  async put(key, value) {
    await run("readwrite", (s) => s.put(value, key));
  },
  async delete(keys) {
    if (!keys.length) return;
    await run("readwrite", (s) => {
      keys.forEach((k) => s.delete(k));
    });
  },
};

/** An in-memory cache, for tests and browsers without IndexedDB. */
export function memoryCacheStore(): ZkCacheStore {
  const items = new Map<string, Uint8Array>();
  return {
    get: async (k) => items.get(k) ?? null,
    put: async (k, v) => void items.set(k, v),
    delete: async (ks) => ks.forEach((k) => items.delete(k)),
  };
}

export function defaultCacheStore(): ZkCacheStore {
  return typeof indexedDB === "undefined" ? memoryCacheStore() : indexedDbStore;
}

/** Cache failures (quota, private mode) never break the online path. */
const quietly = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export class ZkCache {
  constructor(
    private userKey: CryptoKey,
    private store: ZkCacheStore = defaultCacheStore(),
  ) {}

  /** Per vault, from a hash of its key (Web Crypto only, so it works offline). */
  private async treeKey(): Promise<string> {
    const raw = await crypto.subtle.exportKey("raw", this.userKey);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
    const hex = Array.from(hash.slice(0, 16), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    return `tree:${hex}`;
  }

  async saveTree(tree: Tree): Promise<void> {
    await quietly(
      (async () => {
        const data = new TextEncoder().encode(JSON.stringify(tree));
        const sealed = await encrypt(data.buffer as ArrayBuffer, this.userKey);
        await this.store.put(await this.treeKey(), sealed);
      })(),
    );
  }

  async loadTree(): Promise<Tree | null> {
    const sealed = await quietly(this.treeKey().then((k) => this.store.get(k)));
    if (!sealed) return null;
    try {
      const data = await decrypt(sealed, this.userKey);
      return JSON.parse(new TextDecoder().decode(data)) as Tree;
    } catch {
      return null;
    }
  }

  /** File ciphertext, exactly as on the server (bodies never change for an id). */
  saveBody(id: string, ciphertext: Uint8Array): Promise<unknown> {
    return quietly(this.store.put(`blob:${id}`, ciphertext));
  }

  loadBody(id: string): Promise<Uint8Array | null> {
    return quietly(this.store.get(`blob:${id}`));
  }

  dropBodies(ids: string[]): Promise<unknown> {
    return quietly(this.store.delete(ids.map((id) => `blob:${id}`)));
  }
}
