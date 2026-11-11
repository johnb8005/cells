// Data > Data validation: which values a cell accepts. Pure helpers shared
// by the grid (dropdown arrows, invalid marks), typing into a cell, and the
// xlsx export/import, so they can be tested without a workbook.

import type ExcelJS from "exceljs";
import {
  type CellRange,
  type FilterCondition,
  type ValidationCriteria,
  type ValidationRule,
  cellAddressToString,
  parseCellAddress,
} from "./types";
import { type FilterCell, matchesCondition } from "./sortFilter";
import { inRange } from "./conditionalFormat";

type ParseNumber = (text: string) => number | null;

const defaultParseNumber: ParseNumber = (text) => {
  const n = Number(text.trim());
  return text.trim() !== "" && !isNaN(n) ? n : null;
};

/** The rule for a cell: the newest one whose range covers it. */
export function ruleAt(
  rules: ValidationRule[] | undefined,
  row: number,
  col: number,
): ValidationRule | undefined {
  if (!rules) return undefined;
  for (let i = rules.length - 1; i >= 0; i--) {
    if (inRange(rules[i].range, row, col)) return rules[i];
  }
  return undefined;
}

/** Typed list items: "Yes, No, Maybe" → ["Yes", "No", "Maybe"]. */
export function parseItems(text: string): string[] {
  const items: string[] = [];
  for (const part of text.split(",")) {
    const item = part.trim();
    if (item && !items.includes(item)) items.push(item);
  }
  return items;
}

export const isListCriteria = (criteria: ValidationCriteria) =>
  criteria.type === "list" || criteria.type === "listRange";

/**
 * Whether a cell's value meets the criteria. Blank cells always pass (like
 * Excel's "Ignore blank"). List items match ignoring case, or as numbers
 * ("1.50" is the item "1.5"). `items` are a list rule's items, resolved
 * from its range when it has one.
 */
export function checkValue(
  criteria: ValidationCriteria,
  cell: FilterCell,
  items: string[] = [],
  parseNumber: ParseNumber = defaultParseNumber,
): boolean {
  const text = cell.display.trim();
  if (text === "" && (cell.value === null || cell.value === undefined)) {
    return true;
  }
  if (criteria.type === "number") {
    return (
      typeof cell.value === "number" &&
      matchesCondition(cell, criteria.condition, parseNumber)
    );
  }
  const lower = text.toLowerCase();
  const num = typeof cell.value === "number" ? cell.value : null;
  return items.some(
    (item) =>
      item.trim().toLowerCase() === lower ||
      (num !== null && parseNumber(item) === num),
  );
}

const NUMBER_WORDS: Partial<Record<FilterCondition["type"], string>> = {
  gt: "greater than",
  gte: "greater than or equal to",
  lt: "less than",
  lte: "less than or equal to",
  eq: "equal to",
  neq: "not equal to",
  between: "between",
  notBetween: "not between",
};

/** The number conditions a rule can use, in menu order. */
export const NUMBER_CONDITIONS = Object.keys(
  NUMBER_WORDS,
) as FilterCondition["type"][];

export function numberConditionLabel(type: FilterCondition["type"]): string {
  const words = NUMBER_WORDS[type] ?? type;
  return words[0].toUpperCase() + words.slice(1);
}

/** What the rule asks for, for messages: "a number between 1 and 10". */
export function describeCriteria(
  criteria: ValidationCriteria,
  items: string[] = [],
): string {
  if (criteria.type === "number") {
    const { type, value = "", value2 = "" } = criteria.condition;
    const words = NUMBER_WORDS[type] ?? type;
    return type === "between" || type === "notBetween"
      ? `a number ${words} ${value} and ${value2}`
      : `a number ${words} ${value}`;
  }
  const shown = items.slice(0, 8).join(", ");
  return items.length > 8
    ? `an item from the list (${shown}, …)`
    : `an item from the list (${shown})`;
}

/** The message shown when a value breaks the rule. */
export function invalidMessage(
  criteria: ValidationCriteria,
  items: string[] = [],
): string {
  return `Enter ${describeCriteria(criteria, items)}.`;
}

/** "Sheet 2!A1:B3" → the sheet name (or undefined) and the range. */
export function parseSource(
  source: string,
): { sheet?: string; range: CellRange } | null {
  const bang = source.lastIndexOf("!");
  let sheet: string | undefined;
  let ref = source;
  if (bang >= 0) {
    sheet = source
      .slice(0, bang)
      .trim()
      .replace(/^'(.*)'$/, "$1")
      .replace(/''/g, "'");
    ref = source.slice(bang + 1);
  }
  const [a, b = a, extra] = ref.replace(/\$/g, "").trim().split(":");
  if (extra !== undefined || !a) return null;
  const start = parseCellAddress(a.toUpperCase());
  const end = parseCellAddress(b.toUpperCase());
  if (!start || !end) return null;
  return {
    sheet: sheet || undefined,
    range: {
      start: {
        row: Math.min(start.row, end.row),
        col: Math.min(start.col, end.col),
      },
      end: {
        row: Math.max(start.row, end.row),
        col: Math.max(start.col, end.col),
      },
    },
  };
}

// ---- Excel (ExcelJS) model ----

export type ExcelValidation = ExcelJS.DataValidation;

const OPERATORS: Partial<
  Record<FilterCondition["type"], ExcelJS.DataValidationOperator>
> = {
  gt: "greaterThan",
  gte: "greaterThanOrEqual",
  lt: "lessThan",
  lte: "lessThanOrEqual",
  eq: "equal",
  neq: "notEqual",
  between: "between",
  notBetween: "notBetween",
};

function rangeRef(range: CellRange): string {
  const a = cellAddressToString(
    Math.min(range.start.row, range.end.row),
    Math.min(range.start.col, range.end.col),
  );
  const b = cellAddressToString(
    Math.max(range.start.row, range.end.row),
    Math.max(range.start.col, range.end.col),
  );
  return a === b ? a : `${a}:${b}`;
}

const absolute = (ref: string) => ref.replace(/([A-Z]+)(\d+)/g, "$$$1$$$2");

/** A rule as an Excel data validation: its address and settings. */
export function toExcelValidation(
  rule: ValidationRule,
): { address: string; validation: ExcelValidation } | null {
  const common = {
    allowBlank: true,
    showErrorMessage: true,
    errorStyle: rule.reject ? "stop" : "warning",
    errorTitle: "Invalid data",
  } as const;
  const { criteria } = rule;
  let validation: ExcelValidation;
  if (criteria.type === "list") {
    // Excel's inline lists are a quoted, comma separated string
    validation = {
      ...common,
      type: "list",
      formulae: [`"${criteria.items.join(",").replace(/"/g, '""')}"`],
      error: invalidMessage(criteria, criteria.items),
    };
  } else if (criteria.type === "listRange") {
    const source = parseSource(criteria.source);
    if (!source) return null;
    // Sheet names other than plain words are quoted: 'My lists'!A1
    const name = source.sheet ?? "";
    const sheet = !name
      ? ""
      : /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)
        ? `${name}!`
        : `'${name.replace(/'/g, "''")}'!`;
    validation = {
      ...common,
      type: "list",
      formulae: [sheet + absolute(rangeRef(source.range))],
    };
  } else {
    const operator = OPERATORS[criteria.condition.type];
    if (!operator) return null;
    const { value = "", value2 = "" } = criteria.condition;
    const two = operator === "between" || operator === "notBetween";
    validation = {
      ...common,
      type: "decimal",
      operator,
      formulae: two ? [value, value2] : [value],
      error: invalidMessage(criteria),
    };
  }
  return { address: rangeRef(rule.range), validation };
}

function criteriaFromExcel(dv: ExcelValidation): ValidationCriteria | null {
  const [first, second] = (dv.formulae ?? []).map((f) => String(f ?? ""));
  if (dv.type === "list") {
    if (first === undefined) return null;
    if (first.startsWith('"') && first.endsWith('"')) {
      return {
        type: "list",
        items: parseItems(first.slice(1, -1).replace(/""/g, '"')),
      };
    }
    const source = first.replace(/\$/g, "");
    return parseSource(source) ? { type: "listRange", source } : null;
  }
  if (dv.type === "whole" || dv.type === "decimal") {
    const operator = dv.operator ?? "between";
    const type = (Object.keys(OPERATORS) as FilterCondition["type"][]).find(
      (t) => OPERATORS[t] === operator,
    );
    if (!type || first === undefined) return null;
    const two = type === "between" || type === "notBetween";
    return {
      type: "number",
      condition: two
        ? { type, value: first, value2: second ?? "" }
        : { type, value: first },
    };
  }
  return null;
}

/** Cells (by address) back into as few rectangles as possible. */
function rectangles(cells: { row: number; col: number }[]): CellRange[] {
  // Runs down each column, then runs of columns with the same rows
  const byCol = new Map<number, number[]>();
  for (const { row, col } of cells) {
    if (!byCol.has(col)) byCol.set(col, []);
    byCol.get(col)!.push(row);
  }
  const runs: { col: number; r1: number; r2: number }[] = [];
  for (const [col, rows] of byCol) {
    rows.sort((a, b) => a - b);
    let r1 = rows[0];
    let prev = r1;
    for (const r of [...rows.slice(1), Infinity]) {
      if (r === prev) continue;
      if (r !== prev + 1) {
        runs.push({ col, r1, r2: prev });
        r1 = r;
      }
      prev = r;
    }
  }
  runs.sort((a, b) => a.r1 - b.r1 || a.r2 - b.r2 || a.col - b.col);
  const ranges: CellRange[] = [];
  for (const run of runs) {
    const last = ranges[ranges.length - 1];
    if (
      last &&
      last.start.row === run.r1 &&
      last.end.row === run.r2 &&
      last.end.col === run.col - 1
    ) {
      last.end.col = run.col;
    } else {
      ranges.push({
        start: { row: run.r1, col: run.col },
        end: { row: run.r2, col: run.col },
      });
    }
  }
  return ranges;
}

/**
 * Rules from a worksheet's data validations (ExcelJS's model, keyed by a
 * cell, a range or several of them). Kinds Cells doesn't have are skipped.
 */
export function fromExcelValidations(
  model: Record<string, ExcelValidation>,
  newId: () => string,
): ValidationRule[] {
  const groups = new Map<
    string,
    { dv: ExcelValidation; cells: { row: number; col: number }[] }
  >();
  // Big ranges (whole columns) stay whole rather than going cell by cell
  const big: { dv: ExcelValidation; range: CellRange }[] = [];
  for (const [key, dv] of Object.entries(model)) {
    if (!dv) continue;
    const id = JSON.stringify(dv);
    if (!groups.has(id)) groups.set(id, { dv, cells: [] });
    const cells = groups.get(id)!.cells;
    for (const ref of key.replace(/^range:/, "").split(/\s+/)) {
      const range = parseSource(ref)?.range;
      if (!range) continue;
      const { start, end } = range;
      if ((end.row - start.row + 1) * (end.col - start.col + 1) > 10_000) {
        big.push({ dv, range });
        continue;
      }
      for (let r = start.row; r <= end.row; r++) {
        for (let c = start.col; c <= end.col; c++)
          cells.push({ row: r, col: c });
      }
    }
  }
  const rules: ValidationRule[] = [];
  const add = (dv: ExcelValidation, ranges: CellRange[]) => {
    const criteria = criteriaFromExcel(dv);
    if (!criteria) return;
    const reject =
      dv.showErrorMessage !== false && (dv.errorStyle ?? "stop") === "stop";
    for (const range of ranges) {
      rules.push({ id: newId(), range, criteria, reject });
    }
  };
  for (const { dv, cells } of groups.values()) {
    if (cells.length) add(dv, rectangles(cells));
  }
  for (const { dv, range } of big) add(dv, [range]);
  return rules;
}
