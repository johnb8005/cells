// Edit > Find and replace across the workbook: finding matches, stepping
// through them, and replacing (one undo step per replace).

import type { Cell, CellRange, Sheet } from "./types";
import { parseCellKey } from "./types";
import { store } from "./store";
import { selection } from "./selection";
import { formulaEngine } from "./formulas";
import { history } from "./history";
import { editableText, normalizeRange, parseUserInput } from "./cellOps";
import {
  type FindOptions,
  type MatchPosition,
  compareMatches,
  replaceText,
  searchPattern,
  stepMatch,
  textMatches,
} from "./findReplace";

export type FindScope = "all" | "sheet" | "range";

export interface FindMatch extends MatchPosition {
  sheetId: string;
}

export interface FindQuery {
  text: string;
  options: FindOptions;
  scope: FindScope;
  /** For scope "range": the cells searched (on the sheet `rangeSheetId`) */
  range?: CellRange;
  rangeSheetId?: string;
}

/** What a cell shows on screen, on any sheet. */
function shownText(sheet: Sheet, cell: Cell, row: number, col: number): string {
  const value = cell.formula ? cell.computedValue : cell.value;
  const format =
    cell.format?.numberFormat ??
    (cell.formula ? formulaEngine.getDateKind(row, col, sheet.id) : undefined);
  return formulaEngine.formatValue(value ?? null, format);
}

function sheetsInScope(query: FindQuery): Sheet[] {
  const workbook = store.getWorkbook();
  if (query.scope === "all") return workbook.sheets;
  const id =
    query.scope === "range"
      ? (query.rangeSheetId ?? workbook.activeSheetId)
      : workbook.activeSheetId;
  return workbook.sheets.filter((s) => s.id === id);
}

function inRange(query: FindQuery, row: number, col: number): boolean {
  if (query.scope !== "range" || !query.range) return true;
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(query.range);
  return row >= minRow && row <= maxRow && col >= minCol && col <= maxCol;
}

function cellMatches(
  sheet: Sheet,
  cell: Cell,
  row: number,
  col: number,
  pattern: RegExp,
  options: FindOptions,
): boolean {
  if (options.formulas && cell.formula && textMatches(cell.formula, pattern)) {
    return true;
  }
  return textMatches(shownText(sheet, cell, row, col), pattern);
}

/** Every matching cell, in reading order. */
export function findMatches(query: FindQuery): FindMatch[] {
  const pattern = searchPattern(query.text, query.options);
  if (!pattern) return [];
  const workbook = store.getWorkbook();
  const matches: FindMatch[] = [];
  for (const sheet of sheetsInScope(query)) {
    const sheetIndex = workbook.sheets.indexOf(sheet);
    sheet.cells.forEach((cell, key) => {
      const { row, col } = parseCellKey(key);
      if (!inRange(query, row, col)) return;
      if (cellMatches(sheet, cell, row, col, pattern, query.options)) {
        matches.push({ sheetId: sheet.id, sheetIndex, row, col });
      }
    });
  }
  return matches.sort(compareMatches);
}

/** The cell's contents after replacing, or null when nothing changes. */
function replacedCell(
  cell: Cell,
  pattern: RegExp,
  replacement: string,
  options: FindOptions,
): Cell | null {
  // A formula is only changed when searching formulas; its result can't be
  if (cell.formula && !options.formulas) return null;
  const before = editableText(cell);
  const after = replaceText(before, pattern, replacement, options);
  if (after === before) return null;
  const data = parseUserInput(after);
  const format =
    data.format?.numberFormat && !cell.format?.numberFormat
      ? { ...cell.format, ...data.format }
      : cell.format;
  if (data.formula) return { value: null, formula: data.formula, format };
  return { value: data.value ?? null, format };
}

/** Write replaced cells and rebuild the engine, as one undo step. */
function writeCells(changes: { match: FindMatch; cell: Cell }[]): void {
  if (changes.length === 0) return;
  const sheetIds = [...new Set(changes.map((c) => c.match.sheetId))];
  const workbook = store.getWorkbook();
  history.recordSheets(sheetIds, () => {
    for (const { match, cell } of changes) {
      const sheet = workbook.sheets.find((s) => s.id === match.sheetId)!;
      const key = `${match.row},${match.col}`;
      if (cell.value === null && !cell.formula && !cell.format) {
        sheet.cells.delete(key);
      } else {
        sheet.cells.set(key, cell);
      }
    }
    formulaEngine.loadWorkbook();
  });
}

/** Replace in one matched cell. Returns whether it changed. */
export function replaceMatch(
  query: FindQuery,
  match: FindMatch,
  replacement: string,
): boolean {
  const pattern = searchPattern(query.text, query.options);
  const cell = store.getCell(match.row, match.col, match.sheetId);
  if (!pattern || !cell) return false;
  const replaced = replacedCell(cell, pattern, replacement, query.options);
  if (!replaced) return false;
  writeCells([{ match, cell: replaced }]);
  return true;
}

/** Replace in every match. Returns how many cells changed. */
export function replaceAll(query: FindQuery, replacement: string): number {
  const pattern = searchPattern(query.text, query.options);
  if (!pattern) return 0;
  const changes: { match: FindMatch; cell: Cell }[] = [];
  for (const match of findMatches(query)) {
    const cell = store.getCell(match.row, match.col, match.sheetId);
    const replaced =
      cell && replacedCell(cell, pattern, replacement, query.options);
    if (replaced) changes.push({ match, cell: replaced });
  }
  writeCells(changes);
  return changes.length;
}

/** Select a match, switching to its tab. */
export function goToMatch(match: FindMatch): void {
  if (store.getWorkbook().activeSheetId !== match.sheetId) {
    store.setActiveSheet(match.sheetId);
  }
  selection.setActiveCell(match.row, match.col);
}

/** The match after (or before) the active cell, wrapping around. */
export function nextMatch(
  matches: FindMatch[],
  forward: boolean,
): FindMatch | undefined {
  const workbook = store.getWorkbook();
  const active = selection.getActiveCell();
  const from = {
    sheetIndex: workbook.sheets.findIndex(
      (s) => s.id === workbook.activeSheetId,
    ),
    row: active.row,
    col: active.col,
  };
  return stepMatch(matches, from, forward);
}

// ---- The find panel's state, shared with the grid for highlighting ----

type Listener = () => void;

class FindPanelState {
  open = false;
  showReplace = false;
  /** Bumped by show(), so the panel focuses its search field */
  focusRequest = 0;
  private highlighted = new Set<string>();
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }

  /** Ctrl+F opens the find bar, Ctrl+H the replace fields too. */
  show(replace: boolean): void {
    this.open = true;
    this.showReplace = replace || this.showReplace;
    this.focusRequest++;
    this.notify();
  }

  toggleReplace(): void {
    this.showReplace = !this.showReplace;
    this.notify();
  }

  close(): void {
    this.open = false;
    this.showReplace = false;
    this.highlighted.clear();
    this.notify();
  }

  setHighlights(matches: FindMatch[]): void {
    this.highlighted = new Set(
      matches.map((m) => `${m.sheetId}:${m.row},${m.col}`),
    );
    this.notify();
  }

  isHighlighted(sheetId: string, row: number, col: number): boolean {
    return (
      this.highlighted.size > 0 &&
      this.highlighted.has(`${sheetId}:${row},${col}`)
    );
  }
}

export const findPanel = new FindPanelState();
