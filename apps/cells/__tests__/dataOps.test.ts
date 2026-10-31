import { beforeEach, describe, expect, test } from "bun:test";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import {
  applyFilter,
  createFilter,
  filterColumnValues,
  rangeHasHeader,
  removeFilter,
  setColumnFilter,
  sortRange,
  sortSheet,
} from "../engine/dataOps";
import { cellKey, type CellRange } from "../engine/types";
import { deleteRows, insertColumns, insertRows } from "../engine/structureOps";

// Sorting and filtering through the store and the formula engine (the test
// preload loads the IronCalc WASM).

const TABLE: (string | number)[][] = [
  ["Name", "Region", "Units"],
  ["Cleo", "East", 7],
  ["Ava", "North", 2],
  ["Ben", "West", 16],
  ["Dan", "North", 21],
];

async function load(rows: (string | number)[][]) {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  rows.forEach((cells, row) =>
    cells.forEach((value, col) =>
      typeof value === "string" && value.startsWith("=")
        ? store.setCell(row, col, null, value)
        : store.setCell(row, col, value),
    ),
  );
  formulaEngine.loadWorkbook();
}

const column = (col: number, from = 0, to = 4) =>
  Array.from(
    { length: to - from + 1 },
    (_, i) => store.getCell(from + i, col)?.value ?? null,
  );

const TABLE_RANGE: CellRange = {
  start: { row: 0, col: 0 },
  end: { row: 4, col: 2 },
};

describe("sortRange", () => {
  beforeEach(() => load(TABLE));

  test("detects the header row", () => {
    expect(rangeHasHeader(TABLE_RANGE)).toBe(true);
  });

  test("sorts rows below the header, keeping each row together", () => {
    sortRange(TABLE_RANGE, [{ col: 2, ascending: false }], true);
    expect(column(0)).toEqual(["Name", "Dan", "Ben", "Cleo", "Ava"]);
    expect(column(1)).toEqual(["Region", "North", "West", "East", "North"]);
  });

  test("multi-column sort", () => {
    sortRange(
      TABLE_RANGE,
      [
        { col: 1, ascending: true },
        { col: 2, ascending: false },
      ],
      true,
    );
    expect(column(0)).toEqual(["Name", "Cleo", "Dan", "Ava", "Ben"]);
  });

  test("keeps formats and moves formulas with their row", async () => {
    await load(
      TABLE.map((row, i) => [...row, i === 0 ? "Double" : `=C${i + 1}*2`]),
    );
    store.setCellFormat(2, 0, { bold: true });
    sortRange(
      { start: { row: 0, col: 0 }, end: { row: 4, col: 3 } },
      [{ col: 0, ascending: true }],
      true,
    );
    // Ava (was row 3) is first after the header, with her own formula
    expect(store.getCell(1, 0)?.value).toBe("Ava");
    expect(store.getCell(1, 0)?.format?.bold).toBe(true);
    expect(store.getCell(1, 3)?.formula).toBe("=C2*2");
    expect(column(3, 1)).toEqual([null, null, null, null]);
    expect(
      [1, 2, 3, 4].map((row) => store.getCell(row, 3)?.computedValue),
    ).toEqual([4, 32, 14, 42]);
  });

  test("sorts by formula results", async () => {
    await load(
      TABLE.map((row, i) => [...row, i === 0 ? "Neg" : `=-C${i + 1}`]),
    );
    sortRange(
      { start: { row: 0, col: 0 }, end: { row: 4, col: 3 } },
      [{ col: 3, ascending: true }],
      true,
    );
    expect(column(0)).toEqual(["Name", "Dan", "Ben", "Cleo", "Ava"]);
  });

  test("undo puts formula results back too", async () => {
    await load(
      TABLE.map((row, i) => [...row, i === 0 ? "Double" : `=C${i + 1}*2`]),
    );
    sortRange(
      { start: { row: 0, col: 0 }, end: { row: 4, col: 3 } },
      [{ col: 2, ascending: false }],
      true,
    );
    history.undo();
    expect(
      [1, 2, 3, 4].map((row) => store.getCell(row, 3)?.computedValue),
    ).toEqual([14, 4, 32, 42]);
  });

  test("is one undo step", () => {
    sortRange(TABLE_RANGE, [{ col: 0, ascending: true }], true);
    expect(column(0)).toEqual(["Name", "Ava", "Ben", "Cleo", "Dan"]);
    history.undo();
    expect(column(0)).toEqual(["Name", "Cleo", "Ava", "Ben", "Dan"]);
  });

  test("sort sheet skips frozen rows", () => {
    store.setFrozen(1, 0);
    sortSheet(0, false);
    expect(column(0)).toEqual(["Name", "Dan", "Cleo", "Ben", "Ava"]);
  });

  test("sort sheet keeps a detected header on top", () => {
    sortSheet(2, true);
    expect(column(0)).toEqual(["Name", "Ava", "Cleo", "Ben", "Dan"]);
  });
});

describe("filters", () => {
  beforeEach(async () => {
    await load(TABLE);
    selection.setActiveCell(0, 0);
  });

  test("create a filter on the data around the active cell", () => {
    createFilter();
    expect(store.getFilter()?.range).toEqual(TABLE_RANGE);
  });

  test("unticking a value hides its rows, and only those", () => {
    createFilter();
    setColumnFilter(1, { hiddenValues: ["North"] });
    expect(store.getFilter()?.hiddenRows).toEqual([2, 4]);
    expect(store.isRowHidden(2)).toBe(true);
    expect(store.getRowHeight(2)).toBe(0);
    expect(store.isRowHidden(1)).toBe(false);
  });

  test("conditions and values combine", () => {
    createFilter();
    setColumnFilter(2, { condition: { type: "gt", value: "5" } });
    expect(store.getFilter()?.hiddenRows).toEqual([2]);
    expect(filterColumnValues(1).map((v) => v.display)).toEqual([
      "East",
      "North",
      "West",
    ]);
  });

  test("clearing criteria shows everything again", () => {
    createFilter();
    setColumnFilter(1, { hiddenValues: ["North"] });
    setColumnFilter(1, undefined);
    expect(store.getFilter()?.hiddenRows).toEqual([]);
  });

  test("arrow keys skip hidden rows", () => {
    createFilter();
    setColumnFilter(1, { hiddenValues: ["North"] });
    selection.setActiveCell(1, 0);
    selection.moveActiveCell(1, 0);
    expect(selection.getActiveCell().row).toBe(3);
  });

  test("rows typed right below the range join the filter", () => {
    createFilter();
    store.setCell(5, 0, "Eve");
    applyFilter();
    expect(store.getFilter()?.range.end.row).toBe(5);
  });

  test("inserting and deleting rows moves the filter", () => {
    createFilter();
    setColumnFilter(1, { hiddenValues: ["North"] });
    insertRows(0);
    expect(store.getFilter()?.range.start.row).toBe(1);
    expect(store.getFilter()?.hiddenRows).toEqual([3, 5]);
    deleteRows(3);
    expect(store.getFilter()?.hiddenRows).toEqual([4]);
    expect(store.getFilter()?.range.end.row).toBe(4);
    // Deleting the header row removes the filter
    deleteRows(1);
    expect(store.getFilter()).toBeUndefined();
  });

  test("criteria move with their column", () => {
    createFilter();
    setColumnFilter(2, { condition: { type: "gt", value: "5" } });
    insertColumns(0);
    expect(Object.keys(store.getFilter()!.columns)).toEqual(["3"]);
    expect(store.getFilter()?.range.start.col).toBe(1);
  });

  test("remove filter", () => {
    createFilter();
    removeFilter();
    expect(store.getFilter()).toBeUndefined();
  });

  test("sorting re-applies the filter", () => {
    createFilter();
    setColumnFilter(1, { hiddenValues: ["North"] });
    sortRange(TABLE_RANGE, [{ col: 0, ascending: true }], true);
    // Ava and Dan (North) are now rows 1 and 4
    expect(store.getFilter()?.hiddenRows).toEqual([1, 4]);
  });
});

describe("frozen panes", () => {
  beforeEach(() => load(TABLE));

  test("are stored per sheet", () => {
    store.setFrozen(1, 2);
    expect(store.getFrozen()).toEqual({ rows: 1, cols: 2 });
    store.addSheet("Two");
    expect(store.getFrozen()).toEqual({ rows: 0, cols: 0 });
    store.setActiveSheet(store.getWorkbook().sheets[0].id);
    expect(store.getFrozen()).toEqual({ rows: 1, cols: 2 });
    expect(store.getActiveSheet().cells.has(cellKey(0, 0))).toBe(true);
  });
});
