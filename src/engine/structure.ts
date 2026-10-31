// Pure helpers for inserting and deleting rows or columns: how formula
// references, ranges and per-index settings move. No imports of store or the
// WASM engine so they stay unit-testable; structureOps.ts wires them up.

import { colToLetter, letterToCol } from "./types";

export type Axis = "row" | "col";

/**
 * One structural edit on one sheet: `count` rows/columns inserted before
 * index `at` (count > 0), or deleted starting at `at` (count < 0).
 */
export interface StructureChange {
  /** Name of the sheet whose rows or columns change */
  sheet: string;
  axis: Axis;
  at: number;
  count: number;
}

/**
 * Where a single index ends up: unchanged above the edit, shifted below it,
 * null when it was deleted.
 */
export function shiftIndex(
  index: number,
  at: number,
  count: number,
): number | null {
  if (count < 0 && index >= at && index < at - count) return null;
  return index >= at ? index + count : index;
}

/**
 * Where a span of indexes (a range's rows or columns) ends up. Inserting
 * inside it grows it, inserting right after it doesn't (like Google
 * Sheets); deleting part of it shrinks it, deleting all of it gives null.
 */
export function shiftSpan(
  start: number,
  end: number,
  at: number,
  count: number,
): [number, number] | null {
  if (count >= 0) {
    return [start >= at ? start + count : start, end >= at ? end + count : end];
  }
  const last = at - count - 1; // last deleted index
  if (start >= at && end <= last) return null;
  const newStart = start < at ? start : start > last ? start + count : at;
  const newEnd = end < at ? end : end > last ? end + count : at - 1;
  return [newStart, newEnd];
}

/** A Map keyed by row or column index (widths, heights) after an edit. */
export function shiftIndexMap<T>(
  map: Map<number, T>,
  at: number,
  count: number,
): Map<number, T> {
  const result = new Map<number, T>();
  map.forEach((value, index) => {
    const moved = shiftIndex(index, at, count);
    if (moved !== null) result.set(moved, value);
  });
  return result;
}

/** A list of indexes (hidden rows) after an edit; deleted ones drop out. */
export function shiftIndexList(
  list: number[],
  at: number,
  count: number,
): number[] {
  return list
    .map((index) => shiftIndex(index, at, count))
    .filter((index): index is number => index !== null);
}

/**
 * Frozen rows/columns after an edit: inserting inside the frozen block
 * grows it, deleting frozen rows shrinks it.
 */
export function shiftFrozen(frozen: number, at: number, count: number): number {
  if (frozen <= 0) return 0;
  const span = shiftSpan(0, frozen - 1, at, count);
  if (count > 0 && at >= frozen) return frozen;
  return span ? span[1] + 1 : 0;
}

function unquoteSheet(part: string): string {
  return part.startsWith("'") ? part.slice(1, -1).replace(/''/g, "'") : part;
}

// A reference at the current position: an optional sheet, then a cell or
// cell range (A1, $B$2:C9), a column range (A:C) or a row range (3:5)
const SHEET = String.raw`(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?`;
const CELL_RANGE = new RegExp(
  SHEET +
    String.raw`(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?`,
  "y",
);
const COL_RANGE = new RegExp(
  SHEET + String.raw`(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})`,
  "y",
);
const ROW_RANGE = new RegExp(SHEET + String.raw`(\$?)(\d+):(\$?)(\d+)`, "y");

function isNameChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_.$]/.test(ch);
}

/** Matches one of the reference patterns at `i`, or null. */
function matchAt(
  formula: string,
  pattern: RegExp,
  i: number,
): RegExpExecArray | null {
  pattern.lastIndex = i;
  const match = pattern.exec(formula);
  if (!match) return null;
  const after = formula[i + match[0].length];
  // A function name (LOG10() or part of a longer name
  if (after === "(" || isNameChar(after) || after === "!") return null;
  return match;
}

/**
 * A formula after rows or columns were inserted or deleted on a sheet.
 * Every reference to that sheet moves (anchored or not, since the cells
 * themselves moved); references to deleted cells become #REF!.
 * `formulaSheet` is the sheet the formula lives on, which unqualified
 * references point at.
 */
export function shiftFormula(
  formula: string,
  change: StructureChange,
  formulaSheet: string,
): string {
  if (!formula.startsWith("=") || change.count === 0) return formula;
  const target = change.sheet.toLowerCase();
  const pointsAtTarget = (sheetPart: string | undefined) =>
    (sheetPart ? unquoteSheet(sheetPart) : formulaSheet).toLowerCase() ===
    target;
  const { axis, at, count } = change;

  let result = "";
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i];
    if (ch === '"') {
      const close = formula.indexOf('"', i + 1);
      const end = close === -1 ? formula.length : close + 1;
      result += formula.substring(i, end);
      i = end;
      continue;
    }
    if (isNameChar(formula[i - 1]) || formula[i - 1] === "'") {
      result += ch;
      i++;
      continue;
    }

    const cell = matchAt(formula, CELL_RANGE, i);
    if (cell) {
      const [full, sheetPart, ca1, c1, ra1, r1, ca2, c2, ra2, r2] = cell;
      i += full.length;
      if (!pointsAtTarget(sheetPart)) {
        result += full;
        continue;
      }
      const prefix = sheetPart ? `${sheetPart}!` : "";
      let cols: [number, number] | null = [
        letterToCol(c1.toUpperCase()),
        letterToCol((c2 ?? c1).toUpperCase()),
      ];
      let rows: [number, number] | null = [
        parseInt(r1, 10) - 1,
        parseInt(r2 ?? r1, 10) - 1,
      ];
      const isRange = c2 !== undefined;
      if (isRange) {
        // Shift the span in order, then write the ends back as typed
        const flipC = cols[0] > cols[1];
        const flipR = rows[0] > rows[1];
        const ordered = (span: [number, number], flip: boolean) =>
          flip ? ([span[1], span[0]] as [number, number]) : span;
        if (axis === "col") {
          const shifted = shiftSpan(...ordered(cols, flipC), at, count);
          cols = shifted && ordered(shifted, flipC);
        } else {
          const shifted = shiftSpan(...ordered(rows, flipR), at, count);
          rows = shifted && ordered(shifted, flipR);
        }
      } else if (axis === "col") {
        const c = shiftIndex(cols[0], at, count);
        cols = c === null ? null : [c, c];
      } else {
        const r = shiftIndex(rows[0], at, count);
        rows = r === null ? null : [r, r];
      }
      if (!cols || !rows) {
        result += "#REF!";
        continue;
      }
      const first = `${ca1}${colToLetter(cols[0])}${ra1}${rows[0] + 1}`;
      result += isRange
        ? `${prefix}${first}:${ca2}${colToLetter(cols[1])}${ra2}${rows[1] + 1}`
        : `${prefix}${first}`;
      continue;
    }

    const colRange = matchAt(formula, COL_RANGE, i);
    const rowRange = colRange ? null : matchAt(formula, ROW_RANGE, i);
    const whole = colRange ?? rowRange;
    if (whole) {
      const [full, sheetPart, a1, x1, a2, x2] = whole;
      i += full.length;
      const wholeAxis: Axis = colRange ? "col" : "row";
      if (wholeAxis !== axis || !pointsAtTarget(sheetPart)) {
        result += full;
        continue;
      }
      const parse = (x: string) =>
        colRange ? letterToCol(x.toUpperCase()) : parseInt(x, 10) - 1;
      const write = (n: number) => (colRange ? colToLetter(n) : String(n + 1));
      const lo = Math.min(parse(x1), parse(x2));
      const hi = Math.max(parse(x1), parse(x2));
      const span = shiftSpan(lo, hi, at, count);
      result += span
        ? `${sheetPart ? `${sheetPart}!` : ""}${a1}${write(span[0])}:${a2}${write(span[1])}`
        : "#REF!";
      continue;
    }

    result += ch;
    i++;
  }
  return result;
}

/**
 * Runs of hidden indexes between `first` and `last`, as [start, end]
 * pairs, for the unhide arrows in the headers.
 */
export function hiddenRuns(
  isHidden: (index: number) => boolean,
  first: number,
  last: number,
): [number, number][] {
  const runs: [number, number][] = [];
  let start: number | null = null;
  for (let i = first; i <= last + 1; i++) {
    if (i <= last && isHidden(i)) {
      if (start === null) start = i;
    } else if (start !== null) {
      runs.push([start, i - 1]);
      start = null;
    }
  }
  return runs;
}
