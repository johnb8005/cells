// Notes live in the browser (localStorage), like the other Desk apps' local
// documents: no account needed and they work offline. Connecting a vault
// (vault.ts) keeps them there too, so every device sees the same notes.
import { isBlankBody, markdownFileToNote } from "./markdown";

export const STORAGE_KEY = "desk-notes";

export interface Note {
  id: string;
  title: string;
  /** Markdown: paragraphs, headings, bullets, bold and italic. */
  body: string;
  createdAt: number;
  updatedAt: number;
}

/** A file opened as a note: its name and its text. */
export interface MarkdownFile {
  name: string;
  text: string;
}

/** Who changed the notes: someone typing here, or the vault's copy coming in. */
export type ChangeSource = "user" | "vault";
type Listener = (source: ChangeSource) => void;

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** True when a note has nothing in it worth keeping. */
export function isBlank(note: Pick<Note, "title" | "body">): boolean {
  return note.title.trim() === "" && isBlankBody(note.body);
}

export class NotesStore {
  private notes: Note[];
  private listeners = new Set<Listener>();

  constructor(
    private storage: Storage | undefined = typeof localStorage !== "undefined"
      ? localStorage
      : undefined,
  ) {
    this.notes = this.load();
  }

  private load(): Note[] {
    try {
      const stored = this.storage?.getItem(STORAGE_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      if (!Array.isArray(parsed)) return [];
      // Notes from before formatting had a "kind"; their body is Markdown already
      return parsed.map(
        ({ id, title, body, createdAt, updatedAt }: Note): Note => ({
          id,
          title: title ?? "",
          body: body ?? "",
          createdAt,
          updatedAt,
        }),
      );
    } catch (e) {
      console.error("Failed to load notes:", e);
      return [];
    }
  }

  private save(source: ChangeSource = "user"): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.notes));
    } catch (e) {
      console.error("Failed to save notes:", e);
    }
    this.listeners.forEach((listener) => listener(source));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Every note, newest first by when it was created. */
  list(): Note[] {
    return [...this.notes].sort((a, b) => b.createdAt - a.createdAt);
  }

  get(id: string): Note | undefined {
    return this.notes.find((n) => n.id === id);
  }

  create(now = Date.now()): Note {
    const note: Note = {
      id: newId(),
      title: "",
      body: "",
      createdAt: now,
      updatedAt: now,
    };
    this.notes.push(note);
    this.save();
    return note;
  }

  /** A note with something in it already, such as an opened .md file. */
  add(fields: Pick<Note, "title" | "body">, now = Date.now()): Note {
    const note: Note = {
      id: newId(),
      title: fields.title,
      body: fields.body,
      createdAt: now,
      updatedAt: now,
    };
    this.notes.push(note);
    this.save();
    return note;
  }

  /** Each opened .md file as a new note, in the order given. */
  addFiles(files: MarkdownFile[], now = Date.now()): Note[] {
    return files.map((f) => this.add(markdownFileToNote(f.name, f.text), now));
  }

  update(
    id: string,
    changes: Partial<Pick<Note, "title" | "body">>,
    now = Date.now(),
  ): void {
    const note = this.get(id);
    if (!note) return;
    if (
      (changes.title === undefined || changes.title === note.title) &&
      (changes.body === undefined || changes.body === note.body)
    )
      return;
    Object.assign(note, changes, {
      updatedAt: Math.max(now, note.updatedAt + 1),
    });
    this.save();
  }

  delete(id: string): void {
    this.notes = this.notes.filter((n) => n.id !== id);
    this.save();
  }

  /** Drops a note left empty (opened with "+" and closed without typing). */
  discardIfBlank(id: string): boolean {
    const note = this.get(id);
    if (!note || !isBlank(note)) return false;
    this.delete(id);
    return true;
  }

  // ---- From the vault (not changes to send back) ----

  /** Add or replace a note as the vault has it. */
  putFromVault(note: Note): void {
    const i = this.notes.findIndex((n) => n.id === note.id);
    if (i >= 0) this.notes[i] = { ...note };
    else this.notes.push({ ...note });
    this.save("vault");
  }

  /** A note deleted on another device. */
  removeFromVault(id: string): void {
    const before = this.notes.length;
    this.notes = this.notes.filter((n) => n.id !== id);
    if (this.notes.length !== before) this.save("vault");
  }
}

export const notesStore = new NotesStore();
