import { Cell, CellRange, Sheet, cellKey, parseCellKey } from "./types";
import { store } from "./store";
import { formulaEngine } from "./formulas";

/** Everything about a tab except its name: cells, sizes, view settings. */
export type SheetState = Omit<Sheet, "name">;

interface CellsEntry {
  type: "range";
  /** The tab the change was made on */
  sheetId: string;
  before: Map<string, Cell | undefined>;
  after: Map<string, Cell | undefined>;
}

/**
 * Whole-sheet snapshots, for edits that move or restyle many cells at once
 * (inserting rows, freezing, filtering) or touch several tabs.
 */
interface SheetsEntry {
  type: "sheets";
  sheetId: string;
  before: SheetState[];
  after: SheetState[];
  /** Cell contents changed, so the formula engine must be rebuilt */
  rebuild: boolean;
}

/** The order of the tabs, before and after one was dragged. */
interface OrderEntry {
  type: "order";
  sheetId: string;
  before: string[];
  after: string[];
}

type HistoryEntry = CellsEntry | SheetsEntry | OrderEntry;

function snapshot(sheet: Sheet): SheetState {
  const { name: _name, ...state } = sheet;
  return structuredClone(state);
}

function serialize(states: SheetState[]): string {
  return JSON.stringify(states, (_key, value) =>
    value instanceof Map ? [...value] : value,
  );
}

/** Put a snapshot back on the tab with the same id (if it still exists). */
function restore(state: SheetState): void {
  const sheet = store.getWorkbook().sheets.find((s) => s.id === state.id);
  if (!sheet) return;
  for (const key of Object.keys(sheet) as (keyof Sheet)[]) {
    if (key !== "id" && key !== "name") delete sheet[key];
  }
  Object.assign(sheet, structuredClone(state));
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

  /**
   * Run `mutate` and record the listed tabs before and after it as one
   * undo step. `rebuild` says whether cell contents change (undo then
   * reloads the formula engine); view-only changes like freezing don't.
   */
  recordSheets(
    sheetIds: string[],
    mutate: () => void,
    { rebuild = true }: { rebuild?: boolean } = {},
  ): void {
    const sheets = () =>
      store.getWorkbook().sheets.filter((s) => sheetIds.includes(s.id));
    const before = sheets().map(snapshot);
    mutate();
    const after = sheets().map(snapshot);
    if (serialize(before) === serialize(after)) return;
    this.push({
      type: "sheets",
      sheetId: store.getActiveSheet().id,
      before,
      after,
      rebuild,
    });
  }

  /** Record a change in the order of the tabs. */
  recordOrder(before: string[], after: string[]): void {
    if (before.join() === after.join()) return;
    this.push({
      type: "order",
      sheetId: store.getActiveSheet().id,
      before,
      after,
    });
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

    this.apply(entry, "before");
    this.redoStack.push(entry);
    return true;
  }

  redo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) return false;

    this.apply(entry, "after");
    this.undoStack.push(entry);
    return true;
  }

  private apply(entry: HistoryEntry, side: "before" | "after"): void {
    if (entry.type === "range") {
      this.applySnapshot(entry.sheetId, entry[side]);
      return;
    }
    if (entry.type === "order") {
      store.orderSheets(entry[side]);
      store.setActiveSheet(entry.sheetId);
      formulaEngine.loadWorkbook();
      return;
    }
    if (store.getActiveSheet().id !== entry.sheetId) {
      store.setActiveSheet(entry.sheetId);
    }
    entry[side].forEach(restore);
    if (entry.rebuild) formulaEngine.loadWorkbook();
    store.refresh();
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
    const keep = (e: HistoryEntry) =>
      e.sheetId !== sheetId &&
      (e.type !== "sheets" || !e.before.some((s) => s.id === sheetId));
    this.undoStack = this.undoStack.filter(keep);
    this.redoStack = this.redoStack.filter(keep);
  }

  /**
   * Drop whole-sheet snapshots after a tab is renamed: their formulas
   * still use the old name.
   */
  forgetSheetSnapshots(): void {
    this.undoStack = this.undoStack.filter((e) => e.type !== "sheets");
    this.redoStack = this.redoStack.filter((e) => e.type !== "sheets");
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

export const history = new HistoryManager();
