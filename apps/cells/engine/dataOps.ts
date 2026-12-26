// Sort and filter on the active sheet (the Data menu, the context menu and
// the filter dropdowns all come through here).

import {
  Cell,
  CellRange,
  ColumnFilter,
  SheetFilter,
  colToLetter,
} from "./types";
import { store } from "./store";
import { selection } from "./selection";
import { formulaEngine } from "./formulas";
import { history } from "./history";
import { moveRowFormula } from "./formulaUtils";
import {
  cellHasContent,
  getDataBounds,
  normalizeRange,
  parseUserInput,
} from "./cellOps";
import {
  FilterCell,
  SortKey,
  SortValue,
  computeHiddenRows,
  currentRegion,
  detectHeaderRow,
  distinctColumnValues,
  sortOrder,
} from "./sortFilter";

/** The value a cell sorts by: a formula's result, otherwise what was typed. */
export function cellSortValue(row: number, col: number): SortValue {
  const cell = store.getCell(row, col);
  if (!cell) return null;
  return cell.formula && cell.computedValue !== undefined
    ? cell.computedValue
    : cell.value;
}

/** The text a cell shows on screen. */
export function cellDisplayText(
  row: number,
  col: number,
  options: { fill?: boolean } = {},
): string {
  const cell = store.getCell(row, col);
  if (!cell) return "";
  const format =
    cell.format?.numberFormat ??
    (cell.formula ? formulaEngine.getDateKind(row, col) : undefined);
  return formulaEngine.formatValue(
    cellSortValue(row, col) ?? null,
    format,
    options,
  );
}

function filterCell(row: number, col: number): FilterCell {
  return { value: cellSortValue(row, col), display: cellDisplayText(row, col) };
}

// Condition values are typed like cell input, so "10/29/2026" is a date
export function parseConditionNumber(text: string): number | null {
  const parsed = parseUserInput(text);
  return typeof parsed.value === "number" ? parsed.value : null;
}

/** The block of data around a cell (Ctrl+A style). */
export function getCurrentRegion(row: number, col: number): CellRange {
  const bounds = getDataBounds();
  return currentRegion(
    row,
    col,
    cellHasContent,
    Math.max(bounds.maxRow, row) + 1,
    Math.max(bounds.maxCol, col) + 1,
  );
}

/**
 * What a sort or a new filter applies to: the selection if it spans more
 * than one cell, otherwise the block of data around the active cell.
 */
export function targetRange(): CellRange {
  const range = selection.getEffectiveRange();
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  if (minRow !== maxRow || minCol !== maxCol) {
    // Whole rows/columns selected: stop at the data
    const bounds = getDataBounds();
    return {
      start: { row: minRow, col: minCol },
      end: {
        row: Math.min(maxRow, Math.max(bounds.maxRow, minRow)),
        col: Math.min(maxCol, Math.max(bounds.maxCol, minCol)),
      },
    };
  }
  return getCurrentRegion(minRow, minCol);
}

/** Whether the first row of a range looks like a header row. */
export function rangeHasHeader(range: CellRange): boolean {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const rowValues = (row: number) => {
    const values: SortValue[] = [];
    for (let col = minCol; col <= maxCol; col++) {
      values.push(cellSortValue(row, col));
    }
    return values;
  };
  const below: SortValue[][] = [];
  for (let row = minRow + 1; row <= Math.min(maxRow, minRow + 50); row++) {
    below.push(rowValues(row));
  }
  let bold = false;
  for (let col = minCol; col <= maxCol; col++) {
    if (store.getCell(minRow, col)?.format?.bold) bold = true;
  }
  return detectHeaderRow(rowValues(minRow), below, bold);
}

/** Label for a column in sort pickers: its header text, or "Column B". */
export function columnLabel(
  range: CellRange,
  col: number,
  hasHeader: boolean,
): string {
  const header = hasHeader
    ? cellDisplayText(normalizeRange(range).minRow, col)
    : "";
  return header || `Column ${colToLetter(col)}`;
}

/**
 * Sort the rows of a range by one or more columns, keeping each row's
 * cells together. Formulas move with their row: references to their own
 * row follow them, other references stay put. Undoable.
 */
export function sortRange(
  range: CellRange,
  keys: SortKey[],
  hasHeader: boolean,
): void {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const firstRow = hasHeader ? minRow + 1 : minRow;
  const count = maxRow - firstRow + 1;
  if (count < 2 || keys.length === 0) return;

  const rows: (Cell | undefined)[][] = [];
  for (let i = 0; i < count; i++) {
    const cells: (Cell | undefined)[] = [];
    for (let col = minCol; col <= maxCol; col++) {
      cells.push(store.getCell(firstRow + i, col));
    }
    rows.push(cells);
  }
  const order = sortOrder(
    count,
    (i, col) => cellSortValue(firstRow + i, col),
    keys,
  );
  if (order.every((from, to) => from === to)) return;

  const captured: CellRange = {
    start: { row: firstRow, col: minCol },
    end: { row: maxRow, col: maxCol },
  };
  history.startCapture(captured);
  const engineInput: {
    row: number;
    col: number;
    value: string | number | null;
  }[] = [];
  order.forEach((from, to) => {
    const fromRow = firstRow + from;
    const toRow = firstRow + to;
    rows[from].forEach((cell, i) => {
      const col = minCol + i;
      if (!cell) {
        engineInput.push({ row: toRow, col, value: null });
        store.restoreCell(toRow, col, undefined);
        return;
      }
      const formula = cell.formula
        ? moveRowFormula(cell.formula, fromRow, toRow)
        : undefined;
      engineInput.push({ row: toRow, col, value: formula ?? cell.value });
      store.restoreCell(toRow, col, { ...cell, formula });
    });
  });
  formulaEngine.setCellValues(engineInput);
  history.endCapture(captured);

  if (store.getFilter()) applyFilter();
  store.refresh();
}

/** Sort the selection (or the data around the active cell) by the active column. */
export function sortTargetRange(ascending: boolean): void {
  const range = targetRange();
  const col = Math.min(
    Math.max(selection.getActiveCell().col, range.start.col),
    range.end.col,
  );
  sortRange(range, [{ col, ascending }], rangeHasHeader(range));
}

/**
 * Data > Sort sheet: every row below the frozen rows, by one column. With
 * nothing frozen, a first row that looks like a header stays on top.
 */
export function sortSheet(col: number, ascending: boolean): void {
  const bounds = getDataBounds();
  const frozenRows = store.getFrozen().rows;
  if (bounds.maxRow <= frozenRows) return;
  const range: CellRange = {
    start: { row: frozenRows, col: 0 },
    end: { row: bounds.maxRow, col: Math.max(bounds.maxCol, col) },
  };
  const hasHeader = frozenRows === 0 && rangeHasHeader(range);
  sortRange(range, [{ col, ascending }], hasHeader);
}

// ---- Filters ----

/** Data > Create a filter, on the selection or the data around the active cell. */
/** Run a view change (filter, freeze) as one undo step on the active tab. */
function undoable(change: () => void): void {
  history.recordSheets([store.getActiveSheet().id], change, {
    rebuild: false,
  });
}

/** View > Freeze: keep rows/columns on screen. Undoable. */
export function freeze(rows: number, cols: number): void {
  undoable(() => store.setFrozen(rows, cols));
}

export function createFilter(range: CellRange = targetRange()): void {
  undoable(() => setNewFilter(range));
}

function setNewFilter(range: CellRange): void {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  store.setFilter({
    range: {
      start: { row: minRow, col: minCol },
      end: { row: maxRow, col: maxCol },
    },
    columns: {},
    hiddenRows: [],
  });
}

export function removeFilter(): void {
  undoable(() => store.setFilter(undefined));
}

/**
 * Re-run the filter's criteria (they only hide rows when applied, so an
 * edit doesn't make the row under the cursor vanish). Data added right
 * below the range is taken in, like Google Sheets.
 */
export function applyFilter(
  filter: SheetFilter | undefined = store.getFilter(),
): void {
  if (!filter) return;
  const range = {
    start: { ...filter.range.start },
    end: { ...filter.range.end },
  };
  const rowHasData = (row: number) => {
    for (let col = range.start.col; col <= range.end.col; col++) {
      if (cellHasContent(row, col)) return true;
    }
    return false;
  };
  while (rowHasData(range.end.row + 1)) range.end.row++;

  store.setFilter({
    ...filter,
    range,
    hiddenRows: computeHiddenRows(
      range,
      filter.columns,
      filterCell,
      parseConditionNumber,
    ),
  });
}

/** Set (or clear, with undefined) one column's criteria and re-apply. */
export function setColumnFilter(
  col: number,
  criteria: ColumnFilter | undefined,
): void {
  const filter = store.getFilter();
  if (!filter) return;
  const columns = { ...filter.columns };
  if (criteria && (criteria.hiddenValues?.length || criteria.condition)) {
    columns[col] = criteria;
  } else {
    delete columns[col];
  }
  undoable(() => applyFilter({ ...filter, columns }));
}

/** Values for a column's "Filter by values" list. */
export function filterColumnValues(col: number): FilterCell[] {
  const filter = store.getFilter();
  if (!filter) return [];
  return distinctColumnValues(
    filter.range,
    col,
    filter.columns,
    filterCell,
    parseConditionNumber,
  );
}

/** Sort the filter's data rows (the header stays on top) by one column. */
export function sortFilterColumn(col: number, ascending: boolean): void {
  const filter = store.getFilter();
  if (!filter) return;
  sortRange(filter.range, [{ col, ascending }], true);
}
