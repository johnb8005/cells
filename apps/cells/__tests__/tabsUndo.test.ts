import { beforeEach, describe, expect, test } from "bun:test";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { selection } from "../engine/selection";
import { formulaEngine } from "../engine/formulas";
import { addSheet, moveSheet } from "../engine/sheetOps";
import {
  createFilter,
  freeze,
  removeFilter,
  setColumnFilter,
} from "../engine/dataOps";

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  const rows: (string | number)[][] = [
    ["Name", "Units"],
    ["Ava", 2],
    ["Ben", 16],
  ];
  rows.forEach((cells, row) =>
    cells.forEach((value, col) => store.setCell(row, col, value)),
  );
  formulaEngine.loadWorkbook();
  selection.setActiveCell(0, 0);
}

const names = () => store.getWorkbook().sheets.map((s) => s.name);

describe("reordering tabs", () => {
  beforeEach(load);

  test("moves a tab, keeps cross-sheet formulas working, undoes", () => {
    addSheet("Report");
    store.setCell(0, 0, null, "=Sheet1!B3*2");
    addSheet("Notes");
    formulaEngine.loadWorkbook();
    const report = store.getWorkbook().sheets[1].id;
    moveSheet(report, 0);
    expect(names()).toEqual(["Report", "Sheet1", "Notes"]);
    // The engine follows the new order
    expect(store.getCell(0, 0, report)?.computedValue).toBe(32);
    store.setActiveSheet(store.getWorkbook().sheets[1].id);
    formulaEngine.setCellValue(2, 1, 20);
    expect(store.getCell(0, 0, report)?.computedValue).toBe(40);
    formulaEngine.setCellValue(2, 1, 16);
    moveSheet(report, 2);
    expect(names()).toEqual(["Sheet1", "Notes", "Report"]);
    history.undo();
    expect(names()).toEqual(["Report", "Sheet1", "Notes"]);
    history.undo();
    expect(names()).toEqual(["Sheet1", "Report", "Notes"]);
    history.redo();
    expect(names()).toEqual(["Report", "Sheet1", "Notes"]);
  });

  test("moving a tab onto its own place does nothing", () => {
    addSheet("Two");
    moveSheet(store.getActiveSheet().id, 1);
    expect(history.canUndo()).toBe(false);
  });
});

describe("undo for view changes", () => {
  beforeEach(load);

  test("freezing is undoable", () => {
    freeze(1, 0);
    freeze(2, 1);
    history.undo();
    expect(store.getFrozen()).toEqual({ rows: 1, cols: 0 });
    history.undo();
    expect(store.getFrozen()).toEqual({ rows: 0, cols: 0 });
    history.redo();
    expect(store.getFrozen()).toEqual({ rows: 1, cols: 0 });
  });

  test("creating, changing and removing a filter are undoable", () => {
    createFilter();
    setColumnFilter(0, { hiddenValues: ["Ava"] });
    expect(store.getFilter()?.hiddenRows).toEqual([1]);
    removeFilter();
    expect(store.getFilter()).toBeUndefined();
    history.undo();
    expect(store.getFilter()?.hiddenRows).toEqual([1]);
    history.undo();
    expect(store.getFilter()?.hiddenRows).toEqual([]);
    expect(store.isRowHidden(1)).toBe(false);
    history.undo();
    expect(store.getFilter()).toBeUndefined();
  });
});
