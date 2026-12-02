// Formulas from Excel files that Cells' engine can't read as written:
//
// - Structured references to tables, like Sales[Amount] or
//   Sales[[#This Row],[Price]]. Excel's templates (loan schedules,
//   budgets, invoices, trackers) are built on tables.
// - Defined names that are formulas, not ranges, like
//   TotalInterest = SUM(PaymentSchedule[Interest]).
//
// Both are turned into the plain formulas they stand for, so the cells
// compute the same numbers and the file saves back as ordinary formulas.

import { colToLetter, parseCellAddress } from "./types";
import type { RawDefinedName, RawTable } from "./xlsxPackage";

export interface TableBox {
  name: string;
  sheet: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
  headerRow: boolean;
  totalsRow: boolean;
  columns: string[];
  style?: RawTable["style"];
}

export function tableBox(table: RawTable): TableBox | null {
  const [a, b] = table.ref.split(":").map(parseCellAddress);
  if (!a) return null;
  const end = b ?? a;
  return {
    name: table.name,
    sheet: table.sheet,
    top: Math.min(a.row, end.row),
    bottom: Math.max(a.row, end.row),
    left: Math.min(a.col, end.col),
    right: Math.max(a.col, end.col),
    headerRow: table.headerRow,
    totalsRow: table.totalsRow,
    columns: table.columns,
    ...(table.style ? { style: table.style } : {}),
  };
}

/** Where a formula is: its sheet and cell (0-based). */
export interface FormulaContext {
  sheet: string;
  row: number;
  col: number;
}

const quoteSheet = (name: string) =>
  /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name)
    ? name
    : `'${name.replace(/'/g, "''")}'`;

/** Column names compare like Excel: case and line breaks don't matter. */
const columnKey = (name: string) =>
  name.replace(/\s+/g, " ").trim().toLowerCase();

/** A column specifier's text with Excel's ' escapes removed. */
const unescapeColumn = (s: string) => s.replace(/'(.)/g, "$1");

/**
 * The end of a bracketed specifier starting at `open` (the index of "["),
 * or -1. Brackets nest; a ' escapes the next character.
 */
function closingBracket(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'") {
      i++;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]" && --depth === 0) return i;
  }
  return -1;
}

type Area = "#all" | "#data" | "#headers" | "#totals" | "#this row";

/**
 * The A1 reference a structured reference's specifier stands for, or null
 * when it can't be resolved (an unknown column, say).
 */
export function resolveSpecifier(
  table: TableBox,
  spec: string,
  at: FormulaContext,
): string | null {
  // The parts: "[#Headers],[Col]" → ["#Headers", "Col"]; "@Col", "Col"
  let items: string[] = [];
  let thisRow = false;
  let body = spec.trim();
  if (body.startsWith("@")) {
    thisRow = true;
    body = body.slice(1).trim();
  }
  if (body.startsWith("[")) {
    // A list of bracketed items, maybe with a column range [A]:[B]
    let i = 0;
    while (i < body.length) {
      if (body[i] === "[") {
        const end = closingBracket(body, i);
        if (end < 0) return null;
        items.push(body.slice(i + 1, end));
        i = end + 1;
      } else if (body[i] === ":") {
        items.push(":");
        i++;
      } else i++;
    }
  } else if (body) items = [body];

  const areas = new Set<Area>();
  const cols: string[] = [];
  let range = false;
  for (const raw of items) {
    if (raw === ":") {
      range = true;
      continue;
    }
    const item = raw.trim();
    const lower = item.toLowerCase();
    if (lower === "#all" || lower === "#data" || lower === "#headers")
      areas.add(lower);
    else if (lower === "#totals") areas.add("#totals");
    else if (lower === "#this row") areas.add("#this row");
    else cols.push(unescapeColumn(item));
  }
  if (thisRow) areas.add("#this row");

  // Columns
  const index = (name: string) =>
    table.columns.findIndex((c) => columnKey(c) === columnKey(name));
  let first = table.left;
  let last = table.right;
  if (cols.length) {
    const a = index(cols[0]!);
    const b = range && cols[1] !== undefined ? index(cols[1]) : a;
    if (a < 0 || b < 0) return null;
    first = table.left + Math.min(a, b);
    last = table.left + Math.max(a, b);
  }

  // Rows
  const dataTop = table.top + (table.headerRow ? 1 : 0);
  const dataBottom = table.bottom - (table.totalsRow ? 1 : 0);
  let top: number;
  let bottom: number;
  if (areas.has("#this row")) {
    top = bottom = at.row;
  } else if (areas.has("#all") || !areas.size) {
    top = areas.has("#all") ? table.top : dataTop;
    bottom = areas.has("#all") ? table.bottom : dataBottom;
  } else {
    const spans: [number, number][] = [];
    if (areas.has("#headers")) {
      if (!table.headerRow) return null;
      spans.push([table.top, table.top]);
    }
    if (areas.has("#data")) spans.push([dataTop, dataBottom]);
    if (areas.has("#totals")) {
      if (!table.totalsRow) return null;
      spans.push([table.bottom, table.bottom]);
    }
    top = Math.min(...spans.map((s) => s[0]));
    bottom = Math.max(...spans.map((s) => s[1]));
  }

  const prefix = table.sheet === at.sheet ? "" : `${quoteSheet(table.sheet)}!`;
  if (areas.has("#this row") && first === last) {
    return `${prefix}${colToLetter(first)}${top + 1}`;
  }
  const cell = (r: number, c: number) => `$${colToLetter(c)}$${r + 1}`;
  return top === bottom && first === last
    ? `${prefix}${cell(top, first)}`
    : `${prefix}${cell(top, first)}:${cell(bottom, last)}`;
}

/** Run `fn` on the parts of a formula outside string literals. */
function outsideStrings(formula: string, fn: (part: string) => string): string {
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) => (i % 2 ? part : fn(part)))
    .join("");
}

/**
 * A formula with its structured references replaced by A1 references.
 * References that can't be resolved are left as written.
 */
export function resolveStructuredRefs(
  formula: string,
  tables: TableBox[],
  at: FormulaContext,
): string {
  if (!tables.length) return formula;
  const byName = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  const home = tables.find(
    (t) =>
      t.sheet === at.sheet &&
      at.row >= t.top &&
      at.row <= t.bottom &&
      at.col >= t.left &&
      at.col <= t.right,
  );
  // Split on strings by hand: brackets may hold quotes in column names
  let out = "";
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i]!;
    if (ch === '"') {
      const end = formula.indexOf('"', i + 1);
      let j = end;
      while (j >= 0 && formula[j + 1] === '"') j = formula.indexOf('"', j + 2);
      const stop = j < 0 ? formula.length : j + 1;
      out += formula.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === "[") {
      // Table name right before the bracket, or none inside a table
      const name = /([A-Za-z_\\][\w.\\]*)$/.exec(out)?.[1];
      const table = name ? byName.get(name.toLowerCase()) : home;
      const end = closingBracket(formula, i);
      if (table && end > 0) {
        const ref = resolveSpecifier(table, formula.slice(i + 1, end), at);
        if (ref) {
          out = (name ? out.slice(0, -name.length) : out) + ref;
          i = end + 1;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  // A bare table name stands for its data
  return outsideStrings(out, (part) =>
    part.replace(
      /(^|[^\w.!'$\]])([A-Za-z_\\][\w.\\]*)(?![\w.([!])/g,
      (m, pre, word) => {
        const table = byName.get(String(word).toLowerCase());
        if (!table) return m;
        return pre + (resolveSpecifier(table, "", at) ?? word);
      },
    ),
  );
}

export interface NameContext {
  /** Defined names that are formulas, by lower-case name. */
  formulas: Map<string, string>;
  /** Defined names that are plain ranges, by lower-case name. */
  ranges: Map<string, string>;
}

/** Sort a file's defined names into ranges and formulas. */
export function sortDefinedNames(names: RawDefinedName[]): NameContext {
  const formulas = new Map<string, string>();
  const ranges = new Map<string, string>();
  for (const { name, formula } of names) {
    const key = name.toLowerCase();
    if (key.startsWith("_xlnm.") || formulas.has(key) || ranges.has(key))
      continue;
    if (/#REF!/i.test(formula)) continue;
    if (isPlainRange(formula)) ranges.set(key, formula);
    else formulas.set(key, formula);
  }
  return { formulas, ranges };
}

/** 'Sheet 1'!$A$1:$B$2, Sheet1!A1 */
export function isPlainRange(text: string): boolean {
  return /^(?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?$/.test(
    text.trim(),
  );
}

const NAME_REF =
  /(^|[^\w.$\]'"])((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?([A-Za-z_\\][\w.\\]*)(?![\w.([!])/g;

/**
 * A formula with the defined names that are formulas written out, so
 * TotalInterest becomes (SUM($I$14:$I$23)). Names of ranges given with a
 * sheet ('Loan Schedule'!LoanAmount) become the range itself; names of
 * ranges without one stay, as Cells keeps them as named ranges.
 */
export function inlineNames(
  formula: string,
  names: NameContext,
  tables: TableBox[],
  at: FormulaContext,
  depth = 0,
): string {
  if (!names.formulas.size && !names.ranges.size) return formula;
  return outsideStrings(formula, (part) =>
    part.replace(
      NAME_REF,
      (m, pre: string, sheet: string | undefined, word: string) => {
        const key = word.toLowerCase();
        const asFormula = names.formulas.get(key);
        if (asFormula !== undefined) {
          if (depth > 8) return m;
          const inner = inlineNames(
            resolveStructuredRefs(asFormula, tables, at),
            names,
            tables,
            at,
            depth + 1,
          );
          return `${pre}(${inner})`;
        }
        const range = names.ranges.get(key);
        if (range !== undefined && sheet) return pre + range;
        return m;
      },
    ),
  );
}

/**
 * INDEX(range,1,1) used as the start of a range, as in a running total
 * SUM(INDEX(Table[Interest],1,1):[@Interest]): the range's first cell.
 * Cells' engine doesn't take INDEX on either side of ":".
 */
export function firstCellOfIndex(formula: string): string {
  return outsideStrings(formula, (part) =>
    part.replace(
      /INDEX\(((?:'(?:[^']|'')+'!|[A-Za-z_][\w.]*!)?\$?[A-Za-z]{1,3}\$?\d+)(?::\$?[A-Za-z]{1,3}\$?\d+)?\s*,\s*1\s*(?:,\s*1\s*)?\)(?=\s*:)/gi,
      "$1",
    ),
  );
}

/** A formula from an Excel file, made readable for Cells. */
export function importFormula(
  formula: string,
  names: NameContext,
  tables: TableBox[],
  at: FormulaContext,
): string {
  return firstCellOfIndex(
    inlineNames(resolveStructuredRefs(formula, tables, at), names, tables, at),
  );
}
