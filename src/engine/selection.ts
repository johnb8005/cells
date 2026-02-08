import { CellAddress, CellRange } from './types';

export type SelectionListener = () => void;

class SelectionManager {
  private activeCell: CellAddress = { row: 0, col: 0 };
  private selectionRange: CellRange | null = null;
  private isSelecting: boolean = false;
  private listeners: Set<SelectionListener> = new Set();

  subscribe(listener: SelectionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  getActiveCell(): CellAddress {
    return this.activeCell;
  }

  getSelectionRange(): CellRange | null {
    return this.selectionRange;
  }

  getEffectiveRange(): CellRange {
    if (this.selectionRange) {
      return this.selectionRange;
    }
    return {
      start: this.activeCell,
      end: this.activeCell,
    };
  }

  setActiveCell(row: number, col: number, clearSelection: boolean = true): void {
    this.activeCell = { row: Math.max(0, row), col: Math.max(0, col) };
    if (clearSelection) {
      this.selectionRange = null;
    }
    this.notify();
  }

  startSelection(row: number, col: number): void {
    this.activeCell = { row, col };
    this.selectionRange = {
      start: { row, col },
      end: { row, col },
    };
    this.isSelecting = true;
    this.notify();
  }

  extendSelection(row: number, col: number): void {
    if (!this.selectionRange) {
      this.selectionRange = {
        start: this.activeCell,
        end: { row, col },
      };
    } else {
      this.selectionRange.end = { row, col };
    }
    this.notify();
  }

  endSelection(): void {
    this.isSelecting = false;
  }

  isSelectingNow(): boolean {
    return this.isSelecting;
  }

  moveActiveCell(deltaRow: number, deltaCol: number, extend: boolean = false): void {
    const newRow = Math.max(0, this.activeCell.row + deltaRow);
    const newCol = Math.max(0, this.activeCell.col + deltaCol);

    if (extend) {
      this.extendSelection(newRow, newCol);
    } else {
      this.activeCell = { row: newRow, col: newCol };
      this.selectionRange = null;
    }
    this.notify();
  }

  selectAll(): void {
    this.selectionRange = {
      start: { row: 0, col: 0 },
      end: { row: 999, col: 25 }, // A reasonable "all" for now
    };
    this.notify();
  }

  setSelection(range: CellRange): void {
    this.activeCell = { row: range.start.row, col: range.start.col };
    this.selectionRange = range;
    this.notify();
  }

  selectRow(row: number): void {
    this.activeCell = { row, col: 0 };
    this.selectionRange = {
      start: { row, col: 0 },
      end: { row, col: 999 },
    };
    this.notify();
  }

  selectColumn(col: number): void {
    this.activeCell = { row: 0, col };
    this.selectionRange = {
      start: { row: 0, col },
      end: { row: 999, col },
    };
    this.notify();
  }

  isCellSelected(row: number, col: number): boolean {
    if (!this.selectionRange) {
      return row === this.activeCell.row && col === this.activeCell.col;
    }

    const minRow = Math.min(this.selectionRange.start.row, this.selectionRange.end.row);
    const maxRow = Math.max(this.selectionRange.start.row, this.selectionRange.end.row);
    const minCol = Math.min(this.selectionRange.start.col, this.selectionRange.end.col);
    const maxCol = Math.max(this.selectionRange.start.col, this.selectionRange.end.col);

    return row >= minRow && row <= maxRow && col >= minCol && col <= maxCol;
  }

  isCellActive(row: number, col: number): boolean {
    return row === this.activeCell.row && col === this.activeCell.col;
  }
}

export const selection = new SelectionManager();
