// Data > Named ranges and the Name Box: define, rename, move and delete
// names, and go to them. Each change is one undo step, and the formula
// engine is rebuilt so formulas that use a name pick it up (or show #NAME?
// once it is gone, like Excel).

import { type CellRange, type NamedRange, parseCellAddress } from "./types";
import { store } from "./store";
import { history } from "./history";
import { formulaEngine } from "./formulas";
import { selection } from "./selection";
import { parseSource } from "./validation";
import {
  type WorkbookName,
  findName,
  nameError,
  sameRange,
  workbookNames,
} from "./names";

export function getNames(): WorkbookName[] {
  return workbookNames(store.getWorkbook());
}

/** The name of exactly this range on the active tab, for the Name Box. */
export function nameOfRange(range: CellRange): string | undefined {
  return store.getActiveSheet().names?.find((n) => sameRange(n.range, range))
    ?.name;
}

/** "Data!A1:B3" or "A1" (the active tab) → the tab and the range. */
export function parseReference(
  text: string,
): { sheetId: string; range: CellRange } | null {
  const source = parseSource(text.trim());
  if (!source) return null;
  const workbook = store.getWorkbook();
  const sheet = source.sheet
    ? workbook.sheets.find(
        (s) => s.name.toLowerCase() === source.sheet!.toLowerCase(),
      )
    : store.getActiveSheet();
  return sheet ? { sheetId: sheet.id, range: source.range } : null;
}

function sheetById(id: string) {
  return store.getWorkbook().sheets.find((s) => s.id === id);
}

function rebuild(): void {
  formulaEngine.loadWorkbook();
  store.refresh();
}

/**
 * Name a range (on the active tab unless `sheetId` says otherwise).
 * Returns why it can't be done, or null once it is.
 */
export function defineName(
  name: string,
  range: CellRange,
  sheetId = store.getActiveSheet().id,
): string | null {
  const text = name.trim();
  const sheet = sheetById(sheetId);
  if (!sheet) return "That sheet doesn't exist.";
  const error =
    nameError(
      text,
      getNames().map((n) => n.name),
    ) ?? formulaEngine.checkName(text, sheet.name, range);
  if (error) return error;
  history.recordSheets([sheet.id], () => {
    sheet.names = [...(sheet.names ?? []), { name: text, range }];
    rebuild();
  });
  return null;
}

/**
 * Change a name, its range, or both. A new name is written into every
 * formula that used the old one. Returns why it can't be done, or null.
 */
export function updateName(
  oldName: string,
  newName: string,
  range: CellRange,
  sheetId?: string,
): string | null {
  const current = findName(store.getWorkbook(), oldName);
  if (!current) return `There is no range named "${oldName}".`;
  const text = newName.trim();
  const renamed = text !== current.name;
  const target = sheetById(sheetId ?? current.sheetId);
  if (!target) return "That sheet doesn't exist.";
  if (renamed) {
    const others = getNames()
      .filter((n) => n.name !== current.name)
      .map((n) => n.name);
    const error =
      nameError(text, others) ??
      (text.toLowerCase() === current.name.toLowerCase()
        ? null
        : formulaEngine.checkName(text, target.name, range));
    if (error) return error;
  }
  // Renaming rewrites formulas on any tab, so every tab is recorded
  const ids = renamed
    ? store.getWorkbook().sheets.map((s) => s.id)
    : [...new Set([current.sheetId, target.id])];
  history.recordSheets(ids, () => {
    if (renamed) formulaEngine.renameName(current.name, text);
    const from = sheetById(current.sheetId)!;
    const entry: NamedRange = { name: text, range };
    if (from === target) {
      from.names = from.names!.map((n) =>
        n.name === current.name ? entry : n,
      );
    } else {
      const left = from.names!.filter((n) => n.name !== current.name);
      from.names = left.length ? left : undefined;
      target.names = [...(target.names ?? []), entry];
    }
    rebuild();
  });
  return null;
}

/** Delete a name. Formulas that use it show #NAME? (undo brings it back). */
export function deleteName(name: string): void {
  const current = findName(store.getWorkbook(), name);
  if (!current) return;
  const sheet = sheetById(current.sheetId)!;
  history.recordSheets([sheet.id], () => {
    const left = sheet.names!.filter((n) => n.name !== current.name);
    sheet.names = left.length ? left : undefined;
    rebuild();
  });
}

/** Select a range, switching to its tab. */
export function goTo(sheetId: string, range: CellRange): void {
  if (store.getWorkbook().activeSheetId !== sheetId) {
    store.setActiveSheet(sheetId);
  }
  const normalized: CellRange = {
    start: {
      row: Math.min(range.start.row, range.end.row),
      col: Math.min(range.start.col, range.end.col),
    },
    end: {
      row: Math.max(range.start.row, range.end.row),
      col: Math.max(range.start.col, range.end.col),
    },
  };
  selection.setSelection(normalized);
}

/**
 * What typing in the Name Box and pressing Enter does, like Excel: a name
 * goes to its range, an address (B5, A1:C3, Data!A1) goes there, and any
 * other text names the selected cells. Returns an error message, or null.
 */
export function nameBoxEnter(text: string): string | null {
  const input = text.trim();
  if (!input) return null;
  const named = findName(store.getWorkbook(), input);
  if (named) {
    goTo(named.sheetId, named.range);
    return null;
  }
  const ref = parseReference(input);
  if (ref) {
    goTo(ref.sheetId, ref.range);
    return null;
  }
  if (input.includes("!") || parseCellAddress(input.split(":")[0])) {
    return `"${input}" isn't a cell or range on any sheet.`;
  }
  return defineName(input, selection.getEffectiveRange());
}
