// Centralized cell mutation operations. Every user-visible edit goes through
// here so the store, the formula engine and undo history never drift apart.

import { Cell, CellRange, parseFormulaReferences } from "./types";
import { autoLink } from "./links";
import { store } from "./store";
import { checkInput, validationNotice } from "./validationOps";
import { formulaEngine } from "./formulas";
import { history } from "./history";
import { fitRowsToWrappedText } from "./wrapText";
import { computeFillLane, FillSourceCell } from "./formulaUtils";
import { localeStore } from "./localeStore";
import { dateKindOf, editableSerial, parseDateInput } from "./dates";

export interface CellData {
  value?: string | number | null;
  formula?: string;
  format?: Cell["format"];
}

export function normalizeRange(range: CellRange): {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
} {
  return {
    minRow: Math.min(range.start.row, range.end.row),
    maxRow: Math.max(range.start.row, range.end.row),
    minCol: Math.min(range.start.col, range.end.col),
    maxCol: Math.max(range.start.col, range.end.col),
  };
}

export function unionRange(a: CellRange, b: CellRange): CellRange {
  const na = normalizeRange(a);
  const nb = normalizeRange(b);
  return {
    start: {
      row: Math.min(na.minRow, nb.minRow),
      col: Math.min(na.minCol, nb.minCol),
    },
    end: {
      row: Math.max(na.maxRow, nb.maxRow),
      col: Math.max(na.maxCol, nb.maxCol),
    },
  };
}

// Close unbalanced parentheses like Google Sheets does on commit
export function autoCloseParens(formula: string): string {
  if (!formula.startsWith("=")) return formula;
  let open = 0;
  let inString = false;
  for (const char of formula) {
    if (char === '"') inString = !inString;
    if (inString) continue;
    if (char === "(") open++;
    if (char === ")") open--;
  }
  return open > 0 ? formula + ")".repeat(open) : formula;
}

// Write one cell to both the engine and the store (no history capture here)
export function applyCellData(
  row: number,
  col: number,
  data: CellData | undefined,
): void {
  if (!data || (data.value == null && !data.formula && !data.format)) {
    formulaEngine.setCellValue(row, col, null);
    store.restoreCell(row, col, undefined);
    return;
  }

  if (data.formula) {
    formulaEngine.setCellValue(row, col, data.formula);
    store.restoreCell(row, col, {
      value: null,
      formula: data.formula,
      computedValue: formulaEngine.getComputedValue(row, col),
      format: data.format,
    });
  } else {
    formulaEngine.setCellValue(row, col, data.value ?? null);
    store.restoreCell(row, col, {
      value: data.value ?? null,
      format: data.format,
    });
  }
}

// Interpret raw user input (formula, number, date or text) and produce cell
// data. Dates and times become serial numbers with a date format.
export function parseUserInput(
  raw: string,
  locale: string = localeStore.getLocale(),
): CellData {
  const trimmed = raw.trim();
  if (trimmed === "") return {};
  if (trimmed.startsWith("=")) {
    return { formula: autoCloseParens(trimmed) };
  }
  const num = Number(trimmed);
  if (!isNaN(num)) {
    return { value: num };
  }
  const date = parseDateInput(trimmed, locale);
  if (date) {
    return { value: date.serial, format: { numberFormat: date.kind } };
  }
  // Preserve intentional leading/trailing whitespace? Match prior behavior: trim.
  return { value: trimmed };
}

// A number format implied by the input itself: a typed date, or a formula
// like =A2+7 that offsets a single date cell (Excel carries the date format)
function detectedFormat(data: CellData): string | undefined {
  if (data.format?.numberFormat) return data.format.numberFormat;
  if (!data.formula || data.formula.includes("(")) return undefined;
  const dateRefs = parseFormulaReferences(data.formula)
    .filter(
      (ref) =>
        !ref.sheet &&
        ref.range.start.row === ref.range.end.row &&
        ref.range.start.col === ref.range.end.col,
    )
    .map((ref) => store.getCell(ref.range.start.row, ref.range.start.col))
    .filter((cell) => dateKindOf(cell?.format?.numberFormat));
  // Two dates (=B2-A2) give a number of days, not a date
  return dateRefs.length === 1 ? dateRefs[0]!.format!.numberFormat : undefined;
}

// Keep the cell's own formatting; only fill in a number format it lacks
function mergeDetectedFormat(
  existing: Cell["format"],
  numberFormat: string | undefined,
): Cell["format"] {
  if (!numberFormat || existing?.numberFormat) return existing;
  return { ...existing, numberFormat };
}

/** The text to put in the editor for a cell (dates in an editable form). */
export function editableText(cell: Cell | undefined): string {
  if (!cell) return "";
  if (cell.formula) return cell.formula;
  const numberFormat = cell.format?.numberFormat;
  const dateKind = dateKindOf(numberFormat);
  if (typeof cell.value === "number" && dateKind) {
    return editableSerial(cell.value, dateKind, localeStore.getLocale());
  }
  return String(cell.value ?? "");
}

/**
 * Commit raw user input to a cell, preserving its format, with undo support.
 * With a sheetId, switches back to that tab first (a formula can be finished
 * while another tab is on screen).
 */
export function commitCellInput(
  row: number,
  col: number,
  raw: string,
  sheetId?: string,
): void {
  if (sheetId && store.getWorkbook().activeSheetId !== sheetId) {
    store.setActiveSheet(sheetId);
  }
  // Data validation: refuse input that breaks a "reject" rule, flag the rest
  const verdict = checkInput(row, col, raw);
  if (!verdict.ok) {
    validationNotice.show(verdict.message, verdict.reject);
    if (verdict.reject) return;
  }
  const range: CellRange = { start: { row, col }, end: { row, col } };
  history.startCapture(range);

  const existingFormat = store.getCell(row, col)?.format;
  const data = parseUserInput(raw);
  if (data.value === undefined && !data.formula && existingFormat) {
    // Clearing content keeps formatting, like Google Sheets
    formulaEngine.setCellValue(row, col, null);
    store.restoreCell(row, col, { value: null, format: existingFormat });
  } else {
    let format = mergeDetectedFormat(existingFormat, detectedFormat(data));
    // A typed web or email address becomes a link (Excel's AutoCorrect)
    const link =
      typeof data.value === "string" && !format?.link
        ? autoLink(data.value)
        : null;
    if (link) format = { ...format, link };
    applyCellData(row, col, { ...data, format });
  }

  history.endCapture(range);
  // Wrapped text grows its row
  if (store.getCell(row, col)?.format?.wrap) {
    fitRowsToWrappedText([row]);
    store.refresh();
  }
}

/** Delete contents of a range but keep formatting, with undo support. */
export function clearRangeContents(range: CellRange): void {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  history.startCapture(range);

  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const cell = store.getCell(row, col);
      if (!cell) continue;
      formulaEngine.setCellValue(row, col, null);
      if (cell.format) {
        store.restoreCell(row, col, { value: null, format: cell.format });
      } else {
        store.restoreCell(row, col, undefined);
      }
    }
  }

  history.endCapture(range);
}

export type FillDirection = "down" | "up" | "right" | "left";

/**
 * Fill `target` from `source` (both normalized to the same columns for
 * vertical fills / rows for horizontal fills), continuing numeric series and
 * shifting formula references — the fill-handle behavior.
 */
export function fillRange(
  source: CellRange,
  target: CellRange,
  direction: FillDirection,
): void {
  const src = normalizeRange(source);
  const tgt = normalizeRange(target);
  const captureRange = unionRange(source, target);
  history.startCapture(captureRange);

  const vertical = direction === "down" || direction === "up";
  const forward: 1 | -1 =
    direction === "down" || direction === "right" ? 1 : -1;

  if (vertical) {
    const targetCount = tgt.maxRow - tgt.minRow + 1;
    for (let col = src.minCol; col <= src.maxCol; col++) {
      const lane: FillSourceCell[] = [];
      for (let row = src.minRow; row <= src.maxRow; row++) {
        const cell = store.getCell(row, col);
        lane.push({
          value: cell?.value ?? null,
          formula: cell?.formula,
          format: cell?.format,
        });
      }
      const results = computeFillLane(lane, targetCount, forward, "row");
      results.forEach((data, i) => {
        const row = forward === 1 ? tgt.minRow + i : tgt.maxRow - i;
        applyCellData(row, col, data as CellData);
      });
    }
  } else {
    const targetCount = tgt.maxCol - tgt.minCol + 1;
    for (let row = src.minRow; row <= src.maxRow; row++) {
      const lane: FillSourceCell[] = [];
      for (let col = src.minCol; col <= src.maxCol; col++) {
        const cell = store.getCell(row, col);
        lane.push({
          value: cell?.value ?? null,
          formula: cell?.formula,
          format: cell?.format,
        });
      }
      const results = computeFillLane(lane, targetCount, forward, "col");
      results.forEach((data, i) => {
        const col = forward === 1 ? tgt.minCol + i : tgt.maxCol - i;
        applyCellData(row, col, data as CellData);
      });
    }
  }

  history.endCapture(captureRange);
}

/** Ctrl+D: fill the selection down from its first row (or from the row above a single cell). */
export function fillDown(range: CellRange): void {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  if (maxRow > minRow) {
    fillRange(
      {
        start: { row: minRow, col: minCol },
        end: { row: minRow, col: maxCol },
      },
      {
        start: { row: minRow + 1, col: minCol },
        end: { row: maxRow, col: maxCol },
      },
      "down",
    );
  } else if (minRow > 0) {
    fillRange(
      {
        start: { row: minRow - 1, col: minCol },
        end: { row: minRow - 1, col: maxCol },
      },
      {
        start: { row: minRow, col: minCol },
        end: { row: minRow, col: maxCol },
      },
      "down",
    );
  }
}

/** Ctrl+R: fill the selection right from its first column (or from the column left of a single cell). */
export function fillRight(range: CellRange): void {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  if (maxCol > minCol) {
    fillRange(
      {
        start: { row: minRow, col: minCol },
        end: { row: maxRow, col: minCol },
      },
      {
        start: { row: minRow, col: minCol + 1 },
        end: { row: maxRow, col: maxCol },
      },
      "right",
    );
  } else if (minCol > 0) {
    fillRange(
      {
        start: { row: minRow, col: minCol - 1 },
        end: { row: maxRow, col: minCol - 1 },
      },
      {
        start: { row: minRow, col: minCol },
        end: { row: maxRow, col: minCol },
      },
      "right",
    );
  }
}

/** True if the cell has content the user can see (value or formula). */
export function cellHasContent(row: number, col: number): boolean {
  const cell = store.getCell(row, col);
  if (!cell) return false;
  if (cell.formula) return true;
  return cell.value !== null && cell.value !== undefined && cell.value !== "";
}

/** Bounds of the data on the active sheet, for Ctrl+Arrow / Ctrl+End. */
export function getDataBounds(): { maxRow: number; maxCol: number } {
  let maxRow = 0;
  let maxCol = 0;
  store.getAllCells().forEach((cell, key) => {
    if (cell.value === null && !cell.formula) return;
    const [r, c] = key.split(",").map(Number);
    if (r > maxRow) maxRow = r;
    if (c > maxCol) maxCol = c;
  });
  return { maxRow, maxCol };
}
