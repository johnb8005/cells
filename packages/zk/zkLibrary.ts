// An app's documents in the ZK Store vault: Cells keeps its spreadsheets
// there as .xlsx, Letter its documents as .docx. Each app lists the vault
// files it can open (wherever they are, so files uploaded in Drawers or on
// zk.nexys.io show up too) and saves into its own top-level folder.
//
// A saved document keeps a `docId` (the app's own id for it) on its tree
// entry, so every device finds and replaces the same file. A save writes a
// new body under a new file id and drops the old one: bodies never change for
// an id, which is what lets every device keep its encrypted offline copy.
//
// Shared documents are the exception (see zkShares.ts): a shared file keeps
// its id, its body is replaced in place, and every save checks it starts
// from the newest version. Documents other vaults shared with this one are
// listed too, under ids like "shared:{share}:{file}".
import {
  AccessRemovedError,
  ConflictError,
  deleteBlob,
  downloadSharedFile,
  encrypt,
  getBlobVersioned,
  importKey,
  joinedShareKey,
  leaveShare,
  openJoinedShare,
  putBlob,
  saveSharedFile,
  syncOwnedShares,
  unwrapKey,
  updateTree,
  type Tree,
  type TreeFile,
} from "@nexys/zk-store";
import { ZkCache, type ZkCacheStore } from "./zkCache";
import { readBody, readTree } from "./zkFiles";
import { zkSession } from "./zkSession";
import {
  decodeBase64,
  fileBlobId,
  isTrashedFile,
  openBody,
  sealBody,
} from "./zkTree";
import {
  CONFLICT_MESSAGE,
  defaultStorage,
  ownedShareOf,
  parseSharedDocId,
  parseSharedFileId,
  REOPEN_MESSAGE,
  sharedDocId,
  sharedFileId,
  VersionStore,
} from "./zkShares";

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
  /** When it first went in the vault (or the time the app gave for it). */
  createdAt?: number;
  mimeType?: string;
  /** This vault shares it with others. */
  shared?: boolean;
  /** Shared with this vault by someone else: their name. */
  sharedBy?: string;
  /** Shared with this vault to view only: opens as a copy. */
  readOnly?: boolean;
}

export interface SaveRequest {
  docId: string;
  /** File name, with its extension. */
  name: string;
  data: Blob;
  /** For a new file, when the document was made (defaults to now). */
  createdAt?: number;
  /**
   * When someone saved a newer version of a shared document, save over it
   * anyway. Only right while editing live, when this copy already has
   * everyone's changes.
   */
  overwrite?: boolean;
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
    .filter(
      ([id, f]) =>
        hasExtension(f.name, options.extensions) && !isTrashedFile(tree, id),
    )
    .map(([id, f]) => toDoc(id, f, tree))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

function toDoc(id: string, f: TreeFile, tree?: Tree): VaultDoc {
  const e = f as Entry;
  return {
    id,
    docId: e.docId ?? id,
    name: e.name,
    size: e.size,
    updatedAt: e.modified ?? e.uploaded,
    createdAt: e.uploaded,
    mimeType: e.mimeType,
    ...(tree && ownedShareOf(tree, id) ? { shared: true } : {}),
  };
}

/** Server ETag of a body: the quoted hex SHA-256 of its bytes. */
async function etagOf(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  const hex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return `"${hex}"`;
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
  /** Where the last version read of each shared file is kept. */
  storage?: Storage | null;
}

/**
 * Saves on top of whatever is newest, a few times over if others keep
 * saving in between (everyone editing live autosaves the same document).
 */
async function overwriting(attempt: () => Promise<void>): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      return await attempt();
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      if (i >= 4) throw new Error(CONFLICT_MESSAGE);
      await new Promise((r) =>
        setTimeout(r, 150 + Math.random() * 400 * (i + 1)),
      );
    }
  }
}

export class ZkLibrary {
  private cache: ZkCache;
  private offline: boolean;
  private versions: VersionStore;

  constructor(
    private userKey: CryptoKey,
    private options: LibraryOptions,
    env: LibraryEnv = {},
  ) {
    this.cache = new ZkCache(userKey, env.cacheStore);
    this.offline = !!env.offline;
    this.versions = new VersionStore(
      env.storage !== undefined ? env.storage : defaultStorage(),
    );
  }

  isOffline(): boolean {
    return this.offline;
  }

  private async tree(): Promise<Tree> {
    const result = await readTree(this.userKey, this.cache, this.offline);
    this.offline = result.offline;
    return result.tree;
  }

  /**
   * The documents this app can open: from the server, or this device's copy
   * offline. Online, documents others shared with this vault come after its
   * own.
   */
  async list(): Promise<VaultDoc[]> {
    const tree = await this.tree();
    const own = libraryDocs(tree, this.options);
    if (this.offline) return own;
    return [...own, ...(await this.sharedWithMe(tree))];
  }

  /** The documents other vaults shared with this one, that this app opens. */
  private async sharedWithMe(tree: Tree): Promise<VaultDoc[]> {
    const lists = await Promise.all(
      Object.entries(tree.sharedWithMe ?? {}).map(async ([shareId, share]) => {
        try {
          const info = await openJoinedShare(this.userKey, share, shareId);
          return Object.entries(info.manifest.files)
            .filter(([, f]) => hasExtension(f.name, this.options.extensions))
            .map(([uuid, f]): VaultDoc => ({
              id: sharedFileId(shareId, uuid),
              docId: sharedDocId(shareId, uuid),
              name: f.name,
              size: f.size,
              updatedAt: f.uploaded,
              sharedBy: info.manifest.ownerName || "Someone",
              readOnly: !info.canEdit,
            }));
        } catch {
          // Removed, or the owner stopped sharing: not listed
          return [];
        }
      }),
    );
    return lists.flat();
  }

  /** Read one document. Null when it's gone, or offline and never opened here. */
  async open(
    fileId: string,
  ): Promise<{ doc: VaultDoc; data: ArrayBuffer } | null> {
    const shared = parseSharedFileId(fileId);
    if (shared) return this.openShared(shared.shareId, shared.uuid);
    const tree = await this.tree();
    const entry = tree.files[fileId];
    if (!entry) return null;
    const doc = toDoc(fileId, entry, tree);
    let ciphertext: Uint8Array | null = null;
    if (doc.shared && !this.offline) {
      // Others may have saved it: read the server's, and note its version
      const latest = await getBlobVersioned(fileBlobId(fileId));
      if (latest) {
        ciphertext = latest.data;
        this.versions.set(fileId, latest.etag);
        await this.cache.saveBody(fileId, latest.data);
      }
    } else {
      ciphertext = await readBody(fileId, this.cache, this.offline);
    }
    if (!ciphertext) return null;
    return {
      doc,
      data: await openBody(ciphertext, entry.wrappedFileKey, this.userKey),
    };
  }

  private async openShared(
    shareId: string,
    uuid: string,
  ): Promise<{ doc: VaultDoc; data: ArrayBuffer } | null> {
    if (this.offline) return null;
    const tree = await this.tree();
    const share = tree.sharedWithMe?.[shareId];
    if (!share) return null;
    try {
      const info = await openJoinedShare(this.userKey, share, shareId);
      const file = info.manifest.files[uuid];
      if (!file) return null;
      const key = await joinedShareKey(share, this.userKey);
      const { name, data, etag } = await downloadSharedFile(
        shareId,
        key,
        uuid,
        info.manifest,
      );
      const doc: VaultDoc = {
        id: sharedFileId(shareId, uuid),
        docId: sharedDocId(shareId, uuid),
        name,
        size: data.byteLength,
        updatedAt: Date.now(),
        sharedBy: info.manifest.ownerName || "Someone",
        readOnly: !info.canEdit,
      };
      this.versions.set(doc.docId, etag);
      return { doc, data };
    } catch (e) {
      if (e instanceof AccessRemovedError) return null;
      throw e;
    }
  }

  /**
   * Save a document, replacing the vault file that has the same `docId`
   * (where it is, under its folder) or adding it to the app's folder.
   */
  async save(request: SaveRequest): Promise<VaultDoc> {
    if (this.offline) throw new Error(VAULT_OFFLINE_MESSAGE);
    if (request.data.size > ZK_MAX_UPLOAD)
      throw new Error("Files over 128 MB can't go in a vault");
    const joined = parseSharedDocId(request.docId);
    if (joined) return this.saveShared(joined.shareId, joined.uuid, request);
    const before = await this.tree();
    const existing = findDoc(before, request.docId);
    if (existing && ownedShareOf(before, existing[0]))
      return this.saveInPlace(existing[0], request);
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
          uploaded: existing?.[1].uploaded ?? request.createdAt ?? now,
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

  /** A file this vault shares: same id and key, only on top of the newest version. */
  private async saveInPlace(
    fileId: string,
    request: SaveRequest,
  ): Promise<VaultDoc> {
    const etag = this.versions.get(fileId);
    if (!etag) throw new Error(REOPEN_MESSAGE);
    const tree = await this.tree();
    const entry = tree.files[fileId]!;
    const fileKey = await importKey(
      await unwrapKey(decodeBase64(entry.wrappedFileKey), this.userKey),
    );
    const ciphertext = await encrypt(await request.data.arrayBuffer(), fileKey);
    try {
      await putBlob(fileBlobId(fileId), ciphertext, { etag });
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      if (!request.overwrite) throw new Error(CONFLICT_MESSAGE);
      // Live: this copy has their changes too; save on top of theirs
      await overwriting(async () => {
        const latest = await getBlobVersioned(fileBlobId(fileId));
        if (!latest) throw e;
        await putBlob(fileBlobId(fileId), ciphertext, { etag: latest.etag });
      });
    }
    this.versions.set(fileId, await etagOf(ciphertext));
    await this.cache.saveBody(fileId, ciphertext);
    let written: Entry | null = null;
    let saved: Tree | null = null;
    await updateTree(this.userKey, (t) => {
      const e = t.files[fileId] as Entry | undefined;
      if (!e) return;
      e.name = freeName(t, request.name, e.folder ?? undefined, fileId);
      e.size = request.data.size;
      e.modified = Date.now();
      if (request.data.type) e.mimeType = request.data.type;
      written = e;
      saved = t;
    });
    if (saved) await this.cache.saveTree(saved);
    void syncOwnedShares(this.userKey).catch(() => {});
    if (!written) throw new Error("This document was deleted from the vault");
    return toDoc(fileId, written, saved!);
  }

  /** A file another vault shared with this one, as an editor. */
  private async saveShared(
    shareId: string,
    uuid: string,
    request: SaveRequest,
  ): Promise<VaultDoc> {
    const docId = sharedDocId(shareId, uuid);
    const etag = this.versions.get(docId);
    if (!etag) throw new Error(REOPEN_MESSAGE);
    const tree = await this.tree();
    const share = tree.sharedWithMe?.[shareId];
    if (!share) throw new Error("You no longer have access to this document");
    const info = await openJoinedShare(this.userKey, share, shareId);
    if (!info.canEdit) throw new Error("You can only view this document");
    const key = await joinedShareKey(share, this.userKey);
    const body = await request.data.arrayBuffer();
    const save = (version: string) =>
      saveSharedFile(shareId, key, uuid, info.manifest, body, version);
    try {
      this.versions.set(docId, await save(etag));
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      if (!request.overwrite) throw new Error(CONFLICT_MESSAGE);
      // Live: this copy has their changes too; save on top of theirs
      await overwriting(async () => {
        const latest = await downloadSharedFile(
          shareId,
          key,
          uuid,
          info.manifest,
        );
        this.versions.set(docId, await save(latest.etag));
      });
    }
    const file = info.manifest.files[uuid]!;
    return {
      id: sharedFileId(shareId, uuid),
      docId,
      name: file.name,
      size: request.data.size,
      updatedAt: Date.now(),
      sharedBy: info.manifest.ownerName || "Someone",
    };
  }

  /** Note the current version of a file just shared, so saves can go on. */
  async noteVersion(fileId: string): Promise<void> {
    const latest = await getBlobVersioned(fileBlobId(fileId));
    if (latest) this.versions.set(fileId, latest.etag);
  }

  /** Delete a vault file (the tree first, then its body). */
  async remove(fileId: string): Promise<void> {
    if (this.offline) throw new Error(VAULT_OFFLINE_MESSAGE);
    const shared = parseSharedFileId(fileId);
    if (shared) {
      // Someone else's: leave the share, their file stays
      const share = (await this.tree()).sharedWithMe?.[shared.shareId];
      if (share) await leaveShare(this.userKey, shared.shareId, share);
      return;
    }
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
