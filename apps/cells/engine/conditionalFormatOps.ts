// Format > Conditional formatting on the active sheet: adding, changing,
// reordering and removing rules (each one undo step), and the extra format
// the grid draws each cell with.

import type { Cell, CellRange, ConditionalRule } from "./types";
import { generateUUID } from "./types";
import { store } from "./store";
import { history } from "./history";
import {
  cellDisplayText,
  cellSortValue,
  parseConditionNumber,
} from "./dataOps";
import {
  DEFAULT_STYLE,
  SCALE_PRESETS,
  createConditionalFormatter,
} from "./conditionalFormat";
import { normalized } from "./merges";

function undoable(change: () => void): void {
  history.recordSheets([store.getActiveSheet().id], change, {
    rebuild: false,
  });
}

export function getRules(): ConditionalRule[] {
  return store.getConditionalRules();
}

/** A new "Cell is not empty" rule (or a colour scale) for a range, not yet added. */
export function draftRule(
  range: CellRange,
  kind: ConditionalRule["kind"] = "single",
): ConditionalRule {
  const base = { id: generateUUID(), range: normalized(range) };
  return kind === "scale"
    ? { ...base, kind: "scale", ...SCALE_PRESETS[0] }
    : {
        ...base,
        kind: "single",
        condition: { type: "notEmpty" },
        style: { ...DEFAULT_STYLE },
      };
}

/** Add a rule, or replace the one with its id. Undoable. */
export function saveRule(rule: ConditionalRule): void {
  const rules = getRules();
  const exists = rules.some((r) => r.id === rule.id);
  undoable(() =>
    store.setConditionalRules(
      exists
        ? rules.map((r) => (r.id === rule.id ? rule : r))
        : [...rules, rule],
    ),
  );
}

export function deleteRule(id: string): void {
  undoable(() =>
    store.setConditionalRules(getRules().filter((r) => r.id !== id)),
  );
}

/** Move a rule up (-1) or down (+1): the first matching rule wins. */
export function moveRule(id: string, by: -1 | 1): void {
  const rules = [...getRules()];
  const i = rules.findIndex((r) => r.id === id);
  const j = i + by;
  if (i === -1 || j < 0 || j >= rules.length) return;
  [rules[i], rules[j]] = [rules[j], rules[i]];
  undoable(() => store.setConditionalRules(rules));
}

/** Remove every rule touching the range (Format > Clear formatting style). */
export function clearRulesIn(range: CellRange): void {
  const r = normalized(range);
  undoable(() =>
    store.setConditionalRules(
      getRules().filter(
        (rule) =>
          rule.range.end.row < r.start.row ||
          rule.range.start.row > r.end.row ||
          rule.range.end.col < r.start.col ||
          rule.range.start.col > r.end.col,
      ),
    ),
  );
}

/**
 * For drawing the active sheet: each cell with its conditional format laid
 * over its own (blank cells too, for "Cell is empty" rules). Make a new one
 * for each frame so colour scales follow edits.
 */
export function conditionalCellView(): (
  cell: Cell | undefined,
  row: number,
  col: number,
) => Cell | undefined {
  const format = createConditionalFormatter(
    store.getConditionalRules(),
    (row, col) => ({
      value: cellSortValue(row, col),
      display: cellDisplayText(row, col),
    }),
    parseConditionNumber,
  );
  return (cell, row, col) => {
    const extra = format(row, col);
    if (!extra) return cell;
    return {
      ...(cell ?? { value: null }),
      format: { ...cell?.format, ...extra },
    };
  };
}
