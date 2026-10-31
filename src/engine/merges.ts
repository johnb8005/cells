// Pure helpers for merged cells. No imports of store or the WASM engine so
// they stay unit-testable; mergeOps.ts wires them to the sheet.

import type { CellRange } from "./types";
import { type Axis, shiftSpan } from "./structure";

export type MergeMode = "all" | "horizontal" | "vertical";

/** A range with start at the top left. */
export function normalized(range: CellRange): CellRange {
  return {
    start: {
      row: Math.min(range.start.row, range.end.row),
      col: Math.min(range.start.col, range.end.col),
    },
    end: {
      row: Math.max(range.start.row, range.end.row),
      col: Math.max(range.start.col, range.end.col),
    },
  };
}

export function contains(range: CellRange, row: number, col: number): boolean {
  return (
    row >= range.start.row &&
    row <= range.end.row &&
    col >= range.start.col &&
    col <= range.end.col
  );
}

export function overlaps(a: CellRange, b: CellRange): boolean {
  return (
    a.start.row <= b.end.row &&
    b.start.row <= a.end.row &&
    a.start.col <= b.end.col &&
    b.start.col <= a.end.col
  );
}

export function isSingleCell(range: CellRange): boolean {
  return range.start.row === range.end.row && range.start.col === range.end.col;
}

/** The merged range a cell is part of. */
export function mergeAt(
  merges: CellRange[] | undefined,
  row: number,
  col: number,
): CellRange | undefined {
  return merges?.find((m) => contains(m, row, col));
}

/**
 * A selection grown to take in every merge it touches (selecting part of
 * a merged cell selects all of it, like Google Sheets).
 */
export function expandToMerges(
  range: CellRange,
  merges: CellRange[] | undefined,
): CellRange {
  let result = normalized(range);
  if (!merges?.length) return result;
  let grown = true;
  while (grown) {
    grown = false;
    for (const m of merges) {
      if (!overlaps(result, m)) continue;
      const next = {
        start: {
          row: Math.min(result.start.row, m.start.row),
          col: Math.min(result.start.col, m.start.col),
        },
        end: {
          row: Math.max(result.end.row, m.end.row),
          col: Math.max(result.end.col, m.end.col),
        },
      };
      if (
        next.start.row !== result.start.row ||
        next.start.col !== result.start.col ||
        next.end.row !== result.end.row ||
        next.end.col !== result.end.col
      ) {
        result = next;
        grown = true;
      }
    }
  }
  return result;
}

/**
 * The merges that Format > Merge cells makes from a selection: one block,
 * one per row (horizontally) or one per column (vertically).
 */
export function mergeRanges(range: CellRange, mode: MergeMode): CellRange[] {
  const r = normalized(range);
  const result: CellRange[] = [];
  if (mode === "all") {
    result.push(r);
  } else if (mode === "horizontal") {
    for (let row = r.start.row; row <= r.end.row; row++) {
      result.push({
        start: { row, col: r.start.col },
        end: { row, col: r.end.col },
      });
    }
  } else {
    for (let col = r.start.col; col <= r.end.col; col++) {
      result.push({
        start: { row: r.start.row, col },
        end: { row: r.end.row, col },
      });
    }
  }
  return result.filter((m) => !isSingleCell(m));
}

/** Merges after inserting/deleting rows or columns; single cells drop out. */
export function shiftMerges(
  merges: CellRange[],
  axis: Axis,
  at: number,
  count: number,
): CellRange[] {
  const result: CellRange[] = [];
  for (const m of merges) {
    const span =
      axis === "row"
        ? shiftSpan(m.start.row, m.end.row, at, count)
        : shiftSpan(m.start.col, m.end.col, at, count);
    if (!span) continue;
    const moved: CellRange =
      axis === "row"
        ? {
            start: { row: span[0], col: m.start.col },
            end: { row: span[1], col: m.end.col },
          }
        : {
            start: { row: m.start.row, col: span[0] },
            end: { row: m.end.row, col: span[1] },
          };
    if (!isSingleCell(moved)) result.push(moved);
  }
  return result;
}

/**
 * Lines of wrapped text that fit in `width`, breaking at spaces (and inside
 * words too long for a line), and at line breaks typed with Alt+Enter.
 */
export function wrapLines(
  text: string,
  width: number,
  measure: (text: string) => number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    // A word longer than a whole line is broken between characters
    const breakWord = (word: string) => {
      for (const ch of word) {
        if (line !== "" && measure(line + ch) > width) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    };
    for (const token of paragraph.split(/(\s+)/)) {
      if (token === "") continue;
      if (/^\s+$/.test(token)) {
        if (line !== "") line += token;
      } else if (measure(line + token) <= width) {
        line += token;
      } else if (line.trim() === "") {
        line = "";
        breakWord(token);
      } else {
        lines.push(line.trimEnd());
        line = "";
        if (measure(token) <= width) line = token;
        else breakWord(token);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
