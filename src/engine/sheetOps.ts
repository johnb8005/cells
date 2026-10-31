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
