// Conditional formatting on the active sheet: the Format menu's rules panel
// and the grid come through here. Each change is one undo step.

import {
  type CellRange,
  type ConditionalFormatRule,
  type ConditionalStyle,
  generateUUID,
  parseCellKey,
} from "./types";
import { store } from "./store";
import { history } from "./history";
import {
  cellDisplayText,
  cellSortValue,
  parseConditionNumber,
} from "./dataOps";
import { createConditionalFormatter, inRange } from "./conditionalFormat";

export type NewRule =
  | Omit<Extract<ConditionalFormatRule, { type: "condition" }>, "id">
  | Omit<Extract<ConditionalFormatRule, { type: "colorScale" }>, "id">
  | Omit<Extract<ConditionalFormatRule, { type: "dataBar" }>, "id">;

export function getRules(): ConditionalFormatRule[] {
  return store.getActiveSheet().conditionalFormats ?? [];
}

function setRules(rules: ConditionalFormatRule[]): void {
  const sheet = store.getActiveSheet();
  history.recordSheets(
    [sheet.id],
    () => {
      sheet.conditionalFormats = rules.length ? rules : undefined;
      store.refresh();
    },
    { rebuild: false },
  );
}

/** Add a rule after the others; returns its id. */
export function addRule(rule: NewRule): string {
  const id = generateUUID();
  setRules([...getRules(), { ...rule, id } as ConditionalFormatRule]);
  return id;
}

export function updateRule(id: string, rule: NewRule): void {
  setRules(
    getRules().map((r) =>
      r.id === id ? ({ ...rule, id } as ConditionalFormatRule) : r,
    ),
  );
}

export function deleteRule(id: string): void {
  setRules(getRules().filter((r) => r.id !== id));
}

/** Move a rule up (-1) or down (+1): earlier rules win. */
export function moveRule(id: string, delta: -1 | 1): void {
  const rules = [...getRules()];
  const i = rules.findIndex((r) => r.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= rules.length) return;
  [rules[i], rules[j]] = [rules[j], rules[i]];
  setRules(rules);
}

function touches(rule: ConditionalFormatRule, range: CellRange): boolean {
  const a = rule.range;
  return (
    Math.max(a.start.row, a.end.row) >=
      Math.min(range.start.row, range.end.row) &&
    Math.min(a.start.row, a.end.row) <=
      Math.max(range.start.row, range.end.row) &&
    Math.max(a.start.col, a.end.col) >=
      Math.min(range.start.col, range.end.col) &&
    Math.min(a.start.col, a.end.col) <= Math.max(range.start.col, range.end.col)
  );
}

/** Whether any rule covers part of the range. */
export function hasRulesIn(range: CellRange): boolean {
  return getRules().some((r) => touches(r, range));
}

/** Remove every rule that touches the range (Format > Clear). */
export function clearRulesIn(range: CellRange): void {
  setRules(getRules().filter((r) => !touches(r, range)));
}

/** A formatter for the active sheet as it is now (make one per redraw). */
export function activeSheetFormatter():
  ((row: number, col: number) => ConditionalStyle | undefined) | null {
  const rules = getRules();
  if (rules.length === 0) return null;
  return createConditionalFormatter(rules, {
    cell: (row, col) => ({
      value: cellSortValue(row, col),
      display: cellDisplayText(row, col),
    }),
    numbersIn: (range) => {
      const numbers: number[] = [];
      store.getAllCells().forEach((_cell, key) => {
        const { row, col } = parseCellKey(key);
        if (!inRange(range, row, col)) return;
        const value = cellSortValue(row, col);
        if (typeof value === "number") numbers.push(value);
      });
      return numbers;
    },
    parseNumber: parseConditionNumber,
  });
}

type Listener = () => void;

/** Whether the rules panel is open, and on which rule. */
class RulesPanel {
  open = false;
  /** A rule being edited, "new" for a new one, null for the list */
  editing: string | "new" | null = null;
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }

  /** Open on the list, or straight on a new rule when the sheet has none. */
  show(): void {
    this.open = true;
    this.editing = getRules().length ? null : "new";
    this.notify();
  }

  edit(id: string | "new" | null): void {
    this.editing = id;
    this.notify();
  }

  close(): void {
    this.open = false;
    this.editing = null;
    this.notify();
  }
}

export const rulesPanel = new RulesPanel();
