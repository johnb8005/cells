// Insert > Link (Ctrl+K) on the active sheet: add, change, remove and open
// cell links. Each change is one undo step.

import type { Cell, CellRange } from "./types";
import { store } from "./store";
import { history } from "./history";
import { applyCellData, normalizeRange, parseUserInput } from "./cellOps";
import { formulaEngine } from "./formulas";
import { isInternalLink, normalizeLink } from "./links";
import { findName } from "./names";
import { goTo, parseReference } from "./nameOps";

export function linkAt(row: number, col: number): string | undefined {
  return store.getCell(row, col)?.format?.link;
}

/** The text a cell shows (for the link dialog's "Text"). */
export function cellText(row: number, col: number): string {
  const cell = store.getCell(row, col);
  if (!cell) return "";
  const raw =
    cell.formula && cell.computedValue !== undefined
      ? cell.computedValue
      : cell.value;
  return formulaEngine.formatValue(raw, cell.format?.numberFormat);
}

/**
 * What the link dialog's address means, or why it can't be used. A cell
 * or a named range of this workbook may be typed with or without "#".
 */
export function parseLinkInput(text: string): string | { error: string } {
  const t = text.trim();
  if (!t) return { error: "Type a web address, an email address or a cell." };
  const place = t.replace(/^#/, "");
  if (parseReference(place) || findName(store.getWorkbook(), place)) {
    return `#${place}`;
  }
  if (isInternalLink(t)) {
    return { error: `There is no cell or named range "${place}".` };
  }
  return (
    normalizeLink(t) ?? {
      error: "That isn't a web address, an email address or a cell.",
    }
  );
}

/**
 * Link a cell (one undo step). `text` replaces what the cell shows when
 * given and different; an empty cell shows the address.
 */
export function setLink(
  row: number,
  col: number,
  link: string,
  text?: string,
): void {
  const range: CellRange = { start: { row, col }, end: { row, col } };
  const shown = cellText(row, col);
  const newText =
    text?.trim() ||
    (shown
      ? undefined
      : isInternalLink(link)
        ? link.slice(1)
        : link.replace(/^mailto:/i, ""));
  history.startCapture(range);
  if (newText !== undefined && newText !== shown) {
    // The text goes in like typed text (a number stays a number), but
    // never as a formula
    const data = parseUserInput(newText);
    const cell = store.getCell(row, col);
    applyCellData(row, col, {
      value: data.formula ? newText : (data.value ?? newText),
      format: { ...data.format, ...cell?.format },
    });
  }
  store.setCellFormat(row, col, { link });
  history.endCapture(range);
}

/** Right-click > Remove link: the text stays, the link goes. */
export function removeLinks(range: CellRange): void {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  history.startCapture(range);
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const cell = store.getCell(row, col);
      if (!cell?.format?.link) continue;
      const { link: _link, ...format } = cell.format;
      const next: Cell = { ...cell, format };
      if (!Object.keys(format).length) delete next.format;
      store.restoreCell(row, col, next);
    }
  }
  history.endCapture(range);
}

export function hasLinksIn(range: CellRange): boolean {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      if (linkAt(row, col)) return true;
    }
  }
  return false;
}

/** Follow a link: a place in the workbook, or a new browser tab. */
export function openLink(link: string): void {
  if (isInternalLink(link)) {
    const place = link.slice(1);
    const named = findName(store.getWorkbook(), place);
    const target = named
      ? { sheetId: named.sheetId, range: named.range }
      : parseReference(place);
    if (target) goTo(target.sheetId, target.range);
    return;
  }
  window.open(link, "_blank", "noopener,noreferrer");
}
