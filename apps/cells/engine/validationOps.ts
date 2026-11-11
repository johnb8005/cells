// Data > Data validation on the active sheet: the dialog, the grid and
// typing into a cell come through here. Each change is one undo step.

import {
  type CellRange,
  type ValidationCriteria,
  type ValidationRule,
  generateUUID,
  parseCellKey,
} from "./types";
import { store } from "./store";
import { history } from "./history";
import { formulaEngine } from "./formulas";
import {
  cellDisplayText,
  cellSortValue,
  parseConditionNumber,
} from "./dataOps";
import { parseUserInput } from "./cellOps";
import { inRange } from "./conditionalFormat";
import {
  checkValue,
  invalidMessage,
  isListCriteria,
  parseSource,
  ruleAt,
} from "./validation";

export function getValidations(): ValidationRule[] {
  return store.getActiveSheet().validations ?? [];
}

function setValidations(rules: ValidationRule[]): void {
  const sheet = store.getActiveSheet();
  history.recordSheets(
    [sheet.id],
    () => {
      sheet.validations = rules.length ? rules : undefined;
      store.refresh();
    },
    { rebuild: false },
  );
}

const norm = (r: CellRange) => ({
  minRow: Math.min(r.start.row, r.end.row),
  maxRow: Math.max(r.start.row, r.end.row),
  minCol: Math.min(r.start.col, r.end.col),
  maxCol: Math.max(r.start.col, r.end.col),
});

function touches(a: CellRange, b: CellRange): boolean {
  const x = norm(a);
  const y = norm(b);
  return (
    x.maxRow >= y.minRow &&
    x.minRow <= y.maxRow &&
    x.maxCol >= y.minCol &&
    x.minCol <= y.maxCol
  );
}

function inside(inner: CellRange, outer: CellRange): boolean {
  const i = norm(inner);
  const o = norm(outer);
  return (
    i.minRow >= o.minRow &&
    i.maxRow <= o.maxRow &&
    i.minCol >= o.minCol &&
    i.maxCol <= o.maxCol
  );
}

/** The rule for a cell of the active sheet. */
export function validationAt(
  row: number,
  col: number,
): ValidationRule | undefined {
  return ruleAt(store.getActiveSheet().validations, row, col);
}

/**
 * Set a rule on a range (replacing `replaceId`, the rule being edited).
 * Older rules it covers completely go; returns the new rule's id.
 */
export function saveValidation(
  range: CellRange,
  criteria: ValidationCriteria,
  reject: boolean,
  replaceId?: string,
): string {
  const id = generateUUID();
  const kept = getValidations().filter(
    (r) => r.id !== replaceId && !inside(r.range, range),
  );
  setValidations([...kept, { id, range, criteria, reject }]);
  return id;
}

/** Whether any rule covers part of the range. */
export function hasValidationsIn(range: CellRange): boolean {
  return getValidations().some((r) => touches(r.range, range));
}

/** Data > Remove data validation: every rule that touches the range. */
export function removeValidationsIn(range: CellRange): void {
  setValidations(getValidations().filter((r) => !touches(r.range, range)));
}

/** What a list rule offers: its items, or the values in its range. */
export function listItems(criteria: ValidationCriteria): string[] {
  if (criteria.type === "list") return criteria.items;
  if (criteria.type !== "listRange") return [];
  const source = parseSource(criteria.source);
  if (!source) return [];
  const workbook = store.getWorkbook();
  const sheet = source.sheet
    ? workbook.sheets.find(
        (s) => s.name.toLowerCase() === source.sheet!.toLowerCase(),
      )
    : store.getActiveSheet();
  if (!sheet) return [];
  const found: { row: number; col: number; text: string }[] = [];
  sheet.cells.forEach((cell, key) => {
    const { row, col } = parseCellKey(key);
    if (!inRange(source.range, row, col)) return;
    const value =
      cell.formula && cell.computedValue !== undefined
        ? cell.computedValue
        : cell.value;
    const text = formulaEngine
      .formatValue(value ?? null, cell.format?.numberFormat)
      .trim();
    if (text) found.push({ row, col, text });
  });
  found.sort((a, b) => a.row - b.row || a.col - b.col);
  const items: string[] = [];
  for (const { text } of found) if (!items.includes(text)) items.push(text);
  return items;
}

export type InputVerdict =
  { ok: true } | { ok: false; reject: boolean; message: string };

/**
 * Whether typed input meets the cell's rule. Formulas aren't checked until
 * they have a result (the grid marks them then), like Google Sheets.
 */
export function checkInput(
  row: number,
  col: number,
  raw: string,
): InputVerdict {
  const rule = validationAt(row, col);
  if (!rule) return { ok: true };
  const data = parseUserInput(raw);
  if (data.formula) return { ok: true };
  const items = isListCriteria(rule.criteria) ? listItems(rule.criteria) : [];
  const cell = { value: data.value ?? null, display: raw.trim() };
  if (checkValue(rule.criteria, cell, items, parseConditionNumber)) {
    return { ok: true };
  }
  return {
    ok: false,
    reject: rule.reject,
    message: invalidMessage(rule.criteria, items),
  };
}

/** How the grid draws a cell's rule. */
export interface CellValidation {
  rule: ValidationRule;
  /** A list rule: draw the dropdown arrow */
  list: boolean;
  /** The value breaks the rule: draw the red mark */
  invalid: boolean;
}

/** A per-redraw view of the active sheet's rules (list items cached). */
export function activeSheetValidator():
  ((row: number, col: number) => CellValidation | undefined) | null {
  const rules = store.getActiveSheet().validations;
  if (!rules?.length) return null;
  const items = new Map<string, string[]>();
  return (row, col) => {
    const rule = ruleAt(rules, row, col);
    if (!rule) return undefined;
    const list = isListCriteria(rule.criteria);
    if (list && !items.has(rule.id)) {
      items.set(rule.id, listItems(rule.criteria));
    }
    const cell = {
      value: cellSortValue(row, col) ?? null,
      display: cellDisplayText(row, col),
    };
    const invalid = !checkValue(
      rule.criteria,
      cell,
      items.get(rule.id),
      parseConditionNumber,
    );
    return { rule, list, invalid };
  };
}

type Listener = (message: string, rejected: boolean) => void;

/** Tells the app to show why input was refused or flagged. */
class ValidationNotice {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  show(message: string, rejected: boolean): void {
    this.listeners.forEach((l) => l(message, rejected));
  }
}

export const validationNotice = new ValidationNotice();
