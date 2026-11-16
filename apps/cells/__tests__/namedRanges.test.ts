import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import { nameError, nameFormula, sheetRef, shiftNames } from "../engine/names";
import {
  defineName,
  deleteName,
  getNames,
  nameBoxEnter,
  nameOfRange,
  updateName,
} from "../engine/nameOps";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { selection } from "../engine/selection";
import { formulaEngine } from "../engine/formulas";
import { addSheet, renameSheet } from "../engine/sheetOps";
import { deleteRows, insertRows } from "../engine/structureOps";
import {
  importDefinedNames,
  importWorksheet,
  writeDefinedNames,
  writeWorksheet,
} from "../engine/xlsx";
import type { CellRange } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

describe("names", () => {
  test("follow Excel's rules", () => {
    expect(nameError("Sales")).toBeNull();
    expect(nameError("_tax.rate")).toBeNull();
    expect(nameError("Q1_2026")).toBeNull();
    expect(nameError("")).not.toBeNull();
    expect(nameError("my sales")).toContain("spaces");
    expect(nameError("1st")).not.toBeNull();
    expect(nameError("A1")).toContain("cell address");
    expect(nameError("xfd10")).toContain("cell address");
    expect(nameError("R1C1")).toContain("cell address");
    expect(nameError("TRUE")).not.toBeNull();
    expect(nameError("sales", ["Sales"])).toContain("already");
  });

  test("point at their tab with absolute references", () => {
    expect(nameFormula("Data", R(1, 0, 9, 0))).toBe("Data!$A$2:$A$10");
    expect(nameFormula("My data", R(0, 1, 0, 1))).toBe("'My data'!$B$1");
    expect(sheetRef("Bob's")).toBe("'Bob''s'");
  });

  test("move with inserted rows and go when all their rows are deleted", () => {
    const names = [
      { name: "A", range: R(2, 0, 4, 0) },
      { name: "B", range: R(6, 0, 6, 0) },
    ];
    expect(shiftNames(names, "row", 0, 2)).toEqual([
      { name: "A", range: R(4, 0, 6, 0) },
      { name: "B", range: R(8, 0, 8, 0) },
    ]);
    expect(shiftNames(names, "row", 6, -1)).toEqual([names[0]]);
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  store.setCell(0, 0, 10);
  store.setCell(1, 0, 20);
  store.setCell(2, 0, 30);
  store.setCell(0, 2, null, "=SUM(Sales)");
  formulaEngine.loadWorkbook();
}

const c1 = () => store.getCell(0, 2)?.computedValue;

describe("in the workbook", () => {
  beforeEach(load);

  test("defining a name makes formulas that use it work; undo and delete", () => {
    expect(c1()).toBe("#NAME?");
    expect(defineName("Sales", R(0, 0, 2, 0))).toBeNull();
    expect(c1()).toBe(60);
    expect(getNames().map((n) => n.name)).toEqual(["Sales"]);
    expect(nameOfRange(R(2, 0, 0, 0))).toBe("Sales");

    expect(defineName("sales", R(0, 0, 0, 0))).toContain("already");
    expect(defineName("B2", R(0, 0, 0, 0))).toContain("cell address");

    history.undo();
    expect(getNames()).toEqual([]);
    expect(c1()).toBe("#NAME?");
    history.redo();
    expect(c1()).toBe(60);

    deleteName("SALES");
    expect(store.getActiveSheet().names).toBeUndefined();
    expect(c1()).toBe("#NAME?");
  });

  test("renaming rewrites formulas; changing the range recalculates", () => {
    defineName("Sales", R(0, 0, 2, 0));
    expect(updateName("Sales", "Revenue", R(0, 0, 2, 0))).toBeNull();
    expect(store.getCell(0, 2)?.formula).toBe("=SUM(Revenue)");
    expect(c1()).toBe(60);
    expect(updateName("Revenue", "Revenue", R(0, 0, 1, 0))).toBeNull();
    expect(c1()).toBe(30);
    history.undo();
    history.undo();
    expect(store.getCell(0, 2)?.formula).toBe("=SUM(Sales)");
    expect(c1()).toBe(60);
  });

  test("names work across tabs, follow inserted rows and tab renames", () => {
    defineName("Sales", R(0, 0, 2, 0));
    const first = store.getActiveSheet().id;
    addSheet("Summary");
    store.setCell(0, 0, null, "=SUM(Sales)*2");
    formulaEngine.loadWorkbook();
    expect(store.getCell(0, 0)?.computedValue).toBe(120);

    store.setActiveSheet(first);
    insertRows(0, 2);
    expect(getNames()[0].range).toEqual(R(2, 0, 4, 0));
    expect(c1()).toBeUndefined(); // the formula moved down with its row
    expect(store.getCell(2, 2)?.computedValue).toBe(60);

    expect(renameSheet(first, "Data 2026")).toBeNull();
    formulaEngine.loadWorkbook();
    expect(store.getCell(2, 2)?.computedValue).toBe(60);

    deleteRows(2, 3);
    expect(getNames()).toEqual([]);
  });

  test("the Name Box goes to names and addresses, and names the selection", () => {
    selection.setSelection(R(0, 0, 2, 0));
    expect(nameBoxEnter("Sales")).toBeNull();
    expect(c1()).toBe(60);

    expect(nameBoxEnter("D7")).toBeNull();
    expect(selection.getActiveCell()).toEqual({ row: 6, col: 3 });
    expect(nameBoxEnter("sales")).toBeNull();
    expect(selection.getEffectiveRange()).toEqual(R(0, 0, 2, 0));

    addSheet("Other");
    expect(nameBoxEnter("Sheet1!B2:C3")).toBeNull();
    expect(store.getActiveSheet().name).toBe("Sheet1");
    expect(selection.getEffectiveRange()).toEqual(R(1, 1, 2, 2));
    expect(nameBoxEnter("Nope!A1")).toContain("isn't a cell");
    expect(nameBoxEnter("my range")).toContain("spaces");
  });

  test("a saved workbook keeps its names", async () => {
    defineName("Sales", R(0, 0, 2, 0));
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    writeDefinedNames(workbook, store.getWorkbook().sheets);
    const buffer = await workbook.xlsx.writeBuffer();

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    expect(loaded.definedNames.model).toEqual([
      { name: "Sales", ranges: ["Sheet1!$A$1:$A$3"] },
    ]);
    store.reset();
    importWorksheet(loaded.worksheets[0]);
    importDefinedNames(
      loaded,
      new Map([["Sheet1", store.getActiveSheet().id]]),
    );
    formulaEngine.loadWorkbook();
    expect(getNames().map((n) => [n.name, n.range])).toEqual([
      ["Sales", R(0, 0, 2, 0)],
    ]);
    expect(c1()).toBe(60);
  });
});
