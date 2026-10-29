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
}

export interface Workbook {
  id: string;
  sheets: Sheet[];
  activeSheetId: string;
}

// Generate a UUID
export function generateUUID(): string {
  return crypto.randomUUID();
}

export const DEFAULT_COLUMN_WIDTH = 100;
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
  start: number;
  end: number;
  color: string;
  range: CellRange;
}

// Parse cell references from a formula string
export function parseFormulaReferences(formula: string): FormulaReference[] {
  if (!formula.startsWith("=")) return [];

  const refs: FormulaReference[] = [];
  // Match cell references like A1, B2, AA10, or ranges like A1:B5
  const regex = /([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?/gi;
  let match;
  let colorIndex = 0;

  while ((match = regex.exec(formula)) !== null) {
    const startCol = letterToCol(match[1].toUpperCase());
    const startRow = parseInt(match[2], 10) - 1;
    let endCol = startCol;
    let endRow = startRow;

    // If it's a range (A1:B5)
    if (match[3] && match[4]) {
      endCol = letterToCol(match[3].toUpperCase());
      endRow = parseInt(match[4], 10) - 1;
    }

    refs.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
      color: REFERENCE_COLORS[colorIndex % REFERENCE_COLORS.length],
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
    colorIndex++;
  }

  return refs;
}
