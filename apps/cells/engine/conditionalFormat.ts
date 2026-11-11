// Pure helpers for conditional formatting: which rule styles a cell, colour
// scales, and how rules move when rows or columns are inserted or deleted.
// No imports of store or the WASM engine so they stay unit-testable;
// conditionalFormatOps.ts wires them to the sheet.

import type {
  CellRange,
  ColorScale,
  ConditionalFormatRule,
  ConditionalStyle,
  FilterConditionType,
} from "./types";
import { type FilterCell, matchesCondition } from "./sortFilter";
import { type Axis, shiftSpan } from "./structure";

/** The conditions a rule can use, in the order the panel lists them. */
export const RULE_CONDITIONS: { type: FilterConditionType; label: string }[] = [
  { type: "notEmpty", label: "Is not empty" },
  { type: "empty", label: "Is empty" },
  { type: "textContains", label: "Text contains" },
  { type: "textNotContains", label: "Text does not contain" },
  { type: "textStartsWith", label: "Text starts with" },
  { type: "textEndsWith", label: "Text ends with" },
  { type: "textIs", label: "Text is exactly" },
  { type: "gt", label: "Greater than" },
  { type: "gte", label: "Greater than or equal to" },
  { type: "lt", label: "Less than" },
  { type: "lte", label: "Less than or equal to" },
  { type: "eq", label: "Is equal to" },
  { type: "neq", label: "Is not equal to" },
  { type: "between", label: "Is between" },
  { type: "notBetween", label: "Is not between" },
];

/** Ready-made styles, like the swatches of Google Sheets' rule editor. */
export const STYLE_PRESETS: { name: string; style: ConditionalStyle }[] = [
  {
    name: "Light green fill with dark green text",
    style: { backgroundColor: "#b7e1cd", textColor: "#0d652d" },
  },
  {
    name: "Light red fill with dark red text",
    style: { backgroundColor: "#f4c7c3", textColor: "#a50e0e" },
  },
  {
    name: "Yellow fill with dark yellow text",
    style: { backgroundColor: "#fce8b2", textColor: "#7a5900" },
  },
  {
    name: "Light blue fill with dark blue text",
    style: { backgroundColor: "#c6dafc", textColor: "#174ea6" },
  },
  { name: "Bold red text", style: { textColor: "#d93025", bold: true } },
  { name: "Grey italic text", style: { textColor: "#80868b", italic: true } },
];

export const SCALE_PRESETS: { name: string; scale: ColorScale }[] = [
  {
    name: "Green to white",
    scale: { min: "#ffffff", max: "#57bb8a" },
  },
  {
    name: "Red, yellow, green",
    scale: { min: "#e67c73", mid: "#ffd666", max: "#57bb8a" },
  },
  {
    name: "Green, yellow, red",
    scale: { min: "#57bb8a", mid: "#ffd666", max: "#e67c73" },
  },
  {
    name: "White to blue",
    scale: { min: "#ffffff", max: "#4a86e8" },
  },
];

export function inRange(range: CellRange, row: number, col: number): boolean {
  const minRow = Math.min(range.start.row, range.end.row);
  const maxRow = Math.max(range.start.row, range.end.row);
  const minCol = Math.min(range.start.col, range.end.col);
  const maxCol = Math.max(range.start.col, range.end.col);
  return row >= minRow && row <= maxRow && col >= minCol && col <= maxCol;
}

function parseHex(color: string): [number, number, number] | null {
  const m = color.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = [...hex].map((c) => c + c).join("");
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The colour `t` (0 to 1) of the way from `a` to `b`. */
export function mixColors(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return t < 0.5 ? a : b;
  const k = Math.max(0, Math.min(1, t));
  return (
    "#" +
    ca
      .map((v, i) =>
        Math.round(v + (cb[i] - v) * k)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

/** Lowest, middle (50th percentile, as in Excel) and highest of the numbers. */
export interface ScaleStats {
  min: number;
  mid: number;
  max: number;
}

export function scaleStats(numbers: number[]): ScaleStats | null {
  if (numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const pos = (sorted.length - 1) / 2;
  const lo = Math.floor(pos);
  const mid = sorted[lo] + (sorted[Math.ceil(pos)] - sorted[lo]) * (pos - lo);
  return { min: sorted[0], mid, max: sorted[sorted.length - 1] };
}

/** The colour a number gets on a colour scale. */
export function scaleColor(
  value: number,
  stats: ScaleStats,
  scale: ColorScale,
): string {
  const { min, mid, max } = stats;
  if (max === min) return scale.mid ?? scale.max;
  if (!scale.mid)
    return mixColors(scale.min, scale.max, (value - min) / (max - min));
  if (value <= mid) {
    return mid === min
      ? scale.mid
      : mixColors(scale.min, scale.mid, (value - min) / (mid - min));
  }
  return mid === max
    ? scale.mid
    : mixColors(scale.mid, scale.max, (value - mid) / (max - mid));
}

/** How the formatter reads the sheet. */
export interface FormatterSource {
  cell: (row: number, col: number) => FilterCell;
  /** Numbers in a rule's range (for colour scales); usually the used part */
  numbersIn: (range: CellRange) => number[];
  parseNumber?: (text: string) => number | null;
}

/**
 * The style a sheet's rules give each cell. Earlier rules win: a later rule
 * only fills in what the earlier ones that match left unset. Colour scale
 * statistics are worked out once per formatter (one per redraw).
 */
export function createConditionalFormatter(
  rules: ConditionalFormatRule[],
  source: FormatterSource,
): (row: number, col: number) => ConditionalStyle | undefined {
  const stats = new Map<string, ScaleStats | null>();
  return (row, col) => {
    let result: ConditionalStyle | undefined;
    for (const rule of rules) {
      if (!inRange(rule.range, row, col)) continue;
      let style: ConditionalStyle | undefined;
      if (rule.type === "condition") {
        const cell = source.cell(row, col);
        if (matchesCondition(cell, rule.condition, source.parseNumber)) {
          style = rule.style;
        }
      } else {
        const { value } = source.cell(row, col);
        if (typeof value !== "number") continue;
        if (!stats.has(rule.id)) {
          stats.set(rule.id, scaleStats(source.numbersIn(rule.range)));
        }
        const s = stats.get(rule.id);
        if (s) style = { backgroundColor: scaleColor(value, s, rule.scale) };
      }
      if (style) result = { ...style, ...result };
    }
    return result;
  };
}

/**
 * Rules (or anything else with a range, like data validation) after
 * inserting/deleting rows or columns; a rule whose range is deleted goes.
 */
export function shiftRules<T extends { range: CellRange }>(
  rules: T[],
  axis: Axis,
  at: number,
  count: number,
): T[] {
  const result: T[] = [];
  for (const rule of rules) {
    const { start, end } = rule.range;
    const span =
      axis === "row"
        ? shiftSpan(
            Math.min(start.row, end.row),
            Math.max(start.row, end.row),
            at,
            count,
          )
        : shiftSpan(
            Math.min(start.col, end.col),
            Math.max(start.col, end.col),
            at,
            count,
          );
    if (!span) continue;
    const range: CellRange =
      axis === "row"
        ? {
            start: { row: span[0], col: start.col },
            end: { row: span[1], col: end.col },
          }
        : {
            start: { row: start.row, col: span[0] },
            end: { row: end.row, col: span[1] },
          };
    result.push({ ...rule, range });
  }
  return result;
}

/** A one-line summary of a rule, for the rule list. */
export function describeRule(rule: ConditionalFormatRule): string {
  if (rule.type === "colorScale") return "Colour scale";
  const { condition } = rule;
  const label =
    RULE_CONDITIONS.find((c) => c.type === condition.type)?.label ??
    condition.type;
  if (condition.type === "empty" || condition.type === "notEmpty") return label;
  if (condition.type === "between" || condition.type === "notBetween") {
    return `${label} ${condition.value ?? ""} and ${condition.value2 ?? ""}`;
  }
  const quoted = condition.type.startsWith("text")
    ? `"${condition.value ?? ""}"`
    : (condition.value ?? "");
  return `${label} ${quoted}`;
}
