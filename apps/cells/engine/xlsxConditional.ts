// Conditional formatting rules to and from Excel's (ExcelJS) model. Pure,
// so the round trip can be tested without a workbook.

import type ExcelJS from "exceljs";
import {
  type BarPoint,
  type CellRange,
  type ConditionalFormatRule,
  type ConditionalStyle,
  type DataBar,
  type FilterCondition,
  cellAddressToString,
  parseCellAddress,
} from "./types";

type ExcelRule = ExcelJS.ConditionalFormattingRule;

const CELL_IS: Partial<Record<FilterCondition["type"], string>> = {
  gt: "greaterThan",
  gte: "greaterThanOrEqual",
  lt: "lessThan",
  lte: "lessThanOrEqual",
  eq: "equal",
  neq: "notEqual",
  between: "between",
  notBetween: "notBetween",
};

const argb = (hex: string) => "FF" + hex.replace("#", "").toUpperCase();
const fromArgb = (value?: string) =>
  value && /^[0-9a-f]{8}$/i.test(value)
    ? "#" + value.slice(2).toLowerCase()
    : undefined;

/** A text as an Excel string literal: "say ""hi""" */
const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
const unquote = (text: string) => text.slice(1, -1).replace(/""/g, '"');

function rangeRef(range: CellRange): string {
  const minRow = Math.min(range.start.row, range.end.row);
  const maxRow = Math.max(range.start.row, range.end.row);
  const minCol = Math.min(range.start.col, range.end.col);
  const maxCol = Math.max(range.start.col, range.end.col);
  return `${cellAddressToString(minRow, minCol)}:${cellAddressToString(maxRow, maxCol)}`;
}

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

function styleFromExcel(style?: Partial<ExcelJS.Style>): ConditionalStyle {
  const result: ConditionalStyle = {};
  if (style?.font?.bold) result.bold = true;
  if (style?.font?.italic) result.italic = true;
  const text = fromArgb(style?.font?.color?.argb);
  if (text) result.textColor = text;
  const fill = style?.fill as ExcelJS.FillPattern | undefined;
  const bg = fromArgb(fill?.bgColor?.argb) ?? fromArgb(fill?.fgColor?.argb);
  if (bg) result.backgroundColor = bg;
  return result;
}

/** A condition value as an Excel formula: a number, or quoted text. */
function operand(
  value: string | undefined,
  parseNumber: (text: string) => number | null,
): string {
  const n = parseNumber(value ?? "");
  return n !== null ? String(n) : quote(value ?? "");
}

function excelRule(
  rule: ConditionalFormatRule,
  priority: number,
  parseNumber: (text: string) => number | null,
): ExcelRule | null {
  if (rule.type === "dataBar") {
    const point = (p: BarPoint) =>
      p.value === undefined
        ? { type: p.type }
        : { type: p.type, value: p.value };
    return {
      type: "dataBar",
      priority,
      cfvo: [point(rule.bar.min), point(rule.bar.max)],
      color: { argb: argb(rule.bar.color) },
    } as ExcelRule;
  }
  if (rule.type === "colorScale") {
    const { min, mid, max } = rule.scale;
    return {
      type: "colorScale",
      priority,
      cfvo: mid
        ? [{ type: "min" }, { type: "percentile", value: 50 }, { type: "max" }]
        : [{ type: "min" }, { type: "max" }],
      color: (mid ? [min, mid, max] : [min, max]).map((c) => ({
        argb: argb(c),
      })),
    };
  }
  const style = excelStyle(rule.style);
  const { condition } = rule;
  const tl = cellAddressToString(
    Math.min(rule.range.start.row, rule.range.end.row),
    Math.min(rule.range.start.col, rule.range.end.col),
  );
  const text = condition.value ?? "";
  const expression = (formula: string): ExcelRule => ({
    type: "expression",
    priority,
    style,
    formulae: [formula],
  });
  switch (condition.type) {
    case "empty":
    case "notEmpty":
      return {
        type: "containsText",
        operator:
          condition.type === "empty" ? "containsBlanks" : "notContainsBlanks",
        priority,
        style,
      };
    case "textContains":
      return expression(`NOT(ISERROR(SEARCH(${quote(text)},${tl})))`);
    case "textNotContains":
      return expression(`ISERROR(SEARCH(${quote(text)},${tl}))`);
    case "textStartsWith":
      return expression(`LEFT(${tl},LEN(${quote(text)}))=${quote(text)}`);
    case "textEndsWith":
      return expression(`RIGHT(${tl},LEN(${quote(text)}))=${quote(text)}`);
    case "textIs":
      return expression(`${tl}=${quote(text)}`);
  }
  const operator = CELL_IS[condition.type];
  if (!operator) return null;
  const formulae = [operand(condition.value, parseNumber)];
  if (condition.type === "between" || condition.type === "notBetween") {
    formulae.push(operand(condition.value2, parseNumber));
  }
  return {
    type: "cellIs",
    operator: operator as ExcelJS.CellIsOperators,
    priority,
    style,
    formulae,
  };
}

/** A sheet's rules as ExcelJS conditional formattings (first rule = priority 1). */
export function toExcelConditionalFormats(
  rules: ConditionalFormatRule[],
  parseNumber: (text: string) => number | null,
): ExcelJS.ConditionalFormattingOptions[] {
  const result: ExcelJS.ConditionalFormattingOptions[] = [];
  rules.forEach((rule, i) => {
    const excel = excelRule(rule, i + 1, parseNumber);
    if (excel) result.push({ ref: rangeRef(rule.range), rules: [excel] });
  });
  return result;
}

const REF = String.raw`\$?[A-Z]{1,3}\$?\d+`;
const STR = String.raw`"((?:[^"]|"")*)"`;
const EXPRESSIONS: [RegExp, FilterCondition["type"]][] = [
  [
    new RegExp(String.raw`^NOT\(ISERROR\(SEARCH\(${STR},${REF}\)\)\)$`, "i"),
    "textContains",
  ],
  [
    new RegExp(String.raw`^ISERROR\(SEARCH\(${STR},${REF}\)\)$`, "i"),
    "textNotContains",
  ],
  [
    new RegExp(String.raw`^LEFT\(${REF},LEN\(${STR}\)\)="(?:[^"]|"")*"$`, "i"),
    "textStartsWith",
  ],
  [
    new RegExp(String.raw`^RIGHT\(${REF},LEN\(${STR}\)\)="(?:[^"]|"")*"$`, "i"),
    "textEndsWith",
  ],
  [new RegExp(String.raw`^${REF}=${STR}$`, "i"), "textIs"],
];

/** A cellIs operand back as condition text; null for formulas we can't read. */
function operandText(formula: unknown): string | null {
  const text = String(formula ?? "").trim();
  if (/^".*"$/.test(text)) return unquote(text);
  if (text !== "" && !isNaN(Number(text))) return text;
  return null;
}

function conditionFromExcel(rule: ExcelRule): FilterCondition | null {
  if (rule.type === "containsText") {
    const r = rule as ExcelJS.ContainsTextRuleType;
    if (r.operator === "containsBlanks") return { type: "empty" };
    if (r.operator === "notContainsBlanks") return { type: "notEmpty" };
    if (r.operator === "containsText" && r.text !== undefined) {
      return { type: "textContains", value: r.text };
    }
    return null;
  }
  if (rule.type === "cellIs") {
    const type = (Object.keys(CELL_IS) as FilterCondition["type"][]).find(
      (t) => CELL_IS[t] === rule.operator,
    );
    if (!type) return null;
    const [a, b] = (rule.formulae ?? []).map(operandText);
    if (a === null || a === undefined) return null;
    if (type === "between" || type === "notBetween") {
      return b === null || b === undefined
        ? null
        : { type, value: a, value2: b };
    }
    return { type, value: a };
  }
  if (rule.type === "expression") {
    const formula = String(rule.formulae?.[0] ?? "").replace(/^=/, "");
    for (const [pattern, type] of EXPRESSIONS) {
      const m = formula.match(pattern);
      if (m) return { type, value: m[1].replace(/""/g, '"') };
    }
  }
  return null;
}

const BAR_POINTS = ["min", "max", "num", "percent", "percentile"] as const;

/** Excel's default data bar colour, for theme colours Cells can't resolve */
const DEFAULT_BAR_COLOR = "#638ec6";

function barPointFromExcel(
  cfvo: { type?: string; value?: unknown } | undefined,
  fallback: "min" | "max",
): BarPoint {
  const type = BAR_POINTS.find((t) => t === cfvo?.type);
  const value = Number(cfvo?.value);
  if (!type) return { type: fallback };
  if (type === "min" || type === "max") return { type };
  return Number.isFinite(value) ? { type, value } : { type: fallback };
}

function barFromExcel(rule: ExcelJS.DataBarRuleType): DataBar {
  const color = (rule as { color?: { argb?: string } }).color;
  return {
    color: fromArgb(color?.argb) ?? DEFAULT_BAR_COLOR,
    min: barPointFromExcel(rule.cfvo?.[0], "min"),
    max: barPointFromExcel(rule.cfvo?.[1], "max"),
  };
}

function rangesOf(ref: string): CellRange[] {
  const ranges: CellRange[] = [];
  for (const part of ref.split(/\s+/)) {
    const [a, b = a] = part.replace(/\$/g, "").split(":");
    const start = parseCellAddress(a ?? "");
    const end = parseCellAddress(b ?? "");
    if (start && end) ranges.push({ start, end });
  }
  return ranges;
}

/**
 * Rules read from an Excel sheet, highest priority first. Kinds Cells has
 * no equivalent for (icon sets, top 10, custom formulas) are skipped.
 */
export function fromExcelConditionalFormats(
  formattings: ExcelJS.ConditionalFormattingOptions[],
  makeId: () => string,
): ConditionalFormatRule[] {
  const found: { priority: number; rule: ConditionalFormatRule }[] = [];
  for (const cf of formattings) {
    for (const range of rangesOf(cf.ref ?? "")) {
      for (const rule of cf.rules ?? []) {
        const priority = rule.priority ?? Number.MAX_SAFE_INTEGER;
        if (rule.type === "colorScale") {
          const colors = (rule.color ?? []).map((c) => fromArgb(c.argb));
          if (colors.length < 2 || colors.some((c) => !c)) continue;
          const [min, mid, max] =
            colors.length >= 3 ? colors : [colors[0], undefined, colors[1]];
          found.push({
            priority,
            rule: {
              id: makeId(),
              range,
              type: "colorScale",
              scale: mid
                ? { min: min!, mid, max: max! }
                : { min: min!, max: max! },
            },
          });
          continue;
        }
        if (rule.type === "dataBar") {
          found.push({
            priority,
            rule: {
              id: makeId(),
              range,
              type: "dataBar",
              bar: barFromExcel(rule),
            },
          });
          continue;
        }
        const condition = conditionFromExcel(rule);
        if (!condition) continue;
        found.push({
          priority,
          rule: {
            id: makeId(),
            range,
            type: "condition",
            condition,
            style: styleFromExcel(rule.style),
          },
        });
      }
    }
  }
  return found.sort((a, b) => a.priority - b.priority).map(({ rule }) => rule);
}
