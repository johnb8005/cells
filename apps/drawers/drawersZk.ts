// Drawers on a ZK Store vault: folders and files are the vault's own tree,
// bodies are encrypted in the browser before upload. Everything uploaded
// here also shows up in the zk.nexys.io web app, and the other way round.
//
// Offline, Drawers shows the vault as last synced on this device (an
// encrypted copy in IndexedDB) and any file opened or uploaded here before.
// Changes pause until the server is reachable again.
import {
  deleteBlob,
  downloadSharedFile,
  joinedShareKey,
  leaveShare,
  loadTree,
  openJoinedShare,
  putBlob,
  syncOwnedShares,
  updateTree,
  type ShareManifest,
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
} from "@desk/zk/zkTree";
import { ZkCache, type ZkCacheStore } from "@desk/zk/zkCache";
import { readBody, readTree } from "@desk/zk/zkFiles";
import { isNetworkError } from "@desk/zk/zkSession";
import { parseSharedFileId, sharedFileId } from "@desk/zk/zkShares";
import type { DrawersPersistence } from "./drawersStore";
import { resolveMimeType } from "./drawersUtils";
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

  /** Shared with me as last listed: each file's share and manifest. */
  let shared = new Map<
    string,
    { shareId: string; uuid: string; manifest: ShareManifest; file: DriveFile }
  >();

  const sharedBody = async (id: string): Promise<Blob | null> => {
    const ids = parseSharedFileId(id);
    if (!ids) return null;
    if (offline) throw offlineError();
    const tree = await loadTree(userKey);
    const share = tree.sharedWithMe?.[ids.shareId];
    if (!share) return null;
    const key = await joinedShareKey(share, userKey);
    // The manifest as listed, or the latest when the list is older
    let manifest = shared.get(id)?.manifest;
    if (!manifest?.files[ids.uuid])
      manifest = (await openJoinedShare(userKey, share, ids.shareId)).manifest;
    const { data } = await downloadSharedFile(
      ids.shareId,
      key,
      ids.uuid,
      manifest,
    );
    const file = shared.get(id)?.file;
    return new Blob([data], { type: file ? resolveMimeType(file) : "" });
  };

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

    async loadShared() {
      if (offline) throw offlineError();
      const tree = await loadTree(userKey);
      const next = new Map<
        string,
        {
          shareId: string;
          uuid: string;
          manifest: ShareManifest;
          file: DriveFile;
        }
      >();
      await Promise.all(
        Object.entries(tree.sharedWithMe ?? {}).map(async ([shareId, s]) => {
          let manifest: ShareManifest;
          try {
            manifest = (await openJoinedShare(userKey, s, shareId)).manifest;
          } catch (e) {
            // Removed by the owner, or the share was stopped: leave it out
            if (isNetworkError(e)) throw e;
            return;
          }
          for (const [uuid, f] of Object.entries(manifest.files)) {
            const id = sharedFileId(shareId, uuid);
            const file: DriveFile = {
              id,
              name: f.name,
              type: "file",
              mimeType: resolveMimeType({ name: f.name }),
              size: f.size,
              parentId: null,
              createdAt: f.uploaded,
              updatedAt: f.uploaded,
              sharedBy: manifest.ownerName || s.ownerName || "Someone",
            };
            next.set(id, { shareId, uuid, manifest, file });
          }
        }),
      );
      shared = next;
      return [...next.values()].map((v) => ({ ...v.file }));
    },

    async leaveShared(id) {
      if (offline) throw offlineError();
      const ids = parseSharedFileId(id);
      if (!ids) return;
      const tree = await loadTree(userKey);
      const share = tree.sharedWithMe?.[ids.shareId];
      if (share) await leaveShare(userKey, ids.shareId, share);
    },

    async getBlob(id) {
      if (parseSharedFileId(id)) return sharedBody(id);
      let wrapped = keys.get(id);
      if (!wrapped && !offline) {
        keys = new Map([...keys, ...wrappedKeys(await loadTree(userKey))]);
        wrapped = keys.get(id);
      }
      if (!wrapped) return null;
      const ciphertext = await readBody(id, cache, offline);
      if (!ciphertext) return null;
      const data = await openBody(ciphertext, wrapped, userKey);
      const file = synced.find((f) => f.id === id);
      const type = file ? resolveMimeType(file) : "";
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
