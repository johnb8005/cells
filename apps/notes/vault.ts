// Notes on the ZK Store vault, when one is connected. Without a vault, notes
// stay in this browser and work offline, as before. Once the vault is
// unlocked, every note is also kept there as its own end-to-end encrypted
// Markdown file in a "Notes" folder ("Shopping list.md"), so any device signed
// in to the same vault sees the same notes, and Drawers and Letter open them.
//
// The browser copy stays the working copy. A sync compares it with the
// vault: notes changed here go up a moment after typing stops, notes changed
// or added on another device come down, and a note deleted on one device goes
// from the others. When the same note changed on both, the newer one wins.
// While the vault is locked or offline, changes wait on this device and go
// out when it's back.
import {
  sessionLibrary,
  VAULT_OFFLINE_MESSAGE,
  type LibraryOptions,
  type VaultDoc,
  type ZkLibrary,
} from "@desk/zk/zkLibrary";
import { isNetworkError, zkSession } from "@desk/zk/zkSession";
import {
  markdownFileName,
  markdownToNote,
  markdownToPlain,
  noteToMarkdown,
} from "./markdown";
import { isBlank, notesStore, type Note, type NotesStore } from "./notesStore";

export const NOTES_LIBRARY: LibraryOptions = {
  folderName: "Notes",
  extensions: [".md"],
};

/** A note's id in the vault: other Markdown files there aren't notes. */
export const NOTE_DOC_PREFIX = "desk-note-";
const STORAGE_KEY = "notes-vault";
const LOCKED_MESSAGE =
  "Your vault is locked. Changes are saved on this device until you unlock it.";

export type NotesSyncStatus =
  /** No vault: notes are on this device only. */
  | "local"
  | "syncing"
  | "synced"
  /** Changes waiting for the vault to be unlocked or back online. */
  | "pending"
  | "error";

export interface NotesSyncState {
  status: NotesSyncStatus;
  message: string | null;
  syncedAt: number | null;
}

interface Link {
  /** The vault file the note was last read from or written to. */
  fileId: string;
  /** The note's `updatedAt` then: later than this, it has changes to send. */
  updatedAt: number;
}

interface Saved {
  /** The vault these links are for (another vault starts over). */
  vaultId: string | null;
  links: Record<string, Link>;
}

export interface NotesSyncOptions {
  /** Where to sync; defaults to the shared session. Null while locked. */
  library?: () => ZkLibrary | null;
  /** The unlocked vault's id; defaults to the shared session's. */
  vaultId?: () => string | null;
  storage?: Storage | null;
  /** How long after the last change to sync. */
  delay?: number;
}

type Listener = () => void;

/** The file name for a note: its title, or its first line. */
export function noteFileName(note: Pick<Note, "title" | "body">): string {
  const first = markdownToPlain(note.body).split("\n")[0] ?? "";
  return markdownFileName(note.title.trim() || first.slice(0, 40));
}

export class NotesVaultSync {
  private saved: Saved = { vaultId: null, links: {} };
  private listeners = new Set<Listener>();
  private state: NotesSyncState = {
    status: "local",
    message: null,
    syncedAt: null,
  };
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private storage: Storage | null;

  constructor(
    private store: NotesStore,
    private options: NotesSyncOptions = {},
  ) {
    this.storage =
      options.storage !== undefined
        ? options.storage
        : typeof localStorage === "undefined"
          ? null
          : localStorage;
    try {
      const parsed = JSON.parse(this.storage?.getItem(STORAGE_KEY) || "null");
      if (parsed && typeof parsed.links === "object") this.saved = parsed;
    } catch {
      // Start over: every note is sent again, nothing is lost
    }
    // Typing here goes to the vault; notes read from it don't go back
    store.subscribe((source) => {
      if (source === "user") this.changed();
    });
  }

  private library(): ZkLibrary | null {
    return this.options.library
      ? this.options.library()
      : sessionLibrary(NOTES_LIBRARY);
  }

  private vaultId(): string | null {
    return this.options.vaultId
      ? this.options.vaultId()
      : zkSession.getState().vaultId;
  }

  // ---- State ----

  getState(): NotesSyncState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private set(status: NotesSyncStatus, message: string | null = null): void {
    this.state = {
      status,
      message,
      syncedAt: status === "synced" ? Date.now() : this.state.syncedAt,
    };
    this.listeners.forEach((l) => l());
  }

  private persist(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.saved));
    } catch {
      // Storage full: links last for this page
    }
  }

  /** Notes with changes the vault doesn't have yet (deletions too). */
  hasChanges(): boolean {
    const { links } = this.saved;
    for (const id of Object.keys(links)) if (!this.store.get(id)) return true;
    return this.store
      .list()
      .some((n) =>
        links[n.id] ? n.updatedAt > links[n.id]!.updatedAt : !isBlank(n),
      );
  }

  /** The note kept in this vault file, if it is one of the notes here. */
  noteForFile(fileId: string): string | null {
    for (const [id, link] of Object.entries(this.saved.links))
      if (link.fileId === fileId && this.store.get(id)) return id;
    return null;
  }

  /** Whether this note is in the vault. */
  isInVault(id: string): boolean {
    return !!this.saved.links[id];
  }

  // ---- Syncing ----

  /** A note changed here: sync a moment after typing stops. */
  changed(): void {
    if (!this.library()) {
      if (this.state.status !== "local" || Object.keys(this.saved.links).length)
        this.set("pending", LOCKED_MESSAGE);
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.syncNow();
    }, this.options.delay ?? 1500);
  }

  /** Sync now (after unlocking, coming back online, or opening the app). */
  syncNow(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      // Notes edited during a sync go out right after it (a few rounds at most)
      for (let round = 0; round < 3; round++) {
        this.again = false;
        await this.run();
        if (!this.again) break;
      }
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<void> {
    const lib = this.library();
    if (!lib) {
      const waiting =
        Object.keys(this.saved.links).length > 0 && this.hasChanges();
      this.set(waiting ? "pending" : "local", waiting ? LOCKED_MESSAGE : null);
      return;
    }
    if (lib.isOffline()) return this.waitOffline();

    const vaultId = this.vaultId();
    if (this.saved.vaultId !== vaultId) {
      // Another vault: its notes are not the ones linked here
      this.saved = { vaultId, links: {} };
      this.persist();
    }

    this.set("syncing");
    try {
      const docs = await lib.list();
      // The list came from this device's copy: nothing to compare with
      if (lib.isOffline()) return this.waitOffline();
      await this.reconcile(lib, docs);
      this.persist();
      if (this.hasChanges()) {
        this.again = true;
        this.set("pending", "Waiting to save…");
      } else this.set("synced");
    } catch (e) {
      this.persist();
      if (isNetworkError(e) || lib.isOffline()) return this.waitOffline();
      console.error("Notes couldn't sync with the vault:", e);
      this.set("error", e instanceof Error ? e.message : String(e));
    }
  }

  private waitOffline(): void {
    this.set(
      this.hasChanges() ? "pending" : "synced",
      this.hasChanges() ? VAULT_OFFLINE_MESSAGE : null,
    );
  }

  private async reconcile(lib: ZkLibrary, docs: VaultDoc[]): Promise<void> {
    const { links } = this.saved;
    const remote = new Map<string, VaultDoc>();
    for (const doc of docs)
      if (!doc.sharedBy && doc.docId.startsWith(NOTE_DOC_PREFIX))
        remote.set(doc.docId.slice(NOTE_DOC_PREFIX.length), doc);

    for (const [id, doc] of remote) {
      const local = this.store.get(id);
      const link = links[id];
      if (!local) {
        if (link) {
          // Deleted here
          await lib.remove(doc.id);
          delete links[id];
        } else await this.download(lib, id, doc);
        continue;
      }
      const changedHere = !link || local.updatedAt > link.updatedAt;
      const changedThere = !link || link.fileId !== doc.id;
      if (changedThere && (!changedHere || doc.updatedAt > local.updatedAt))
        await this.download(lib, id, doc);
      else if (changedHere) await this.upload(lib, local);
    }

    for (const [id, link] of Object.entries(links)) {
      if (remote.has(id)) continue;
      // Deleted on another device, or in Drawers
      delete links[id];
      const local = this.store.get(id);
      if (!local) continue;
      if (local.updatedAt > link.updatedAt) await this.upload(lib, local);
      else this.store.removeFromVault(id);
    }

    for (const note of this.store.list())
      if (!links[note.id] && !remote.has(note.id) && !isBlank(note))
        await this.upload(lib, note);
  }

  private async download(
    lib: ZkLibrary,
    id: string,
    doc: VaultDoc,
  ): Promise<void> {
    const opened = await lib.open(doc.id);
    if (!opened) return;
    const { title, body } = markdownToNote(
      new TextDecoder().decode(opened.data),
    );
    const local = this.store.get(id);
    const note: Note = {
      id,
      title,
      body,
      createdAt: local?.createdAt ?? doc.createdAt ?? doc.updatedAt,
      updatedAt: doc.updatedAt,
    };
    this.saved.links[id] = { fileId: doc.id, updatedAt: note.updatedAt };
    this.store.putFromVault(note);
  }

  private async upload(lib: ZkLibrary, note: Note): Promise<void> {
    const { updatedAt } = note;
    const doc = await lib.save({
      docId: NOTE_DOC_PREFIX + note.id,
      name: noteFileName(note),
      data: new Blob([noteToMarkdown(note.title, note.body)], {
        type: "text/markdown;charset=utf-8",
      }),
      createdAt: note.createdAt,
    });
    this.saved.links[note.id] = { fileId: doc.id, updatedAt };
  }
}

export const notesSync = new NotesVaultSync(notesStore);

/** Unlock with a key kept on this device, or finish signing in on ZK Store. */
export function reconnect(): Promise<boolean> {
  if (zkSession.hasSignInAnswer() || zkSession.hasStoredKey())
    return zkSession.restore();
  return Promise.resolve(false);
}

// Unlocking (or switching vaults, or the server coming back) syncs; so does
// coming back to the app, to pick up what other devices changed.
if (typeof window !== "undefined") {
  let last = "";
  zkSession.subscribe(() => {
    const { status, vaultId, offline } = zkSession.getState();
    const key = `${status}:${vaultId}:${offline}`;
    if (key === last) return;
    last = key;
    void notesSync.syncNow();
  });
  window.addEventListener?.("online", () => void notesSync.syncNow());
  document.addEventListener?.("visibilitychange", () => {
    if (document.visibilityState === "visible" && zkSession.getUserKey())
      void notesSync.syncNow();
  });
  setInterval(() => {
    if (document.visibilityState === "visible" && zkSession.getUserKey())
      void notesSync.syncNow();
  }, 60_000);
}
