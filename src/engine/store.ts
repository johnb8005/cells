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
import { shiftIndex } from "./sortFilter";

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
  axis: "row" | "col",
  at: number,
  count: number,
): SheetFilter | undefined {
  const { start, end } = filter.range;
  if (axis === "row") {
    const startRow = shiftIndex(start.row, at, count);
    if (startRow === null) return undefined;
    const endRow = end.row >= at ? end.row + count : end.row;
    return {
      ...filter,
      range: {
        start: { ...start, row: startRow },
        end: { ...end, row: endRow },
      },
      hiddenRows: filter.hiddenRows
        .map((r) => shiftIndex(r, at, count))
        .filter((r): r is number => r !== null),
    };
  }
  const columns: SheetFilter["columns"] = {};
  for (const [key, criteria] of Object.entries(filter.columns)) {
    const col = shiftIndex(Number(key), at, count);
    if (col !== null) columns[col] = criteria;
  }
  const startCol = shiftIndex(start.col, at, count) ?? at;
  const endCol = end.col >= at ? end.col + count : end.col;
  if (endCol < startCol) return undefined;
  return {
    ...filter,
    range: { start: { ...start, col: startCol }, end: { ...end, col: endCol } },
    columns,
  };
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

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  /** Tell listeners to re-render after computed values changed in place. */
  refresh(): void {
    this.notify();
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
    this.notify();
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

  getColumnWidth(col: number): number {
    return this.getActiveSheet().columnWidths.get(col) ?? DEFAULT_COLUMN_WIDTH;
  }

  setColumnWidth(col: number, width: number): void {
    this.getActiveSheet().columnWidths.set(col, Math.max(20, width));
    this.notify();
  }

  /** Row height on screen: 0 for rows hidden by a filter. */
  getRowHeight(row: number): number {
    if (this.isRowHidden(row)) return 0;
    return this.getActiveSheet().rowHeights.get(row) ?? DEFAULT_ROW_HEIGHT;
  }

  isRowHidden(row: number): boolean {
    const filter = this.getActiveSheet().filter;
    return !!filter && hiddenRowSet(filter).has(row);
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

  // Insert a row at the specified position, shifting all rows below down
  insertRow(atRow: number): void {
    const sheet = this.getActiveSheet();
    const newCells = new Map<string, Cell>();
    const newRowHeights = new Map<number, number>();

    // Shift all cells
    sheet.cells.forEach((cell, key) => {
      const [r, c] = key.split(",").map(Number);
      if (r >= atRow) {
        // Shift down
        newCells.set(cellKey(r + 1, c), cell);
      } else {
        newCells.set(key, cell);
      }
    });

    // Shift row heights
    sheet.rowHeights.forEach((height, row) => {
      if (row >= atRow) {
        newRowHeights.set(row + 1, height);
      } else {
        newRowHeights.set(row, height);
      }
    });

    sheet.cells = newCells;
    sheet.rowHeights = newRowHeights;
    if (sheet.filter) sheet.filter = shiftFilter(sheet.filter, "row", atRow, 1);
    this.notify();
  }

  // Delete a row, shifting all rows below up
  deleteRow(atRow: number): void {
    const sheet = this.getActiveSheet();
    const newCells = new Map<string, Cell>();
    const newRowHeights = new Map<number, number>();

    // Shift all cells
    sheet.cells.forEach((cell, key) => {
      const [r, c] = key.split(",").map(Number);
      if (r === atRow) {
        // Delete this row's cells
        return;
      } else if (r > atRow) {
        // Shift up
        newCells.set(cellKey(r - 1, c), cell);
      } else {
        newCells.set(key, cell);
      }
    });

    // Shift row heights
    sheet.rowHeights.forEach((height, row) => {
      if (row === atRow) {
        // Skip deleted row
        return;
      } else if (row > atRow) {
        newRowHeights.set(row - 1, height);
      } else {
        newRowHeights.set(row, height);
      }
    });

    sheet.cells = newCells;
    sheet.rowHeights = newRowHeights;
    if (sheet.filter)
      sheet.filter = shiftFilter(sheet.filter, "row", atRow, -1);
    this.notify();
  }

  // Insert a column at the specified position, shifting all columns right
  insertColumn(atCol: number): void {
    const sheet = this.getActiveSheet();
    const newCells = new Map<string, Cell>();
    const newColumnWidths = new Map<number, number>();

    // Shift all cells
    sheet.cells.forEach((cell, key) => {
      const [r, c] = key.split(",").map(Number);
      if (c >= atCol) {
        // Shift right
        newCells.set(cellKey(r, c + 1), cell);
      } else {
        newCells.set(key, cell);
      }
    });

    // Shift column widths
    sheet.columnWidths.forEach((width, col) => {
      if (col >= atCol) {
        newColumnWidths.set(col + 1, width);
      } else {
        newColumnWidths.set(col, width);
      }
    });

    sheet.cells = newCells;
    sheet.columnWidths = newColumnWidths;
    if (sheet.filter) sheet.filter = shiftFilter(sheet.filter, "col", atCol, 1);
    this.notify();
  }

  // Delete a column, shifting all columns left
  deleteColumn(atCol: number): void {
    const sheet = this.getActiveSheet();
    const newCells = new Map<string, Cell>();
    const newColumnWidths = new Map<number, number>();

    // Shift all cells
    sheet.cells.forEach((cell, key) => {
      const [r, c] = key.split(",").map(Number);
      if (c === atCol) {
        // Delete this column's cells
        return;
      } else if (c > atCol) {
        // Shift left
        newCells.set(cellKey(r, c - 1), cell);
      } else {
        newCells.set(key, cell);
      }
    });

    // Shift column widths
    sheet.columnWidths.forEach((width, col) => {
      if (col === atCol) {
        // Skip deleted column
        return;
      } else if (col > atCol) {
        newColumnWidths.set(col - 1, width);
      } else {
        newColumnWidths.set(col, width);
      }
    });

    sheet.cells = newCells;
    sheet.columnWidths = newColumnWidths;
    if (sheet.filter) {
      sheet.filter = shiftFilter(sheet.filter, "col", atCol, -1);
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
