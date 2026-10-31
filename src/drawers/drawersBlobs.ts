// File bodies live in IndexedDB so Drawers is not limited by the ~5 MB
// localStorage quota and binary files (xlsx, pdf, zip…) survive intact.
// Metadata stays in localStorage (see drawersStore).

const DB_NAME = "DeskDrawers";
const STORE = "blobs";

export const DRAWERS_META_KEY = "drawers-files";
/** Which storage Drawers uses on this device: unset (this browser) or "zk". */
export const DRAWERS_BACKEND_KEY = "drawers-backend";

export function savedBackend(): "local" | "zk" {
  try {
    return localStorage.getItem(DRAWERS_BACKEND_KEY) === "zk" ? "zk" : "local";
  } catch {
    return "local";
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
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

export function putBlob(id: string, blob: Blob): Promise<unknown> {
  return run("readwrite", (store) => store.put(blob, id));
}

export async function getBlob(id: string): Promise<Blob | null> {
  const result = await run<Blob>("readonly", (store) => store.get(id));
  return result ?? null;
}

export function deleteBlobs(ids: string[]): Promise<unknown> {
  if (ids.length === 0) return Promise.resolve();
  return run("readwrite", (store) => {
    ids.forEach((id) => store.delete(id));
  });
}

/**
 * Read a Drawers file (name + body) from another app, e.g. Cells opening a
 * spreadsheet. Reads storage directly so it doesn't need the Drawers store.
 */
export async function readDrawersFile(id: string): Promise<File | null> {
  if (savedBackend() === "zk") {
    const { readVaultFile } = await import("./drawersZk");
    return readVaultFile(id);
  }
  try {
    const files = JSON.parse(
      localStorage.getItem(DRAWERS_META_KEY) || "[]",
    ) as Array<{
      id: string;
      name: string;
      mimeType?: string;
    }>;
    const meta = files.find((f) => f.id === id);
    if (!meta) return null;
    const blob = await getBlob(id);
    if (!blob) return null;
    return new File([blob], meta.name, { type: meta.mimeType || blob.type });
  } catch (e) {
    console.error("Failed to read Drawers file:", e);
    return null;
  }
}
