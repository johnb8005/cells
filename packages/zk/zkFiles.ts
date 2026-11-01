// Reading a vault's tree and file bodies, server first with this device's
// encrypted copy as the fallback. Shared by Drawers and by apps that open a
// Drawers vault file (Cells).
import { getBlob, loadTree, type Tree } from "@nexys/zk-store";
import { ZkCache } from "./zkCache";
import { isNetworkError, zkSession } from "./zkSession";
import { fileBlobId, openBody } from "./zkTree";

/** The tree from the server (cached for offline), or the cached one when unreachable. */
export async function readTree(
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
export async function readBody(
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
