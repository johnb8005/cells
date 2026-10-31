// Drawers on a ZK Store vault: folders and files are the vault's own tree,
// bodies are encrypted in the browser before upload. Everything uploaded
// here also shows up in the zk.nexys.io web app, and the other way round.
//
// Offline, Drawers shows the vault as last synced on this device (an
// encrypted copy in IndexedDB) and any file opened or uploaded here before.
// Changes pause until the server is reachable again.
import {
  deleteBlob,
  getBlob,
  loadTree,
  putBlob,
  syncOwnedShares,
  updateTree,
  type Tree,
} from "@nexys/zk-store";
import {
  applyDiff,
  diffSnapshots,
  fileBlobId,
  openBody,
  sealBody,
  treeToEntries,
  wrappedKeys,
} from "../zk/zkTree";
import { ZkCache, type ZkCacheStore } from "../zk/zkCache";
import { isNetworkError, zkSession } from "../zk/zkSession";
import type { DrawersPersistence } from "./drawersStore";
import type { DriveFile } from "./types";

/** ZK Store's per-file upload limit. */
export const ZK_MAX_UPLOAD = 128 * 1024 * 1024;

export const OFFLINE_MESSAGE =
  "You're offline. Changes to your vault are paused until you're back online.";

type Prefs = Pick<DrawersPersistence, "loadPrefs" | "savePrefs">;

export interface ZkPersistenceOptions {
  /** Start offline (the session has the key but no server session). */
  offline?: boolean;
  cacheStore?: ZkCacheStore;
}

/** The tree from the server (cached for offline), or the cached one when unreachable. */
async function readTree(
  userKey: CryptoKey,
  cache: ZkCache,
  offline: boolean,
): Promise<{ tree: Tree; offline: boolean }> {
  if (!offline) {
    try {
      const tree = await loadTree(userKey);
      await cache.saveTree(tree);
      return { tree, offline: false };
    } catch (e) {
      if (!isNetworkError(e)) throw e;
    }
  }
  const cached = await cache.loadTree();
  if (!cached)
    throw new Error(
      "You're offline, and this vault hasn't been opened on this device yet.",
    );
  return { tree: cached, offline: true };
}

/** A body: this device's copy first, else the server's (then kept for offline). */
async function readBody(
  id: string,
  cache: ZkCache,
  offline: boolean,
): Promise<Uint8Array | null> {
  const cached = await cache.loadBody(id);
  if (cached || offline) return cached;
  const ciphertext = await getBlob(fileBlobId(id));
  if (ciphertext) await cache.saveBody(id, ciphertext);
  return ciphertext;
}

export function zkPersistence(
  userKey: CryptoKey,
  prefs: Prefs,
  options: ZkPersistenceOptions = {},
): DrawersPersistence {
  const cache = new ZkCache(userKey, options.cacheStore);
  let offline = !!options.offline;
  /** The list as last written to (or read from) the vault. */
  let synced: DriveFile[] = [];
  /** Wrapped keys of every file this page knows, including uploads not in the tree yet. */
  let keys = new Map<string, string>();
  /** Tree writes run one at a time, in order. */
  let queue: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task);
    queue = next.catch(() => {});
    return next;
  };

  const clone = (files: DriveFile[]) =>
    files.map((f) => {
      const { content: _legacy, ...rest } = f;
      return { ...rest };
    });

  const offlineError = () => new Error(OFFLINE_MESSAGE);

  return {
    kind: "zk",
    newId: () => crypto.randomUUID(),
    isOffline: () => offline,

    async loadMeta() {
      await queue;
      // Without a server session (opened offline) only the cache can answer;
      // otherwise try the server on every load and fall back when unreachable
      const result = await readTree(userKey, cache, !!options.offline);
      offline = result.offline;
      keys = new Map([...keys, ...wrappedKeys(result.tree)]);
      synced = treeToEntries(result.tree) as DriveFile[];
      return clone(synced);
    },

    saveMeta(files) {
      const after = clone(files);
      return enqueue(async () => {
        const diff = diffSnapshots(synced, after);
        if (!diff.upserts.length && !diff.removed.length) return;
        if (offline) throw offlineError();
        let tree: Tree | null = null;
        await updateTree(userKey, (t) => {
          applyDiff(t, diff, keys);
          tree = t;
        });
        synced = after;
        if (tree) await cache.saveTree(tree);
        // Keep share links in step with renames, moves and deletes
        void syncOwnedShares(userKey).catch(() => {});
      });
    },

    // Only the preferences come from `prefs` (view and sort stay per device)
    loadPrefs: () => prefs.loadPrefs(),
    savePrefs: (p) => prefs.savePrefs(p),

    async putBlob(id, blob) {
      if (offline) throw offlineError();
      if (blob.size > ZK_MAX_UPLOAD)
        throw new Error("Files over 128 MB can't go in a vault");
      const { ciphertext, wrappedFileKey } = await sealBody(blob, userKey);
      await putBlob(fileBlobId(id), ciphertext);
      keys.set(id, wrappedFileKey);
      // Uploads made here open offline too
      await cache.saveBody(id, ciphertext);
    },

    async getBlob(id) {
      let wrapped = keys.get(id);
      if (!wrapped && !offline) {
        keys = new Map([...keys, ...wrappedKeys(await loadTree(userKey))]);
        wrapped = keys.get(id);
      }
      if (!wrapped) return null;
      const ciphertext = await readBody(id, cache, offline);
      if (!ciphertext) return null;
      const data = await openBody(ciphertext, wrapped, userKey);
      const type = synced.find((f) => f.id === id)?.mimeType ?? "";
      return new Blob([data], { type });
    },

    deleteBlobs(ids) {
      // After the tree no longer lists them, so no device sees a file without a body
      return enqueue(async () => {
        // If the tree write failed the files are still listed: keep their bodies
        const listed = new Set(synced.map((f) => f.id));
        ids = ids.filter((id) => !listed.has(id));
        await Promise.all(
          ids.map((id) => deleteBlob(fileBlobId(id)).catch(() => {})),
        );
        await cache.dropBodies(ids);
        for (const id of ids) keys.delete(id);
      });
    },
  };
}

/**
 * Read one vault file for another app (Cells opening a spreadsheet). Uses the
 * key this tab or device kept, so it works right after leaving Drawers, and
 * offline for files this device has opened before.
 */
export async function readVaultFile(id: string): Promise<File | null> {
  try {
    if (!(await zkSession.restore())) return null;
    const userKey = zkSession.getUserKey()!;
    const offline = zkSession.getState().offline;
    const cache = new ZkCache(userKey);
    const { tree, offline: noServer } = await readTree(userKey, cache, offline);
    const meta = tree.files[id] as (typeof tree.files)[string] & {
      mimeType?: string;
    };
    if (!meta) return null;
    const ciphertext = await readBody(id, cache, noServer);
    if (!ciphertext) return null;
    const data = await openBody(ciphertext, meta.wrappedFileKey, userKey);
    return new File([data], meta.name, { type: meta.mimeType ?? "" });
  } catch (e) {
    console.error("Failed to read vault file:", e);
    return null;
  }
}
