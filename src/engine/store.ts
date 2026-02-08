import {
  Cell,
  CellAddress,
  CellFormat,
  CellRange,
  Sheet,
  Workbook,
  cellKey,
  DEFAULT_COLUMN_WIDTH,
  DEFAULT_ROW_HEIGHT,
  generateUUID,
} from './types';
import { Template } from '../templates';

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
      sheets: [this.createEmptySheet(sheetId, 'Sheet1')],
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

  getWorkbook(): Workbook {
    return this.workbook;
  }

  getActiveSheet(): Sheet {
    return this.workbook.sheets.find((s) => s.id === this.workbook.activeSheetId)!;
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
    const sheet = sheetId !== undefined
      ? this.workbook.sheets.find((s) => s.id === sheetId)
      : this.getActiveSheet();
    return sheet?.cells.get(cellKey(row, col));
  }

  setCell(row: number, col: number, value: string | number | null, formula?: string): void {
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

  setCellWithComputed(row: number, col: number, value: string | number | null, formula: string | undefined, computedValue: string | number | null): void {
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

  getRowHeight(row: number): number {
    return this.getActiveSheet().rowHeights.get(row) ?? DEFAULT_ROW_HEIGHT;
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

  loadTemplate(template: Template): void {
    // Create a new workbook with the template name as sheet name
    const sheetId = generateUUID();
    const sheet: Sheet = {
      id: sheetId,
      name: template.name,
      cells: new Map(),
      columnWidths: template.columnWidths ? new Map(template.columnWidths) : new Map(),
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
