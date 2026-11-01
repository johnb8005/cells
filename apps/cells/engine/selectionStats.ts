import type { Cell, CellRange } from "./types";
import { parseCellKey } from "./types";

export interface SelectionStats {
  // Non-empty cells in the range
  count: number;
  // Cells holding a number (directly or as a formula result)
  numericCount: number;
  sum: number;
  average: number | null;
}

function numericValue(cell: Cell): number | null {
  const raw =
    cell.formula && cell.computedValue !== undefined
      ? cell.computedValue
      : cell.value;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string" && raw.trim() !== "") {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// Sum/average/count for the status bar, like Google Sheets and Excel.
// Iterates the sheet's populated cells rather than every address in the
// range, since whole-column selections span thousands of empty rows.
export function computeSelectionStats(
  cells: Map<string, Cell>,
  range: CellRange,
): SelectionStats {
  const minRow = Math.min(range.start.row, range.end.row);
  const maxRow = Math.max(range.start.row, range.end.row);
  const minCol = Math.min(range.start.col, range.end.col);
  const maxCol = Math.max(range.start.col, range.end.col);

  let count = 0;
  let numericCount = 0;
  let sum = 0;

  cells.forEach((cell, key) => {
    const { row, col } = parseCellKey(key);
    if (row < minRow || row > maxRow || col < minCol || col > maxCol) return;
    const isEmpty = (cell.value === null || cell.value === "") && !cell.formula;
    if (isEmpty) return;
    count++;
    const n = numericValue(cell);
    if (n !== null) {
      numericCount++;
      sum += n;
    }
  });

  return {
    count,
    numericCount,
    sum,
    average: numericCount > 0 ? sum / numericCount : null,
  };
}
