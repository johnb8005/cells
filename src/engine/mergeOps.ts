// Merging cells and wrapping text on the active sheet (toolbar buttons come
// through here). Each change is one undo step.

import type { CellRange } from "./types";
import { cellKey } from "./types";
import { store } from "./store";
import { selection } from "./selection";
import { formulaEngine } from "./formulas";
import { history } from "./history";
import { cellHasContent, normalizeRange } from "./cellOps";
import {
  type MergeMode,
  isSingleCell,
  mergeRanges,
  normalized,
  overlaps,
} from "./merges";
import { fitRowsToWrappedText } from "./wrapText";

/** Whether merging would throw away values other than the top-left ones. */
export function mergeLosesData(
  range: CellRange,
  mode: MergeMode = "all",
): boolean {
  return mergeRanges(range, mode).some((m) => {
    for (let row = m.start.row; row <= m.end.row; row++) {
      for (let col = m.start.col; col <= m.end.col; col++) {
        if (row === m.start.row && col === m.start.col) continue;
        if (cellHasContent(row, col)) return true;
      }
    }
    return false;
  });
}

/**
 * Merge the range into one cell (or one per row / column). Only each
 * merge's top-left cell keeps its value and format; merges it overlaps are
 * replaced.
 */
export function mergeCells(range: CellRange, mode: MergeMode = "all"): void {
  const merges = mergeRanges(range, mode);
  if (merges.length === 0) return;
  const sheet = store.getActiveSheet();
  const area = normalized(range);
  history.recordSheets([sheet.id], () => {
    const kept = store.getMerges().filter((m) => !overlaps(m, area));
    for (const m of merges) {
      for (let row = m.start.row; row <= m.end.row; row++) {
        for (let col = m.start.col; col <= m.end.col; col++) {
          if (row === m.start.row && col === m.start.col) continue;
          sheet.cells.delete(cellKey(row, col));
        }
      }
    }
    store.setMerges([...kept, ...merges]);
    formulaEngine.loadWorkbook();
  });
  selection.setSelection(area);
}

/** Split every merged cell the range touches. */
export function unmergeCells(range: CellRange): void {
  const area = normalized(range);
  const merges = store.getMerges();
  if (!merges.some((m) => overlaps(m, area))) return;
  history.recordSheets(
    [store.getActiveSheet().id],
    () => store.setMerges(merges.filter((m) => !overlaps(m, area))),
    { rebuild: false },
  );
}

/** Whether the range holds (or is part of) a merged cell. */
export function rangeHasMerge(range: CellRange): boolean {
  const area = normalized(range);
  return store.getMerges().some((m) => overlaps(m, area));
}

/** Whether the range is exactly one merged cell (the toolbar shows "on"). */
export function isMergedRange(range: CellRange): boolean {
  const area = normalized(range);
  return (
    !isSingleCell(area) &&
    store
      .getMerges()
      .some(
        (m) =>
          m.start.row === area.start.row &&
          m.start.col === area.start.col &&
          m.end.row === area.end.row &&
          m.end.col === area.end.col,
      )
  );
}

/** Turn wrapping on or off for a range, fitting row heights. Undoable. */
export function setWrap(range: CellRange, wrap: boolean): void {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const sheet = store.getActiveSheet();
  history.recordSheets(
    [sheet.id],
    () => {
      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          const key = cellKey(row, col);
          const cell = sheet.cells.get(key);
          if (!wrap && !cell?.format?.wrap) continue;
          const format = { ...cell?.format, wrap: wrap || undefined };
          if (!wrap) delete format.wrap;
          sheet.cells.set(key, { ...(cell ?? { value: null }), format });
        }
      }
      const rows = new Set<number>();
      for (let row = minRow; row <= maxRow; row++) rows.add(row);
      fitRowsToWrappedText(rows, true);
      store.refresh();
    },
    { rebuild: false },
  );
}
