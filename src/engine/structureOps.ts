// Inserting and deleting rows and columns on the active sheet (the context
// menu comes through here). The store moves the cells and rewrites
// formulas, the formula engine is rebuilt from it, and the whole edit is one
// undo step.

import { store } from "./store";
import { formulaEngine } from "./formulas";
import { history } from "./history";
import type { Axis } from "./structure";

/** Tabs an edit on `sheetId` can change: it, and tabs whose formulas name it. */
function affectedSheets(sheetId: string): string[] {
  const workbook = store.getWorkbook();
  const target = workbook.sheets.find((s) => s.id === sheetId);
  if (!target) return [];
  const name = target.name.toLowerCase();
  return workbook.sheets
    .filter((sheet) => {
      if (sheet.id === sheetId) return true;
      for (const cell of sheet.cells.values()) {
        if (cell.formula?.toLowerCase().includes(name)) return true;
      }
      return false;
    })
    .map((sheet) => sheet.id);
}

function shift(axis: Axis, at: number, count: number): void {
  if (count === 0 || at < 0) return;
  const sheetId = store.getActiveSheet().id;
  history.recordSheets(affectedSheets(sheetId), () => {
    store.shiftStructure(sheetId, axis, at, count);
    formulaEngine.loadWorkbook();
  });
}

/** Insert `count` empty rows above row `at`. */
export function insertRows(at: number, count = 1): void {
  shift("row", at, count);
}

/** Delete `count` rows starting at row `at`. */
export function deleteRows(at: number, count = 1): void {
  shift("row", at, -count);
}

/** Insert `count` empty columns left of column `at`. */
export function insertColumns(at: number, count = 1): void {
  shift("col", at, count);
}

/** Delete `count` columns starting at column `at`. */
export function deleteColumns(at: number, count = 1): void {
  shift("col", at, -count);
}

/** Rows or columns hidden with right-click > Hide, on the active sheet. */
function hiddenList(axis: Axis): number[] {
  const sheet = store.getActiveSheet();
  return (axis === "row" ? sheet.hiddenRows : sheet.hiddenCols) ?? [];
}

/** Hide `count` rows/columns from `at`. Undoable. */
export function hide(axis: Axis, at: number, count = 1): void {
  const added = Array.from({ length: count }, (_, i) => at + i);
  history.recordSheets(
    [store.getActiveSheet().id],
    () => store.setHidden(axis, [...hiddenList(axis), ...added]),
    { rebuild: false },
  );
}

/** Show the hidden rows/columns between `from` and `to`. Undoable. */
export function unhide(axis: Axis, from: number, to: number): void {
  const list = hiddenList(axis);
  if (!list.some((i) => i >= from && i <= to)) return;
  history.recordSheets(
    [store.getActiveSheet().id],
    () =>
      store.setHidden(
        axis,
        list.filter((i) => i < from || i > to),
      ),
    { rebuild: false },
  );
}

/** Whether any row/column between `from` and `to` is hidden by the user. */
export function hasHidden(axis: Axis, from: number, to: number): boolean {
  return hiddenList(axis).some((i) => i >= from && i <= to);
}
