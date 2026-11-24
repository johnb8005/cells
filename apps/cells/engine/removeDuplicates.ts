// Data > Remove duplicates, like Excel's: within a range, keep the first
// row of each set of rows that match in the chosen columns and remove the
// rest, moving the rows below up. Text matches regardless of case and
// surrounding spaces; numbers and dates by value. One undo step.

import type { Cell, CellRange } from "./types";
import { store } from "./store";
import { history } from "./history";
import { formulaEngine } from "./formulas";
import { moveRowFormula } from "./formulaUtils";
import { normalizeRange } from "./cellOps";
import { applyFilter, cellSortValue } from "./dataOps";

export interface DuplicateResult {
  /** Rows removed */
  removed: number;
  /** Unique rows that remain (not counting the header) */
  remaining: number;
}

/** What a cell counts as when comparing rows. */
function compareKey(row: number, col: number): string {
  const v = cellSortValue(row, col);
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") return `n:${v}`;
  if (typeof v === "boolean") return `b:${v}`;
  return `s:${String(v).trim().toLowerCase()}`;
}

/**
 * The rows (absolute indexes) of a range to keep: the header, if any, and
 * the first of each set of rows that match in `cols`.
 */
export function rowsToKeep(
  range: CellRange,
  cols: number[],
  hasHeader: boolean,
): number[] {
  const { minRow, maxRow } = normalizeRange(range);
  const keep: number[] = hasHeader ? [minRow] : [];
  const seen = new Set<string>();
  for (let row = hasHeader ? minRow + 1 : minRow; row <= maxRow; row++) {
    const key = JSON.stringify(cols.map((c) => compareKey(row, c)));
    if (seen.has(key)) continue;
    seen.add(key);
    keep.push(row);
  }
  return keep;
}

/** Count what removing duplicates would do, without changing anything. */
export function findDuplicates(
  range: CellRange,
  cols: number[],
  hasHeader: boolean,
): DuplicateResult {
  const { minRow, maxRow } = normalizeRange(range);
  const keep = rowsToKeep(range, cols, hasHeader);
  const rows = maxRow - minRow + 1;
  return {
    removed: rows - keep.length,
    remaining: keep.length - (hasHeader ? 1 : 0),
  };
}

/**
 * Remove the duplicate rows of a range, comparing `cols` (all the range's
 * columns when empty). Cells outside the range don't move. Undoable.
 */
export function removeDuplicates(
  range: CellRange,
  cols: number[],
  hasHeader: boolean,
): DuplicateResult {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const compare = cols.length
    ? cols
    : Array.from({ length: maxCol - minCol + 1 }, (_, i) => minCol + i);
  const keep = rowsToKeep(range, compare, hasHeader);
  const result = {
    removed: maxRow - minRow + 1 - keep.length,
    remaining: keep.length - (hasHeader ? 1 : 0),
  };
  if (!result.removed) return result;

  const rows: (Cell | undefined)[][] = keep.map((row) => {
    const cells: (Cell | undefined)[] = [];
    for (let col = minCol; col <= maxCol; col++)
      cells.push(store.getCell(row, col));
    return cells;
  });

  const captured: CellRange = {
    start: { row: minRow, col: minCol },
    end: { row: maxRow, col: maxCol },
  };
  history.startCapture(captured);
  const engineInput: {
    row: number;
    col: number;
    value: string | number | null;
  }[] = [];
  for (let to = minRow; to <= maxRow; to++) {
    const i = to - minRow;
    const fromRow = keep[i];
    for (let col = minCol; col <= maxCol; col++) {
      const cell = fromRow === undefined ? undefined : rows[i]![col - minCol];
      if (!cell) {
        engineInput.push({ row: to, col, value: null });
        store.restoreCell(to, col, undefined);
        continue;
      }
      const formula = cell.formula
        ? moveRowFormula(cell.formula, fromRow!, to)
        : undefined;
      engineInput.push({ row: to, col, value: formula ?? cell.value });
      store.restoreCell(to, col, { ...cell, formula });
    }
  }
  formulaEngine.setCellValues(engineInput);
  history.endCapture(captured);

  if (store.getFilter()) applyFilter();
  store.refresh();
  return result;
}
