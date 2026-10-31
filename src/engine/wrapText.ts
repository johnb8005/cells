// Row heights for wrapped text (Format > Wrapping > Wrap), measured the way
// the grid draws it.

import { store } from "./store";
import { formulaEngine } from "./formulas";
import { wrapLines } from "./merges";
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  DEFAULT_ROW_HEIGHT,
} from "./types";

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Text width in px, with a rough estimate where there is no canvas (tests). */
function measure(text: string, font: string, fontSize: number): number {
  if (measureCtx === undefined) {
    measureCtx =
      typeof document !== "undefined"
        ? document.createElement("canvas").getContext("2d")
        : null;
  }
  if (!measureCtx) return text.length * fontSize * 0.55;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}

/** Line height of wrapped text, shared with the grid's drawing. */
export function wrapLineHeight(fontSize: number): number {
  return Math.round(fontSize * 1.3);
}

/** The height a wrapped cell needs to show all its lines. */
function wrappedHeight(row: number, col: number, text: string): number {
  const cell = store.getCell(row, col);
  const fontSize = cell?.format?.fontSize || DEFAULT_FONT_SIZE;
  const font = `${cell?.format?.bold ? "bold " : ""}${
    cell?.format?.italic ? "italic " : ""
  }${fontSize}px ${cell?.format?.fontFamily || DEFAULT_FONT_FAMILY}`;
  const merge = store.getMergeAt(row, col);
  let width = 0;
  for (let c = col; c <= (merge?.end.col ?? col); c++) {
    width += store.getColumnWidth(c);
  }
  const lines = wrapLines(text, width - 8, (t) => measure(t, font, fontSize));
  // One line fits a default row; each further line adds a line height
  const height =
    Math.max(DEFAULT_ROW_HEIGHT, wrapLineHeight(fontSize) + 6) +
    (lines.length - 1) * wrapLineHeight(fontSize);
  // A merge spreads its height over its rows
  const rows = merge ? merge.end.row - merge.start.row + 1 : 1;
  return Math.ceil(height / rows);
}

/** What a cell of the active sheet shows. */
function displayText(row: number, col: number): string {
  const cell = store.getCell(row, col);
  if (!cell) return "";
  const value = cell.formula ? cell.computedValue : cell.value;
  const format =
    cell.format?.numberFormat ??
    (cell.formula ? formulaEngine.getDateKind(row, col) : undefined);
  return formulaEngine.formatValue(value ?? null, format);
}

/**
 * Grow rows so wrapped text fits, like Google Sheets. With `shrink`, rows
 * taller than they need go back to the default height (after unwrapping).
 */
export function fitRowsToWrappedText(
  rows: Iterable<number>,
  shrink = false,
): void {
  const sheet = store.getActiveSheet();
  const byRow = new Map<number, number[]>();
  sheet.cells.forEach((cell, key) => {
    if (!cell.format?.wrap) return;
    const [r, c] = key.split(",").map(Number);
    byRow.set(r, [...(byRow.get(r) ?? []), c]);
  });
  for (const row of rows) {
    let needed = DEFAULT_ROW_HEIGHT;
    for (const col of byRow.get(row) ?? []) {
      const text = displayText(row, col);
      if (text) needed = Math.max(needed, wrappedHeight(row, col, text));
    }
    const current = sheet.rowHeights.get(row) ?? DEFAULT_ROW_HEIGHT;
    if (needed > current || ((shrink || byRow.has(row)) && needed < current)) {
      if (needed > DEFAULT_ROW_HEIGHT) sheet.rowHeights.set(row, needed);
      else sheet.rowHeights.delete(row);
    }
  }
}
