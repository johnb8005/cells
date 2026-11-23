// Keeps an app's open document in step with its vault copy. The app still
// saves to this browser on every change, exactly as before; once a document
// has been saved to the vault (or opened from it), later changes are written
// there too, a few seconds after typing stops.
//
// While the vault is locked or offline, changes wait (the "pending" state)
// and go out as soon as it's unlocked or the network is back, also after a
// reload, since what's waiting is remembered on this device.
import { isNetworkError, zkSession } from "./zkSession";
import {
  sessionLibrary,
  VAULT_OFFLINE_MESSAGE,
  type LibraryOptions,
  type VaultDoc,
  type ZkLibrary,
} from "./zkLibrary";

export type VaultSyncStatus =
  /** Not in the vault: saved in this browser only. */
  | "local"
  | "saving"
  | "saved"
  /** Changes waiting for the vault to be unlocked or back online. */
  | "pending"
  | "error";

export interface VaultSyncState {
  docId: string;
  status: VaultSyncStatus;
  /** The vault file this document is saved as, once it is. */
  fileId: string | null;
  name: string | null;
  savedAt: number | null;
  /** Why changes are waiting, or why the last save failed. */
  message: string | null;
}

interface Link {
  fileId: string;
  name: string;
  savedAt: number;
  /** Changed since `savedAt` and not in the vault yet. */
  dirty?: boolean;
}

export interface DocSyncOptions extends LibraryOptions {
  /** Prefix for what this device remembers ("cells", "letter"). */
  app: string;
  /** The open document's id. */
  docId: () => string;
  /** The open document as a file, ready to upload. */
  serialize: () => Promise<{ name: string; data: Blob }>;
  /** How long after the last change to save. */
  delay?: number;
  storage?: Storage | null;
  /**
   * Whether a save may replace a newer version someone else saved (while
   * editing live, this copy already has their changes).
   */
  overwrite?: () => boolean;
  /** Where to save; defaults to the shared session. Null while locked. */
  library?: () => ZkLibrary | null;
}

const LOCKED_MESSAGE = "Your vault is locked. Sign in to save your changes.";

type Listener = () => void;

export class VaultDocSync {
  private links: Record<string, Link> = {};
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  /** Bumped on every change, to tell whether one came in during a save. */
  private revision = 0;
  private status: VaultSyncStatus = "local";
  private message: string | null = null;
  private state: VaultSyncState;
  private storage: Storage | null;
  private key: string;

  constructor(private options: DocSyncOptions) {
    this.key = `${options.app}-vault-links`;
    this.storage =
      options.storage !== undefined
        ? options.storage
        : typeof localStorage === "undefined"
          ? null
          : localStorage;
    try {
      this.links = JSON.parse(this.storage?.getItem(this.key) || "{}");
    } catch {
      this.links = {};
    }
    this.state = this.compute();
    if (!options.library) {
      // Unlocked, or back online: send what's waiting
      zkSession.subscribe(() => {
        this.refresh();
        if (zkSession.getVault()) this.resume();
      });
    }
    if (typeof window !== "undefined" && window.addEventListener)
      window.addEventListener("online", () => this.resume());
  }

  private library(): ZkLibrary | null {
    return this.options.library
      ? this.options.library()
      : sessionLibrary(this.options);
  }

  // ---- State ----

  getState(): VaultSyncState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Whether this document is kept in the vault. */
  isLinked(docId = this.options.docId()): boolean {
    return !!this.links[docId];
  }

  /** The vault name this document was last saved under. */
  savedName(docId = this.options.docId()): string | null {
    return this.links[docId]?.name ?? null;
  }

  /** Recompute after the open document changed (another one was loaded). */
  refresh(): void {
    const link = this.links[this.options.docId()];
    if (!link) {
      this.status = "local";
      this.message = null;
    } else if (this.status !== "saving" && this.status !== "error") {
      this.status = link.dirty ? "pending" : "saved";
      this.message = link.dirty ? this.waitReason() : null;
    }
    this.emit();
  }

  private compute(): VaultSyncState {
    const docId = this.options.docId();
    const link = this.links[docId];
    let status = this.status;
    if (!link) status = "local";
    else if (status === "local") status = link.dirty ? "pending" : "saved";
    return {
      docId,
      status,
      fileId: link?.fileId ?? null,
      name: link?.name ?? null,
      savedAt: link?.savedAt ?? null,
      message: status === "local" || status === "saved" ? null : this.message,
    };
  }

  private emit(): void {
    this.state = this.compute();
    this.listeners.forEach((l) => l());
  }

  private persist(): void {
    try {
      this.storage?.setItem(this.key, JSON.stringify(this.links));
    } catch {
      // Storage full: links last for this page
    }
  }

  private waitReason(): string {
    const lib = this.library();
    if (!lib) return LOCKED_MESSAGE;
    return lib.isOffline() ? VAULT_OFFLINE_MESSAGE : "Waiting to save…";
  }

  // ---- Changes ----

  /**
   * The open document changed. `at` is when (Letter passes the document's
   * own time, so loading a document doesn't count as a change).
   */
  changed(at?: number): void {
    const docId = this.options.docId();
    const link = this.links[docId];
    if (!link || (at !== undefined && at <= link.savedAt)) return;
    this.revision++;
    if (!link.dirty) {
      link.dirty = true;
      this.persist();
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.options.delay ?? 2000);
  }

  /** Send waiting changes now (after unlocking, or back online). */
  resume(): void {
    if (this.links[this.options.docId()]?.dirty) void this.flush();
  }

  /** Save the open document to the vault now; links it if it isn't yet. */
  async saveNow(): Promise<VaultDoc | null> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const docId = this.options.docId();
    if (!this.links[docId]) {
      // Not linked until the first save lands
      return this.write(docId);
    }
    this.links[docId]!.dirty = true;
    await this.flush();
    return null;
  }

  /** One save at a time; changes during a save go out right after it. */
  private flush(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        const docId = this.options.docId();
        if (!this.links[docId]?.dirty) break;
        await this.write(docId).catch(() => {});
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async write(docId: string): Promise<VaultDoc | null> {
    const lib = this.library();
    if (!lib || lib.isOffline()) {
      this.status = this.links[docId] ? "pending" : "local";
      this.message = lib ? VAULT_OFFLINE_MESSAGE : LOCKED_MESSAGE;
      this.emit();
      if (!this.links[docId]) throw new Error(this.message);
      return null;
    }
    this.status = "saving";
    this.message = null;
    this.emit();
    const started = Date.now();
    const revision = this.revision;
    try {
      const { name, data } = await this.options.serialize();
      const doc = await lib.save({
        docId,
        name,
        data,
        overwrite: this.options.overwrite?.() ?? false,
      });
      // Changed again while uploading: keep it dirty for the next round
      const changedSince = this.revision !== revision;
      this.links[docId] = {
        fileId: doc.id,
        name: doc.name,
        savedAt: started,
        ...(changedSince ? { dirty: true } : {}),
      };
      this.persist();
      this.status = changedSince ? "pending" : "saved";
      this.emit();
      return doc;
    } catch (e) {
      const offline = isNetworkError(e) || lib.isOffline();
      const linked = !!this.links[docId];
      this.status = linked ? (offline ? "pending" : "error") : "local";
      this.message = offline
        ? VAULT_OFFLINE_MESSAGE
        : e instanceof Error
          ? e.message
          : String(e);
      this.emit();
      throw new Error(this.message);
    }
  }

  // ---- Opening and removing ----

  /** The open document now is this vault file, as just read from it. */
  opened(doc: VaultDoc): void {
    this.links[doc.docId] = {
      fileId: doc.id,
      name: doc.name,
      savedAt: Date.now(),
    };
    this.persist();
    this.status = "saved";
    this.emit();
  }

  /** A vault file was deleted: documents saved as it go back to this browser only. */
  removed(fileId: string): void {
    for (const [docId, link] of Object.entries(this.links))
      if (link.fileId === fileId) delete this.links[docId];
    this.persist();
    this.refresh();
  }
}
