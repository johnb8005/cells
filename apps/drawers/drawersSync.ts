// Keeps files stored in this browser in step with a copy in the ZK vault.
//
// "Sync to vault" on a file kept in this browser uploads it into the vault
// (in a folder with the same path, made if missing) and links the two. From
// then on each side's changes go to the other: a change made here is pushed
// up, a newer vault copy (e.g. edited on another device) is pulled down. When
// both changed since the last sync, nothing is overwritten: the file is
// marked as a conflict and the user keeps one of the two.
//
// A changed body goes up under a new vault file id (the old one is removed),
// so no device ever opens a stale cached body under the old id. Renames keep
// the id.
import {
  deleteBlob,
  getBlob,
  loadTree,
  putBlob,
  updateTree,
  type Tree,
} from "@nexys/zk-store";
import {
  applyDiff,
  fileBlobId,
  isTrashedFile,
  openBody,
  sealBody,
  treeToEntries,
  type ZkEntry,
} from "@desk/zk/zkTree";
import { ZkCache, type ZkCacheStore } from "@desk/zk/zkCache";
import { resolveMimeType, uniqueName } from "./drawersUtils";
import type { DriveFile } from "./types";

export const SYNC_LINKS_KEY = "drawers-vault-links";

/** What ties a file here to its vault copy, as of the last sync. */
export interface SyncLink {
  vaultId: string;
  /** This browser's file as last synced. */
  localUpdatedAt: number;
  localSize: number;
  /** Its name as last synced (a rename can land in the same millisecond). */
  localName?: string;
  /** The vault entry's modified time as last synced. */
  vaultUpdatedAt: number;
  /**
   * Its size and name as last synced: an edit elsewhere can land in the
   * same millisecond as the sync, with the same modified time.
   */
  vaultSize?: number;
  vaultName?: string;
  /** SHA-256 of the body last synced, to tell a rename from an edit. */
  hash: string;
  syncedAt: number;
}

export type SyncState =
  /** Same on both sides. */
  | "synced"
  /** Uploading or downloading now. */
  | "syncing"
  /** Changed here; goes up at the next sync. */
  | "local-changes"
  /** Changed in the vault; comes down at the next sync. */
  | "vault-changes"
  /** Changed on both sides since the last sync. */
  | "conflict"
  /** Its vault copy was deleted or moved to the Trash. */
  | "missing"
  /** The vault is locked or offline: syncs when it's back. */
  | "paused"
  | "error";

/** The files kept in this browser, as the sync engine sees them. */
export interface LocalSide {
  /** False while the files here aren't loaded (e.g. Drawers shows the vault). */
  available(): boolean;
  getAllFiles(): DriveFile[];
  getFile(id: string): DriveFile | undefined;
  getBlob(id: string): Promise<Blob | null>;
  replaceContent(
    id: string,
    blob: Blob,
    changes: { name?: string; updatedAt?: number },
  ): Promise<DriveFile | null>;
}

export interface DrawersSyncOptions {
  local: LocalSide;
  /** The vault key while the vault is unlocked and online; null otherwise. */
  vaultKey: () => CryptoKey | null;
  storage?: Storage | null;
  cacheStore?: ZkCacheStore;
}

async function sha256(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** The vault entry as Drawers lists it, or undefined when gone or in the Trash. */
function liveEntry(tree: Tree, id: string): ZkEntry | undefined {
  if (!tree.files[id] || isTrashedFile(tree, id)) return undefined;
  return treeToEntries({ files: { [id]: tree.files[id] } } as Tree)[0];
}

/** Folder path names of a file here, top first. */
function localPath(local: LocalSide, file: DriveFile): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let id = file.parentId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const folder = local.getFile(id);
    if (!folder) break;
    names.unshift(folder.name);
    id = folder.parentId;
  }
  return names;
}

const liveFolders = (tree: Tree) =>
  treeToEntries(tree).filter((e) => e.type === "folder" && !e.trashedAt);

/** Names of what's directly in a vault folder (not in the Trash). */
function vaultSiblings(
  tree: Tree,
  parentId: string | null,
  exceptId?: string,
): string[] {
  return treeToEntries(tree)
    .filter(
      (e) =>
        e.parentId === parentId &&
        e.id !== exceptId &&
        !e.trashedAt &&
        !(e.type === "file" && isTrashedFile(tree, e.id)),
    )
    .map((e) => e.name);
}

export class DrawersSync {
  private links: Record<string, SyncLink>;
  private states = new Map<string, SyncState>();
  private errors = new Map<string, string>();
  private listeners = new Set<() => void>();
  private version = 0;
  /** One sync at a time, in order. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly local: LocalSide;
  private readonly vaultKey: () => CryptoKey | null;
  private readonly storage: Storage | null;
  private readonly cacheStore?: ZkCacheStore;

  constructor(options: DrawersSyncOptions) {
    this.local = options.local;
    this.vaultKey = options.vaultKey;
    this.storage =
      options.storage === undefined
        ? typeof localStorage === "undefined"
          ? null
          : localStorage
        : options.storage;
    this.cacheStore = options.cacheStore;
    this.links = this.loadLinks();
  }

  // ---- State ----

  /** Null when the file isn't synced to the vault. */
  getState(localId: string): SyncState | null {
    if (!this.links[localId]) return null;
    return this.states.get(localId) ?? (this.vaultKey() ? "synced" : "paused");
  }

  getError(localId: string): string | null {
    return this.errors.get(localId) ?? null;
  }

  isLinked(localId: string): boolean {
    return !!this.links[localId];
  }

  getLink(localId: string): SyncLink | null {
    return this.links[localId] ?? null;
  }

  linkedIds(): string[] {
    return Object.keys(this.links);
  }

  getVersion(): number {
    return this.version;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private notify(): void {
    this.version++;
    for (const l of this.listeners) l();
  }

  private setState(id: string, state: SyncState, error?: string): void {
    this.states.set(id, state);
    if (error) this.errors.set(id, error);
    else this.errors.delete(id);
  }

  private loadLinks(): Record<string, SyncLink> {
    try {
      return JSON.parse(this.storage?.getItem(SYNC_LINKS_KEY) || "{}");
    } catch {
      return {};
    }
  }

  private saveLinks(): void {
    try {
      this.storage?.setItem(SYNC_LINKS_KEY, JSON.stringify(this.links));
    } catch {
      // Links come back as unsynced files: syncing again relinks them
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task);
    this.queue = next.catch(() => {});
    return next;
  }

  // ---- Actions ----

  /**
   * Upload files (and every file inside folders) to the vault and keep them
   * in sync. Already linked files just sync. Returns how many are synced.
   */
  syncFiles(ids: string[]): Promise<number> {
    const files = this.expand(ids);
    for (const f of files) this.setState(f.id, "syncing");
    this.notify();
    return this.enqueue(async () => {
      const key = this.vaultKey();
      if (!key || !this.local.available()) {
        for (const f of files)
          if (!this.links[f.id]) this.states.delete(f.id);
          else this.setState(f.id, "paused");
        this.notify();
        throw new Error("Connect your vault to sync files");
      }
      let tree = await loadTree(key);
      let done = 0;
      for (const file of files) {
        try {
          const link = this.links[file.id];
          if (link && liveEntry(tree, link.vaultId)) {
            tree = await this.syncOne(key, tree, file.id, null);
          } else {
            tree = await this.upload(key, tree, file);
          }
          if (this.states.get(file.id) === "synced") done++;
        } catch (e) {
          console.error(`Failed to sync ${file.name}:`, e);
          this.setState(
            file.id,
            "error",
            e instanceof Error ? e.message : String(e),
          );
        }
        this.notify();
      }
      this.saveLinks();
      this.notify();
      return done;
    });
  }

  /** Check every synced file against the vault: push, pull or flag conflicts. */
  syncNow(): Promise<void> {
    return this.enqueue(async () => {
      const ids = Object.keys(this.links);
      if (!ids.length || !this.local.available()) return;
      const key = this.vaultKey();
      if (!key) {
        for (const id of ids) this.setState(id, "paused");
        this.notify();
        return;
      }
      let tree: Tree;
      try {
        tree = await loadTree(key);
      } catch (e) {
        for (const id of ids) this.setState(id, "paused");
        this.notify();
        return;
      }
      for (const id of ids) {
        const file = this.local.getFile(id);
        // Deleted here for good: stop syncing (the vault copy stays)
        if (!file) {
          delete this.links[id];
          this.states.delete(id);
          this.errors.delete(id);
          continue;
        }
        if (file.trashedAt) continue;
        try {
          tree = await this.syncOne(key, tree, id, null);
        } catch (e) {
          console.error(`Failed to sync ${file.name}:`, e);
          this.setState(
            id,
            "error",
            e instanceof Error ? e.message : String(e),
          );
        }
        this.notify();
      }
      this.saveLinks();
      this.notify();
    });
  }

  /** Settle a conflict: keep this browser's copy or the vault's. */
  keep(localId: string, side: "local" | "vault"): Promise<void> {
    this.setState(localId, "syncing");
    this.notify();
    return this.enqueue(async () => {
      const key = this.vaultKey();
      if (!key) {
        this.setState(localId, "paused");
        this.notify();
        throw new Error("Connect your vault to sync files");
      }
      const tree = await loadTree(key);
      try {
        await this.syncOne(key, tree, localId, side);
      } catch (e) {
        this.setState(
          localId,
          "error",
          e instanceof Error ? e.message : String(e),
        );
        throw e;
      } finally {
        this.saveLinks();
        this.notify();
      }
    });
  }

  /** Stop syncing these files. Both copies stay where they are. */
  unlink(ids: string[]): void {
    for (const f of this.expand(ids)) {
      delete this.links[f.id];
      this.states.delete(f.id);
      this.errors.delete(f.id);
    }
    this.saveLinks();
    this.notify();
  }

  /** Files among these items, folders expanded to everything inside. */
  private expand(ids: string[]): DriveFile[] {
    const all = this.local.getAllFiles();
    const out = new Map<string, DriveFile>();
    const walk = (id: string) => {
      const item = this.local.getFile(id);
      if (!item || item.trashedAt) return;
      if (item.type === "file") out.set(item.id, item);
      else for (const child of all) if (child.parentId === id) walk(child.id);
    };
    for (const id of ids) walk(id);
    return [...out.values()];
  }

  // ---- Sync steps ----

  /**
   * Compare a linked file with its vault copy and act. `force` settles a
   * conflict towards one side. Returns the tree as it is afterwards.
   */
  private async syncOne(
    key: CryptoKey,
    tree: Tree,
    id: string,
    force: "local" | "vault" | null,
  ): Promise<Tree> {
    const link = this.links[id];
    const file = this.local.getFile(id);
    if (!link || !file) return tree;
    const entry = liveEntry(tree, link.vaultId);
    if (!entry) {
      if (force === "local") return this.upload(key, tree, file);
      this.setState(id, "missing");
      return tree;
    }
    const localChanged =
      file.updatedAt !== link.localUpdatedAt ||
      file.size !== link.localSize ||
      (link.localName !== undefined && file.name !== link.localName);
    const vaultChanged =
      entry.updatedAt !== link.vaultUpdatedAt ||
      (link.vaultSize !== undefined && entry.size !== link.vaultSize) ||
      (link.vaultName !== undefined && entry.name !== link.vaultName);
    let action: "push" | "pull" | null = null;
    if (force === "local") action = "push";
    else if (force === "vault") action = "pull";
    else if (localChanged && vaultChanged) {
      this.setState(id, "conflict");
      return tree;
    } else if (localChanged) action = "push";
    else if (vaultChanged) action = "pull";
    if (!action) {
      this.setState(id, "synced");
      return tree;
    }
    this.setState(id, "syncing");
    this.notify();
    return action === "push"
      ? this.push(key, tree, file, link, entry)
      : this.pull(key, tree, file, link, entry);
  }

  /** First upload of a file here: into the same folder path in the vault. */
  private async upload(
    key: CryptoKey,
    tree: Tree,
    file: DriveFile,
  ): Promise<Tree> {
    const blob = await this.local.getBlob(file.id);
    if (!blob) throw new Error(`"${file.name}" has no stored content`);
    const data = await blob.arrayBuffer();
    const hash = await sha256(data);

    // The folders, by name, made where missing
    const names = localPath(this.local, file);
    const newFolders: ZkEntry[] = [];
    let parentId: string | null = null;
    for (const name of names) {
      const known = [...liveFolders(tree), ...newFolders];
      const match = known.find(
        (f) =>
          f.parentId === parentId &&
          f.name.toLowerCase() === name.toLowerCase(),
      );
      if (match) {
        parentId = match.id;
        continue;
      }
      const now = Date.now();
      const folder: ZkEntry = {
        id: crypto.randomUUID(),
        name,
        type: "folder",
        parentId,
        createdAt: now,
        updatedAt: now,
      };
      newFolders.push(folder);
      parentId = folder.id;
    }

    // The same file already there (synced before, e.g. from another device): link it
    if (!newFolders.length) {
      const same = treeToEntries(tree).find(
        (e) =>
          e.type === "file" &&
          e.parentId === parentId &&
          e.name === file.name &&
          e.size === blob.size &&
          !isTrashedFile(tree, e.id),
      );
      if (same) {
        const theirs = await this.download(key, tree, same.id);
        if (theirs && (await sha256(theirs)) === hash) {
          this.links[file.id] = {
            vaultId: same.id,
            localUpdatedAt: file.updatedAt,
            localSize: file.size ?? blob.size,
            localName: file.name,
            vaultUpdatedAt: same.updatedAt,
            vaultSize: same.size,
            vaultName: same.name,
            hash,
            syncedAt: Date.now(),
          };
          this.setState(file.id, "synced");
          return tree;
        }
      }
    }

    const vaultId = crypto.randomUUID();
    const now = Date.now();
    const sealed = await sealBody(data, key);
    await putBlob(fileBlobId(vaultId), sealed.ciphertext);
    await new ZkCache(key, this.cacheStore)
      .saveBody(vaultId, sealed.ciphertext)
      .catch(() => {});
    let vaultName: string | undefined;
    const result = await updateTree(key, (t) => {
      const name = uniqueName(file.name, vaultSiblings(t, parentId));
      vaultName = name;
      const entry: ZkEntry = {
        id: vaultId,
        name,
        type: "file",
        parentId,
        mimeType: resolveMimeType(file) || undefined,
        size: blob.size,
        createdAt: now,
        updatedAt: now,
      };
      applyDiff(
        t,
        { upserts: [...newFolders, entry], removed: [] },
        new Map([[vaultId, sealed.wrappedFileKey]]),
      );
      return t;
    });
    this.links[file.id] = {
      vaultId,
      localUpdatedAt: file.updatedAt,
      localSize: file.size ?? blob.size,
      localName: file.name,
      vaultUpdatedAt: now,
      vaultSize: blob.size,
      vaultName,
      hash,
      syncedAt: now,
    };
    this.setState(file.id, "synced");
    return result;
  }

  /** Send this browser's copy up: a rename keeps the vault id, an edit replaces it. */
  private async push(
    key: CryptoKey,
    tree: Tree,
    file: DriveFile,
    link: SyncLink,
    entry: ZkEntry,
  ): Promise<Tree> {
    const blob = await this.local.getBlob(file.id);
    if (!blob) throw new Error(`"${file.name}" has no stored content`);
    const data = await blob.arrayBuffer();
    const hash = await sha256(data);
    const now = Date.now();

    if (hash === link.hash) {
      // Only the name (or nothing) changed
      let vaultName: string | undefined;
      const result = await updateTree(key, (t) => {
        const current = treeToEntries(t).find((e) => e.id === entry.id);
        if (!current) return t;
        const name = uniqueName(
          file.name,
          vaultSiblings(t, current.parentId, current.id),
        );
        vaultName = name;
        applyDiff(
          t,
          { upserts: [{ ...current, name, updatedAt: now }], removed: [] },
          new Map(),
        );
        return t;
      });
      this.links[file.id] = {
        ...link,
        localUpdatedAt: file.updatedAt,
        localSize: file.size ?? blob.size,
        localName: file.name,
        vaultUpdatedAt: now,
        vaultSize: entry.size,
        vaultName,
        syncedAt: now,
      };
      this.setState(file.id, "synced");
      return result;
    }

    const vaultId = crypto.randomUUID();
    const sealed = await sealBody(data, key);
    await putBlob(fileBlobId(vaultId), sealed.ciphertext);
    const cache = new ZkCache(key, this.cacheStore);
    await cache.saveBody(vaultId, sealed.ciphertext).catch(() => {});
    let vaultName: string | undefined;
    const result = await updateTree(key, (t) => {
      const current = treeToEntries(t).find((e) => e.id === entry.id);
      const parentId = current?.parentId ?? entry.parentId;
      const name = uniqueName(file.name, vaultSiblings(t, parentId, entry.id));
      vaultName = name;
      applyDiff(
        t,
        {
          upserts: [
            {
              id: vaultId,
              name,
              type: "file",
              parentId,
              mimeType: resolveMimeType(file) || undefined,
              size: blob.size,
              createdAt: current?.createdAt ?? entry.createdAt,
              updatedAt: now,
            },
          ],
          removed: [entry.id],
        },
        new Map([[vaultId, sealed.wrappedFileKey]]),
      );
      return t;
    });
    // Only once no tree lists it
    await deleteBlob(fileBlobId(entry.id)).catch(() => {});
    await cache.dropBodies([entry.id]).catch(() => {});
    this.links[file.id] = {
      vaultId,
      localUpdatedAt: file.updatedAt,
      localSize: file.size ?? blob.size,
      localName: file.name,
      vaultUpdatedAt: now,
      vaultSize: blob.size,
      vaultName,
      hash,
      syncedAt: now,
    };
    this.setState(file.id, "synced");
    return result;
  }

  /** Bring the vault's copy down into this browser. */
  private async pull(
    key: CryptoKey,
    tree: Tree,
    file: DriveFile,
    link: SyncLink,
    entry: ZkEntry,
  ): Promise<Tree> {
    const data = await this.download(key, tree, entry.id);
    if (!data) throw new Error(`The vault copy of "${file.name}" is missing`);
    const hash = await sha256(data);
    const type = resolveMimeType(file) || entry.mimeType || "";
    const updated = await this.local.replaceContent(
      file.id,
      new Blob([data], { type }),
      { name: entry.name, updatedAt: entry.updatedAt },
    );
    if (!updated) throw new Error(`Couldn't update "${file.name}" here`);
    this.links[file.id] = {
      ...link,
      localUpdatedAt: updated.updatedAt,
      localSize: updated.size ?? data.byteLength,
      localName: updated.name,
      vaultUpdatedAt: entry.updatedAt,
      vaultSize: entry.size,
      vaultName: entry.name,
      hash,
      syncedAt: Date.now(),
    };
    this.setState(file.id, "synced");
    return tree;
  }

  /** A vault body, straight from the server (a cached copy could be older). */
  private async download(
    key: CryptoKey,
    tree: Tree,
    vaultId: string,
  ): Promise<ArrayBuffer | null> {
    const meta = tree.files[vaultId];
    if (!meta) return null;
    const ciphertext = await getBlob(fileBlobId(vaultId));
    if (!ciphertext) return null;
    return openBody(ciphertext, meta.wrappedFileKey, key);
  }
}
