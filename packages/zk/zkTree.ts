// Mirrors a flat list of files and folders onto a ZK Store vault tree.
//
// The vault tree (decrypted JSON) holds folders and files with wrapped keys.
// Apps keep their own flat list in memory and hand every new snapshot to
// `applySnapshotDiff`, which replays only what changed onto the newest tree.
// That keeps edits from other devices (or the zk.nexys.io web app) that
// landed in between, since `updateTree` retries on conflicts.
import {
  decrypt,
  encrypt,
  generateKey,
  importKey,
  toBase64,
  unwrapKey,
  wrapKey,
  type Tree,
  type TreeFile,
  type TreeFolder,
} from "@nexys/zk-store";

/** One file or folder as an app sees it. Drawers' `DriveFile` has this shape. */
export interface ZkEntry {
  id: string;
  name: string;
  type: "file" | "folder";
  parentId: string | null;
  mimeType?: string;
  size?: number;
  createdAt: number;
  updatedAt: number;
  /** In the Trash since then (Drawers). */
  trashedAt?: number;
}

// Extra fields this client keeps next to the SDK's own. The zk.nexys.io web
// app ignores them and keeps them when it rewrites an entry.
type FileExtras = { mimeType?: string; modified?: number; trashed?: number };
type FolderExtras = { modified?: number; trashed?: number };

/**
 * Base64 without the WASM module, so reading cached files works offline even
 * when the crypto WASM couldn't load (encryption itself is Web Crypto).
 */
export function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The blob id the SDK stores a file's ciphertext under. */
export const fileBlobId = (id: string) => `file_${id}`;

export function treeToEntries(tree: Tree): ZkEntry[] {
  const entries: ZkEntry[] = [];
  for (const [id, f] of Object.entries(tree.folders ?? {})) {
    const extra = f as TreeFolder & FolderExtras;
    entries.push({
      id,
      name: f.name,
      type: "folder",
      parentId: f.parent ?? null,
      createdAt: f.created,
      updatedAt: extra.modified ?? f.created,
      ...(extra.trashed ? { trashedAt: extra.trashed } : {}),
    });
  }
  for (const [id, f] of Object.entries(tree.files)) {
    const extra = f as TreeFile & FileExtras;
    entries.push({
      id,
      name: f.name,
      type: "file",
      parentId: f.folder ?? null,
      mimeType: extra.mimeType,
      size: f.size,
      createdAt: f.uploaded,
      updatedAt: extra.modified ?? f.uploaded,
      ...(extra.trashed ? { trashedAt: extra.trashed } : {}),
    });
  }
  return entries;
}

/** Whether a file is in Drawers' Trash, itself or through a folder above it. */
export function isTrashedFile(tree: Tree, id: string): boolean {
  const file = tree.files[id] as (TreeFile & FileExtras) | undefined;
  if (!file) return false;
  if (file.trashed) return true;
  const seen = new Set<string>();
  let folderId = file.folder;
  while (folderId && !seen.has(folderId)) {
    seen.add(folderId);
    const folder = tree.folders?.[folderId] as
      (TreeFolder & FolderExtras) | undefined;
    if (!folder) return false;
    if (folder.trashed) return true;
    folderId = folder.parent ?? undefined;
  }
  return false;
}

/** Wrapped file keys by file id, needed to decrypt bodies. */
export function wrappedKeys(tree: Tree): Map<string, string> {
  return new Map(
    Object.entries(tree.files).map(([id, f]) => [id, f.wrappedFileKey]),
  );
}

function same(a: ZkEntry, b: ZkEntry): boolean {
  return (
    a.name === b.name &&
    a.parentId === b.parentId &&
    a.updatedAt === b.updatedAt &&
    a.size === b.size &&
    a.mimeType === b.mimeType &&
    a.trashedAt === b.trashedAt
  );
}

export interface SnapshotDiff {
  upserts: ZkEntry[];
  removed: string[];
}

export function diffSnapshots(
  before: readonly ZkEntry[],
  after: readonly ZkEntry[],
): SnapshotDiff {
  const old = new Map(before.map((e) => [e.id, e]));
  const upserts = after.filter((e) => {
    const prev = old.get(e.id);
    return !prev || !same(prev, e);
  });
  const now = new Set(after.map((e) => e.id));
  const removed = before.filter((e) => !now.has(e.id)).map((e) => e.id);
  return { upserts, removed };
}

/**
 * Apply a diff to a tree in place. New files need their wrapped key in
 * `keys`; files without one (and no existing tree entry) are skipped.
 */
export function applyDiff(
  tree: Tree,
  diff: SnapshotDiff,
  keys: ReadonlyMap<string, string>,
): void {
  tree.folders ??= {};
  for (const id of diff.removed) {
    delete tree.files[id];
    delete tree.folders[id];
  }
  for (const e of diff.upserts) {
    if (e.type === "folder") {
      const folder: TreeFolder & FolderExtras = {
        ...tree.folders[e.id],
        name: e.name,
        parent: e.parentId,
        created: tree.folders[e.id]?.created ?? e.createdAt,
        modified: e.updatedAt,
      };
      if (e.trashedAt) folder.trashed = e.trashedAt;
      else delete folder.trashed;
      tree.folders[e.id] = folder;
    } else {
      const existing = tree.files[e.id];
      const wrappedFileKey = keys.get(e.id) ?? existing?.wrappedFileKey;
      if (!wrappedFileKey) continue;
      const file: TreeFile & FileExtras = {
        ...existing,
        name: e.name,
        size: e.size ?? existing?.size ?? 0,
        uploaded: existing?.uploaded ?? e.createdAt,
        wrappedFileKey,
        modified: e.updatedAt,
        ...(e.mimeType ? { mimeType: e.mimeType } : {}),
      };
      if (e.trashedAt) file.trashed = e.trashedAt;
      else delete file.trashed;
      if (e.parentId) file.folder = e.parentId;
      else delete file.folder;
      tree.files[e.id] = file;
    }
  }
  // Files whose folder is gone (deleted on another device) move to the top
  // level instead of disappearing from every listing
  for (const f of Object.values(tree.files))
    if (f.folder && !tree.folders[f.folder]) delete f.folder;
  for (const f of Object.values(tree.folders))
    if (f.parent && !tree.folders[f.parent]) f.parent = null;
}

/** Encrypt a body with a fresh file key. Returns the ciphertext and the key wrapped by the vault key. */
export async function sealBody(
  data: Blob | ArrayBuffer,
  userKey: CryptoKey,
): Promise<{ ciphertext: Uint8Array; wrappedFileKey: string }> {
  const plaintext = data instanceof Blob ? await data.arrayBuffer() : data;
  const fileKey = generateKey();
  const ciphertext = await encrypt(plaintext, await importKey(fileKey));
  const wrappedFileKey = toBase64(await wrapKey(fileKey, userKey));
  return { ciphertext, wrappedFileKey };
}

export async function openBody(
  ciphertext: Uint8Array,
  wrappedFileKey: string,
  userKey: CryptoKey,
): Promise<ArrayBuffer> {
  const fileKey = await importKey(
    await unwrapKey(decodeBase64(wrappedFileKey), userKey),
  );
  return decrypt(ciphertext, fileKey);
}
