// Cell notes on the active sheet. Each change is one undo step.

import type { CellRange } from "./types";
import { store } from "./store";
import { history } from "./history";
import { noteKey, notesInRange } from "./notes";

export function getNote(row: number, col: number): string | undefined {
  return store.getActiveSheet().notes?.[noteKey(row, col)];
}

/** Set a cell's note; empty text deletes it. */
export function setNote(row: number, col: number, text: string): void {
  const sheet = store.getActiveSheet();
  const key = noteKey(row, col);
  const trimmed = text.replace(/\s+$/, "");
  if ((sheet.notes?.[key] ?? "") === trimmed) return;
  history.recordSheets(
    [sheet.id],
    () => {
      const notes = { ...sheet.notes };
      if (trimmed) notes[key] = trimmed;
      else delete notes[key];
      sheet.notes = Object.keys(notes).length ? notes : undefined;
      store.refresh();
    },
    { rebuild: false },
  );
}

export function hasNotesIn(range: CellRange): boolean {
  const notes = store.getActiveSheet().notes;
  return !!notes && notesInRange(notes, range).length > 0;
}

/** Delete the notes in a range (right-click > Delete notes). */
export function clearNotesIn(range: CellRange): void {
  const sheet = store.getActiveSheet();
  if (!sheet.notes) return;
  const keys = notesInRange(sheet.notes, range);
  if (!keys.length) return;
  history.recordSheets(
    [sheet.id],
    () => {
      const notes = { ...sheet.notes };
      for (const key of keys) delete notes[key];
      sheet.notes = Object.keys(notes).length ? notes : undefined;
      store.refresh();
    },
    { rebuild: false },
  );
}

type Listener = () => void;

/** Which note is open for editing (Shift+F2, right-click > Insert note). */
class NoteEditor {
  cell: { row: number; col: number } | null = null;
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  open(row: number, col: number): void {
    this.cell = { row, col };
    this.listeners.forEach((l) => l());
  }

  close(): void {
    this.cell = null;
    this.listeners.forEach((l) => l());
  }
}

export const noteEditor = new NoteEditor();
