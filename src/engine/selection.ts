import { CellAddress, CellRange } from "./types";
import { store } from "./store";

/** Move `delta` rows from `from`, stepping over rows a filter hides. */
function stepRows(from: number, delta: number): number {
  const dir = Math.sign(delta);
  let row = from;
  for (let steps = Math.abs(delta); steps > 0; steps--) {
    let next = row + dir;
    while (next >= 0 && store.isRowHidden(next)) next += dir;
    if (next < 0) break;
    row = next;
  }
  return row;
}

export type SelectionListener = () => void;

class SelectionManager {
  private activeCell: CellAddress = { row: 0, col: 0 };
  private selectionRange: CellRange | null = null;
  private isSelecting: boolean = false;
  private listeners: Set<SelectionListener> = new Set();
  // Where a run of Tab-commits started, so Enter can return to that column
  private tabRun: { anchorCol: number; row: number; col: number } | null = null;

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

  setActiveCell(
    row: number,
    col: number,
    clearSelection: boolean = true,
  ): void {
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

  moveActiveCell(
    deltaRow: number,
    deltaCol: number,
    extend: boolean = false,
  ): void {
    if (extend) {
      // Grow/shrink from the moving corner of the selection, not the anchor,
      // so repeated Shift+Arrow keeps extending (Google Sheets behavior)
      const range = this.getEffectiveRange();
      const newRow = stepRows(range.end.row, deltaRow);
      const newCol = Math.max(0, range.end.col + deltaCol);
      this.extendSelection(newRow, newCol);
      return;
    }
    const newRow = stepRows(this.activeCell.row, deltaRow);
    const newCol = Math.max(0, this.activeCell.col + deltaCol);
    this.activeCell = { row: newRow, col: newCol };
    this.selectionRange = null;
    this.notify();
  }

  // Move after committing an edit. Tab, Tab, ..., Enter lands on the next
  // row under the cell where the Tab run started (Sheets/Excel behavior).
  commitMove(deltaRow: number, deltaCol: number): void {
    const { row, col } = this.activeCell;
    const run =
      this.tabRun && this.tabRun.row === row && this.tabRun.col === col
        ? this.tabRun
        : null;
    this.tabRun = null;

    if (deltaRow === 0 && deltaCol !== 0) {
      this.moveActiveCell(0, deltaCol);
      this.tabRun = {
        anchorCol: run ? run.anchorCol : col,
        row,
        col: this.activeCell.col,
      };
    } else if (deltaRow === 1 && deltaCol === 0 && run) {
      this.setActiveCell(stepRows(row, 1), run.anchorCol);
    } else {
      this.moveActiveCell(deltaRow, deltaCol);
    }
  }

  selectAll(maxRow: number = 999, maxCol: number = 25): void {
    this.selectionRange = {
      start: { row: 0, col: 0 },
      end: { row: Math.max(999, maxRow), col: Math.max(25, maxCol) },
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
      end: { row: 9999, col },
    };
    this.notify();
  }

  isCellSelected(row: number, col: number): boolean {
    if (!this.selectionRange) {
      return row === this.activeCell.row && col === this.activeCell.col;
    }

    const minRow = Math.min(
      this.selectionRange.start.row,
      this.selectionRange.end.row,
    );
    const maxRow = Math.max(
      this.selectionRange.start.row,
      this.selectionRange.end.row,
    );
    const minCol = Math.min(
      this.selectionRange.start.col,
      this.selectionRange.end.col,
    );
    const maxCol = Math.max(
      this.selectionRange.start.col,
      this.selectionRange.end.col,
    );

    return row >= minRow && row <= maxRow && col >= minCol && col <= maxCol;
  }

  isCellActive(row: number, col: number): boolean {
    return row === this.activeCell.row && col === this.activeCell.col;
  }
}

export const selection = new SelectionManager();
