import type { SheetDrawing } from "./xlsxCharts";
import type { BorderStyle } from "./borders";

export interface CellFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  textColor?: string;
  backgroundColor?: string;
  horizontalAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  fontSize?: number;
  fontFamily?: string;
  numberFormat?: string;
  borderTop?: string;
  borderRight?: string;
  borderBottom?: string;
  borderLeft?: string;
  /** Each side's Excel line style, when it isn't thin (borders.ts) */
  borderTopStyle?: BorderStyle;
  borderRightStyle?: BorderStyle;
  borderBottomStyle?: BorderStyle;
  borderLeftStyle?: BorderStyle;
  /** Wrap long text onto more lines (Format > Wrapping > Wrap) */
  wrap?: boolean;
  /** Insert > Link: a web page, email address or "#Sheet!A1" (links.ts) */
  link?: string;
}

export interface Cell {
  value: string | number | null;
  formula?: string;
  format?: CellFormat;
  computedValue?: string | number | null;
}

export interface CellAddress {
  row: number;
  col: number;
}

export interface CellRange {
  start: CellAddress;
  end: CellAddress;
}

export interface Sheet {
  id: string;
  name: string;
  cells: Map<string, Cell>;
  columnWidths: Map<number, number>;
  rowHeights: Map<number, number>;
  /** Rows kept on screen at the top while scrolling (View > Freeze) */
  frozenRows?: number;
  /** Columns kept on screen at the left while scrolling */
  frozenCols?: number;
  /** Data > Create a filter: at most one per sheet, like Google Sheets */
  filter?: SheetFilter;
  /** Merged cells: each range shows as one cell, its top-left one */
  merges?: CellRange[];
  /** Rows and columns hidden with right-click > Hide (sorted) */
  hiddenRows?: number[];
  hiddenCols?: number[];
  /** Format > Conditional formatting rules, first one wins where they clash */
  conditionalFormats?: ConditionalFormatRule[];
  /** Data > Data validation: where a cell's rule clashes, the newest wins */
  validations?: ValidationRule[];
  /** Right-click > Insert note: notes by "row,col" */
  notes?: Record<string, string>;
  /** Data > Named ranges on this tab, usable in formulas on every tab */
  names?: NamedRange[];
  /** Page layout from an Excel file: orientation, header and footer */
  pageSetup?: SheetPageSetup;
  /** Charts and text boxes from an Excel file, drawn over the cells */
  drawings?: SheetDrawing[];
}

/** A printed header or footer line: Excel's left, centre and right parts. */
export interface HeaderFooterParts {
  left?: string;
  center?: string;
  right?: string;
}

/** Excel's Page Layout, kept from the file for printing and saving back. */
export interface SheetPageSetup {
  orientation?: "portrait" | "landscape";
  /** Paper the sheet is laid out on (Excel's paperSize 1 and 9) */
  paper?: "a4" | "letter";
  /** Page Layout > Print Area: what prints instead of the whole sheet */
  printArea?: CellRange;
  /** Print Titles > Rows to repeat at top, 0-based and inclusive */
  titleRows?: { start: number; end: number };
  /**
   * Scale to fit: pages wide by pages tall (0 = as many as it takes).
   * Excel's "Fit all columns on one page" is { width: 1, height: 0 }.
   */
  fit?: { width: number; height: number };
  /** Adjust to: a percentage, when the sheet isn't scaled to fit */
  scale?: number;
  /** Page margins in inches */
  margins?: { top: number; right: number; bottom: number; left: number };
  header?: HeaderFooterParts;
  footer?: HeaderFooterParts;
}

/** A name for a range of cells, like "Sales" for A2:A20 (=SUM(Sales)). */
export interface NamedRange {
  name: string;
  range: CellRange;
}

/** What a data validation rule allows in its cells. */
export type ValidationCriteria =
  /** A dropdown of typed items */
  | { type: "list"; items: string[] }
  /** A dropdown of the values in a range, e.g. "F1:F5" or "Lists!A2:A20" */
  | { type: "listRange"; source: string }
  /** Numbers that meet a condition (greater than, between, ...) */
  | { type: "number"; condition: FilterCondition };

/**
 * Data > Data validation: what may be typed in a range. Invalid input is
 * refused (reject) or kept and marked, like Excel's Stop and Warning.
 */
export interface ValidationRule {
  id: string;
  range: CellRange;
  criteria: ValidationCriteria;
  reject: boolean;
}

/** What a conditional formatting rule changes on the cells it matches. */
export interface ConditionalStyle {
  bold?: boolean;
  italic?: boolean;
  textColor?: string;
  backgroundColor?: string;
  /** A data bar: its colour and how full it is (0 to 1) */
  dataBar?: { color: string; fraction: number };
}

/** Colours of a colour scale, from the lowest number to the highest. */
export interface ColorScale {
  min: string;
  /** Optional colour for the middle (the 50th percentile) */
  mid?: string;
  max: string;
}

/**
 * Format > Conditional formatting: a range and either a condition with the
 * style for cells that meet it (the conditions of Filter by condition), or
 * a colour scale over its numbers.
 */
export type ConditionalFormatRule =
  | {
      id: string;
      range: CellRange;
      type: "condition";
      condition: FilterCondition;
      style: ConditionalStyle;
    }
  | {
      id: string;
      range: CellRange;
      type: "colorScale";
      scale: ColorScale;
    }
  | {
      id: string;
      range: CellRange;
      type: "dataBar";
      bar: DataBar;
    };

/**
 * Where a data bar is empty (min) and full (max), as in Excel: the lowest
 * or highest number, a number, a percent of the way between them, or a
 * percentile.
 */
export interface BarPoint {
  type: "min" | "max" | "num" | "percent" | "percentile";
  value?: number;
}

/** A bar in each cell, as long as its number is big (Excel's data bars). */
export interface DataBar {
  color: string;
  min: BarPoint;
  max: BarPoint;
}

export type FilterConditionType =
  | "empty"
  | "notEmpty"
  | "textContains"
  | "textNotContains"
  | "textStartsWith"
  | "textEndsWith"
  | "textIs"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "eq"
  | "neq"
  | "between"
  | "notBetween";

export interface FilterCondition {
  type: FilterConditionType;
  value?: string;
  value2?: string;
}

export interface ColumnFilter {
  /** Displayed values unticked under "Filter by values" ("" is blanks) */
  hiddenValues?: string[];
  condition?: FilterCondition;
}

export interface SheetFilter {
  /** Header row plus data rows */
  range: CellRange;
  /** Criteria by sheet column index */
  columns: Record<number, ColumnFilter>;
  /** Rows hidden the last time the filter was applied */
  hiddenRows: number[];
}

/**
 * Excel's "Enable iterative calculation" (File > Options > Formulas): a
 * model whose formulas refer to each other in a loop (interest on a note
 * that converts into shares priced by the same note) is worked out by
 * recalculating up to `count` times, until no value moves more than
 * `delta`.
 */
export interface IterativeCalc {
  count: number;
  delta: number;
}

export interface Workbook {
  id: string;
  sheets: Sheet[];
  activeSheetId: string;
  /** Circular formulas are iterated (set by the file), not errors. */
  iterativeCalc?: IterativeCalc;
}

// Generate a UUID
export function generateUUID(): string {
  return crypto.randomUUID();
}

export const DEFAULT_COLUMN_WIDTH = 100;

/** The grid's size: rows and columns past these are never shown. */
export const MAX_ROWS = 10000;
export const MAX_COLS = 1000;
export const DEFAULT_ROW_HEIGHT = 24;
export const DEFAULT_FONT_SIZE = 13;
export const DEFAULT_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function parseCellKey(key: string): CellAddress {
  const [row, col] = key.split(",").map(Number);
  return { row, col };
}

export function colToLetter(col: number): string {
  let result = "";
  let n = col;
  while (n >= 0) {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function letterToCol(letter: string): number {
  let result = 0;
  for (let i = 0; i < letter.length; i++) {
    result = result * 26 + (letter.charCodeAt(i) - 64);
  }
  return result - 1;
}

export function cellAddressToString(row: number, col: number): string {
  return `${colToLetter(col)}${row + 1}`;
}

export function parseCellAddress(address: string): CellAddress | null {
  const match = address.match(/^([A-Z]+)(\d+)$/i);
  if (!match) return null;
  return {
    col: letterToCol(match[1].toUpperCase()),
    row: parseInt(match[2], 10) - 1,
  };
}

/** A sheet name as written in a formula: Data, or 'My Data' when quoted. */
export function quoteSheetName(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) &&
    !/^[A-Za-z]{1,3}\d+$/.test(name)
    ? name
    : `'${name.replace(/'/g, "''")}'`;
}

// Colors for cell references in formulas (Google Sheets style)
export const REFERENCE_COLORS = [
  "#4285f4", // blue
  "#ea4335", // red
  "#fbbc04", // yellow
  "#34a853", // green
  "#ff6d01", // orange
  "#46bdc6", // teal
  "#7baaf7", // light blue
  "#f07b72", // light red
  "#fcd04f", // light yellow
  "#81c995", // light green
];

export interface FormulaReference {
  text: string;
  /** Sheet named in the reference (Data!A1), unquoted; none for local refs */
  sheet?: string;
  start: number;
  end: number;
  color: string;
  range: CellRange;
}

const FORMULA_REF_PATTERN =
  /(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?/y;

function isRefBoundaryChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_.$]/.test(ch);
}

/**
 * Find the cell references in a formula for highlighting: A1, $A$1, B2:C5,
 * Data!A1 or 'My Data'!A1:B2.
 * Skips string literals and names that only look like refs (LOG10, ATAN2(),
 * and gives the same reference the same colour, like Google Sheets.
 */
export function parseFormulaReferences(formula: string): FormulaReference[] {
  if (!formula.startsWith("=")) return [];

  const refs: FormulaReference[] = [];
  const colorByRef = new Map<string, string>();
  let i = 1;
  while (i < formula.length) {
    if (formula[i] === '"') {
      const close = formula.indexOf('"', i + 1);
      i = close === -1 ? formula.length : close + 1;
      continue;
    }
    FORMULA_REF_PATTERN.lastIndex = i;
    const match = FORMULA_REF_PATTERN.exec(formula);
    const before = formula[i - 1];
    if (!match || isRefBoundaryChar(before)) {
      i++;
      continue;
    }
    const after = formula[i + match[0].length];
    if (after === "(" || isRefBoundaryChar(after)) {
      i += match[0].length;
      continue;
    }

    const [, sheetPart, , c1, , r1, , c2, , r2] = match;
    const startCol = letterToCol(c1.toUpperCase());
    const startRow = parseInt(r1, 10) - 1;
    const endCol = c2 ? letterToCol(c2.toUpperCase()) : startCol;
    const endRow = r2 ? parseInt(r2, 10) - 1 : startRow;
    if (startRow < 0 || endRow < 0) {
      i += match[0].length;
      continue;
    }
    const sheet = sheetPart
      ? sheetPart.startsWith("'")
        ? sheetPart.slice(1, -1).replace(/''/g, "'")
        : sheetPart
      : undefined;

    const key = match[0].replace(/\$/g, "").toUpperCase();
    let color = colorByRef.get(key);
    if (!color) {
      color = REFERENCE_COLORS[colorByRef.size % REFERENCE_COLORS.length];
      colorByRef.set(key, color);
    }

    refs.push({
      text: match[0],
      sheet,
      start: i,
      end: i + match[0].length,
      color,
      range: {
        start: {
          row: Math.min(startRow, endRow),
          col: Math.min(startCol, endCol),
        },
        end: {
          row: Math.max(startRow, endRow),
          col: Math.max(startCol, endCol),
        },
      },
    });
    i += match[0].length;
  }

  return refs;
}
