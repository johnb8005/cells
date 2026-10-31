// Adding, renaming and deleting tabs. Goes through here so the store and the
// formula engine keep the same sheets in the same order.

import { store } from "./store";
import { formulaEngine } from "./formulas";
import { history } from "./history";

export function addSheet(name: string): void {
  store.addSheet(name);
  formulaEngine.addSheet(name);
}

/** Rename a tab. Returns an error message if the name can't be used. */
export function renameSheet(sheetId: string, name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Sheet name can't be empty";
  const sheet = store.getWorkbook().sheets.find((s) => s.id === sheetId);
  if (!sheet || sheet.name === trimmed) return null;
  const error = formulaEngine.renameSheet(sheetId, trimmed);
  if (error) return error;
  store.renameSheet(sheetId, trimmed);
  history.forgetSheetSnapshots();
  return null;
}

export function deleteSheet(sheetId: string): void {
  if (store.getWorkbook().sheets.length <= 1) return;
  formulaEngine.deleteSheet(sheetId);
  store.deleteSheet(sheetId);
  formulaEngine.updateAllComputedValues();
  // Undo entries for the deleted sheet can't be replayed
  history.forgetSheet(sheetId);
  store.refresh();
}

/**
 * Move a tab to position `to` (dragging tabs). The formula engine keeps one
 * sheet per tab in the same order, so it is rebuilt. Undoable.
 */
export function moveSheet(sheetId: string, to: number): void {
  const sheets = store.getWorkbook().sheets;
  const before = sheets.map((s) => s.id);
  const from = before.indexOf(sheetId);
  if (from === -1) return;
  const target = Math.max(0, Math.min(to, sheets.length - 1));
  if (target === from) return;
  const after = [...before];
  after.splice(from, 1);
  after.splice(target, 0, sheetId);
  store.orderSheets(after);
  formulaEngine.loadWorkbook();
  history.recordOrder(before, after);
}
