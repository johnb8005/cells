// Pure helpers for formula/fill/clipboard logic. No imports of store or the
// WASM engine so they stay unit-testable.

import { colToLetter, letterToCol } from "./types";
import { isDateFormat } from "./dates";

// Matches a single cell reference with optional $ anchors, e.g. A1, $A1, A$1, $A$1
const REF_PATTERN = /(\$?)([A-Za-z]{1,3})(\$?)([0-9]+)/g;

function isIdentifierChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_.$]/.test(ch);
}

interface CellRefParts {
  colAnchor: string;
  col: number;
  rowAnchor: string;
  row: number;
  /** Written with a sheet name, like Data!A1 */
  qualified: boolean;
}

function writeRef(
  colAnchor: string,
  col: number,
  rowAnchor: string,
  row: number,
): string {
  if (col < 0 || row < 0) return "#REF!";
  return `${colAnchor}${colToLetter(col)}${rowAnchor}${row + 1}`;
}

/**
 * Rewrite every cell reference in a formula with `rewrite`. Quoted strings
 * and function names (SUM(, LOG10() are left alone.
 */
function mapCellReferences(
  formula: string,
  rewrite: (ref: CellRefParts) => string,
): string {
  let result = "";
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i];
    // Skip over string literals
    if (ch === '"') {
      const close = formula.indexOf('"', i + 1);
      const end = close === -1 ? formula.length : close + 1;
      result += formula.substring(i, end);
      i = end;
      continue;
    }

    REF_PATTERN.lastIndex = i;
    const match = REF_PATTERN.exec(formula);
    if (!match || match.index !== i) {
      result += ch;
      i++;
      continue;
    }

    const [full, colAnchor, colLetters, rowAnchor, rowDigits] = match;
    const before = formula[i - 1];
    const after = formula[i + full.length];
    // Part of a longer identifier (e.g. LOG10) or a function call name
    if (isIdentifierChar(before) || after === "(" || isIdentifierChar(after)) {
      result += full;
      i += full.length;
      continue;
    }

    result += rewrite({
      colAnchor,
      col: letterToCol(colLetters.toUpperCase()),
      rowAnchor,
      row: parseInt(rowDigits, 10) - 1,
      qualified: before === "!",
    });
    i += full.length;
  }

  return result;
}

/**
 * Shift relative cell references in a formula by (deltaRow, deltaCol).
 * Anchored parts ($A, $1) are left untouched. References that would move
 * off-sheet become #REF!. Quoted strings and function names (SUM(, LOG10()
 * are not modified.
 */
export function adjustFormulaReferences(
  formula: string,
  deltaRow: number,
  deltaCol: number,
): string {
  if (!formula.startsWith("=") || (deltaRow === 0 && deltaCol === 0))
    return formula;

  return mapCellReferences(formula, (ref) =>
    writeRef(
      ref.colAnchor,
      ref.colAnchor === "$" ? ref.col : ref.col + deltaCol,
      ref.rowAnchor,
      ref.rowAnchor === "$" ? ref.row : ref.row + deltaRow,
    ),
  );
}

/**
 * A formula that moves with its row when rows are sorted: relative
 * references to its own row follow it (=A2*B2 on row 2 becomes =A5*B5 on
 * row 5), everything else keeps pointing where it did (a header cell, a
 * total, $-anchored rows, other sheets).
 */
export function moveRowFormula(
  formula: string,
  fromRow: number,
  toRow: number,
): string {
  if (!formula.startsWith("=") || fromRow === toRow) return formula;

  return mapCellReferences(formula, (ref) =>
    writeRef(
      ref.colAnchor,
      ref.col,
      ref.rowAnchor,
      !ref.qualified && ref.rowAnchor !== "$" && ref.row === fromRow
        ? toRow
        : ref.row,
    ),
  );
}

/**
 * A formula pasted transposed. References into the copied block point at
 * where those cells landed (rows become columns), so a row of totals still
 * adds up its own figures; other relative references shift by how far the
 * block moved.
 */
export function transposeFormula(
  formula: string,
  block: { row: number; col: number; rows: number; cols: number },
  target: { row: number; col: number },
): string {
  if (!formula.startsWith("=")) return formula;
  const deltaRow = target.row - block.row;
  const deltaCol = target.col - block.col;
  return mapCellReferences(formula, (ref) => {
    const inside =
      !ref.qualified &&
      ref.row >= block.row &&
      ref.row < block.row + block.rows &&
      ref.col >= block.col &&
      ref.col < block.col + block.cols;
    if (inside) {
      return writeRef(
        ref.colAnchor,
        target.col + (ref.row - block.row),
        ref.rowAnchor,
        target.row + (ref.col - block.col),
      );
    }
    return writeRef(
      ref.colAnchor,
      ref.colAnchor === "$" ? ref.col : ref.col + deltaCol,
      ref.rowAnchor,
      ref.rowAnchor === "$" ? ref.row : ref.row + deltaRow,
    );
  });
}

export interface FillSourceCell {
  value: string | number | null;
  formula?: string;
  format?: object;
}

export interface FillResultCell {
  value: string | number | null;
  formula?: string;
  format?: object;
}

// Text ending in an integer, e.g. "Item 1" -> increments to "Item 2"
const TRAILING_INT = /^(.*?)(\d+)$/;

/**
 * Compute the cells produced by dragging the fill handle along one lane
 * (a single row or column of the source range extended in one direction).
 *
 * - All-numeric sources with 2+ cells continue the linear series.
 * - Single text values with a trailing integer increment ("Week 1" -> "Week 2").
 * - Formulas are copied with relative references shifted by the offset.
 * - Everything else repeats cyclically.
 *
 * `direction` is +1 when filling forward (down/right) and -1 when filling
 * backward (up/left). `axis` tells us which way formula references shift.
 */
export function computeFillLane(
  source: FillSourceCell[],
  targetCount: number,
  direction: 1 | -1,
  axis: "row" | "col",
): FillResultCell[] {
  const n = source.length;
  const results: FillResultCell[] = [];
  if (n === 0 || targetCount <= 0) return results;

  const allNumeric = source.every(
    (c) => !c.formula && typeof c.value === "number",
  );
  const numbers = allNumeric ? source.map((c) => c.value as number) : [];
  // A single date continues day by day, like Sheets and Excel
  const firstFormat = (source[0].format as { numberFormat?: string })
    ?.numberFormat;
  const singleDate =
    n === 1 &&
    allNumeric &&
    isDateFormat(firstFormat) &&
    firstFormat !== "time";
  const isSeries = allNumeric && (n >= 2 || singleDate);
  const step =
    allNumeric && n >= 2 ? (numbers[n - 1] - numbers[0]) / (n - 1) : 1;

  const singleTextMatch =
    n === 1 && !source[0].formula && typeof source[0].value === "string"
      ? (source[0].value as string).match(TRAILING_INT)
      : null;

  for (let i = 0; i < targetCount; i++) {
    // Which source cell does this target inherit from?
    const srcIdx = direction === 1 ? i % n : n - 1 - (i % n);
    const src = source[srcIdx];
    const format = src.format ? { ...src.format } : undefined;

    if (isSeries) {
      const base = direction === 1 ? numbers[n - 1] : numbers[0];
      results.push({ value: base + step * (i + 1) * direction, format });
      continue;
    }

    if (singleTextMatch) {
      const [, prefix, digits] = singleTextMatch;
      const next = parseInt(digits, 10) + (i + 1) * direction;
      if (next >= 0) {
        const padded = String(next).padStart(digits.length, "0");
        results.push({ value: `${prefix}${padded}`, format });
        continue;
      }
    }

    if (src.formula) {
      // Distance from the source cell this target copies from
      const offset =
        direction === 1 ? i + 1 + (n - 1 - srcIdx) : -(i + 1) - srcIdx;
      const adjusted =
        axis === "row"
          ? adjustFormulaReferences(src.formula, offset, 0)
          : adjustFormulaReferences(src.formula, 0, offset);
      results.push({ value: null, formula: adjusted, format });
      continue;
    }

    results.push({ value: src.value, format });
  }

  return results;
}

/**
 * Serialize a 2D array of display strings as TSV for the system clipboard.
 * A value holding a tab, a line break or a leading quote is wrapped in quotes
 * (inner quotes doubled), like Excel and Google Sheets do, so multi-line cells
 * survive the trip.
 */
export function toTSV(rows: string[][]): string {
  const field = (value: string) =>
    /[\t\n\r]/.test(value) || value.startsWith('"')
      ? `"${value.replace(/"/g, '""')}"`
      : value;
  return rows.map((cols) => cols.map(field).join("\t")).join("\n");
}

/**
 * Parse clipboard text into a 2D array. Handles \r\n, a trailing newline,
 * and the quoted fields Excel, Google Sheets and Numbers write for cells that
 * hold line breaks or tabs ("line 1\nline 2", with "" for a quote). A field
 * that opens with a quote but never closes cleanly is taken literally.
 */
export function parseTSV(text: string): string[][] {
  const src = text.replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  const n = src.length;
  for (;;) {
    let value: string | null = null;
    if (src[i] === '"') {
      // A quoted field ends at a lone quote followed by a tab, newline or end
      let j = i + 1;
      let buf = "";
      while (j < n) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            buf += '"';
            j += 2;
            continue;
          }
          const next = src[j + 1];
          if (next === undefined || next === "\t" || next === "\n") {
            value = buf;
            i = j + 1;
          }
          break;
        }
        buf += src[j++];
      }
    }
    if (value === null) {
      let j = i;
      while (j < n && src[j] !== "\t" && src[j] !== "\n") j++;
      value = src.slice(i, j);
      i = j;
    }
    row.push(value);
    if (i >= n) break;
    if (src[i] === "\t") {
      i++;
      continue;
    }
    // Newline: end of row
    rows.push(row);
    row = [];
    i++;
    if (i >= n) return rows; // A trailing newline is a copy artifact
  }
  rows.push(row);
  return rows;
}

/**
 * Ctrl+Arrow navigation: find the row/col to jump to along one axis,
 * mimicking Google Sheets "jump to edge of data block" behavior.
 *
 * `isFilled(pos)` reports whether the cell at 1D position `pos` along the
 * axis has content. `limit` is the largest position to consider.
 */
export function findJumpTarget(
  current: number,
  delta: 1 | -1,
  isFilled: (pos: number) => boolean,
  limit: number,
): number {
  const next = current + delta;
  if (next < 0) return 0;
  if (next > limit) return limit;

  if (isFilled(current) && isFilled(next)) {
    // Inside a block: move to its far edge
    let pos = next;
    while (pos + delta >= 0 && pos + delta <= limit && isFilled(pos + delta)) {
      pos += delta;
    }
    return pos;
  }

  // On an edge or in empty space: move to the start of the next block
  let pos = next;
  while (pos >= 0 && pos <= limit && !isFilled(pos)) {
    pos += delta;
  }
  if (pos < 0) return 0;
  if (pos > limit) return limit;
  return pos;
}

// Spreadsheet error codes. Not every code ends in "!" (e.g. #NAME?, #N/A).
export function isErrorValue(
  value: string | number | null | undefined,
): boolean {
  if (typeof value !== "string") return false;
  return /^#(?:[A-Z0-9\/]+[!?]|N\/A)$/.test(value);
}
