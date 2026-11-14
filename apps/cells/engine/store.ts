import {
  Cell,
  CellAddress,
  CellFormat,
  CellRange,
  Sheet,
  SheetFilter,
  Workbook,
  cellKey,
  DEFAULT_COLUMN_WIDTH,
  DEFAULT_ROW_HEIGHT,
  generateUUID,
} from "./types";
import { Template } from "../templates";
import {
  type Axis,
  shiftFormula,
  shiftFrozen,
  shiftIndex,
  shiftIndexList,
  shiftIndexMap,
  shiftSpan,
} from "./structure";
import { mergeAt, shiftMerges } from "./merges";
import { shiftRules } from "./conditionalFormat";
import { shiftNotes } from "./notes";
import { shiftNames } from "./names";

// Hidden rows of each filter, as a set for quick lookups while drawing
const hiddenRowSets = new WeakMap<SheetFilter, Set<number>>();

function hiddenRowSet(filter: SheetFilter): Set<number> {
  let set = hiddenRowSets.get(filter);
  if (!set) {
    set = new Set(filter.hiddenRows);
    hiddenRowSets.set(filter, set);
  }
  return set;
}

/** A filter after inserting/deleting rows or columns; gone with its header row. */
function shiftFilter(
  filter: SheetFilter,
  axis: Axis,
  at: number,
  count: number,
): SheetFilter | undefined {
  const { start, end } = filter.range;
  if (axis === "row") {
    if (shiftIndex(start.row, at, count) === null) return undefined;
    const rows = shiftSpan(start.row, end.row, at, count);
    if (!rows) return undefined;
    return {
      ...filter,
      range: {
        start: { ...start, row: rows[0] },
        end: { ...end, row: rows[1] },
      },
      hiddenRows: shiftIndexList(filter.hiddenRows, at, count),
    };
  }
  const cols = shiftSpan(start.col, end.col, at, count);
  if (!cols) return undefined;
  const columns: SheetFilter["columns"] = {};
  for (const [key, criteria] of Object.entries(filter.columns)) {
    const col = shiftIndex(Number(key), at, count);
    if (col !== null) columns[col] = criteria;
  }
  return {
    ...filter,
    range: {
      start: { ...start, col: cols[0] },
      end: { ...end, col: cols[1] },
    },
    columns,
  };
}

// Hidden row/column lists as sets, for quick lookups while drawing
const indexSets = new WeakMap<number[], Set<number>>();

function indexSet(list: number[]): Set<number> {
  let set = indexSets.get(list);
  if (!set) {
    set = new Set(list);
    indexSets.set(list, set);
  }
  return set;
}

export type StoreListener = () => void;

class SpreadsheetStore {
  private workbook: Workbook;
  private listeners: Set<StoreListener> = new Set();

  constructor() {
    this.workbook = this.createEmptyWorkbook();
  }

  private createEmptyWorkbook(workbookId?: string): Workbook {
    const sheetId = generateUUID();
    return {
      id: workbookId || generateUUID(),
      sheets: [this.createEmptySheet(sheetId, "Sheet1")],
      activeSheetId: sheetId,
    };
  }

  private createEmptySheet(id: string, name: string): Sheet {
    return {
      id,
      name,
      cells: new Map(),
      columnWidths: new Map(),
      rowHeights: new Map(),
    };
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // Counts changes to what gets saved (not tab switches or recalculation),
  // so the desktop app can tell a workbook has unsaved changes
  private revision = 0;

  /** Goes up with every change to the workbook's contents. */
  getRevision(): number {
    return this.revision;
  }

  private notify(contentChanged = true): void {
    if (contentChanged) this.revision++;
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Tell listeners to re-render after values changed in place. Pass false when
   * only computed values changed (a recalculation is not an edit).
   */
  refresh(contentChanged = true): void {
    this.notify(contentChanged);
  }

  getWorkbook(): Workbook {
    return this.workbook;
  }

  getActiveSheet(): Sheet {
    return this.workbook.sheets.find(
      (s) => s.id === this.workbook.activeSheetId,
    )!;
  }

  setActiveSheet(sheetId: string): void {
    this.workbook.activeSheetId = sheetId;
    this.notify(false);
  }

  addSheet(name?: string): void {
    const newId = generateUUID();
    const sheetIndex = this.workbook.sheets.length + 1;
    const sheetName = name || `Sheet${sheetIndex}`;
    this.workbook.sheets.push(this.createEmptySheet(newId, sheetName));
    this.workbook.activeSheetId = newId;
    this.notify();
  }

  renameSheet(sheetId: string, newName: string): void {
    const sheet = this.workbook.sheets.find((s) => s.id === sheetId);
    if (sheet) {
      sheet.name = newName;
      this.notify();
    }
  }

  /** Put the tabs in this order of ids (ids not listed go last). */
  orderSheets(ids: string[]): void {
    const rank = (id: string) => {
      const i = ids.indexOf(id);
      return i === -1 ? ids.length : i;
    };
    this.workbook.sheets = [...this.workbook.sheets].sort(
      (a, b) => rank(a.id) - rank(b.id),
    );
    this.notify();
  }

  deleteSheet(sheetId: string): void {
    if (this.workbook.sheets.length <= 1) return;
    const index = this.workbook.sheets.findIndex((s) => s.id === sheetId);
    if (index !== -1) {
      this.workbook.sheets.splice(index, 1);
      if (this.workbook.activeSheetId === sheetId) {
        this.workbook.activeSheetId = this.workbook.sheets[0].id;
      }
      this.notify();
    }
  }

  getCell(row: number, col: number, sheetId?: string): Cell | undefined {
    const sheet =
      sheetId !== undefined
        ? this.workbook.sheets.find((s) => s.id === sheetId)
        : this.getActiveSheet();
    return sheet?.cells.get(cellKey(row, col));
  }

  setCell(
    row: number,
    col: number,
    value: string | number | null,
    formula?: string,
  ): void {
    const sheet = this.getActiveSheet();
    const key = cellKey(row, col);
    const existing = sheet.cells.get(key);

    if (value === null && !formula && !existing?.format) {
      sheet.cells.delete(key);
    } else {
      sheet.cells.set(key, {
        ...existing,
        value,
        formula,
      });
    }
    this.notify();
  }

  setCellWithComputed(
    row: number,
    col: number,
    value: string | number | null,
    formula: string | undefined,
    computedValue: string | number | null,
  ): void {
    const sheet = this.getActiveSheet();
    const key = cellKey(row, col);
    const existing = sheet.cells.get(key);

    sheet.cells.set(key, {
      ...existing,
      value,
      formula,
      computedValue,
    });
    this.notify();
  }

  setCellFormat(row: number, col: number, format: Partial<CellFormat>): void {
    const sheet = this.getActiveSheet();
    const key = cellKey(row, col);
    const existing = sheet.cells.get(key) || { value: null };

    sheet.cells.set(key, {
      ...existing,
      format: { ...existing.format, ...format },
    });
    this.notify();
  }

  setRangeFormat(range: CellRange, format: Partial<CellFormat>): void {
    const minRow = Math.min(range.start.row, range.end.row);
    const maxRow = Math.max(range.start.row, range.end.row);
    const minCol = Math.min(range.start.col, range.end.col);
    const maxCol = Math.max(range.start.col, range.end.col);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const sheet = this.getActiveSheet();
        const key = cellKey(row, col);
        const existing = sheet.cells.get(key) || { value: null };
        sheet.cells.set(key, {
          ...existing,
          format: { ...existing.format, ...format },
        });
      }
    }
    this.notify();
  }

  // Set or delete the exact cell object (used by undo/redo, clipboard and fill)
  restoreCell(row: number, col: number, cell: Cell | undefined): void {
    const sheet = this.getActiveSheet();
    const key = cellKey(row, col);
    if (cell) {
      sheet.cells.set(key, { ...cell });
    } else {
      sheet.cells.delete(key);
    }
    this.notify();
  }

  clearCell(row: number, col: number): void {
    const sheet = this.getActiveSheet();
    sheet.cells.delete(cellKey(row, col));
    this.notify();
  }

  clearRange(range: CellRange): void {
    const sheet = this.getActiveSheet();
    const minRow = Math.min(range.start.row, range.end.row);
    const maxRow = Math.max(range.start.row, range.end.row);
    const minCol = Math.min(range.start.col, range.end.col);
    const maxCol = Math.max(range.start.col, range.end.col);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        sheet.cells.delete(cellKey(row, col));
      }
    }
    this.notify();
  }

  /** Column width on screen: 0 for hidden columns. */
  getColumnWidth(col: number): number {
    if (this.isColHidden(col)) return 0;
    return this.getActiveSheet().columnWidths.get(col) ?? DEFAULT_COLUMN_WIDTH;
  }

  /** Hidden with right-click > Hide column. */
  isColHidden(col: number): boolean {
    const hidden = this.getActiveSheet().hiddenCols;
    return !!hidden && indexSet(hidden).has(col);
  }

  /** Hidden with right-click > Hide row (not by a filter). */
  isRowHiddenByUser(row: number): boolean {
    const hidden = this.getActiveSheet().hiddenRows;
    return !!hidden && indexSet(hidden).has(row);
  }

  setHidden(axis: Axis, indexes: number[]): void {
    const sheet = this.getActiveSheet();
    const sorted = [...new Set(indexes)].sort((a, b) => a - b);
    const value = sorted.length ? sorted : undefined;
    if (axis === "row") sheet.hiddenRows = value;
    else sheet.hiddenCols = value;
    this.notify();
  }

  setColumnWidth(col: number, width: number): void {
    this.getActiveSheet().columnWidths.set(col, Math.max(20, width));
    this.notify();
  }

  /** Row height on screen: 0 for hidden rows and rows a filter hides. */
  getRowHeight(row: number): number {
    if (this.isRowHidden(row)) return 0;
    return this.getActiveSheet().rowHeights.get(row) ?? DEFAULT_ROW_HEIGHT;
  }

  isRowHidden(row: number): boolean {
    const filter = this.getActiveSheet().filter;
    return (
      (!!filter && hiddenRowSet(filter).has(row)) || this.isRowHiddenByUser(row)
    );
  }

  getFrozen(): { rows: number; cols: number } {
    const sheet = this.getActiveSheet();
    return { rows: sheet.frozenRows ?? 0, cols: sheet.frozenCols ?? 0 };
  }

  setFrozen(rows: number, cols: number): void {
    const sheet = this.getActiveSheet();
    sheet.frozenRows = Math.max(0, rows) || undefined;
    sheet.frozenCols = Math.max(0, cols) || undefined;
    this.notify();
  }

  getFilter(): SheetFilter | undefined {
    return this.getActiveSheet().filter;
  }

  setFilter(filter: SheetFilter | undefined): void {
    this.getActiveSheet().filter = filter;
    this.notify();
  }

  getMerges(): CellRange[] {
    return this.getActiveSheet().merges ?? [];
  }

  setMerges(merges: CellRange[]): void {
    this.getActiveSheet().merges = merges.length ? merges : undefined;
    this.notify();
  }

  /** The merged range a cell of the active sheet is part of. */
  getMergeAt(row: number, col: number): CellRange | undefined {
    return mergeAt(this.getActiveSheet().merges, row, col);
  }

  setRowHeight(row: number, height: number): void {
    this.getActiveSheet().rowHeights.set(row, Math.max(16, height));
    this.notify();
  }

  getCellsInRange(range: CellRange): Map<string, Cell> {
    const result = new Map<string, Cell>();
    const sheet = this.getActiveSheet();
    const minRow = Math.min(range.start.row, range.end.row);
    const maxRow = Math.max(range.start.row, range.end.row);
    const minCol = Math.min(range.start.col, range.end.col);
    const maxCol = Math.max(range.start.col, range.end.col);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const cell = sheet.cells.get(cellKey(row, col));
        if (cell) {
          result.set(cellKey(row, col), cell);
        }
      }
    }
    return result;
  }

  getAllCells(): Map<string, Cell> {
    return this.getActiveSheet().cells;
  }

  loadWorkbook(workbook: Workbook): void {
    this.workbook = workbook;
    this.notify();
  }

  reset(workbookId?: string): void {
    this.workbook = this.createEmptyWorkbook(workbookId);
    this.notify();
  }

  // Create a new workbook with a specific ID (for URL-based navigation)
  createNewWorkbook(workbookId: string): void {
    this.workbook = this.createEmptyWorkbook(workbookId);
    this.notify();
  }

  clearAllCells(): void {
    const sheet = this.getActiveSheet();
    sheet.cells.clear();
    this.notify();
  }

  /**
   * Insert (count > 0) or delete (count < 0) rows or columns at `at` on a
   * sheet: cells, sizes, frozen panes and the filter move, and formulas on
   * every sheet that point at it are rewritten. The formula engine is not
   * touched here (see structureOps.ts).
   */
  shiftStructure(sheetId: string, axis: Axis, at: number, count: number): void {
    const sheet = this.workbook.sheets.find((s) => s.id === sheetId);
    if (!sheet || count === 0) return;

    const cells = new Map<string, Cell>();
    sheet.cells.forEach((cell, key) => {
      const [r, c] = key.split(",").map(Number);
      const moved = shiftIndex(axis === "row" ? r : c, at, count);
      if (moved === null) return;
      cells.set(axis === "row" ? cellKey(moved, c) : cellKey(r, moved), cell);
    });
    sheet.cells = cells;

    if (axis === "row") {
      sheet.rowHeights = shiftIndexMap(sheet.rowHeights, at, count);
      sheet.frozenRows =
        shiftFrozen(sheet.frozenRows ?? 0, at, count) || undefined;
    } else {
      sheet.columnWidths = shiftIndexMap(sheet.columnWidths, at, count);
      sheet.frozenCols =
        shiftFrozen(sheet.frozenCols ?? 0, at, count) || undefined;
    }
    if (sheet.filter) sheet.filter = shiftFilter(sheet.filter, axis, at, count);
    const hiddenKey = axis === "row" ? "hiddenRows" : "hiddenCols";
    if (sheet[hiddenKey]) {
      const hidden = shiftIndexList(sheet[hiddenKey]!, at, count);
      sheet[hiddenKey] = hidden.length ? hidden : undefined;
    }
    if (sheet.merges) {
      const merges = shiftMerges(sheet.merges, axis, at, count);
      sheet.merges = merges.length ? merges : undefined;
    }
    if (sheet.conditionalFormats) {
      const rules = shiftRules(sheet.conditionalFormats, axis, at, count);
      sheet.conditionalFormats = rules.length ? rules : undefined;
    }
    if (sheet.validations) {
      const rules = shiftRules(sheet.validations, axis, at, count);
      sheet.validations = rules.length ? rules : undefined;
    }
    if (sheet.notes) {
      const notes = shiftNotes(sheet.notes, axis, at, count);
      sheet.notes = Object.keys(notes).length ? notes : undefined;
    }
    if (sheet.names) {
      const names = shiftNames(sheet.names, axis, at, count);
      sheet.names = names.length ? names : undefined;
    }

    const change = { sheet: sheet.name, axis, at, count };
    for (const other of this.workbook.sheets) {
      other.cells.forEach((cell, key) => {
        if (!cell.formula) return;
        const formula = shiftFormula(cell.formula, change, other.name);
        if (formula !== cell.formula)
          other.cells.set(key, { ...cell, formula });
      });
    }
    this.notify();
  }

  loadTemplate(template: Template): void {
    // Create a new workbook with the template name as sheet name
    const sheetId = generateUUID();
    const sheet: Sheet = {
      id: sheetId,
      name: template.name,
      cells: new Map(),
      columnWidths: template.columnWidths
        ? new Map(template.columnWidths)
        : new Map(),
      rowHeights: new Map(),
    };

    // Populate cells from template
    for (const cellData of template.cells) {
      const key = cellKey(cellData.row, cellData.col);
      sheet.cells.set(key, {
        value: cellData.value,
        formula: cellData.formula,
        format: cellData.format,
      });
    }

    this.workbook = {
      id: generateUUID(),
      sheets: [sheet],
      activeSheetId: sheetId,
    };

    this.notify();
  }
}

export const store = new SpreadsheetStore();
