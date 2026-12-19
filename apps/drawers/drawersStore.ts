import type {
  BreadcrumbItem,
  DrawersNotice,
  DrawersView,
  DriveFile,
  SortBy,
  SortOrder,
  ViewMode,
} from "./types";
import * as blobs from "@desk/platform/storage/drawersBlobs";
import { zkSession } from "@desk/zk/zkSession";
import {
  collectDescendants,
  getPathNames,
  isInside,
  resolveMimeType,
  sortFiles,
  uniqueName,
  validateName,
} from "./drawersUtils";

type DrawersListener = () => void;

const PREFS_KEY = "drawers-prefs";

/** Items stay in the Trash this long, then are deleted for good. */
export const TRASH_DAYS = 30;
const TRASH_MS = TRASH_DAYS * 24 * 60 * 60 * 1000;

/** A file to upload, optionally with its path inside a dropped or picked folder ("Trip/day 1/a.jpg"). */
export type UploadItem = File | { file: File; path: string };

/** Where file metadata and bodies are persisted: this browser, or a ZK vault. Swappable for tests. */
export interface DrawersPersistence {
  /** "local" (this browser) unless set. */
  kind?: "local" | "zk";
  /** Ids for new items; the store makes its own when absent. */
  newId?(): string;
  /** Showing a cached copy because the server is unreachable: changes are paused. */
  isOffline?(): boolean;
  /** `null` means nothing saved yet (first run). */
  loadMeta(): DriveFile[] | null | Promise<DriveFile[] | null>;
  /** May finish later; a rejection reloads from the source of truth. */
  saveMeta(files: DriveFile[]): void | Promise<unknown>;
  loadPrefs(): Partial<Prefs>;
  savePrefs(prefs: Prefs): void;
  putBlob(id: string, blob: Blob): Promise<unknown>;
  getBlob(id: string): Promise<Blob | null>;
  deleteBlobs(ids: string[]): Promise<unknown>;
  /**
   * Files other vaults shared with this one (Shared with me). Their bodies
   * come from `getBlob` too. Vaults only.
   */
  loadShared?(): Promise<DriveFile[]>;
  /** Take a share off Shared with me (the owner can share it again). */
  leaveShared?(id: string): Promise<void>;
}

export type DrawersStatus = "ready" | "loading" | "locked" | "error";

export interface Prefs {
  viewMode: ViewMode;
  sortBy: SortBy;
  sortOrder: SortOrder;
}

export const browserPersistence: DrawersPersistence = {
  kind: "local",
  loadMeta() {
    // No storage outside the browser (e.g. when tests import this module)
    if (typeof localStorage === "undefined") return [];
    const saved = localStorage.getItem(blobs.DRAWERS_META_KEY);
    return saved ? JSON.parse(saved) : null;
  },
  saveMeta(files) {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(blobs.DRAWERS_META_KEY, JSON.stringify(files));
  },
  loadPrefs() {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    } catch {
      return {};
    }
  },
  savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Preferences are a convenience; ignore quota errors.
    }
  },
  putBlob: blobs.putBlob,
  getBlob: blobs.getBlob,
  deleteBlobs: blobs.deleteBlobs,
};

let idCounter = 0;
function generateId(): string {
  idCounter = (idCounter + 1) % 1296;
  return (
    "file_" +
    Date.now().toString(36) +
    idCounter.toString(36) +
    Math.random().toString(36).slice(2, 7)
  );
}

function defaultFiles(): DriveFile[] {
  const now = Date.now();
  return ["Documents", "Spreadsheets", "Images"].map((name) => ({
    id: `folder_${name.toLowerCase()}`,
    name,
    type: "folder" as const,
    parentId: null,
    createdAt: now,
    updatedAt: now,
  }));
}

export class DrawersStore {
  private files: DriveFile[] = [];
  private currentFolderId: string | null = null;
  private view: DrawersView = "files";
  /** Shared with me, as last loaded. */
  private sharedFiles: DriveFile[] = [];
  private sharedStatus: "idle" | "loading" | "error" = "idle";
  /** Ids in the Trash, or inside a folder that is. Rebuilt after every change. */
  private hiddenCache: Set<string> | null = null;
  private selectedFiles: Set<string> = new Set();
  private selectionAnchor: string | null = null;
  private renamingId: string | null = null;
  private viewMode: ViewMode = "grid";
  private sortBy: SortBy = "name";
  private sortOrder: SortOrder = "asc";
  private searchQuery = "";
  private notices: DrawersNotice[] = [];
  private listeners: Set<DrawersListener> = new Set();
  private persistence: DrawersPersistence | null;
  private status: DrawersStatus = "ready";
  private loadError: string | null = null;
  /** Ignores loads that finish after a newer one started. */
  private loadToken = 0;
  /** Bumped on every change so React can use it as a cheap snapshot. */
  private version = 0;

  /** `null` starts locked: nothing to show until `setPersistence`. */
  constructor(persistence: DrawersPersistence | null = browserPersistence) {
    this.persistence = persistence;
    this.loadPrefs(persistence ?? browserPersistence);
    if (persistence) void this.load();
    else this.status = "locked";
  }

  private loadPrefs(source: DrawersPersistence): void {
    const prefs = source.loadPrefs();
    if (prefs.viewMode === "grid" || prefs.viewMode === "list")
      this.viewMode = prefs.viewMode;
    if (prefs.sortBy) this.sortBy = prefs.sortBy;
    if (prefs.sortOrder) this.sortOrder = prefs.sortOrder;
  }

  /** Switch storage (e.g. to an unlocked vault). `null` locks: no files until the next switch. */
  setPersistence(persistence: DrawersPersistence | null): Promise<void> {
    this.persistence = persistence;
    this.files = [];
    this.sharedFiles = [];
    this.sharedStatus = "idle";
    this.currentFolderId = null;
    this.view = "files";
    this.searchQuery = "";
    this.selectedFiles.clear();
    this.selectionAnchor = null;
    this.renamingId = null;
    this.loadError = null;
    this.loadToken++;
    if (!persistence) {
      this.status = "locked";
      this.notify();
      return Promise.resolve();
    }
    return this.load();
  }

  /** Read the file list again (e.g. to pick up changes from another device). */
  reload(): Promise<void> {
    return this.persistence ? this.load(true) : Promise.resolve();
  }

  private async load(quiet = false): Promise<void> {
    const persistence = this.persistence;
    if (!persistence) return;
    const token = ++this.loadToken;
    let result: DriveFile[] | null | Promise<DriveFile[] | null>;
    try {
      result = persistence.loadMeta();
    } catch (e) {
      console.error("Failed to load files from storage:", e);
      result = null;
    }
    if (result instanceof Promise) {
      if (!quiet) {
        this.status = "loading";
        this.notify();
      }
      try {
        const saved = await result;
        if (token !== this.loadToken) return;
        this.applyLoaded(saved ?? [], persistence);
      } catch (e) {
        if (token !== this.loadToken) return;
        console.error("Failed to load files:", e);
        this.loadError = e instanceof Error ? e.message : String(e);
        if (!quiet || this.status !== "ready") this.status = "error";
        else this.noticeError(`Couldn't refresh: ${this.loadError}`);
      }
      this.notify();
      return;
    }
    this.files = result ?? defaultFiles();
    if (!result) this.save();
    this.status = "ready";
    this.purgeOldTrash();
    void this.migrateInlineContent();
    // Switched back to this browser: show its files now
    this.notify();
  }

  private applyLoaded(files: DriveFile[], persistence: DrawersPersistence) {
    if (persistence !== this.persistence) return;
    this.files = files;
    this.status = "ready";
    this.loadError = null;
    // Back online: "changes are paused" toasts no longer apply
    if (!persistence.isOffline?.())
      this.notices = this.notices.filter((n) => !/offline/i.test(n.message));
    const known = new Set(files.map((f) => f.id));
    if (this.currentFolderId && !known.has(this.currentFolderId))
      this.currentFolderId = null;
    for (const id of this.selectedFiles)
      if (!known.has(id)) this.selectedFiles.delete(id);
    this.hiddenCache = null;
    if (this.currentFolderId && this.isHidden(this.currentFolderId))
      this.currentFolderId = null;
    this.purgeOldTrash();
  }

  // Before file bodies moved to IndexedDB, uploads were stored inline in
  // localStorage as text or data URLs. Move them out once.
  private async migrateInlineContent(): Promise<void> {
    const legacy = this.files.filter(
      (f) => f.type === "file" && typeof f.content === "string",
    );
    if (legacy.length === 0) return;
    for (const file of legacy) {
      try {
        const content = file.content!;
        const blob = content.startsWith("data:")
          ? await (await fetch(content)).blob()
          : new Blob([content], { type: file.mimeType || "text/plain" });
        await this.persistence!.putBlob(file.id, blob);
        delete file.content;
      } catch (e) {
        console.error(`Failed to migrate ${file.name}:`, e);
      }
    }
    this.save();
  }

  private save(): boolean {
    const persistence = this.persistence;
    if (!persistence) return false;
    try {
      const pending = persistence.saveMeta(this.files);
      if (pending instanceof Promise) {
        pending.catch((e) => {
          if (persistence !== this.persistence) return;
          console.error("Failed to save changes:", e);
          this.noticeError(
            `Couldn't save to your vault: ${e instanceof Error ? e.message : e}`,
          );
          // Show what is really stored rather than the failed edit
          void this.load(true);
        });
      }
      return true;
    } catch (e) {
      console.error("Failed to save files to storage:", e);
      this.noticeError("Couldn't save changes: browser storage is full");
      return false;
    }
  }

  private savePrefs(): void {
    (this.persistence ?? browserPersistence).savePrefs({
      viewMode: this.viewMode,
      sortBy: this.sortBy,
      sortOrder: this.sortOrder,
    });
  }

  // ---- Getters ----

  getVersion(): number {
    return this.version;
  }

  getStatus(): DrawersStatus {
    return this.status;
  }

  getLoadError(): string | null {
    return this.loadError;
  }

  /** Where files live now: this browser or a ZK vault. */
  getStorageKind(): "local" | "zk" {
    return (
      this.persistence?.kind ?? (this.status === "locked" ? "zk" : "local")
    );
  }

  /** Whether files are loaded (possibly from an offline copy). */
  isReady(): boolean {
    return this.status === "ready" && !!this.persistence;
  }

  /** Showing an offline copy of the vault: files open, changes are paused. */
  isOffline(): boolean {
    return !!this.persistence?.isOffline?.();
  }

  /** Whether files can be changed right now. Says why not in a toast. */
  canEdit(): boolean {
    if (!this.isReady()) return false;
    if (this.isOffline()) {
      this.showNotice(
        "error",
        "You're offline. Changes are paused until you're back online.",
      );
      return false;
    }
    return true;
  }

  getAllFiles(): DriveFile[] {
    return this.files;
  }

  getCurrentFolderId(): string | null {
    return this.currentFolderId;
  }

  /** Whether an item is in the Trash, itself or because a folder above it is. */
  isHidden(id: string): boolean {
    if (!this.hiddenCache) {
      const byId = new Map(this.files.map((f) => [f.id, f]));
      const hidden = new Set<string>();
      for (const f of this.files) {
        const seen = new Set<string>();
        let cur: DriveFile | undefined = f;
        while (cur && !seen.has(cur.id)) {
          if (cur.trashedAt || hidden.has(cur.id)) {
            hidden.add(f.id);
            break;
          }
          seen.add(cur.id);
          cur = cur.parentId ? byId.get(cur.parentId) : undefined;
        }
      }
      this.hiddenCache = hidden;
    }
    return this.hiddenCache.has(id);
  }

  /** Everything not in the Trash. */
  private liveFiles(): DriveFile[] {
    return this.files.filter((f) => !this.isHidden(f.id));
  }

  getChildren(parentId: string | null): DriveFile[] {
    return this.files.filter(
      (f) => f.parentId === parentId && !this.isHidden(f.id),
    );
  }

  getChildFolders(parentId: string | null): DriveFile[] {
    return sortFiles(
      this.getChildren(parentId).filter((f) => f.type === "folder"),
      "name",
      "asc",
    );
  }

  /** Items put in the Trash (the ones deleted, not what's inside them). */
  getTrashedFiles(): DriveFile[] {
    return this.files.filter((f) => !!f.trashedAt);
  }

  getView(): DrawersView {
    return this.view;
  }

  isTrashView(): boolean {
    return this.view === "trash";
  }

  isSharedView(): boolean {
    return this.view === "shared";
  }

  /** Whether Shared with me is there to show: vaults only. */
  hasShared(): boolean {
    return !!this.persistence?.loadShared;
  }

  getSharedFiles(): DriveFile[] {
    return this.sharedFiles;
  }

  getSharedStatus(): "idle" | "loading" | "error" {
    return this.sharedStatus;
  }

  /** Files shown in the main view: the current folder, search results across all folders, or the Trash. */
  getVisibleFiles(): DriveFile[] {
    const query = this.searchQuery.trim().toLowerCase();
    const matches = (f: DriveFile) => f.name.toLowerCase().includes(query);
    let files: DriveFile[];
    if (this.view === "trash")
      files = this.getTrashedFiles().filter((f) => !query || matches(f));
    else if (this.view === "shared")
      files = this.sharedFiles.filter((f) => !query || matches(f));
    else if (query) files = this.liveFiles().filter(matches);
    else files = this.getChildren(this.currentFolderId);
    return sortFiles(files, this.sortBy, this.sortOrder);
  }

  isSearching(): boolean {
    return this.searchQuery.trim().length > 0;
  }

  getSelectedFiles(): Set<string> {
    return this.selectedFiles;
  }

  getSelectedItems(): DriveFile[] {
    const source = this.view === "shared" ? this.sharedFiles : this.files;
    return source.filter((f) => this.selectedFiles.has(f.id));
  }

  getRenamingId(): string | null {
    return this.renamingId;
  }

  getViewMode(): ViewMode {
    return this.viewMode;
  }

  getSortBy(): SortBy {
    return this.sortBy;
  }

  getSortOrder(): SortOrder {
    return this.sortOrder;
  }

  getSearchQuery(): string {
    return this.searchQuery;
  }

  getNotices(): DrawersNotice[] {
    return this.notices;
  }

  getFile(id: string): DriveFile | undefined {
    return (
      this.files.find((f) => f.id === id) ??
      this.sharedFiles.find((f) => f.id === id)
    );
  }

  getCurrentFolder(): DriveFile | null {
    if (!this.currentFolderId) return null;
    return this.getFile(this.currentFolderId) || null;
  }

  getLocation(file: DriveFile): string {
    return getPathNames(this.files, file.parentId).join(" / ");
  }

  getBreadcrumbs(): BreadcrumbItem[] {
    const crumbs: BreadcrumbItem[] = [];
    let currentId = this.currentFolderId;
    while (currentId) {
      const folder = this.getFile(currentId);
      if (!folder) break;
      crumbs.unshift({ id: folder.id, name: folder.name });
      currentId = folder.parentId;
    }
    return [{ id: null, name: "My Drawers" }, ...crumbs];
  }

  getStorageStats(): { used: number; fileCount: number; folderCount: number } {
    let used = 0;
    let fileCount = 0;
    let folderCount = 0;
    for (const f of this.files) {
      if (this.isHidden(f.id)) {
        used += f.size || 0;
        continue;
      }
      if (f.type === "folder") folderCount++;
      else {
        fileCount++;
        used += f.size || 0;
      }
    }
    return { used, fileCount, folderCount };
  }

  /** Total size and item count of a folder's contents. */
  getFolderSummary(folderId: string): { items: number; size: number } {
    const ids = new Set(
      collectDescendants(this.files, folderId).filter(
        (id) => folderId === id || !this.getFile(id)?.trashedAt,
      ),
    );
    let size = 0;
    for (const f of this.files) if (ids.has(f.id)) size += f.size || 0;
    return { items: this.getChildren(folderId).length, size };
  }

  getBlob(id: string): Promise<Blob | null> {
    return this.persistence?.getBlob(id) ?? Promise.resolve(null);
  }

  private newId(): string {
    return this.persistence?.newId?.() ?? generateId();
  }

  /** Whether `ids` can be moved into `targetId` (not into themselves or their own subfolders). */
  canMoveInto(ids: string[], targetId: string | null): boolean {
    if (targetId && this.getFile(targetId)?.type !== "folder") return false;
    return ids.some((id) => {
      const file = this.getFile(id);
      if (!file || file.parentId === targetId) return false;
      return !(file.type === "folder" && isInside(this.files, targetId, id));
    });
  }

  // ---- Navigation, view and selection ----

  setCurrentFolder(folderId: string | null): void {
    if (folderId && (!this.getFile(folderId) || this.isHidden(folderId)))
      folderId = null;
    this.view = "files";
    this.currentFolderId = folderId;
    this.searchQuery = "";
    this.selectedFiles.clear();
    this.selectionAnchor = null;
    this.renamingId = null;
    this.notify();
  }

  /** Show the Trash. Leaving it is `setCurrentFolder`. */
  openTrash(): void {
    this.view = "trash";
    this.searchQuery = "";
    this.selectedFiles.clear();
    this.selectionAnchor = null;
    this.renamingId = null;
    this.notify();
  }

  /** Show the files other vaults shared with this one, fresh from the vault. */
  openShared(): Promise<void> {
    this.view = "shared";
    this.searchQuery = "";
    this.selectedFiles.clear();
    this.selectionAnchor = null;
    this.renamingId = null;
    this.notify();
    return this.loadShared();
  }

  /** Read Shared with me again (after joining a link, say). */
  async loadShared(): Promise<void> {
    const persistence = this.persistence;
    if (!persistence?.loadShared) return;
    this.sharedStatus = "loading";
    this.notify();
    try {
      const files = await persistence.loadShared();
      if (persistence !== this.persistence) return;
      this.sharedFiles = files;
      this.sharedStatus = "idle";
    } catch (e) {
      if (persistence !== this.persistence) return;
      this.sharedStatus = "error";
      this.noticeError(
        `Couldn't load files shared with you: ${e instanceof Error ? e.message : e}`,
      );
    }
    this.notify();
  }

  /** Keep a copy of a shared file in My Drawers. */
  async saveSharedCopy(id: string): Promise<DriveFile | null> {
    const file = this.sharedFiles.find((f) => f.id === id);
    if (!file || !this.canEdit()) return null;
    const blob = await this.getBlob(id).catch(() => null);
    if (!blob) {
      this.noticeError(`Couldn't download “${file.name}”`);
      return null;
    }
    const body = new File([blob], file.name, {
      type: blob.type || file.mimeType || "",
    });
    const view = this.view;
    const [copy] = await this.uploadFiles([body], null);
    // Uploading shows where files went; stay on Shared with me
    if (view === "shared" && this.view === "files") {
      this.view = "shared";
      this.notify();
    }
    if (copy) this.showNotice("success", `Saved “${copy.name}” to My Drawers`);
    return copy ?? null;
  }

  /** Take a shared file off Shared with me. */
  async leaveShared(id: string): Promise<void> {
    const persistence = this.persistence;
    const file = this.sharedFiles.find((f) => f.id === id);
    if (!file || !persistence?.leaveShared || !this.canEdit()) return;
    try {
      await persistence.leaveShared(id);
      this.showNotice("success", `Removed “${file.name}” from Shared with me`);
    } catch (e) {
      this.noticeError(
        `Couldn't remove “${file.name}”: ${e instanceof Error ? e.message : e}`,
      );
    }
    await this.loadShared();
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.savePrefs();
    this.notify();
  }

  setSort(sortBy: SortBy, sortOrder?: SortOrder): void {
    if (sortOrder) this.sortOrder = sortOrder;
    else if (this.sortBy === sortBy)
      this.sortOrder = this.sortOrder === "asc" ? "desc" : "asc";
    else
      this.sortOrder = sortBy === "date" || sortBy === "size" ? "desc" : "asc";
    this.sortBy = sortBy;
    this.savePrefs();
    this.notify();
  }

  setSearchQuery(query: string): void {
    this.searchQuery = query;
    this.selectedFiles.clear();
    this.notify();
  }

  /** Click semantics: plain replaces, `toggle` (Ctrl/Cmd) adds/removes, `range` (Shift) extends from the anchor. */
  select(
    fileId: string,
    mode: "replace" | "toggle" | "range" = "replace",
  ): void {
    if (mode === "toggle") {
      if (this.selectedFiles.has(fileId)) this.selectedFiles.delete(fileId);
      else this.selectedFiles.add(fileId);
      this.selectionAnchor = fileId;
    } else if (mode === "range" && this.selectionAnchor) {
      const ids = this.getVisibleFiles().map((f) => f.id);
      const a = ids.indexOf(this.selectionAnchor);
      const b = ids.indexOf(fileId);
      if (a === -1 || b === -1) {
        this.selectedFiles = new Set([fileId]);
        this.selectionAnchor = fileId;
      } else {
        this.selectedFiles = new Set(
          ids.slice(Math.min(a, b), Math.max(a, b) + 1),
        );
      }
    } else {
      this.selectedFiles = new Set([fileId]);
      this.selectionAnchor = fileId;
    }
    this.notify();
  }

  selectAll(): void {
    this.selectedFiles = new Set(this.getVisibleFiles().map((f) => f.id));
    this.notify();
  }

  clearSelection(): void {
    if (this.selectedFiles.size === 0) return;
    this.selectedFiles.clear();
    this.selectionAnchor = null;
    this.notify();
  }

  startRename(fileId: string | null): void {
    this.renamingId = fileId;
    this.notify();
  }

  // ---- File operations ----

  private siblingNames(parentId: string | null, exceptId?: string): string[] {
    return this.getChildren(parentId)
      .filter((f) => f.id !== exceptId)
      .map((f) => f.name);
  }

  /** Create a folder and put it straight into rename mode. */
  createFolder(
    name = "Untitled folder",
    parentId: string | null = this.currentFolderId,
  ): DriveFile | null {
    if (!this.canEdit()) return null;
    const now = Date.now();
    const folder: DriveFile = {
      id: this.newId(),
      name: uniqueName(
        name.trim() || "Untitled folder",
        this.siblingNames(parentId),
        true,
      ),
      type: "folder",
      parentId,
      createdAt: now,
      updatedAt: now,
    };
    this.files.push(folder);
    this.touch(parentId);
    this.save();
    // Made from the Trash (New menu): show where it went
    if (parentId === this.currentFolderId) this.view = "files";
    if (parentId === this.currentFolderId && !this.isSearching()) {
      this.selectedFiles = new Set([folder.id]);
      this.selectionAnchor = folder.id;
      this.renamingId = folder.id;
    }
    this.notify();
    return folder;
  }

  /**
   * Upload files into a folder. Items with a path (from a dropped or picked
   * folder) recreate their folders; each top-level folder gets a fresh name
   * if one with that name is already here.
   */
  async uploadFiles(
    items: Iterable<UploadItem>,
    parentId: string | null = this.currentFolderId,
  ): Promise<DriveFile[]> {
    const persistence = this.persistence;
    if (!persistence || !this.canEdit()) return [];
    const created: DriveFile[] = [];
    const topLevel: DriveFile[] = [];
    const folders = new Map<string, string>();
    const failed: string[] = [];

    const folderFor = (dirs: string[]): string | null => {
      let parent = parentId;
      for (let i = 0; i < dirs.length; i++) {
        const key = dirs.slice(0, i + 1).join("/");
        let id = folders.get(key);
        if (!id) {
          const now = Date.now();
          const folder: DriveFile = {
            id: this.newId(),
            name: uniqueName(dirs[i], this.siblingNames(parent), true),
            type: "folder",
            parentId: parent,
            createdAt: now,
            updatedAt: now,
          };
          this.files.push(folder);
          created.push(folder);
          if (i === 0) topLevel.push(folder);
          folders.set(key, folder.id);
          id = folder.id;
        }
        parent = id;
      }
      return parent;
    };

    let fileCount = 0;
    for (const item of items) {
      const file = item instanceof File ? item : item.file;
      const dirs =
        item instanceof File
          ? []
          : item.path.split("/").filter(Boolean).slice(0, -1);
      const folderId = folderFor(dirs);
      const now = Date.now();
      const driveFile: DriveFile = {
        id: this.newId(),
        name: uniqueName(file.name, this.siblingNames(folderId)),
        type: "file",
        mimeType:
          resolveMimeType({ name: file.name, mimeType: file.type }) ||
          undefined,
        size: file.size,
        parentId: folderId,
        createdAt: now,
        updatedAt: file.lastModified || now,
      };
      try {
        await persistence.putBlob(driveFile.id, file);
        this.files.push(driveFile);
        created.push(driveFile);
        if (folderId === parentId) topLevel.push(driveFile);
        fileCount++;
      } catch (e) {
        console.error(`Failed to store ${file.name}:`, e);
        failed.push(file.name);
      }
    }
    if (created.length) {
      this.touch(parentId);
      this.hiddenCache = null;
      this.save();
      if (parentId === this.currentFolderId) this.view = "files";
    }
    if (failed.length) {
      this.noticeError(
        failed.length === 1
          ? `Couldn't upload "${failed[0]}"`
          : `Couldn't upload ${failed.length} files`,
      );
    } else if (created.length) {
      const where = parentId ? `to ${this.getFile(parentId)?.name}` : "";
      const what =
        topLevel.length === 1
          ? `"${topLevel[0].name}"${topLevel[0].type === "folder" ? ` (${fileCount} ${fileCount === 1 ? "file" : "files"})` : ""}`
          : topLevel.some((f) => f.type === "folder")
            ? `${topLevel.length} items (${fileCount} ${fileCount === 1 ? "file" : "files"})`
            : `${fileCount} files`;
      this.noticeSuccess(`Uploaded ${what} ${where}`.trim());
    }
    if (
      parentId === this.currentFolderId &&
      topLevel.length &&
      !this.isSearching() &&
      this.view === "files"
    ) {
      this.selectedFiles = new Set(topLevel.map((f) => f.id));
    }
    this.notify();
    return created;
  }

  /**
   * Put new content in a file (e.g. the vault's newer copy of a synced
   * file). Takes `name` too when no other item here has it.
   */
  async replaceContent(
    fileId: string,
    blob: Blob,
    changes: { name?: string; updatedAt?: number } = {},
  ): Promise<DriveFile | null> {
    const persistence = this.persistence;
    const file = this.getFile(fileId);
    if (!persistence || !file || file.type !== "file" || this.isOffline())
      return null;
    await persistence.putBlob(fileId, blob);
    // The list may have been reloaded while the body was written
    const current = this.getFile(fileId);
    if (!current) return null;
    current.size = blob.size;
    current.updatedAt = changes.updatedAt ?? Date.now();
    const name = changes.name?.trim();
    if (name && name !== current.name && !validateName(name)) {
      const taken = this.siblingNames(current.parentId, current.id).map((n) =>
        n.toLowerCase(),
      );
      if (!taken.includes(name.toLowerCase())) current.name = name;
    }
    this.save();
    this.notify();
    return current;
  }

  /** Rename a file. Returns an error message, or null on success. */
  renameFile(fileId: string, newName: string): string | null {
    const file = this.getFile(fileId);
    if (!file) return "File not found";
    if (this.isOffline()) {
      this.renamingId = null;
      this.notify();
      return "You're offline. Changes are paused.";
    }
    const error = validateName(newName);
    if (error) return error;
    const trimmed = newName.trim();
    this.renamingId = null;
    if (trimmed !== file.name) {
      const taken = this.siblingNames(file.parentId, file.id).map((n) =>
        n.toLowerCase(),
      );
      if (taken.includes(trimmed.toLowerCase())) {
        this.notify();
        return `"${trimmed}" already exists here`;
      }
      file.name = trimmed;
      file.updatedAt = Date.now();
      this.save();
    }
    this.notify();
    return null;
  }

  /** Move items into a folder. Skips moves into the item itself or its subfolders. Returns how many moved. */
  moveFiles(ids: string[], targetId: string | null): number {
    if (!this.canEdit()) return 0;
    if (targetId && this.getFile(targetId)?.type !== "folder") return 0;
    let moved = 0;
    for (const id of ids) {
      const file = this.getFile(id);
      if (!file || file.parentId === targetId) continue;
      if (file.type === "folder" && isInside(this.files, targetId, id))
        continue;
      file.name = uniqueName(
        file.name,
        this.siblingNames(targetId, file.id),
        file.type === "folder",
      );
      file.parentId = targetId;
      file.updatedAt = Date.now();
      moved++;
    }
    if (moved) {
      this.touch(targetId);
      for (const id of ids) this.selectedFiles.delete(id);
      this.save();
      const name = targetId ? this.getFile(targetId)?.name : "My Drawers";
      this.noticeSuccess(
        `Moved ${moved === 1 ? "1 item" : `${moved} items`} to ${name}`,
      );
    }
    this.notify();
    return moved;
  }

  /** Put items in the Trash, with an Undo on the toast. Returns how many went. */
  trashFiles(ids: string[]): number {
    if (!this.canEdit()) return 0;
    const now = Date.now();
    const trashed: DriveFile[] = [];
    for (const id of ids) {
      const file = this.getFile(id);
      if (!file || this.isHidden(id)) continue;
      file.trashedAt = now;
      trashed.push(file);
    }
    if (trashed.length === 0) return 0;
    this.hiddenCache = null;
    for (const id of Array.from(this.selectedFiles))
      if (this.isHidden(id)) this.selectedFiles.delete(id);
    if (this.currentFolderId && this.isHidden(this.currentFolderId))
      this.currentFolderId = null;
    this.save();
    const trashedIds = trashed.map((f) => f.id);
    this.pushNotice(
      "success",
      trashed.length === 1
        ? `Moved “${trashed[0].name}” to the Trash`
        : `Moved ${trashed.length} items to the Trash`,
      { label: "Undo", run: () => this.restoreFiles(trashedIds, true) },
    );
    this.notify();
    return trashed.length;
  }

  /**
   * Take items out of the Trash, back where they were. If that folder is
   * gone or in the Trash too, they go to My Drawers.
   */
  restoreFiles(ids: string[], quiet = false): number {
    if (!this.canEdit()) return 0;
    const restored: DriveFile[] = [];
    for (const id of ids) {
      const file = this.getFile(id);
      if (!file?.trashedAt) continue;
      delete file.trashedAt;
      this.hiddenCache = null;
      if (
        file.parentId &&
        (!this.getFile(file.parentId) || this.isHidden(file.parentId))
      )
        file.parentId = null;
      file.name = uniqueName(
        file.name,
        this.siblingNames(file.parentId, file.id),
        file.type === "folder",
      );
      restored.push(file);
    }
    if (restored.length === 0) return 0;
    this.hiddenCache = null;
    for (const f of restored) this.selectedFiles.delete(f.id);
    this.save();
    if (!quiet) {
      const where =
        restored.length === 1
          ? restored[0].parentId
            ? ` to ${this.getFile(restored[0].parentId)?.name}`
            : " to My Drawers"
          : "";
      this.noticeSuccess(
        restored.length === 1
          ? `Restored “${restored[0].name}”${where}`
          : `Restored ${restored.length} items`,
      );
    }
    this.notify();
    return restored.length;
  }

  /** Delete everything in the Trash for good. */
  emptyTrash(): number {
    return this.deleteFiles(this.getTrashedFiles().map((f) => f.id));
  }

  /** Items in the Trash longer than TRASH_DAYS are deleted for good. */
  private purgeOldTrash(): void {
    if (!this.persistence || this.isOffline()) return;
    const cutoff = Date.now() - TRASH_MS;
    const old = this.files.filter((f) => f.trashedAt && f.trashedAt < cutoff);
    if (old.length) this.deleteFiles(old.map((f) => f.id));
  }

  /** Delete items and everything inside them, for good. */
  deleteFiles(ids: string[]): number {
    if (!this.canEdit()) return 0;
    const doomed = new Set<string>();
    for (const id of ids) {
      if (!this.getFile(id)) continue;
      doomed.add(id);
      // Items inside that went to the Trash on their own stay there
      const spared = new Set<string>();
      for (const child of collectDescendants(this.files, id)) {
        const f = this.getFile(child);
        if (child === id) continue;
        if (
          spared.has(f?.parentId ?? "") ||
          (f?.trashedAt && !ids.includes(child))
        )
          spared.add(child);
        else doomed.add(child);
      }
    }
    if (doomed.size === 0) return 0;
    const blobIds = this.files
      .filter((f) => doomed.has(f.id) && f.type === "file")
      .map((f) => f.id);
    this.files = this.files.filter((f) => !doomed.has(f.id));
    this.hiddenCache = null;
    for (const id of doomed) this.selectedFiles.delete(id);
    if (this.currentFolderId && doomed.has(this.currentFolderId))
      this.currentFolderId = null;
    this.save();
    this.persistence
      ?.deleteBlobs(blobIds)
      .catch((e) => console.error("Failed to delete file contents:", e));
    this.notify();
    return ids.length;
  }

  deleteSelected(): number {
    return this.deleteFiles(Array.from(this.selectedFiles));
  }

  /** Duplicate a file or a whole folder tree next to the original. */
  async duplicateFile(fileId: string): Promise<DriveFile | null> {
    const persistence = this.persistence;
    const file = this.getFile(fileId);
    if (!file || !persistence || !this.canEdit()) return null;
    const isFolder = file.type === "folder";
    const ext =
      !isFolder && file.name.includes(".")
        ? file.name.slice(file.name.lastIndexOf("."))
        : "";
    const base = ext ? file.name.slice(0, -ext.length) : file.name;
    const copyName = uniqueName(
      `${base} copy${ext}`,
      this.siblingNames(file.parentId),
      isFolder,
    );

    const copies: DriveFile[] = [];
    const now = Date.now();
    const copyTree = async (
      source: DriveFile,
      parentId: string | null,
      name: string,
    ): Promise<DriveFile> => {
      const copy: DriveFile = {
        ...source,
        id: this.newId(),
        name,
        parentId,
        createdAt: now,
        updatedAt: now,
      };
      if (source.type === "file") {
        const blob = await persistence.getBlob(source.id);
        if (blob) await persistence.putBlob(copy.id, blob);
      }
      copies.push(copy);
      for (const child of this.getChildren(source.id))
        await copyTree(child, copy.id, child.name);
      return copy;
    };

    try {
      const root = await copyTree(file, file.parentId, copyName);
      this.files.push(...copies);
      this.save();
      this.selectedFiles = new Set([root.id]);
      this.selectionAnchor = root.id;
      this.notify();
      return root;
    } catch (e) {
      console.error("Failed to duplicate:", e);
      this.noticeError(`Couldn't duplicate "${file.name}"`);
      return null;
    }
  }

  private touch(folderId: string | null): void {
    const folder = folderId ? this.getFile(folderId) : null;
    if (folder) folder.updatedAt = Date.now();
  }

  // ---- Notices (toasts) ----

  private pushNotice(
    type: DrawersNotice["type"],
    message: string,
    action?: DrawersNotice["action"],
  ): void {
    const notice: DrawersNotice = { id: generateId(), type, message, action };
    this.notices = [...this.notices.slice(-2), notice];
  }

  private noticeSuccess(message: string): void {
    this.pushNotice("success", message);
  }

  private noticeError(message: string): void {
    this.pushNotice("error", message);
  }

  showNotice(type: DrawersNotice["type"], message: string): void {
    this.pushNotice(type, message);
    this.notify();
  }

  dismissNotice(id: string): void {
    this.notices = this.notices.filter((n) => n.id !== id);
    this.notify();
  }

  // ---- Subscription ----

  subscribe(listener: DrawersListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.hiddenCache = null;
    this.version++;
    this.listeners.forEach((listener) => listener());
  }
}

export const { DRAWERS_BACKEND_KEY, savedBackend } = blobs;

// In vault mode, start locked: drawersBackend unlocks and loads the vault.
// That's also when another app already connected the vault (its key is kept
// in this tab or on this device), since every app shares one connection.
export const drawersStore = new DrawersStore(
  savedBackend() === "zk" || zkSession.hasStoredKey()
    ? null
    : browserPersistence,
);
