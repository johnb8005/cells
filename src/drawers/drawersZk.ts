// Drawers on a ZK Store vault: folders and files are the vault's own tree,
// bodies are encrypted in the browser before upload. Everything uploaded
// here also shows up in the zk.nexys.io web app, and the other way round.
import {
  deleteBlob,
  getBlob,
  loadTree,
  putBlob,
  syncOwnedShares,
  updateTree,
  type Vault,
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
import type { DrawersPersistence } from "./drawersStore";
import type { DriveFile } from "./types";
import { zkSession } from "../zk/zkSession";

/** ZK Store's per-file upload limit. */
export const ZK_MAX_UPLOAD = 128 * 1024 * 1024;

type Prefs = Pick<DrawersPersistence, "loadPrefs" | "savePrefs">;

export function zkPersistence(vault: Vault, prefs: Prefs): DrawersPersistence {
  const userKey = vault.userKey;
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

  return {
    kind: "zk",
    newId: () => crypto.randomUUID(),

    async loadMeta() {
      await queue;
      const tree = await loadTree(userKey);
      keys = new Map([...keys, ...wrappedKeys(tree)]);
      synced = treeToEntries(tree) as DriveFile[];
      return clone(synced);
    },

    saveMeta(files) {
      const after = clone(files);
      return enqueue(async () => {
        const diff = diffSnapshots(synced, after);
        if (!diff.upserts.length && !diff.removed.length) return;
        await updateTree(userKey, (tree) => applyDiff(tree, diff, keys));
        synced = after;
        // Keep share links in step with renames, moves and deletes
        void syncOwnedShares(userKey).catch(() => {});
      });
    },

    // Only the preferences come from `prefs` (view and sort stay per device)
    loadPrefs: () => prefs.loadPrefs(),
    savePrefs: (p) => prefs.savePrefs(p),

    async putBlob(id, blob) {
      if (blob.size > ZK_MAX_UPLOAD)
        throw new Error("Files over 128 MB can't go in a vault");
      const { ciphertext, wrappedFileKey } = await sealBody(blob, userKey);
      await putBlob(fileBlobId(id), ciphertext);
      keys.set(id, wrappedFileKey);
    },

    async getBlob(id) {
      let wrapped = keys.get(id);
      if (!wrapped) {
        keys = new Map([...keys, ...wrappedKeys(await loadTree(userKey))]);
        wrapped = keys.get(id);
      }
      if (!wrapped) return null;
      const ciphertext = await getBlob(fileBlobId(id));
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
        for (const id of ids) keys.delete(id);
      });
    },
  };
}

/**
 * Read one vault file for another app (Cells opening a spreadsheet). Uses the
 * key this tab or device kept, so it works right after leaving Drawers.
 */
export async function readVaultFile(id: string): Promise<File | null> {
  try {
    if (!(await zkSession.restore())) return null;
    const vault = zkSession.getVault()!;
    const tree = await loadTree(vault.userKey);
    const meta = tree.files[id] as (typeof tree.files)[string] & {
      mimeType?: string;
    };
    if (!meta) return null;
    const ciphertext = await getBlob(fileBlobId(id));
    if (!ciphertext) return null;
    const data = await openBody(ciphertext, meta.wrappedFileKey, vault.userKey);
    return new File([data], meta.name, { type: meta.mimeType ?? "" });
  } catch (e) {
    console.error("Failed to read vault file:", e);
    return null;
  }
}
