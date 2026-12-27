// File > Print (Ctrl+P), like Excel's: the sheet (or the selection) as a
// printable table, with the cells' look, merged cells, column widths and
// hidden rows and columns left out. Frozen rows repeat at the top of every
// page, like Excel's "Rows to repeat at top". The browser prints it (or
// saves it as PDF) from a hidden frame; see PrintDialog.tsx.

import type { Cell, CellFormat, CellRange, SheetPageSetup } from "./types";
import { headerFooterCss } from "./pageSetup";
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  colToLetter,
  parseCellKey,
} from "./types";
import { store } from "./store";
import { selection } from "./selection";
import { normalizeRange } from "./cellOps";
import { cellDisplayText, cellSortValue } from "./dataOps";
import { activeSheetFormatter } from "./conditionalFormatOps";
import { formulaEngine } from "./formulas";
import { LINK_COLOR } from "./links";
import { splitFill, withoutFill } from "./excelNumberFormat";
import { cellAlign } from "./align";
import { isBlankCell } from "./overflow";
import { borderCss, borderLine } from "./borders";

export type PrintArea = "sheet" | "selection";
export type PaperSize = "a4" | "letter";

export interface PrintOptions {
  area: PrintArea;
  paper: PaperSize;
  orientation: "portrait" | "landscape";
  /** Shrink the columns to fit the page width (Excel's "Fit all columns on one page") */
  fitWidth: boolean;
  gridlines: boolean;
  /** Row numbers and column letters */
  headings: boolean;
  /** With fitWidth, shrink to fit the page height too (Excel's "Fit sheet on one page") */
  fitHeight?: boolean;
  /** Without fitWidth, Excel's "Adjust to" percentage (100 when absent) */
  scale?: number;
}

/**
 * The print options a sheet's Excel page setup asks for, over the ones the
 * person last used: its paper, orientation, and scale to fit or percentage.
 */
export function sheetPrintOptions(
  setup: SheetPageSetup | undefined,
  base: PrintOptions,
): PrintOptions {
  const out: PrintOptions = { ...base };
  if (!setup) return out;
  if (setup.orientation) out.orientation = setup.orientation;
  if (setup.paper) out.paper = setup.paper;
  if (setup.fit) {
    out.fitWidth = setup.fit.width >= 1;
    out.fitHeight = setup.fit.height >= 1;
    delete out.scale;
  } else if (setup.scale) {
    out.fitWidth = false;
    out.fitHeight = false;
    out.scale = setup.scale;
  }
  return out;
}

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  area: "sheet",
  paper: "a4",
  orientation: "portrait",
  fitWidth: true,
  gridlines: false,
  headings: false,
};

/** Paper in cm, portrait; margins are 1.5 cm all round. */
const PAPER = {
  a4: { width: 21, height: 29.7 },
  letter: { width: 21.59, height: 27.94 },
};
const MARGIN_CM = 1.5;
const PX_PER_CM = 96 / 2.54;

const CM_PER_INCH = 2.54;

/** The page margins in cm: the sheet's own from Excel, else Cells' 1.5 cm. */
function marginsCm(setup?: SheetPageSetup) {
  const m = setup?.margins;
  return m
    ? {
        top: m.top * CM_PER_INCH,
        right: m.right * CM_PER_INCH,
        bottom: m.bottom * CM_PER_INCH,
        left: m.left * CM_PER_INCH,
      }
    : { top: MARGIN_CM, right: MARGIN_CM, bottom: MARGIN_CM, left: MARGIN_CM };
}

/** Width the table can take on the page, in CSS pixels. */
export function printableWidth(
  options: PrintOptions,
  setup?: SheetPageSetup,
): number {
  const paper = PAPER[options.paper];
  const width =
    options.orientation === "landscape" ? paper.height : paper.width;
  const m = marginsCm(setup);
  return (width - m.left - m.right) * PX_PER_CM;
}

/** Height the table can take on the page, in CSS pixels. */
function printableHeight(options: PrintOptions, setup?: SheetPageSetup) {
  const paper = PAPER[options.paper];
  const height =
    options.orientation === "landscape" ? paper.width : paper.height;
  const m = marginsCm(setup);
  return (height - m.top - m.bottom) * PX_PER_CM;
}

/**
 * The cells to print: the sheet's print area from Excel, else everything
 * with content or a look on the active sheet (A1 to the last such row and
 * column), or the selection.
 */
export function printRange(area: PrintArea): CellRange | null {
  if (area === "selection") {
    const r = normalizeRange(selection.getEffectiveRange());
    return {
      start: { row: r.minRow, col: r.minCol },
      end: { row: r.maxRow, col: r.maxCol },
    };
  }
  // The sheet's print area from Excel prints instead of the whole sheet
  const printArea = store.getActiveSheet().pageSetup?.printArea;
  if (printArea) return printArea;
  let maxRow = -1;
  let maxCol = -1;
  store.getAllCells().forEach((cell, key) => {
    if (!shows(cell)) return;
    const { row, col } = parseCellKey(key);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
  });
  for (const m of store.getMerges()) {
    if (maxRow < 0) break;
    const r = normalizeRange(m);
    if (r.minRow <= maxRow && r.minCol <= maxCol) {
      maxRow = Math.max(maxRow, r.maxRow);
      maxCol = Math.max(maxCol, r.maxCol);
    }
  }
  if (maxRow < 0) return null;
  return { start: { row: 0, col: 0 }, end: { row: maxRow, col: maxCol } };
}

/** A cell that prints: a value, a fill or a border. */
function shows(cell: Cell): boolean {
  const f = cell.format;
  return (
    (cell.value !== null && cell.value !== "") ||
    !!cell.formula ||
    !!f?.backgroundColor ||
    !!(f?.borderTop || f?.borderBottom || f?.borderLeft || f?.borderRight)
  );
}

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Only plain CSS colours and font names go into the page. */
const safeCss = (value: string) => value.replace(/[;{}<>"\\]/g, "");

function cellStyle(
  format: CellFormat | undefined,
  error: boolean,
  value: string | number | null | undefined,
): string {
  const f = format ?? {};
  const css: string[] = [];
  if (f.bold) css.push("font-weight:bold");
  if (f.italic) css.push("font-style:italic");
  if (f.underline || f.link) css.push("text-decoration:underline");
  const color = error ? "#d93025" : f.textColor || (f.link ? LINK_COLOR : "");
  if (color) css.push(`color:${safeCss(color)}`);
  if (f.backgroundColor) css.push(`background:${safeCss(f.backgroundColor)}`);
  const align = cellAlign(f, value, error);
  if (align !== "left") css.push(`text-align:${align}`);
  if (f.verticalAlign) css.push(`vertical-align:${f.verticalAlign}`);
  if (f.fontSize && f.fontSize !== DEFAULT_FONT_SIZE)
    css.push(`font-size:${f.fontSize}px`);
  if (f.fontFamily) css.push(`font-family:${safeCss(f.fontFamily)}`);
  if (f.wrap) css.push("white-space:pre-wrap;overflow-wrap:anywhere");
  for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
    const line = borderLine(f, side);
    if (line)
      css.push(
        `border-${side.toLowerCase()}:${borderCss(line.style)} ${safeCss(line.color)}`,
      );
  }
  return css.join(";");
}

/**
 * The print-ready HTML document for the active sheet, or null when there
 * is nothing to print.
 */
/**
 * How wide a left-aligned text cell's text may run, in pixels (padding
 * taken off), over the blank cells to its right within the printed
 * columns; 0 when it can't run on (numbers, wrapped text, merged cells, a
 * filled cell next to it, or nothing blank there).
 */
function runOnWidth(
  r: number,
  c: number,
  cols: number[],
  value: string | number | null | undefined,
  error: boolean,
  format: CellFormat | undefined,
  merged: boolean,
): number {
  if (typeof value !== "string" || !value || error || merged) return 0;
  if (format?.wrap || cellAlign(format, value) !== "left") return 0;
  let width = store.getColumnWidth(c);
  let ran = false;
  for (let i = cols.indexOf(c) + 1; i < cols.length; i++) {
    const next = cols[i]!;
    const cell = store.getCell(r, next);
    if (!isBlankCell(cell) || store.getMergeAt(r, next)) break;
    if (cell?.format?.backgroundColor) break;
    width += store.getColumnWidth(next);
    ran = true;
  }
  return ran ? width - 8 : 0;
}

/**
 * The header and footer in the page margins: the Excel file's own, or the
 * sheet's name at the top and the page number at the bottom.
 */
function marginBoxes(name: string, setup: SheetPageSetup | undefined): string {
  const style = "font: 9pt Arial, sans-serif; color: #5f6368;";
  if (!setup?.header && !setup?.footer) {
    return [
      `    @top-left { content: "${safeCss(name).replace(/'/g, "")}"; ${style} }`,
      `    @bottom-right { content: "Page " counter(page) " of " counter(pages); ${style} }`,
    ].join("\n");
  }
  const names = { sheet: name, file: name };
  const boxes: string[] = [];
  for (const [band, parts] of [
    ["top", setup.header],
    ["bottom", setup.footer],
  ] as const) {
    for (const side of ["left", "center", "right"] as const) {
      const text = parts?.[side];
      if (!text) continue;
      boxes.push(
        `    @${band}-${side} { content: ${headerFooterCss(text, names).replace(/[<>{}]/g, "")}; ${style} text-align: ${side}; white-space: pre; }`,
      );
    }
  }
  return boxes.join("\n");
}

export function buildPrintHtml(options: PrintOptions): string | null {
  const range = printRange(options.area);
  if (!range) return null;
  const sheet = store.getActiveSheet();
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const rows: number[] = [];
  for (let r = minRow; r <= maxRow; r++)
    if (!store.isRowHidden(r)) rows.push(r);
  const cols: number[] = [];
  for (let c = minCol; c <= maxCol; c++)
    if (!store.isColHidden(c)) cols.push(c);
  if (!rows.length || !cols.length) return null;

  const conditional = activeSheetFormatter();
  // Merged cells: the top-left one spans the visible rows and columns
  const covered = new Set<string>();
  const spans = new Map<string, { rows: number; cols: number }>();
  for (const m of store.getMerges()) {
    const r = normalizeRange(m);
    const mr = rows.filter((x) => x >= r.minRow && x <= r.maxRow);
    const mc = cols.filter((x) => x >= r.minCol && x <= r.maxCol);
    if (!mr.length || !mc.length) continue;
    spans.set(`${mr[0]},${mc[0]}`, { rows: mr.length, cols: mc.length });
    for (const row of mr)
      for (const col of mc)
        if (row !== mr[0] || col !== mc[0]) covered.add(`${row},${col}`);
  }

  const widths = cols.map((c) => store.getColumnWidth(c));
  const headingWidth = options.headings ? 40 : 0;
  const tableWidth = widths.reduce((a, b) => a + b, 0) + headingWidth;
  const setup = sheet.pageSetup;
  const tableHeight = rows.reduce((h, r) => h + store.getRowHeight(r), 0);
  const scale = options.fitWidth
    ? Math.min(
        1,
        printableWidth(options, setup) / tableWidth,
        options.fitHeight
          ? printableHeight(options, setup) / tableHeight
          : Infinity,
      )
    : (options.scale ?? 100) / 100;

  const row = (r: number) => {
    const cells: string[] = [];
    if (options.headings) cells.push(`<th class="rh">${r + 1}</th>`);
    for (const c of cols) {
      const key = `${r},${c}`;
      if (covered.has(key)) continue;
      const cell = store.getCell(r, c);
      const style = conditional?.(r, c);
      const format = style ? { ...cell?.format, ...style } : cell?.format;
      const value = cellSortValue(r, c);
      const error = formulaEngine.isErrorValue(value);
      const filled = cell ? cellDisplayText(r, c, { fill: true }) : "";
      const fillParts = splitFill(filled);
      const text = withoutFill(filled);
      const span = spans.get(key);
      const attrs = [
        span && span.rows > 1 ? ` rowspan="${span.rows}"` : "",
        span && span.cols > 1 ? ` colspan="${span.cols}"` : "",
      ].join("");
      let css = cellStyle(format, error, value);
      let content = escapeHtml(text);
      // An accounting format: "$" at the cell's left, the amount at its right
      if (fillParts)
        content = `<div class="fill"><span>${escapeHtml(fillParts.before)}</span><span>${escapeHtml(fillParts.after)}</span></div>`;
      // Text runs on over the empty cells to its right, as on screen (a
      // company name in A1), stopping at the next cell with a value
      const room = runOnWidth(r, c, cols, value, error, format, !!span);
      if (room) {
        css = `${css ? css + ";" : ""}overflow:visible`;
        content = `<div style="width:${room}px;overflow:hidden">${content}</div>`;
      }
      cells.push(
        `<td${attrs}${css ? ` style="${escapeHtml(css)}"` : ""}>${content}</td>`,
      );
    }
    const height = store.getRowHeight(r);
    return `<tr style="height:${height}px">${cells.join("")}</tr>`;
  };

  // Excel's rows to repeat at top, else frozen rows inside the printed
  // range, repeat on every page
  const titles = setup?.titleRows;
  const frozen = store.getFrozen().rows;
  const isHead = (r: number) =>
    titles ? r >= titles.start && r <= titles.end : r < frozen;
  const headRows = rows.filter(isHead);
  // Rows above Excel's title rows print once, before them (a sheet's title)
  const leadRows = titles ? rows.filter((r) => r < titles.start) : [];
  const bodyRows = rows.filter((r) => !isHead(r) && !leadRows.includes(r));
  const letters = options.headings
    ? `<tr class="ch"><th></th>${cols.map((c) => `<th>${colToLetter(c)}</th>`).join("")}</tr>`
    : "";

  const paper = PAPER[options.paper];
  const [pw, ph] =
    options.orientation === "landscape"
      ? [paper.height, paper.width]
      : [paper.width, paper.height];
  const grid = options.gridlines ? "#d0d0d0" : "transparent";
  const colgroup = `<colgroup>${options.headings ? `<col style="width:${headingWidth}px">` : ""}${widths.map((w) => `<col style="width:${w}px">`).join("")}</colgroup>`;
  const m = marginsCm(setup);
  const pageMargins = [m.top, m.right, m.bottom, m.left]
    .map((v) => `${Number(v.toFixed(3))}cm`)
    .join(" ");
  const title = escapeHtml(sheet.name);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${title}</title>
<style>
  @page {
    size: ${pw}cm ${ph}cm;
    margin: ${pageMargins};
${marginBoxes(sheet.name, sheet.pageSetup)}
  }
  html, body { margin: 0; background: #fff; }
  table {
    border-collapse: collapse;
    table-layout: fixed;
    width: ${tableWidth}px;
    zoom: ${Number(scale.toFixed(4))};
    font-family: ${DEFAULT_FONT_FAMILY};
    font-size: ${DEFAULT_FONT_SIZE}px;
    color: #202124;
  }
  td, th {
    border: 1px solid ${grid};
    padding: 2px 4px;
    overflow: hidden;
    white-space: nowrap;
    vertical-align: middle;
  }
  tr { break-inside: avoid; }
  th { background: #f1f3f4; color: #5f6368; font-weight: normal; border: 1px solid #c4c7c5; text-align: center; }
  thead { display: table-header-group; }
  .fill { display: flex; justify-content: space-between; white-space: pre; }
</style>
</head>
<body>
${leadRows.length ? `<table class="lead">\n${colgroup}\n<tbody>${leadRows.map(row).join("")}</tbody>\n</table>\n` : ""}<table>
${colgroup}
${letters || headRows.length ? `<thead>${letters}${headRows.map(row).join("")}</thead>` : ""}
<tbody>${bodyRows.map(row).join("")}</tbody>
</table>
</body>
</html>`;
}
