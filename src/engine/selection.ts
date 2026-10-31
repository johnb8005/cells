import { CellAddress, CellRange } from "./types";
import { store } from "./store";
import { expandToMerges, normalized } from "./merges";

/** A cell inside a merged range stands for the range's top-left cell. */
function snap(row: number, col: number): CellAddress {
  const merge = store.getMergeAt(row, col);
  return merge ? { ...merge.start } : { row, col };
}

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

/** Move `delta` columns from `from`, stepping over hidden columns. */
function stepCols(from: number, delta: number): number {
  const dir = Math.sign(delta);
  let col = from;
  for (let steps = Math.abs(delta); steps > 0; steps--) {
    let next = col + dir;
    while (next >= 0 && store.isColHidden(next)) next += dir;
    if (next < 0) break;
    col = next;
  }
  return col;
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

  /** The selected cells, grown to take in whole merged cells. */
  getEffectiveRange(): CellRange {
    const range = this.selectionRange ?? {
      start: this.activeCell,
      end: this.activeCell,
    };
    const merges = store.getMerges();
    return merges.length ? expandToMerges(range, merges) : range;
  }

  setActiveCell(
    row: number,
    col: number,
    clearSelection: boolean = true,
  ): void {
    this.activeCell = snap(Math.max(0, row), Math.max(0, col));
    if (clearSelection) {
      this.selectionRange = null;
    }
    this.notify();
  }

  startSelection(row: number, col: number): void {
    this.activeCell = snap(row, col);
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
      const newCol = stepCols(range.end.col, deltaCol);
      this.extendSelection(newRow, newCol);
      return;
    }
    // Leave a merged cell from its far side
    const merge = store.getMergeAt(this.activeCell.row, this.activeCell.col);
    const fromRow = merge && deltaRow > 0 ? merge.end.row : this.activeCell.row;
    const fromCol = merge && deltaCol > 0 ? merge.end.col : this.activeCell.col;
    const newRow = stepRows(fromRow, deltaRow);
    const newCol = stepCols(fromCol, deltaCol);
    this.activeCell = snap(newRow, newCol);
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
    if (!this.selectionRange && store.getMerges().length === 0) {
      return row === this.activeCell.row && col === this.activeCell.col;
    }
    const { start, end } = normalized(this.getEffectiveRange());
    return (
      row >= start.row && row <= end.row && col >= start.col && col <= end.col
    );
  }

  isCellActive(row: number, col: number): boolean {
    return row === this.activeCell.row && col === this.activeCell.col;
  }
}

export const selection = new SelectionManager();
