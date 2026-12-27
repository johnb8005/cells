import { saveBlob } from "@desk/platform/saveFile";
import ExcelJS from "exceljs";
import { store } from "./store";
import { applyCellData } from "./cellOps";
import { formulaEngine } from "./formulas";
import { addSheet, renameSheet } from "./sheetOps";
import {
  cellAddressToString,
  colToLetter,
  DEFAULT_COLUMN_WIDTH,
  DEFAULT_ROW_HEIGHT,
  generateUUID,
  MAX_COLS,
  MAX_ROWS,
  parseCellAddress,
  parseCellKey,
  type CellFormat,
  type CellRange,
  type Sheet,
  type SheetPageSetup,
} from "./types";
import { borderStyleFromExcel } from "./borders";
import {
  parseHeaderFooter,
  printSetupFromExcel,
  printSetupToExcel,
  writeHeaderFooter,
  type ExcelPageSetup,
} from "./pageSetup";
import { fitRowsToWrappedText } from "./wrapText";
import {
  dateKindFromExcelFormat,
  excelFormatFor,
  isDateFormat,
  isLocaleDateCode,
  serialFromExcelDate,
} from "./dates";
import { chartStore, type StoredChart } from "../charts/chartStore";
import { parseConditionNumber } from "./dataOps";
import {
  fromExcelConditionalFormats,
  toExcelConditionalFormats,
} from "./xlsxConditional";
import {
  type ExcelValidation,
  fromExcelValidations,
  toExcelValidation,
  parseSource,
} from "./validation";
import { nameError, nameFormula } from "./names";
import { normalizeLink } from "./links";
import {
  normalizeXlsx,
  readPackageInfo,
  type DefaultFont,
  type RawDefinedName,
  writeIterativeCalc,
} from "./xlsxPackage";
import {
  OFFICE_THEME,
  tableCellFormats,
  type ThemeColors,
} from "./xlsxTableStyle";
import {
  importFormula,
  sortDefinedNames,
  tableBox,
  type NameContext,
  type TableBox,
} from "./xlsxFormulas";
import {
  excelCode,
  isExcelFormat,
  numberFormatFromExcel,
} from "./excelNumberFormat";

/** Named ranges as the workbook's defined names (Formulas > Name Manager). */
export function writeDefinedNames(
  workbook: ExcelJS.Workbook,
  sheets: Sheet[],
): void {
  for (const sheet of sheets) {
    for (const { name, range } of sheet.names ?? []) {
      workbook.definedNames.add(nameFormula(sheet.name, range), name);
    }
  }
}

/**
 * A file's defined names back into named ranges, on the tab each one
 * points at (`tabs` maps the file's sheet names to tab ids). Names Cells
 * can't use (print areas, formulas, several ranges) are skipped.
 */
export function importDefinedNames(
  workbook: ExcelJS.Workbook,
  tabs: Map<string, string>,
  raw?: RawDefinedName[],
): void {
  // The names as the file wrote them, when read (ExcelJS garbles names
  // that are formulas); formulas get written out where they're used
  const model = (
    raw
      ? raw.map(({ name, formula }) => ({ name, ranges: [formula] }))
      : (workbook.definedNames.model ?? [])
  ) as {
    name: string;
    ranges: string[];
  }[];
  const taken: string[] = [];
  for (const { name, ranges } of model) {
    if (ranges?.length !== 1 || nameError(name, taken)) continue;
    const source = parseSource(ranges[0]);
    if (!source?.sheet) continue;
    const id = [...tabs].find(
      ([sheetName]) => sheetName.toLowerCase() === source.sheet!.toLowerCase(),
    )?.[1];
    const sheet = store.getWorkbook().sheets.find((s) => s.id === id);
    if (!sheet) continue;
    sheet.names = [...(sheet.names ?? []), { name, range: source.range }];
    taken.push(name);
  }
}

// Write one tab into an ExcelJS worksheet. Returns the last used row.
export function writeWorksheet(
  worksheet: ExcelJS.Worksheet,
  sheet: Sheet,
): number {
  // Find data extent
  let maxRow = 0;
  let maxCol = 0;
  sheet.cells.forEach((_, key) => {
    const { row, col } = parseCellKey(key);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
  });

  // Add cell data
  sheet.cells.forEach((cell, key) => {
    const { row, col } = parseCellKey(key);
    const excelRow = row + 1; // ExcelJS is 1-indexed
    const excelCol = col + 1;

    const wsCell = worksheet.getCell(excelRow, excelCol);

    const link = cell.format?.link;
    if (cell.formula) {
      // With its last result, as Excel saves it: other apps show it before
      // they recalculate, and a workbook with circular formulas starts
      // iterating from it when it opens again
      const result = cell.computedValue;
      wsCell.value =
        typeof result === "number" ||
        (typeof result === "string" && !result.startsWith("#"))
          ? { formula: cell.formula.substring(1), result }
          : { formula: cell.formula.substring(1) };
    } else if (link && cell.value !== null && cell.value !== "") {
      // Insert > Link: Excel's hyperlink cells are text with an address
      wsCell.value = { text: String(cell.value ?? ""), hyperlink: link };
    } else if (cell.value !== null && cell.value !== undefined) {
      wsCell.value = cell.value;
    }
    const numberFormat = cell.format?.numberFormat;
    if (isDateFormat(numberFormat)) {
      wsCell.numFmt = excelFormatFor(numberFormat);
    } else if (isExcelFormat(numberFormat)) {
      wsCell.numFmt = excelCode(numberFormat!);
    }

    // Apply formatting
    if (cell.format) {
      // Font styling
      const fontProps: any = {};
      if (cell.format.bold) fontProps.bold = true;
      if (cell.format.italic) fontProps.italic = true;
      if (cell.format.underline) fontProps.underline = true;
      if (cell.format.textColor)
        fontProps.color = { argb: cell.format.textColor.replace("#", "FF") };
      if (cell.format.fontSize) fontProps.size = cell.format.fontSize;
      if (cell.format.fontFamily)
        fontProps.name = cell.format.fontFamily
          .split(",")[0]
          .replace(/['"]/g, "")
          .trim();
      if (Object.keys(fontProps).length > 0) {
        wsCell.font = fontProps;
      }

      // Background color
      if (cell.format.backgroundColor) {
        wsCell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: cell.format.backgroundColor.replace("#", "FF") },
        };
      }

      // Borders
      const border: Partial<ExcelJS.Borders> = {};
      for (const [side, key] of BORDER_SIDES) {
        const color = cell.format[key];
        if (color)
          border[side] = {
            style: cell.format[`${key}Style`] ?? "thin",
            color: { argb: "FF" + color.replace("#", "").toUpperCase() },
          };
      }
      if (Object.keys(border).length) wsCell.border = border;

      // Alignment
      const alignProps: any = {};
      if (cell.format.horizontalAlign)
        alignProps.horizontal = cell.format.horizontalAlign;
      if (cell.format.verticalAlign)
        alignProps.vertical = cell.format.verticalAlign;
      if (cell.format.wrap) alignProps.wrapText = true;
      if (Object.keys(alignProps).length > 0) {
        wsCell.alignment = alignProps;
      }
    }
  });

  // Set column widths
  for (let c = 0; c <= maxCol; c++) {
    const width = sheet.columnWidths.get(c) ?? DEFAULT_COLUMN_WIDTH;
    worksheet.getColumn(c + 1).width = Math.round(width / 7);
  }

  // Set row heights
  for (let r = 0; r <= maxRow; r++) {
    const height = sheet.rowHeights.get(r) ?? DEFAULT_ROW_HEIGHT;
    // Only set if non-default (default is ~21)
    if (height !== 21) {
      worksheet.getRow(r + 1).height = height * 0.75; // Excel uses points
    }
  }

  // Page layout: orientation, and the printed header and footer
  const setup = sheet.pageSetup;
  if (setup?.orientation) worksheet.pageSetup.orientation = setup.orientation;
  // Print area, rows to repeat, scale to fit, paper and margins
  Object.assign(worksheet.pageSetup, printSetupToExcel(setup));
  const header = writeHeaderFooter(setup?.header);
  const footer = writeHeaderFooter(setup?.footer);
  if (header) worksheet.headerFooter.oddHeader = header;
  if (footer) worksheet.headerFooter.oddFooter = footer;

  // Hidden rows and columns
  for (const c of sheet.hiddenCols ?? [])
    worksheet.getColumn(c + 1).hidden = true;
  for (const r of sheet.hiddenRows ?? []) worksheet.getRow(r + 1).hidden = true;

  // Merged cells
  for (const m of sheet.merges ?? []) {
    worksheet.mergeCells(
      m.start.row + 1,
      m.start.col + 1,
      m.end.row + 1,
      m.end.col + 1,
    );
  }

  // Conditional formatting
  for (const cf of toExcelConditionalFormats(
    sheet.conditionalFormats ?? [],
    parseConditionNumber,
  )) {
    worksheet.addConditionalFormatting(cf);
  }

  // Notes. A note on an empty cell needs the cell written too, or ExcelJS
  // can't read it back
  for (const [key, text] of Object.entries(sheet.notes ?? {})) {
    const [r, c] = key.split(",").map(Number);
    const wsCell = worksheet.getCell(r + 1, c + 1);
    if (wsCell.value === null || wsCell.value === undefined) wsCell.value = "";
    wsCell.note = text;
  }

  // Data validation (ExcelJS has it, its types don't)
  const dataValidations = (
    worksheet as unknown as {
      dataValidations: {
        add: (address: string, validation: ExcelValidation) => void;
      };
    }
  ).dataValidations;
  for (const rule of sheet.validations ?? []) {
    const dv = toExcelValidation(rule);
    if (dv) dataValidations.add(dv.address, dv.validation);
  }

  // Frozen panes and the filter (its range and the rows it hides)
  if (sheet.frozenRows || sheet.frozenCols) {
    worksheet.views = [
      {
        state: "frozen",
        xSplit: sheet.frozenCols ?? 0,
        ySplit: sheet.frozenRows ?? 0,
      },
    ];
  }
  if (sheet.filter) {
    const { start, end } = sheet.filter.range;
    worksheet.autoFilter = `${cellAddressToString(start.row, start.col)}:${cellAddressToString(end.row, end.col)}`;
    for (const r of sheet.filter.hiddenRows) {
      worksheet.getRow(r + 1).hidden = true;
    }
  }

  return maxRow;
}

export const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function exportToXlsx(
  filename: string = "spreadsheet.xlsx",
): Promise<void> {
  await saveBlob(await workbookToXlsx(), filename);
}

/** The whole workbook as an .xlsx file (every tab, plus chart configs). */
export async function workbookToXlsx(): Promise<Blob> {
  const sheet = store.getActiveSheet();
  if (!sheet) throw new Error("No active sheet");

  // Every tab becomes a worksheet, so cross-sheet formulas keep working
  const workbook = new ExcelJS.Workbook();
  let worksheet!: ExcelJS.Worksheet;
  let maxRow = 0;
  for (const tab of store.getWorkbook().sheets) {
    const ws = workbook.addWorksheet(tab.name);
    const lastRow = writeWorksheet(ws, tab);
    if (tab.id === sheet.id) {
      worksheet = ws;
      maxRow = lastRow;
    }
  }
  writeDefinedNames(workbook, store.getWorkbook().sheets);

  // Get charts and store config for re-import
  const charts = chartStore.getChartsForSheet(sheet.id);

  // Store chart configs in a hidden metadata sheet for re-import
  if (charts.length > 0) {
    const metaSheet = workbook.addWorksheet("_ChartConfig", {
      state: "hidden",
    } as any);
    metaSheet.getCell("A1").value = JSON.stringify(charts);

    // Add a note about charts in the main sheet
    const noteRow = maxRow + 3;
    worksheet.getCell(noteRow, 1).value =
      `This workbook contains ${charts.length} chart(s). Re-import into EuroSheets to view them.`;
    worksheet.getCell(noteRow, 1).font = {
      italic: true,
      color: { argb: "FF666666" },
    };
  }

  let buffer: ArrayBuffer | Uint8Array = await workbook.xlsx.writeBuffer();
  const calc = store.getWorkbook().iterativeCalc;
  if (calc) buffer = await writeIterativeCalc(buffer, calc);
  return new Blob([buffer], { type: XLSX_MIME });
}

// Alias for backwards compatibility
export const exportToXlsxWithCharts = exportToXlsx;

// Import one worksheet into the active tab
/** A note's text: plain, or rich text runs. */
function noteText(note: string | ExcelJS.Comment | undefined): string {
  if (!note) return "";
  if (typeof note === "string") return note.trim();
  return (note.texts ?? [])
    .map((t) => (typeof t === "string" ? t : t.text))
    .join("")
    .trim();
}

/** What formulas from a file need to be read: its names and tables. */
export interface ImportContext {
  names: NameContext;
  tables: TableBox[];
  /** The theme's colours, for the tables' styles. */
  theme?: ThemeColors;
  /** The workbook's own default font: cells in it show in Cells' default. */
  defaultFont?: DefaultFont;
}

const BORDER_SIDES = [
  ["top", "borderTop"],
  ["right", "borderRight"],
  ["bottom", "borderBottom"],
  ["left", "borderLeft"],
] as const;

/**
 * The colour of one side of an Excel border, or undefined when that side
 * has none. Theme colours come from the file's theme; automatic is black.
 */
export function borderColorFromExcel(
  border: Partial<ExcelJS.Border> | undefined,
  theme: ThemeColors,
): string | undefined {
  if (!border?.style) return undefined;
  const color = border.color as
    { argb?: string; theme?: number; indexed?: number } | undefined;
  if (color?.argb && /^[0-9A-Fa-f]{8}$/.test(color.argb))
    return "#" + color.argb.slice(2).toUpperCase();
  if (color?.theme !== undefined) {
    // Theme order: lt1, dk1, lt2, dk2, accent1…6
    const t = color.theme;
    if (t === 0 || t === 2) return theme.lt1;
    if (t === 1 || t === 3) return theme.dk1;
    return theme.accents[t - 4] ?? "#000000";
  }
  return "#000000";
}

/** Excel's horizontal alignments, as the three Cells has (general: none). */
export function alignmentFromExcel(
  horizontal: string | undefined,
): CellFormat["horizontalAlign"] | undefined {
  switch (horizontal) {
    case "left":
    case "right":
    case "center":
      return horizontal;
    case "centerContinuous":
      return "center";
    case "justify":
    case "distributed":
    case "fill":
      return "left";
    default:
      return undefined;
  }
}

/**
 * A cell's number format code as ExcelJS reads it, fixed where ExcelJS's
 * own table of Excel's built-in formats is wrong: format 22, Excel's
 * "date and time", comes out as m/d/yy "h":mm (a literal h).
 */
export function excelJsNumFmt(code: string | undefined): string | undefined {
  return code === 'm/d/yy "h":mm' ? "m/d/yy h:mm" : code;
}

export function importWorksheet(
  worksheet: ExcelJS.Worksheet,
  context?: ImportContext,
): void {
  // Frozen panes
  const view = worksheet.views?.find((v) => v.state === "frozen") as
    ExcelJS.WorksheetViewFrozen | undefined;
  if (view && (view.xSplit || view.ySplit)) {
    store.setFrozen(view.ySplit ?? 0, view.xSplit ?? 0);
  }

  // Page layout: landscape, and the header and footer Excel prints
  const pageSetup: SheetPageSetup = {};
  if (worksheet.pageSetup?.orientation === "landscape") {
    pageSetup.orientation = "landscape";
  }
  const header = parseHeaderFooter(worksheet.headerFooter?.oddHeader);
  const footer = parseHeaderFooter(worksheet.headerFooter?.oddFooter);
  if (Object.keys(header).length) pageSetup.header = header;
  if (Object.keys(footer).length) pageSetup.footer = footer;
  Object.assign(
    pageSetup,
    printSetupFromExcel(worksheet.pageSetup as ExcelPageSetup),
  );
  store.getActiveSheet().pageSetup = Object.keys(pageSetup).length
    ? pageSetup
    : undefined;

  // The filter range (Excel's criteria aren't read, so every row shows)
  const autoFilter = worksheet.autoFilter;
  const filterRef =
    typeof autoFilter === "string"
      ? autoFilter
      : autoFilter &&
          typeof autoFilter.from === "string" &&
          typeof autoFilter.to === "string"
        ? `${autoFilter.from}:${autoFilter.to}`
        : null;
  const [from, to] = (filterRef ?? "").split(":").map(parseCellAddress);
  if (from && to) {
    store.setFilter({
      range: { start: from, end: to },
      columns: {},
      hiddenRows: [],
    });
  }

  // Merged cells ("A1:B2" ranges)
  const merges: CellRange[] = [];
  for (const ref of (worksheet.model as { merges?: string[] }).merges ?? []) {
    const [a, b] = ref.split(":").map(parseCellAddress);
    if (a && b) merges.push({ start: a, end: b });
  }
  if (merges.length) store.setMerges(merges);

  // Conditional formatting (the kinds Cells has)
  const formattings = (
    worksheet as unknown as {
      conditionalFormattings?: ExcelJS.ConditionalFormattingOptions[];
    }
  ).conditionalFormattings;
  const rules = fromExcelConditionalFormats(formattings ?? [], generateUUID);
  if (rules.length) store.getActiveSheet().conditionalFormats = rules;

  // Data validation (lists and number rules)
  const validations = fromExcelValidations(
    (
      worksheet as unknown as {
        dataValidations?: { model?: Record<string, ExcelValidation> };
      }
    ).dataValidations?.model ?? {},
    generateUUID,
  );
  if (validations.length) store.getActiveSheet().validations = validations;

  // Notes (Excel's notes, once called comments)
  const notes: Record<string, string> = {};
  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const text = noteText(cell.note);
      if (text) notes[`${rowNumber - 1},${colNumber - 1}`] = text;
    });
  });
  if (Object.keys(notes).length) store.getActiveSheet().notes = notes;

  // Import column widths, and hidden columns
  const hiddenCols: number[] = [];
  // Templates often style every column out to XFD (16384); the grid stops
  // at MAX_COLS, so the rest would only fill memory and the saved copy
  worksheet.columns?.forEach((col, index) => {
    if (index >= MAX_COLS) return;
    if (col.width && col.width > 0) {
      store.setColumnWidth(index, Math.round(col.width * 7));
    }
    if (col.hidden) hiddenCols.push(index);
  });
  if (hiddenCols.length) store.setHidden("col", hiddenCols);

  // Hidden rows (outside the filter, whose criteria aren't read)
  const hiddenRows: number[] = [];
  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const r = rowNumber - 1;
    const inFilter = from && to && r > from.row && r <= to.row;
    if (row.hidden && !inFilter) hiddenRows.push(r);
  });
  if (hiddenRows.length) store.setHidden("row", hiddenRows);

  // Import cells with formatting
  const sizedRows = new Set<number>();
  // Rows with no values too: a box's empty top row still has its border
  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const r = rowNumber - 1; // Convert to 0-indexed

    // Import row height
    if (row.height && row.height > 0) {
      store.setRowHeight(r, Math.round(row.height / 0.75));
      sizedRows.add(r);
    }

    // Empty cells too: an invoice's empty lines still have their borders
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const c = colNumber - 1;
      // Past the grid's last column (templates style rows out to XFD)
      if (c >= MAX_COLS) return;
      // The other cells of a merge repeat its top-left value: skip them
      if (cell.isMerged && cell.master.address !== cell.address) return;

      // Handle value - check formula first
      let value: any;

      // ExcelJS stores formula in cell.formula property
      if (cell.formula) {
        value = "=" + cell.formula;
        // What Excel last worked out: where iterative calculation starts
        const cached = (cell.value as any)?.result;
        const seed =
          cached instanceof Date ? serialFromExcelDate(cached) : cached;
        if (typeof seed === "number")
          formulaEngine.seedValue(store.getActiveSheet().id, r, c, seed);
      } else if (cell.value !== null && cell.value !== undefined) {
        // Handle different cell value types
        const cellValue = cell.value as any;

        if (typeof cellValue === "object") {
          // Formula object with result
          if ("formula" in cellValue) {
            value = "=" + cellValue.formula;
          } else if ("result" in cellValue) {
            value = cellValue.result;
          } else if ("richText" in cellValue) {
            value = cellValue.richText.map((rt: any) => rt.text).join("");
          } else if ("text" in cellValue) {
            // A hyperlink cell: its text (plain or rich)
            value =
              typeof cellValue.text === "object" && cellValue.text?.richText
                ? cellValue.text.richText.map((rt: any) => rt.text).join("")
                : cellValue.text;
            // Numbers shown as links stay numbers
            if (typeof value === "string" && value.trim() !== "") {
              const n = Number(value);
              if (!isNaN(n)) value = n;
            }
          } else if (cellValue instanceof Date) {
            value = serialFromExcelDate(cellValue);
          } else {
            value = String(cellValue);
          }
        } else {
          value = cellValue;
        }
      }

      // Table references and names that are formulas, written out
      if (context && typeof value === "string" && value.startsWith("=")) {
        value =
          "=" +
          importFormula(value.slice(1), context.names, context.tables, {
            sheet: worksheet.name,
            row: r,
            col: c,
          });
      }

      if (value !== undefined && value !== null && value !== "") {
        // Go through applyCellData so the formula engine computes
        // formulas instead of showing "=A1+B1" as text
        if (typeof value === "string" && value.startsWith("=")) {
          applyCellData(r, c, { formula: value });
        } else {
          applyCellData(r, c, { value });
        }
      }

      // Import formatting
      const format: Record<string, any> = {};

      // Dates and times (stored as serial numbers with a date format)
      const numFmt = excelJsNumFmt(cell.numFmt);
      const dateKind = dateKindFromExcelFormat(numFmt);
      if (dateKind && (typeof value === "number" || cell.formula)) {
        // "dddd d mmmm yyyy", "dd/mm/yyyy", "hh:mm": keep the file's code
        format.numberFormat = isLocaleDateCode(numFmt!)
          ? dateKind
          : numberFormatFromExcel(numFmt)!;
      } else if (cell.value instanceof Date) {
        format.numberFormat = "date";
      } else if (!dateKind) {
        // Currency, percentages, thousands… as the file shows them
        const code = numberFormatFromExcel(numFmt);
        if (code) format.numberFormat = code;
      }

      // Font properties
      if (cell.font) {
        if (cell.font.bold) format.bold = true;
        if (cell.font.italic) format.italic = true;
        if (cell.font.underline) format.underline = true;
        // Cells in the workbook's own default font show in Cells' default
        const normal = context?.defaultFont;
        if (cell.font.size && cell.font.size !== normal?.size)
          format.fontSize = cell.font.size;
        if (cell.font.name && cell.font.name !== normal?.name)
          format.fontFamily = cell.font.name + ", sans-serif";
        if (cell.font.color?.argb) {
          format.textColor = "#" + cell.font.color.argb.substring(2);
        }
      }

      // Background color
      if (cell.fill && (cell.fill as any).type === "pattern") {
        const fill = cell.fill as any;
        if (fill.fgColor?.argb) {
          format.backgroundColor = "#" + fill.fgColor.argb.substring(2);
        }
      }

      // Borders: each side's colour, and its line style unless thin
      const theme = context?.theme ?? OFFICE_THEME;
      for (const [side, key] of BORDER_SIDES) {
        const color = borderColorFromExcel(cell.border?.[side], theme);
        if (!color) continue;
        format[key] = color;
        const style = borderStyleFromExcel(cell.border?.[side]?.style);
        if (style) format[`${key}Style`] = style;
      }

      // Alignment
      if (cell.alignment) {
        const horizontal = alignmentFromExcel(cell.alignment.horizontal);
        if (horizontal) format.horizontalAlign = horizontal;
        if (cell.alignment.vertical)
          format.verticalAlign = cell.alignment.vertical;
        if (cell.alignment.wrapText) format.wrap = true;
      }

      // Hyperlinks (Insert > Link)
      const link =
        typeof (cell.value as any)?.hyperlink === "string"
          ? normalizeLink((cell.value as any).hyperlink)
          : null;
      if (link) format.link = link;

      // Apply formatting if any
      if (Object.keys(format).length > 0) {
        store.setCellFormat(r, c, format);
      }
    });
  });

  // Rows the file gives no height grow to fit their wrapped text, as
  // Excel and LibreOffice lay them out when they open the file
  const wrappedRows = new Set<number>();
  store.getActiveSheet().cells.forEach((cell, key) => {
    if (!cell.format?.wrap) return;
    const { row } = parseCellKey(key);
    if (!sizedRows.has(row)) wrappedRows.add(row);
  });
  if (wrappedRows.size) fitRowsToWrappedText(wrappedRows);

  // Excel tables paint their header, bands and totals from a named style;
  // the cells' own formats win, as in Excel
  for (const table of context?.tables ?? []) {
    if (table.sheet !== worksheet.name || !table.style) continue;
    const formats = tableCellFormats(
      table,
      table.headerRow,
      table.totalsRow,
      table.style,
      context?.theme ?? OFFICE_THEME,
    );
    for (const [key, format] of formats) {
      const [r, c] = key.split(",").map(Number) as [number, number];
      if (r >= MAX_ROWS || c >= MAX_COLS) continue;
      const own = store.getCell(r, c)?.format;
      store.setCellFormat(r, c, { ...format, ...own });
    }
  }
}

/**
 * Open an .xlsx file's bytes: every visible worksheet becomes a tab, the
 * first one replacing the current tab. Returns how many sheets were read.
 */
export async function importXlsxData(buffer: ArrayBuffer): Promise<number> {
  const data = await normalizeXlsx(buffer);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  const info = await readPackageInfo(data);
  const context: ImportContext = {
    names: sortDefinedNames(info.definedNames),
    tables: info.tables.map(tableBox).filter((t): t is TableBox => !!t),
    theme: info.theme,
    defaultFont: info.defaultFont,
  };

  // Every visible worksheet becomes a tab; the first one replaces the
  // current tab's contents
  const worksheets = workbook.worksheets.filter(
    (ws) => ws.state !== "hidden" && ws.name !== "_ChartConfig",
  );
  if (worksheets.length === 0) {
    throw new Error("No worksheet found in file");
  }

  chartStore.clearCharts();
  const firstTabId = store.getActiveSheet().id;
  // The file's sheet names → tabs, for its named ranges
  const tabs = new Map<string, string>();
  worksheets.forEach((worksheet, index) => {
    if (index === 0) {
      store.clearAllCells();
      store.getActiveSheet().names = undefined;
      // Formulas in the file refer to sheets by their names, and
      // saving the file back keeps them
      renameSheet(firstTabId, worksheet.name);
    } else {
      const taken = new Set(
        store.getWorkbook().sheets.map((t) => t.name.toLowerCase()),
      );
      let name = worksheet.name;
      for (let n = 2; taken.has(name.toLowerCase()); n++) {
        name = `${worksheet.name} (${n})`;
      }
      addSheet(name);
    }
    importWorksheet(worksheet, context);
    // Its charts and text boxes, drawn over the cells
    store.getActiveSheet().drawings = info.drawings.get(worksheet.name);
    tabs.set(worksheet.name, store.getActiveSheet().id);
  });
  importDefinedNames(workbook, tabs, info.definedNames);
  // A model that needs its circular formulas iterated, as Excel does
  store.getWorkbook().iterativeCalc = info.iterativeCalc;
  store.setActiveSheet(firstTabId);
  // Rebuild now that every sheet exists, so cross-sheet refs resolve
  formulaEngine.loadWorkbook();

  // Check for chart config in hidden sheet
  const metaSheet = workbook.getWorksheet("_ChartConfig");
  if (metaSheet) {
    const configCell = metaSheet.getCell("A1");
    if (configCell.value) {
      try {
        const charts = JSON.parse(String(configCell.value)) as StoredChart[];
        chartStore.fromJSON(charts);
        console.log(`Imported ${charts.length} chart(s)`);
      } catch (e) {
        console.warn("Failed to parse chart config:", e);
      }
    }
  }

  return worksheets.length;
}

export async function importFromXlsx(file: File): Promise<void> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = async (e) => {
      try {
        const count = await importXlsxData(e.target?.result as ArrayBuffer);
        console.log(`Imported ${count} sheet(s)`);
        resolve();
      } catch (error) {
        console.error("Error importing XLSX:", error);
        reject(error);
      }
    };

    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

// CSV Import/Export functions
export async function importFromCsv(file: File): Promise<void> {
  const rows = parseCSV(await file.text());
  importRows(rows);
  console.log(`Imported CSV with ${rows.length} rows`);
}

/** Replace the current tab's cells with these rows of text. */
export function importRows(rows: string[][]): void {
  store.clearAllCells();
  rows.forEach((row, rowIndex) => {
    row.forEach((value, colIndex) => {
      const trimmed = value.trim();
      if (trimmed === "") return;
      const num = Number(trimmed);
      if (!isNaN(num)) {
        applyCellData(rowIndex, colIndex, { value: num });
      } else if (trimmed.startsWith("=")) {
        applyCellData(rowIndex, colIndex, { formula: trimmed });
      } else {
        applyCellData(rowIndex, colIndex, { value: trimmed });
      }
    });
  });
}

/** The rows of the first table in an HTML page (Excel's "Web page" .xls). */
export function htmlTableRows(html: string): string[][] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) return [];
  return Array.from(table.querySelectorAll("tr")).map((tr) =>
    Array.from(tr.querySelectorAll("td, th")).map((cell) =>
      (cell.textContent ?? "").replace(/\s+/g, " ").trim(),
    ),
  );
}

/** The active tab as CSV text (computed values, like Excel's "Save as CSV"). */
export function sheetToCsv(): string {
  const sheet = store.getActiveSheet();
  if (!sheet) throw new Error("No active sheet");

  // Find data extent
  let maxRow = 0;
  let maxCol = 0;
  sheet.cells.forEach((_, key) => {
    const { row, col } = parseCellKey(key);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
  });

  // Build CSV rows
  const rows: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    const cols: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const cell = store.getCell(r, c);
      const value = cell?.computedValue ?? cell?.value ?? "";
      cols.push(escapeCSV(String(value)));
    }
    rows.push(cols.join(","));
  }
  return rows.join("\n");
}

export function exportToCsv(filename: string = "spreadsheet.csv"): void {
  const blob = new Blob([sheetToCsv()], { type: "text/csv;charset=utf-8;" });
  void saveBlob(blob, filename);

  console.log(`Exported to ${filename}`);
}

// Helper function to parse CSV with proper handling of quoted fields
/** The separator a CSV file uses: comma, semicolon or tab, from its first line. */
export function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  let best = ",";
  let bestCount = 0;
  for (const d of [",", ";", "\t"]) {
    const count = firstLine.split(d).length - 1;
    if (count > bestCount) {
      best = d;
      bestCount = count;
    }
  }
  return best;
}

export function parseCSV(
  text: string,
  delimiter: string = detectDelimiter(text),
): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (inQuotes) {
      if (char === '"' && nextChar === '"') {
        // Escaped quote
        currentField += '"';
        i++;
      } else if (char === '"') {
        // End of quoted field
        inQuotes = false;
      } else {
        currentField += char;
      }
    } else {
      if (char === '"') {
        // Start of quoted field
        inQuotes = true;
      } else if (char === delimiter) {
        // End of field
        currentRow.push(currentField);
        currentField = "";
      } else if (char === "\n" || (char === "\r" && nextChar === "\n")) {
        // End of row
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
        if (char === "\r") i++; // Skip \n in \r\n
      } else if (char !== "\r") {
        currentField += char;
      }
    }
  }

  // Don't forget the last field/row
  if (currentField !== "" || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

// Helper function to escape CSV fields
function escapeCSV(value: string): string {
  if (
    value.includes(",") ||
    value.includes('"') ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return '"' + value.replace(/"/g, '""') + '"';
  }
  return value;
}
