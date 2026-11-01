// An app's documents in the ZK Store vault: Cells keeps its spreadsheets
// there as .xlsx, Letter its documents as .docx. Each app lists the vault
// files it can open (wherever they are, so files uploaded in Drawers or on
// zk.nexys.io show up too) and saves into its own top-level folder.
//
// A saved document keeps a `docId` (the app's own id for it) on its tree
// entry, so every device finds and replaces the same file. A save writes a
// new body under a new file id and drops the old one: bodies never change for
// an id, which is what lets every device keep its encrypted offline copy.
import {
  deleteBlob,
  putBlob,
  syncOwnedShares,
  updateTree,
  type Tree,
  type TreeFile,
} from "@nexys/zk-store";
import { ZkCache, type ZkCacheStore } from "./zkCache";
import { readBody, readTree } from "./zkFiles";
import { zkSession } from "./zkSession";
import { fileBlobId, openBody, sealBody } from "./zkTree";

/** ZK Store's per-file upload limit. */
export const ZK_MAX_UPLOAD = 128 * 1024 * 1024;

export const VAULT_OFFLINE_MESSAGE =
  "You're offline. Saving to your vault resumes when you're back online.";

export interface LibraryOptions {
  /** The top-level folder new documents go in ("Cells", "Letters"). */
  folderName: string;
  /** File endings this app opens, lower case with the dot (".xlsx"). */
  extensions: string[];
}

/** A vault file this app can open. */
export interface VaultDoc {
  /** The tree's file id (changes on every save). */
  id: string;
  /** The app's id for the document (stable across saves and devices). */
  docId: string;
  name: string;
  size: number;
  updatedAt: number;
  mimeType?: string;
}

export interface SaveRequest {
  docId: string;
  /** File name, with its extension. */
  name: string;
  data: Blob;
}

type Entry = TreeFile & {
  mimeType?: string;
  modified?: number;
  docId?: string;
};

export function hasExtension(name: string, extensions: string[]): boolean {
  const lower = name.toLowerCase();
  return extensions.some((e) => lower.endsWith(e));
}

/** The files in a tree this app opens, newest first. */
export function libraryDocs(tree: Tree, options: LibraryOptions): VaultDoc[] {
  return Object.entries(tree.files)
    .filter(([, f]) => hasExtension(f.name, options.extensions))
    .map(([id, f]) => toDoc(id, f))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function toDoc(id: string, f: TreeFile): VaultDoc {
  const e = f as Entry;
  return {
    id,
    docId: e.docId ?? id,
    name: e.name,
    size: e.size,
    updatedAt: e.modified ?? e.uploaded,
    mimeType: e.mimeType,
  };
}

function findDoc(tree: Tree, docId: string): [string, Entry] | null {
  for (const [id, f] of Object.entries(tree.files)) {
    const e = f as Entry;
    if (e.docId === docId || (!e.docId && id === docId)) return [id, e];
  }
  return null;
}

/** A name not taken by another file in the folder: "Budget (2).xlsx". */
function freeName(
  tree: Tree,
  name: string,
  folder: string | undefined,
  self: string | null,
): string {
  const taken = new Set(
    Object.entries(tree.files)
      .filter(([id, f]) => id !== self && (f.folder ?? undefined) === folder)
      .map(([, f]) => f.name.toLowerCase()),
  );
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

export interface LibraryEnv {
  /** Start offline (the session has the key but no server session). */
  offline?: boolean;
  cacheStore?: ZkCacheStore;
}

export class ZkLibrary {
  private cache: ZkCache;
  private offline: boolean;

  constructor(
    private userKey: CryptoKey,
    private options: LibraryOptions,
    env: LibraryEnv = {},
  ) {
    this.cache = new ZkCache(userKey, env.cacheStore);
    this.offline = !!env.offline;
  }

  isOffline(): boolean {
    return this.offline;
  }

  private async tree(): Promise<Tree> {
    const result = await readTree(this.userKey, this.cache, this.offline);
    this.offline = result.offline;
    return result.tree;
  }

  /** The documents this app can open: from the server, or this device's copy offline. */
  async list(): Promise<VaultDoc[]> {
    return libraryDocs(await this.tree(), this.options);
  }

  /** Read one document. Null when it's gone, or offline and never opened here. */
  async open(
    fileId: string,
  ): Promise<{ doc: VaultDoc; data: ArrayBuffer } | null> {
    const tree = await this.tree();
    const entry = tree.files[fileId];
    if (!entry) return null;
    const doc = toDoc(fileId, entry);
    const ciphertext = await readBody(fileId, this.cache, this.offline);
    if (!ciphertext) return null;
    return {
      doc,
      data: await openBody(ciphertext, entry.wrappedFileKey, this.userKey),
    };
  }

  /**
   * Save a document, replacing the vault file that has the same `docId`
   * (where it is, under its folder) or adding it to the app's folder.
   */
  async save(request: SaveRequest): Promise<VaultDoc> {
    if (this.offline) throw new Error(VAULT_OFFLINE_MESSAGE);
    if (request.data.size > ZK_MAX_UPLOAD)
      throw new Error("Files over 128 MB can't go in a vault");
    const { ciphertext, wrappedFileKey } = await sealBody(
      request.data,
      this.userKey,
    );
    const id = crypto.randomUUID();
    // Made once, outside the change: updateTree may run it again on a conflict
    const newFolderId = crypto.randomUUID();
    const now = Date.now();
    await putBlob(fileBlobId(id), ciphertext);
    await this.cache.saveBody(id, ciphertext);

    let saved: Tree | null = null;
    let replaced: string | null = null;
    let written: Entry | null = null;
    try {
      await updateTree(this.userKey, (tree) => {
        tree.folders ??= {};
        const existing = findDoc(tree, request.docId);
        replaced = existing?.[0] ?? null;
        let folder = existing?.[1].folder;
        if (!existing) {
          const name = this.options.folderName.toLowerCase();
          folder = Object.entries(tree.folders).find(
            ([, f]) => !f.parent && f.name.toLowerCase() === name,
          )?.[0];
          if (!folder) {
            folder = newFolderId;
            tree.folders[folder] = {
              name: this.options.folderName,
              parent: null,
              created: now,
            };
          }
        }
        if (folder && !tree.folders[folder]) folder = undefined;
        const entry: Entry = {
          name: freeName(tree, request.name, folder, replaced),
          size: request.data.size,
          uploaded: existing?.[1].uploaded ?? now,
          wrappedFileKey,
          modified: now,
          docId: request.docId,
          ...(request.data.type ? { mimeType: request.data.type } : {}),
          ...(folder ? { folder } : {}),
        };
        if (replaced) delete tree.files[replaced];
        tree.files[id] = entry;
        written = entry;
        saved = tree;
      });
    } catch (e) {
      // The tree never listed it: don't leave an orphan body behind
      void deleteBlob(fileBlobId(id)).catch(() => {});
      void this.cache.dropBodies([id]);
      throw e;
    }
    if (saved) await this.cache.saveTree(saved);
    if (replaced && replaced !== id) {
      const old = replaced;
      void deleteBlob(fileBlobId(old)).catch(() => {});
      void this.cache.dropBodies([old]);
    }
    void syncOwnedShares(this.userKey).catch(() => {});
    return toDoc(id, written!);
  }

  /** Delete a vault file (the tree first, then its body). */
  async remove(fileId: string): Promise<void> {
    if (this.offline) throw new Error(VAULT_OFFLINE_MESSAGE);
    let saved: Tree | null = null;
    await updateTree(this.userKey, (tree) => {
      delete tree.files[fileId];
      saved = tree;
    });
    if (saved) await this.cache.saveTree(saved);
    await deleteBlob(fileBlobId(fileId)).catch(() => {});
    await this.cache.dropBodies([fileId]);
    void syncOwnedShares(this.userKey).catch(() => {});
  }
}

/** The library on the shared vault session, or null while locked. */
export function sessionLibrary(options: LibraryOptions): ZkLibrary | null {
  const userKey = zkSession.getUserKey();
  if (!userKey) return null;
  return new ZkLibrary(userKey, options, { offline: !zkSession.getVault() });
}
