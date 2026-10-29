// Pure helpers for sorting and filtering. No imports of store or the WASM
// engine so they stay unit-testable; dataOps.ts wires them to the sheet.

import type {
  CellRange,
  ColumnFilter,
  FilterCondition,
  FilterConditionType,
} from "./types";
import { isErrorValue } from "./formulaUtils";

export type SortValue = string | number | null | undefined;

export interface SortKey {
  col: number;
  ascending: boolean;
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

function isBlank(value: SortValue): boolean {
  return value === null || value === undefined || value === "";
}

// Ascending order: numbers, then text, then TRUE/FALSE, then errors
function typeRank(value: SortValue): number {
  if (typeof value === "number") return 0;
  if (value === "TRUE" || value === "FALSE") return 2;
  if (isErrorValue(value)) return 3;
  return 1;
}

/**
 * Compare two cell values like Google Sheets: numbers before text,
 * case-insensitive natural text order ("Item 2" < "Item 10"), and blank
 * cells always last whichever way the sort goes.
 */
export function compareSortValues(
  a: SortValue,
  b: SortValue,
  ascending = true,
): number {
  const blankA = isBlank(a);
  const blankB = isBlank(b);
  if (blankA || blankB) return blankA === blankB ? 0 : blankA ? 1 : -1;

  const rankA = typeRank(a);
  const rankB = typeRank(b);
  let cmp: number;
  if (rankA !== rankB) cmp = rankA - rankB;
  else if (rankA === 0) cmp = (a as number) - (b as number);
  else cmp = collator.compare(String(a), String(b));
  return ascending ? cmp : -cmp;
}

/**
 * The new order of `count` rows sorted by `keys` (first key wins, the next
 * ones break ties). Returns the original indexes in their sorted order;
 * rows that tie keep their order.
 */
export function sortOrder(
  count: number,
  value: (index: number, col: number) => SortValue,
  keys: SortKey[],
): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  order.sort((x, y) => {
    for (const key of keys) {
      const cmp = compareSortValues(
        value(x, key.col),
        value(y, key.col),
        key.ascending,
      );
      if (cmp !== 0) return cmp;
    }
    return x - y;
  });
  return order;
}

/**
 * Guess whether the first row of a range is a header, for "Data has header
 * row": every filled cell in it is text, and either it is bold or a column
 * holds numbers under a text label.
 */
export function detectHeaderRow(
  firstRow: SortValue[],
  below: SortValue[][],
  firstRowBold = false,
): boolean {
  if (below.length === 0) return false;
  const filled = firstRow.filter((v) => !isBlank(v));
  if (filled.length === 0) return false;
  if (filled.some((v) => typeRank(v) !== 1)) return false;
  if (firstRowBold) return true;
  return firstRow.some(
    (label, col) =>
      !isBlank(label) && below.some((row) => typeof row[col] === "number"),
  );
}

/**
 * The block of data around a cell: grows a box from the cell until no row
 * or column touching it (diagonals included) has content, like Ctrl+A in
 * Google Sheets or Excel's current region.
 */
export function currentRegion(
  row: number,
  col: number,
  hasContent: (row: number, col: number) => boolean,
  maxRow: number,
  maxCol: number,
): CellRange {
  let minR = row;
  let maxR = row;
  let minC = col;
  let maxC = col;
  const rowHas = (r: number) => {
    for (let c = Math.max(0, minC - 1); c <= Math.min(maxCol, maxC + 1); c++) {
      if (hasContent(r, c)) return true;
    }
    return false;
  };
  const colHas = (c: number) => {
    for (let r = Math.max(0, minR - 1); r <= Math.min(maxRow, maxR + 1); r++) {
      if (hasContent(r, c)) return true;
    }
    return false;
  };

  let grew = true;
  while (grew) {
    grew = false;
    if (minR > 0 && rowHas(minR - 1)) {
      minR--;
      grew = true;
    }
    if (maxR < maxRow && rowHas(maxR + 1)) {
      maxR++;
      grew = true;
    }
    if (minC > 0 && colHas(minC - 1)) {
      minC--;
      grew = true;
    }
    if (maxC < maxCol && colHas(maxC + 1)) {
      maxC++;
      grew = true;
    }
  }
  return { start: { row: minR, col: minC }, end: { row: maxR, col: maxC } };
}

export const CONDITION_LABELS: Record<FilterConditionType, string> = {
  empty: "Is empty",
  notEmpty: "Is not empty",
  textContains: "Text contains",
  textNotContains: "Text does not contain",
  textStartsWith: "Text starts with",
  textEndsWith: "Text ends with",
  textIs: "Text is exactly",
  gt: "Greater than",
  gte: "Greater than or equal to",
  lt: "Less than",
  lte: "Less than or equal to",
  eq: "Is equal to",
  neq: "Is not equal to",
  between: "Is between",
  notBetween: "Is not between",
};

/** How many values a condition takes (0, 1 or 2). */
export function conditionArity(type: FilterConditionType): 0 | 1 | 2 {
  if (type === "empty" || type === "notEmpty") return 0;
  if (type === "between" || type === "notBetween") return 2;
  return 1;
}

/** A cell as the filter sees it: its value and the text on screen. */
export interface FilterCell {
  value: SortValue;
  display: string;
}

/**
 * Whether a cell passes a "Filter by condition" rule. Text tests ignore
 * case and look at the displayed text; number tests compare numbers, with
 * `parseNumber` reading the typed value (so dates can be compared too).
 */
export function matchesCondition(
  cell: FilterCell,
  condition: FilterCondition,
  parseNumber: (text: string) => number | null = defaultParseNumber,
): boolean {
  const text = cell.display.toLowerCase();
  const arg = (condition.value ?? "").toLowerCase();
  switch (condition.type) {
    case "empty":
      return cell.display === "";
    case "notEmpty":
      return cell.display !== "";
    case "textContains":
      return text.includes(arg);
    case "textNotContains":
      return !text.includes(arg);
    case "textStartsWith":
      return text.startsWith(arg);
    case "textEndsWith":
      return text.endsWith(arg);
    case "textIs":
      return text === arg;
  }

  const num = typeof cell.value === "number" ? cell.value : null;
  const a = parseNumber(condition.value ?? "");
  // = and ≠ also work on text, like Google Sheets
  if (condition.type === "eq" || condition.type === "neq") {
    const equal =
      a !== null && num !== null ? num === a : text === arg && text !== "";
    return condition.type === "eq" ? equal : !equal;
  }
  if (num === null || a === null) return false;
  switch (condition.type) {
    case "gt":
      return num > a;
    case "gte":
      return num >= a;
    case "lt":
      return num < a;
    case "lte":
      return num <= a;
  }
  const b = parseNumber(condition.value2 ?? "");
  if (b === null) return false;
  const inside = num >= Math.min(a, b) && num <= Math.max(a, b);
  return condition.type === "between" ? inside : !inside;
}

function defaultParseNumber(text: string): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  return isNaN(n) ? null : n;
}

/** True if a column has criteria that can hide rows. */
export function isColumnFiltered(filter: ColumnFilter | undefined): boolean {
  return !!filter && (!!filter.hiddenValues?.length || !!filter.condition);
}

/** Whether a row's cells pass every column's criteria. */
export function rowPasses(
  columns: Record<number, ColumnFilter>,
  cell: (col: number) => FilterCell,
  ignoreCol?: number,
  parseNumber?: (text: string) => number | null,
): boolean {
  for (const [key, criteria] of Object.entries(columns)) {
    const col = Number(key);
    if (col === ignoreCol || !isColumnFiltered(criteria)) continue;
    const c = cell(col);
    if (criteria.hiddenValues?.includes(c.display)) return false;
    if (
      criteria.condition &&
      !matchesCondition(c, criteria.condition, parseNumber)
    ) {
      return false;
    }
  }
  return true;
}

/** The data rows of a filter range (below its header) that fail the criteria. */
export function computeHiddenRows(
  range: CellRange,
  columns: Record<number, ColumnFilter>,
  cell: (row: number, col: number) => FilterCell,
  parseNumber?: (text: string) => number | null,
): number[] {
  const hidden: number[] = [];
  for (let row = range.start.row + 1; row <= range.end.row; row++) {
    if (!rowPasses(columns, (col) => cell(row, col), undefined, parseNumber)) {
      hidden.push(row);
    }
  }
  return hidden;
}

/**
 * The distinct displayed values of one filter column, for the "Filter by
 * values" checklist, sorted like an ascending sort. Rows hidden by the other
 * columns are left out, as in Google Sheets.
 */
export function distinctColumnValues(
  range: CellRange,
  col: number,
  columns: Record<number, ColumnFilter>,
  cell: (row: number, col: number) => FilterCell,
  parseNumber?: (text: string) => number | null,
): FilterCell[] {
  const seen = new Map<string, FilterCell>();
  for (let row = range.start.row + 1; row <= range.end.row; row++) {
    if (!rowPasses(columns, (c) => cell(row, c), col, parseNumber)) continue;
    const c = cell(row, col);
    if (!seen.has(c.display)) seen.set(c.display, c);
  }
  return [...seen.values()].sort((a, b) =>
    compareSortValues(
      a.display === "" ? null : a.value,
      b.display === "" ? null : b.value,
    ),
  );
}

/** Move a row index after inserting (count > 0) or deleting (count < 0) rows at `at`. */
export function shiftIndex(
  index: number,
  at: number,
  count: number,
): number | null {
  if (count < 0 && index >= at && index < at - count) return null;
  return index >= at ? index + count : index;
}
