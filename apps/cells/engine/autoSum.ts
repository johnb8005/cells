// AutoSum (Alt+=), like Excel's Σ button: on one cell it proposes
// =SUM(...) over the numbers above it (or to its left) for you to confirm;
// on a range it writes the totals straight away, below each column or to
// the right of a single row, in one undo step. Average, Count, Max and Min
// work the same way.

import type { CellFormat, CellRange } from "./types";
import { colToLetter } from "./types";
import { store } from "./store";
import { history } from "./history";
import { selection } from "./selection";
import { applyCellData, normalizeRange, unionRange } from "./cellOps";
import { cellSortValue } from "./dataOps";

export type AutoFunction = "SUM" | "AVERAGE" | "COUNT" | "MAX" | "MIN";

export const AUTO_FUNCTIONS: { fn: AutoFunction; label: string }[] = [
  { fn: "SUM", label: "Sum" },
  { fn: "AVERAGE", label: "Average" },
  { fn: "COUNT", label: "Count numbers" },
  { fn: "MAX", label: "Max" },
  { fn: "MIN", label: "Min" },
];

const isNumber = (row: number, col: number) =>
  typeof cellSortValue(row, col) === "number";

const isEmpty = (row: number, col: number) => {
  const cell = store.getCell(row, col);
  return !cell || ((cell.value === null || cell.value === "") && !cell.formula);
};

const ref = (row: number, col: number) => `${colToLetter(col)}${row + 1}`;

/** A1 or A1:B5. */
export function rangeRef(range: CellRange): string {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const a = ref(minRow, minCol);
  return minRow === maxRow && minCol === maxCol
    ? a
    : `${a}:${ref(maxRow, maxCol)}`;
}

/**
 * The numbers a total in (row, col) would take: the run of numbers right
 * above it, else the run right to its left, like Excel. Null when neither
 * side has a number next to the cell.
 */
export function guessRange(row: number, col: number): CellRange | null {
  if (row > 0 && isNumber(row - 1, col)) {
    let top = row - 1;
    while (top > 0 && isNumber(top - 1, col)) top--;
    return { start: { row: top, col }, end: { row: row - 1, col } };
  }
  if (col > 0 && isNumber(row, col - 1)) {
    let left = col - 1;
    while (left > 0 && isNumber(row, left - 1)) left--;
    return { start: { row, col: left }, end: { row, col: col - 1 } };
  }
  return null;
}

/** The formula AutoSum proposes for one cell, e.g. =SUM(B2:B5). */
export function proposedFormula(
  fn: AutoFunction,
  row: number,
  col: number,
): string {
  const range = guessRange(row, col);
  return `=${fn}(${range ? rangeRef(range) : ""})`;
}

interface Total {
  row: number;
  col: number;
  over: CellRange;
}

/**
 * Where the totals for a selected range go: into its last row (or column)
 * when that is empty and the rest has numbers, else below each column, or
 * to the right of a range that is a single row.
 */
export function plannedTotals(range: CellRange): Total[] {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const cols = Array.from(
    { length: maxCol - minCol + 1 },
    (_, i) => minCol + i,
  );
  const rows = Array.from(
    { length: maxRow - minRow + 1 },
    (_, i) => minRow + i,
  );
  const hasNumber = (r: number[], c: number[]) =>
    r.some((row) => c.some((col) => isNumber(row, col)));
  const column = (col: number, from: number, to: number): CellRange => ({
    start: { row: from, col },
    end: { row: to, col },
  });
  const row = (r: number, from: number, to: number): CellRange => ({
    start: { row: r, col: from },
    end: { row: r, col: to },
  });

  // An empty last row: totals of the columns above it
  if (
    maxRow > minRow &&
    cols.every((c) => isEmpty(maxRow, c)) &&
    hasNumber(rows.slice(0, -1), cols)
  )
    return cols
      .filter((c) => hasNumber(rows.slice(0, -1), [c]))
      .map((c) => ({
        row: maxRow,
        col: c,
        over: column(c, minRow, maxRow - 1),
      }));

  // An empty last column: totals of the rows to its left
  if (
    maxCol > minCol &&
    rows.every((r) => isEmpty(r, maxCol)) &&
    hasNumber(rows, cols.slice(0, -1))
  )
    return rows
      .filter((r) => hasNumber([r], cols.slice(0, -1)))
      .map((r) => ({ row: r, col: maxCol, over: row(r, minCol, maxCol - 1) }));

  // One row of numbers: the total goes to its right
  if (minRow === maxRow && maxCol > minCol)
    return hasNumber(rows, cols)
      ? [{ row: minRow, col: maxCol + 1, over: row(minRow, minCol, maxCol) }]
      : [];

  // Otherwise a total under each column that has numbers
  return cols
    .filter((c) => hasNumber(rows, [c]))
    .map((c) => ({ row: maxRow + 1, col: c, over: column(c, minRow, maxRow) }));
}

/** The number format of the first number a total takes (currency stays currency). */
function totalFormat(over: CellRange, fn: AutoFunction): string | undefined {
  if (fn === "COUNT") return undefined;
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(over);
  for (let r = minRow; r <= maxRow; r++)
    for (let c = minCol; c <= maxCol; c++)
      if (isNumber(r, c)) return store.getCell(r, c)?.format?.numberFormat;
  return undefined;
}

/**
 * Write the totals for a selected range in one undo step, and select the
 * range with its totals. Returns how many totals were written.
 */
export function writeTotals(fn: AutoFunction, range: CellRange): number {
  const totals = plannedTotals(range);
  if (!totals.length) return 0;
  const written: CellRange = totals.reduce<CellRange>(
    (acc, t) => unionRange(acc, { start: t, end: t }),
    { start: totals[0]!, end: totals[0]! },
  );
  history.startCapture(written);
  for (const t of totals) {
    const existing = store.getCell(t.row, t.col)?.format;
    const numberFormat = existing?.numberFormat ?? totalFormat(t.over, fn);
    const format: CellFormat | undefined = numberFormat
      ? { ...existing, numberFormat }
      : existing;
    applyCellData(t.row, t.col, {
      formula: `=${fn}(${rangeRef(t.over)})`,
      format,
    });
  }
  history.endCapture(written);
  store.refresh();
  return totals.length;
}

/**
 * The Σ button and Alt+=: on one cell, start editing it with the proposed
 * formula (Enter confirms); on a range, write its totals and select them.
 */
export function runAutoSum(
  fn: AutoFunction,
  edit: (row: number, col: number, text: string) => void,
): void {
  const range = selection.getEffectiveRange();
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const merge = store.getMergeAt(minRow, minCol);
  const single =
    (minRow === maxRow && minCol === maxCol) ||
    (!!merge &&
      rangeRef(merge) ===
        rangeRef({
          start: { row: minRow, col: minCol },
          end: { row: maxRow, col: maxCol },
        }));
  if (single) {
    edit(minRow, minCol, proposedFormula(fn, minRow, minCol));
    return;
  }
  const totals = plannedTotals(range);
  if (!writeTotals(fn, range)) return;
  const all = totals.reduce<CellRange>(
    (acc, t) => unionRange(acc, { start: t, end: t }),
    range,
  );
  const n = normalizeRange(all);
  selection.setSelection({
    start: { row: n.minRow, col: n.minCol },
    end: { row: n.maxRow, col: n.maxCol },
  });
}
