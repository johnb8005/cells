// Pure helpers for Format > Conditional formatting. No imports of store or
// the WASM engine so they stay unit-testable; conditionalFormatOps.ts wires
// them to the sheet and the grid.

import type ExcelJS from "exceljs";
import type {
  CellFormat,
  CellRange,
  ConditionalRule,
  ConditionalStyle,
  FilterCondition,
  FilterConditionType,
} from "./types";
import { cellAddressToString, parseCellAddress } from "./types";
import {
  type FilterCell,
  conditionArity,
  matchesCondition,
} from "./sortFilter";
import { type Axis, shiftSpan } from "./structure";
import { contains, normalized } from "./merges";

/** Looks up a cell as a rule sees it: its value and the text on screen. */
export type CellLookup = (row: number, col: number) => FilterCell;
export type ParseNumber = (text: string) => number | null;

/** Fill colours offered for "Formatting style", Google Sheets' presets. */
export const STYLE_PRESETS: ConditionalStyle[] = [
  { backgroundColor: "#b7e1cd", textColor: "#0b5394" },
  { backgroundColor: "#b7e1cd" },
  { backgroundColor: "#fce8b2" },
  { backgroundColor: "#f4c7c3" },
  { backgroundColor: "#c9daf8" },
  { backgroundColor: "#e6b8af", textColor: "#990000", bold: true },
];

export const DEFAULT_STYLE: ConditionalStyle = { backgroundColor: "#b7e1cd" };

/** Colour scale presets: [min, mid?, max]. */
export const SCALE_PRESETS: {
  minColor: string;
  midColor?: string;
  maxColor: string;
}[] = [
  { minColor: "#ffffff", maxColor: "#57bb8a" },
  { minColor: "#ffffff", maxColor: "#e67c73" },
  { minColor: "#e67c73", midColor: "#ffd666", maxColor: "#57bb8a" },
  { minColor: "#57bb8a", midColor: "#ffd666", maxColor: "#e67c73" },
  { minColor: "#ffffff", maxColor: "#4285f4" },
];

// ---------- Ranges ----------

/** "B2:D9" (or "B2" for one cell). */
export function rangeToText(range: CellRange): string {
  const { start, end } = normalized(range);
  const a = cellAddressToString(start.row, start.col);
  const b = cellAddressToString(end.row, end.col);
  return a === b ? a : `${a}:${b}`;
}

/** Read "B2:D9", "b2" or "$B$2:$D$9"; null if it isn't a range. */
export function parseRangeText(text: string): CellRange | null {
  const parts = text.replace(/\$/g, "").trim().split(":");
  if (parts.length > 2) return null;
  const start = parseCellAddress(parts[0].trim());
  const end =
    parts[1] === undefined ? start : parseCellAddress(parts[1].trim());
  if (!start || !end || start.row < 0 || end.row < 0) return null;
  return normalized({ start, end });
}

/** Rules after inserting/deleting rows or columns; a rule whose cells are all deleted goes. */
export function shiftRules(
  rules: ConditionalRule[],
  axis: Axis,
  at: number,
  count: number,
): ConditionalRule[] {
  const result: ConditionalRule[] = [];
  for (const rule of rules) {
    const { start, end } = rule.range;
    const span =
      axis === "row"
        ? shiftSpan(start.row, end.row, at, count)
        : shiftSpan(start.col, end.col, at, count);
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

// ---------- Colours ----------

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: number[]): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16))
      .map((s) => s.padStart(2, "0"))
      .join("")
  );
}

/** The colour `t` (0..1) of the way from `a` to `b`. */
export function mixColors(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.map((v, i) => v + (cb[i] - v) * t));
}

/** A value's colour on a scale from `min` to `max`. */
export function scaleColor(
  value: number,
  min: number,
  max: number,
  colors: { minColor: string; midColor?: string; maxColor: string },
): string {
  const t = max === min ? 0 : (value - min) / (max - min);
  const clamped = Math.min(1, Math.max(0, t));
  if (!colors.midColor)
    return mixColors(colors.minColor, colors.maxColor, clamped);
  return clamped <= 0.5
    ? mixColors(colors.minColor, colors.midColor, clamped * 2)
    : mixColors(colors.midColor, colors.maxColor, (clamped - 0.5) * 2);
}

// ---------- Evaluating ----------

/** A rule's condition is complete enough to test cells with. */
export function conditionReady(condition: FilterCondition): boolean {
  const arity = conditionArity(condition.type);
  if (arity >= 1 && (condition.value ?? "").trim() === "") return false;
  if (arity === 2 && (condition.value2 ?? "").trim() === "") return false;
  return true;
}

/**
 * Something that answers "what extra format does this cell get?" for
 * one sheet. Colour scales look at their whole range once (its lowest and
 * highest numbers) and remember it, so make a new one after edits.
 */
export function createConditionalFormatter(
  rules: ConditionalRule[] | undefined,
  cellAt: CellLookup,
  parseNumber?: ParseNumber,
): (row: number, col: number) => Partial<CellFormat> | undefined {
  if (!rules?.length) return () => undefined;
  const scales = new Map<string, { min: number; max: number } | null>();

  const scaleBounds = (rule: ConditionalRule) => {
    if (scales.has(rule.id)) return scales.get(rule.id)!;
    let min = Infinity;
    let max = -Infinity;
    const { start, end } = rule.range;
    for (let r = start.row; r <= end.row; r++) {
      for (let c = start.col; c <= end.col; c++) {
        const v = cellAt(r, c).value;
        if (typeof v !== "number") continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    const bounds = min <= max ? { min, max } : null;
    scales.set(rule.id, bounds);
    return bounds;
  };

  return (row, col) => {
    for (const rule of rules) {
      if (!contains(rule.range, row, col)) continue;
      const cell = cellAt(row, col);
      if (rule.kind === "scale") {
        if (typeof cell.value !== "number") continue;
        const bounds = scaleBounds(rule);
        if (!bounds) continue;
        return {
          backgroundColor: scaleColor(cell.value, bounds.min, bounds.max, rule),
        };
      }
      if (!conditionReady(rule.condition)) continue;
      if (matchesCondition(cell, rule.condition, parseNumber)) {
        return { ...rule.style };
      }
    }
    return undefined;
  };
}

/** One line describing a rule, for the rules list: "Greater than 100". */
export function describeRule(rule: ConditionalRule): string {
  if (rule.kind === "scale") return "Color scale";
  const { type, value, value2 } = rule.condition;
  const label = CONDITION_TEXT[type];
  const arity = conditionArity(type);
  if (arity === 0) return label;
  if (arity === 2) return `${label} ${value ?? ""} and ${value2 ?? ""}`;
  return `${label} ${value ?? ""}`;
}

const CONDITION_TEXT: Record<FilterConditionType, string> = {
  empty: "Cell is empty",
  notEmpty: "Cell is not empty",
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

// ---------- Excel (.xlsx) ----------

const argb = (hex: string) => "FF" + hex.replace("#", "").toUpperCase();
const fromArgb = (color: Partial<ExcelJS.Color> | undefined) =>
  color?.argb ? "#" + color.argb.slice(-6).toLowerCase() : undefined;
const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;

function excelStyle(style: ConditionalStyle): Partial<ExcelJS.Style> {
  const result: Partial<ExcelJS.Style> = {};
  const font: Partial<ExcelJS.Font> = {};
  if (style.bold) font.bold = true;
  if (style.italic) font.italic = true;
  if (style.textColor) font.color = { argb: argb(style.textColor) };
  if (Object.keys(font).length) result.font = font;
  if (style.backgroundColor) {
    result.fill = {
      type: "pattern",
      pattern: "solid",
      bgColor: { argb: argb(style.backgroundColor) },
    };
  }
  return result;
}

function styleFromExcel(style: Partial<ExcelJS.Style> | undefined) {
  const result: ConditionalStyle = {};
  if (style?.font?.bold) result.bold = true;
  if (style?.font?.italic) result.italic = true;
  const text = fromArgb(style?.font?.color);
  if (text) result.textColor = text;
  const fill = style?.fill as ExcelJS.FillPattern | undefined;
  const bg = fromArgb(fill?.bgColor) ?? fromArgb(fill?.fgColor);
  if (bg) result.backgroundColor = bg;
  return result;
}

/**
 * The Excel formula that tests the top-left cell `tl` like a condition
 * does (Excel moves it across the range, as with a relative reference).
 */
export function conditionFormula(
  condition: FilterCondition,
  tl: string,
  parseNumber: ParseNumber,
): string {
  const v = condition.value ?? "";
  const n = parseNumber(v);
  const num = (text: string) => String(parseNumber(text) ?? 0);
  const isNum = `ISNUMBER(${tl})`;
  switch (condition.type) {
    case "empty":
      return `LEN(TRIM(${tl}))=0`;
    case "notEmpty":
      return `LEN(TRIM(${tl}))>0`;
    case "textContains":
      return `NOT(ISERROR(SEARCH(${quote(v)},${tl})))`;
    case "textNotContains":
      return `ISERROR(SEARCH(${quote(v)},${tl}))`;
    case "textStartsWith":
      return `LEFT(${tl},LEN(${quote(v)}))=${quote(v)}`;
    case "textEndsWith":
      return `RIGHT(${tl},LEN(${quote(v)}))=${quote(v)}`;
    case "textIs":
      return `${tl}=${quote(v)}`;
    case "eq":
      return n === null ? `${tl}=${quote(v)}` : `${tl}=${n}`;
    case "neq":
      return n === null ? `${tl}<>${quote(v)}` : `${tl}<>${n}`;
    case "gt":
      return `AND(${isNum},${tl}>${num(v)})`;
    case "gte":
      return `AND(${isNum},${tl}>=${num(v)})`;
    case "lt":
      return `AND(${isNum},${tl}<${num(v)})`;
    case "lte":
      return `AND(${isNum},${tl}<=${num(v)})`;
    case "between":
    case "notBetween": {
      const a = parseNumber(v) ?? 0;
      const b = parseNumber(condition.value2 ?? "") ?? 0;
      const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
      return condition.type === "between"
        ? `AND(${isNum},${tl}>=${lo},${tl}<=${hi})`
        : `AND(${isNum},OR(${tl}<${lo},${tl}>${hi}))`;
    }
  }
}

/** A rule as ExcelJS conditional formatting, or null if it can't be written yet. */
export function ruleToExcel(
  rule: ConditionalRule,
  priority: number,
  parseNumber: ParseNumber,
): ExcelJS.ConditionalFormattingOptions | null {
  const ref = rangeToText(rule.range);
  if (rule.kind === "scale") {
    const cfvo: ExcelJS.Cvfo[] = rule.midColor
      ? [{ type: "min" }, { type: "percent", value: 50 }, { type: "max" }]
      : [{ type: "min" }, { type: "max" }];
    const colors = rule.midColor
      ? [rule.minColor, rule.midColor, rule.maxColor]
      : [rule.minColor, rule.maxColor];
    return {
      ref,
      rules: [
        {
          type: "colorScale",
          priority,
          cfvo,
          color: colors.map((c) => ({ argb: argb(c) })),
        },
      ],
    };
  }
  if (!conditionReady(rule.condition)) return null;
  const tl = cellAddressToString(rule.range.start.row, rule.range.start.col);
  return {
    ref,
    rules: [
      {
        type: "expression",
        priority,
        formulae: [conditionFormula(rule.condition, tl, parseNumber)],
        style: excelStyle(rule.style),
      },
    ],
  };
}

const unquote = (text: string) => text.slice(1, -1).replace(/""/g, '"');
const STR = `("(?:[^"]|"")*")`;
const NUM = `(-?\\d+(?:\\.\\d+)?(?:E[-+]?\\d+)?)`;

/** Read back a formula written by `conditionFormula` (for top-left cell `tl`). */
export function conditionFromFormula(
  formula: string,
  tl: string,
): FilterCondition | null {
  // Drop "=", "$" and spaces, except inside text in quotes
  const f = formula
    .replace(/^=/, "")
    .replace(/("(?:[^"]|"")*")|[\s$]+/g, (_m, text?: string) => text ?? "");
  const ref = tl.replace(/\$/g, "");
  const tests: [RegExp, (m: RegExpMatchArray) => FilterCondition][] = [
    [/^LEN\(TRIM\(@\)\)=0$/, () => ({ type: "empty" })],
    [/^LEN\(TRIM\(@\)\)>0$/, () => ({ type: "notEmpty" })],
    [
      new RegExp(`^NOT\\(ISERROR\\(SEARCH\\(${STR},@\\)\\)\\)$`),
      (m) => ({ type: "textContains", value: unquote(m[1]) }),
    ],
    [
      new RegExp(`^ISERROR\\(SEARCH\\(${STR},@\\)\\)$`),
      (m) => ({ type: "textNotContains", value: unquote(m[1]) }),
    ],
    [
      new RegExp(`^LEFT\\(@,LEN\\(${STR}\\)\\)=${STR}$`),
      (m) => ({ type: "textStartsWith", value: unquote(m[1]) }),
    ],
    [
      new RegExp(`^RIGHT\\(@,LEN\\(${STR}\\)\\)=${STR}$`),
      (m) => ({ type: "textEndsWith", value: unquote(m[1]) }),
    ],
    [
      new RegExp(`^@=${STR}$`),
      (m) => ({ type: "textIs", value: unquote(m[1]) }),
    ],
    [new RegExp(`^@<>${STR}$`), (m) => ({ type: "neq", value: unquote(m[1]) })],
    [new RegExp(`^@=${NUM}$`, "i"), (m) => ({ type: "eq", value: m[1] })],
    [new RegExp(`^@<>${NUM}$`, "i"), (m) => ({ type: "neq", value: m[1] })],
    [
      new RegExp(`^AND\\(ISNUMBER\\(@\\),@(>=|<=|>|<)${NUM}\\)$`, "i"),
      (m) => ({
        type: ({ ">": "gt", ">=": "gte", "<": "lt", "<=": "lte" } as const)[
          m[1] as ">" | ">=" | "<" | "<="
        ],
        value: m[2],
      }),
    ],
    [
      new RegExp(`^AND\\(ISNUMBER\\(@\\),@>=${NUM},@<=${NUM}\\)$`, "i"),
      (m) => ({ type: "between", value: m[1], value2: m[2] }),
    ],
    [
      new RegExp(`^AND\\(ISNUMBER\\(@\\),OR\\(@<${NUM},@>${NUM}\\)\\)$`, "i"),
      (m) => ({ type: "notBetween", value: m[1], value2: m[2] }),
    ],
  ];
  for (const [pattern, build] of tests) {
    const source = pattern.source.replace(/@/g, ref);
    const match = f.match(new RegExp(source, pattern.flags));
    if (match) return build(match);
  }
  return null;
}

const CELL_IS: Record<string, FilterConditionType> = {
  greaterThan: "gt",
  greaterThanOrEqual: "gte",
  lessThan: "lt",
  lessThanOrEqual: "lte",
  equal: "eq",
  notEqual: "neq",
  between: "between",
  notBetween: "notBetween",
};

/** A formula argument of a cellIs rule as typed text ("5", "\"Done\""). */
function cellIsValue(formula: unknown): string | null {
  const text = String(formula ?? "").replace(/^=/, "");
  if (/^".*"$/.test(text)) return unquote(text);
  if (/^-?\d+(\.\d+)?(E[-+]?\d+)?$/i.test(text)) return text;
  return null; // a formula or a reference: not something a rule can hold
}

/**
 * Rules read from an Excel worksheet's conditional formatting. Kinds
 * Cells can't show (data bars, icon sets, top 10…) are left out.
 */
export function rulesFromExcel(
  formattings: ExcelJS.ConditionalFormattingOptions[],
  newId: () => string,
): ConditionalRule[] {
  const rules: { priority: number; rule: ConditionalRule }[] = [];
  for (const formatting of formattings) {
    // Several areas ("A1:A9 C1:C9") each get the rule
    for (const ref of String(formatting.ref).split(/\s+/)) {
      const range = parseRangeText(ref);
      if (!range) continue;
      const tl = cellAddressToString(range.start.row, range.start.col);
      for (const r of formatting.rules) {
        const rule = ruleFromExcel(r, range, tl, newId);
        if (rule) rules.push({ priority: r.priority ?? 0, rule });
      }
    }
  }
  return rules.sort((a, b) => a.priority - b.priority).map(({ rule }) => rule);
}

function ruleFromExcel(
  r: ExcelJS.ConditionalFormattingRule,
  range: CellRange,
  tl: string,
  newId: () => string,
): ConditionalRule | null {
  if (r.type === "colorScale") {
    const colors = (r.color ?? []).map((c) => fromArgb(c));
    if (colors.length < 2 || colors.some((c) => !c)) return null;
    const [minColor, a, b] = colors as string[];
    return colors.length >= 3
      ? {
          id: newId(),
          range,
          kind: "scale",
          minColor,
          midColor: a,
          maxColor: b,
        }
      : { id: newId(), range, kind: "scale", minColor, maxColor: a };
  }
  let condition: FilterCondition | null = null;
  if (r.type === "expression") {
    condition = r.formulae?.[0]
      ? conditionFromFormula(String(r.formulae[0]), tl)
      : null;
  } else if (r.type === "cellIs") {
    const type = CELL_IS[r.operator as string];
    const values = (r.formulae ?? []).map(cellIsValue);
    if (type && values.every((v) => v !== null) && values.length) {
      condition =
        conditionArity(type) === 2
          ? { type, value: values[0]!, value2: values[1] ?? values[0]! }
          : { type, value: values[0]! };
    }
  } else if (r.type === "containsText") {
    const op = r.operator as string;
    if (op === "containsBlanks") condition = { type: "empty" };
    else if (op === "notContainsBlanks") condition = { type: "notEmpty" };
    else if (op === "containsText" && r.text)
      condition = { type: "textContains", value: r.text };
    else {
      // Read back from the formula ExcelJS keeps when there is no text
      const formula = (r as { formulae?: unknown[] }).formulae?.[0];
      if (op === "containsText" && formula)
        condition = conditionFromFormula(String(formula), tl);
    }
  }
  if (!condition) return null;
  return {
    id: newId(),
    range,
    kind: "single",
    condition,
    style: styleFromExcel(r.style),
  };
}
