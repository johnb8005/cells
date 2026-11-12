// Cell notes (right-click > Insert note, Shift+F2): text attached to a cell,
// shown when you point at it, like Excel's notes and Google Sheets' notes.
// Pure helpers; the sheet keeps notes by "row,col".

import type { CellRange } from "./types";
import { type Axis, shiftIndex } from "./structure";

export type Notes = Record<string, string>;

export const noteKey = (row: number, col: number) => `${row},${col}`;

/** Notes after inserting/deleting rows or columns; a deleted cell's note goes. */
export function shiftNotes(
  notes: Notes,
  axis: Axis,
  at: number,
  count: number,
): Notes {
  const result: Notes = {};
  for (const [key, text] of Object.entries(notes)) {
    const [row, col] = key.split(",").map(Number);
    if (axis === "row") {
      const r = shiftIndex(row, at, count);
      if (r !== null) result[noteKey(r, col)] = text;
    } else {
      const c = shiftIndex(col, at, count);
      if (c !== null) result[noteKey(row, c)] = text;
    }
  }
  return result;
}

/** The notes whose cells are in a range. */
export function notesInRange(notes: Notes, range: CellRange): string[] {
  const minRow = Math.min(range.start.row, range.end.row);
  const maxRow = Math.max(range.start.row, range.end.row);
  const minCol = Math.min(range.start.col, range.end.col);
  const maxCol = Math.max(range.start.col, range.end.col);
  return Object.keys(notes).filter((key) => {
    const [row, col] = key.split(",").map(Number);
    return row >= minRow && row <= maxRow && col >= minCol && col <= maxCol;
  });
}
