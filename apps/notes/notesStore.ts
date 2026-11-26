// Notes live in the browser (localStorage), like the other Desk apps' local
// documents: no account needed and they work offline.
import { listToText, textToList, type NoteKind } from "./markdown";

export const STORAGE_KEY = "desk-notes";

export interface Note {
  id: string;
  title: string;
  /** Markdown: plain text, or "- " items when kind is "list". */
  body: string;
  kind: NoteKind;
  createdAt: number;
  updatedAt: number;
}

type Listener = () => void;

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** True when a note has nothing in it worth keeping. */
export function isBlank(note: Pick<Note, "title" | "body">): boolean {
  return (
    note.title.trim() === "" &&
    note.body.replace(/^\s*-\s?/gm, "").trim() === ""
  );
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
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      console.error("Failed to load notes:", e);
      return [];
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.notes));
    } catch (e) {
      console.error("Failed to save notes:", e);
    }
    this.listeners.forEach((listener) => listener());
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

  create(kind: NoteKind = "text", now = Date.now()): Note {
    const note: Note = {
      id: newId(),
      title: "",
      body: kind === "list" ? "- " : "",
      kind,
      createdAt: now,
      updatedAt: now,
    };
    this.notes.push(note);
    this.save();
    return note;
  }

  update(
    id: string,
    changes: Partial<Pick<Note, "title" | "body">>,
    now = Date.now(),
  ): void {
    const note = this.get(id);
    if (!note) return;
    Object.assign(note, changes, { updatedAt: now });
    this.save();
  }

  /** Switches a note between plain text and a bullet list. */
  setKind(id: string, kind: NoteKind, now = Date.now()): void {
    const note = this.get(id);
    if (!note || note.kind === kind) return;
    note.body = kind === "list" ? textToList(note.body) : listToText(note.body);
    note.kind = kind;
    note.updatedAt = now;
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
}

export const notesStore = new NotesStore();
