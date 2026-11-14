// Named ranges (Excel's Formulas > Define Name, Google Sheets' Data > Named
// ranges): a name like "Sales" for a range, usable in formulas anywhere in
// the workbook (=SUM(Sales)). Each name lives on the tab its range is on, so
// it moves with inserted rows and goes when the tab is deleted. Pure helpers
// here; nameOps.ts edits the workbook.

import type { CellRange, NamedRange, Workbook } from "./types";
import { cellAddressToString } from "./types";
import { shiftRules } from "./conditionalFormat";
import type { Axis } from "./structure";

const MAX_NAME_LENGTH = 255;

/**
 * Why a name can't be used, or null when it can. Like Excel: it starts with
 * a letter, "_" or "\", has no spaces, and isn't a cell address (A1, R1C1)
 * or TRUE/FALSE. `taken` are the names already in use (any case).
 */
export function nameError(name: string, taken: string[] = []): string | null {
  const text = name.trim();
  if (!text) return "Type a name.";
  if (text.length > MAX_NAME_LENGTH) return "That name is too long.";
  if (/\s/.test(text)) return "Names can't contain spaces. Try Sales_2026.";
  if (!/^[A-Za-z_\\][A-Za-z0-9_.\\]*$/.test(text)) {
    return "Names start with a letter or _ and use letters, numbers, _ and . only.";
  }
  if (
    /^[A-Za-z]{1,3}\d+$/.test(text) ||
    /^[Rr]\d*([Cc]\d*)?$/.test(text) ||
    /^[Cc]\d*$/.test(text) ||
    /^(true|false)$/i.test(text)
  ) {
    return `"${text}" looks like a cell address. Pick another name.`;
  }
  const lower = text.toLowerCase();
  if (taken.some((t) => t.toLowerCase() === lower)) {
    return `There is already a range named "${text}".`;
  }
  return null;
}

/** A sheet name as formulas write it: Data, or 'My data' when quoted. */
export function sheetRef(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) &&
    !/^[A-Za-z]{1,3}\d+$/.test(name)
    ? name
    : `'${name.replace(/'/g, "''")}'`;
}

const norm = (range: CellRange) => ({
  minRow: Math.min(range.start.row, range.end.row),
  maxRow: Math.max(range.start.row, range.end.row),
  minCol: Math.min(range.start.col, range.end.col),
  maxCol: Math.max(range.start.col, range.end.col),
});

/** "A1" or "A1:B3". */
export function rangeAddress(range: CellRange, absolute = false): string {
  const { minRow, maxRow, minCol, maxCol } = norm(range);
  const cell = (r: number, c: number) => {
    const text = cellAddressToString(r, c);
    return absolute ? text.replace(/^([A-Z]+)(\d+)$/, "$$$1$$$2") : text;
  };
  const a = cell(minRow, minCol);
  const b = cell(maxRow, maxCol);
  return a === b ? a : `${a}:${b}`;
}

/** What a name stands for, as a formula: Data!$A$1:$A$10. */
export function nameFormula(sheetName: string, range: CellRange): string {
  return `${sheetRef(sheetName)}!${rangeAddress(range, true)}`;
}

export function sameRange(a: CellRange, b: CellRange): boolean {
  const x = norm(a);
  const y = norm(b);
  return (
    x.minRow === y.minRow &&
    x.maxRow === y.maxRow &&
    x.minCol === y.minCol &&
    x.maxCol === y.maxCol
  );
}

/** Names follow inserted and deleted rows; a name whose cells are all deleted goes. */
export function shiftNames(
  names: NamedRange[],
  axis: Axis,
  at: number,
  count: number,
): NamedRange[] {
  return shiftRules(names, axis, at, count);
}

export interface WorkbookName extends NamedRange {
  sheetId: string;
  sheetName: string;
}

/** Every name in the workbook, sorted A to Z. */
export function workbookNames(workbook: Workbook): WorkbookName[] {
  const all: WorkbookName[] = [];
  for (const sheet of workbook.sheets) {
    for (const n of sheet.names ?? []) {
      all.push({ ...n, sheetId: sheet.id, sheetName: sheet.name });
    }
  }
  return all.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

/** The name called `text` (any case). */
export function findName(
  workbook: Workbook,
  text: string,
): WorkbookName | undefined {
  const lower = text.trim().toLowerCase();
  return workbookNames(workbook).find((n) => n.name.toLowerCase() === lower);
}
