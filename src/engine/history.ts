import { Cell, CellRange, cellKey, parseCellKey } from "./types";
import { store } from "./store";
import { formulaEngine } from "./formulas";

interface HistoryEntry {
  type: "cell" | "range" | "format";
  /** The tab the change was made on */
  sheetId: string;
  before: Map<string, Cell | undefined>;
  after: Map<string, Cell | undefined>;
}

class HistoryManager {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private maxSize: number = 100;
  private capturing: Map<string, Cell | undefined> | null = null;

  startCapture(range: CellRange): void {
    this.capturing = new Map();
    const minRow = Math.min(range.start.row, range.end.row);
    const maxRow = Math.max(range.start.row, range.end.row);
    const minCol = Math.min(range.start.col, range.end.col);
    const maxCol = Math.max(range.start.col, range.end.col);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const key = cellKey(row, col);
        const cell = store.getCell(row, col);
        this.capturing.set(key, cell ? { ...cell } : undefined);
      }
    }
  }

  endCapture(range: CellRange): void {
    if (!this.capturing) return;

    const after = new Map<string, Cell | undefined>();
    const minRow = Math.min(range.start.row, range.end.row);
    const maxRow = Math.max(range.start.row, range.end.row);
    const minCol = Math.min(range.start.col, range.end.col);
    const maxCol = Math.max(range.start.col, range.end.col);

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const key = cellKey(row, col);
        const cell = store.getCell(row, col);
        after.set(key, cell ? { ...cell } : undefined);
      }
    }

    // Only add to history if something changed
    let hasChanges = false;
    this.capturing.forEach((beforeCell, key) => {
      const afterCell = after.get(key);
      if (JSON.stringify(beforeCell) !== JSON.stringify(afterCell)) {
        hasChanges = true;
      }
    });

    if (hasChanges) {
      this.push({
        type: "range",
        sheetId: store.getActiveSheet().id,
        before: this.capturing,
        after,
      });
    }

    this.capturing = null;
  }

  push(entry: HistoryEntry): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxSize) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;

    this.applySnapshot(entry.sheetId, entry.before);
    this.redoStack.push(entry);
    return true;
  }

  redo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) return false;

    this.applySnapshot(entry.sheetId, entry.after);
    this.undoStack.push(entry);
    return true;
  }

  private applySnapshot(
    sheetId: string,
    snapshot: Map<string, Cell | undefined>,
  ): void {
    // Undo shows the change: switch to the tab it was made on
    if (store.getActiveSheet().id !== sheetId) store.setActiveSheet(sheetId);
    // First sync the formula engine so dependent cells recompute correctly
    snapshot.forEach((cell, key) => {
      const { row, col } = parseCellKey(key);
      const input = cell ? (cell.formula ?? cell.value) : null;
      formulaEngine.setCellValue(row, col, input);
    });
    // Then restore the exact cell objects, refreshing computed values
    snapshot.forEach((cell, key) => {
      const { row, col } = parseCellKey(key);
      if (cell?.formula) {
        store.restoreCell(row, col, {
          ...cell,
          computedValue: formulaEngine.getComputedValue(row, col),
        });
      } else {
        store.restoreCell(row, col, cell);
      }
    });
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Drop the entries of a deleted sheet. */
  forgetSheet(sheetId: string): void {
    this.undoStack = this.undoStack.filter((e) => e.sheetId !== sheetId);
    this.redoStack = this.redoStack.filter((e) => e.sheetId !== sheetId);
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

export const history = new HistoryManager();
