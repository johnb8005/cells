import { beforeEach, describe, expect, test } from "bun:test";
import {
  shiftFormula,
  shiftFrozen,
  shiftSpan,
  type StructureChange,
} from "../engine/structure";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { addSheet, renameSheet } from "../engine/sheetOps";
import {
  deleteColumns,
  deleteRows,
  insertColumns,
  insertRows,
} from "../engine/structureOps";
import { createFilter, setColumnFilter } from "../engine/dataOps";

const rows = (
  at: number,
  count: number,
  sheet = "Sheet1",
): StructureChange => ({
  sheet,
  axis: "row",
  at,
  count,
});
const cols = (
  at: number,
  count: number,
  sheet = "Sheet1",
): StructureChange => ({
  sheet,
  axis: "col",
  at,
  count,
});
const on1 = (formula: string, change: StructureChange) =>
  shiftFormula(formula, change, "Sheet1");

describe("shiftSpan", () => {
  test("inserting inside a span grows it, after it leaves it alone", () => {
    expect(shiftSpan(2, 5, 3, 2)).toEqual([2, 7]);
    expect(shiftSpan(2, 5, 6, 2)).toEqual([2, 5]);
    expect(shiftSpan(2, 5, 2, 1)).toEqual([3, 6]);
  });

  test("deleting part of a span shrinks it, all of it gives null", () => {
    expect(shiftSpan(2, 5, 3, -2)).toEqual([2, 3]);
    expect(shiftSpan(2, 5, 0, -3)).toEqual([0, 2]);
    expect(shiftSpan(2, 5, 4, -5)).toEqual([2, 3]);
    expect(shiftSpan(2, 5, 1, -6)).toBeNull();
    expect(shiftSpan(2, 5, 8, -1)).toEqual([2, 5]);
  });
});

describe("shiftFrozen", () => {
  test("grows with rows inserted in the frozen block, shrinks with deletes", () => {
    expect(shiftFrozen(2, 1, 1)).toBe(3);
    expect(shiftFrozen(2, 2, 1)).toBe(2);
    expect(shiftFrozen(2, 0, -1)).toBe(1);
    expect(shiftFrozen(2, 0, -5)).toBe(0);
    expect(shiftFrozen(2, 5, -1)).toBe(2);
    expect(shiftFrozen(0, 0, 3)).toBe(0);
  });
});

describe("shiftFormula", () => {
  test("moves references below an inserted row, anchored or not", () => {
    expect(on1("=A1+A5+$B$7+C$3", rows(2, 1))).toBe("=A1+A6+$B$8+C$4");
  });

  test("grows a range that the insert lands in", () => {
    expect(on1("=SUM(A1:A10)", rows(4, 3))).toBe("=SUM(A1:A13)");
    // Inserting right below a range doesn't take it in
    expect(on1("=SUM(A1:A10)", rows(10, 1))).toBe("=SUM(A1:A10)");
    // Inserting above it moves it
    expect(on1("=SUM(A2:A10)", rows(0, 1))).toBe("=SUM(A3:A11)");
  });

  test("references to deleted cells become #REF!", () => {
    expect(on1("=A3*2", rows(2, -1))).toBe("=#REF!*2");
    expect(on1("=A4*2", rows(2, -1))).toBe("=A3*2");
    expect(on1("=SUM(B2:B4)", rows(1, -3))).toBe("=SUM(#REF!)");
  });

  test("deleting part of a range shrinks it", () => {
    expect(on1("=SUM(A1:A10)", rows(0, -2))).toBe("=SUM(A1:A8)");
    expect(on1("=SUM(A5:A10)", rows(2, -4))).toBe("=SUM(A3:A6)");
    expect(on1("=SUM($A$5:$A$10)", rows(8, -5))).toBe("=SUM($A$5:$A$8)");
  });

  test("columns shift the same way", () => {
    expect(on1("=A1+C1+SUM(B2:D2)", cols(1, 1))).toBe("=A1+D1+SUM(C2:E2)");
    expect(on1("=B1+C1+SUM(B2:D2)", cols(1, -1))).toBe("=#REF!+B1+SUM(B2:C2)");
    expect(on1("=AA1", cols(0, 1))).toBe("=AB1");
  });

  test("whole-column and whole-row ranges", () => {
    expect(on1("=SUM(B:C)", cols(0, 1))).toBe("=SUM(C:D)");
    expect(on1("=SUM(B:C)", rows(0, 1))).toBe("=SUM(B:C)");
    expect(on1("=SUM(2:4)", rows(0, 2))).toBe("=SUM(4:6)");
    expect(on1("=SUM($B:$B)", cols(1, -1))).toBe("=SUM(#REF!)");
  });

  test("only references to the edited sheet move", () => {
    const change = rows(0, 1, "Data");
    // Local refs on another sheet stay put, refs to Data move
    expect(shiftFormula("=A1+Data!A1", change, "Sheet1")).toBe("=A1+Data!A2");
    // On Data itself, local refs move but refs to other sheets don't
    expect(shiftFormula("=A1+Sheet1!A1", change, "Data")).toBe("=A2+Sheet1!A1");
    expect(
      shiftFormula("=SUM('My Data'!B2:B9)", rows(0, 1, "my data"), "X"),
    ).toBe("=SUM('My Data'!B3:B10)");
  });

  test("leaves text, function names and numbers alone", () => {
    expect(on1('=CONCAT("A5", A5)', rows(0, 1))).toBe('=CONCAT("A5", A6)');
    expect(on1("=LOG10(A5)+ATAN2(A1,1.5)", rows(0, 1))).toBe(
      "=LOG10(A6)+ATAN2(A2,1.5)",
    );
    expect(on1("=1E5+A1", rows(0, 1))).toBe("=1E5+A2");
    expect(on1("plain A1", rows(0, 1))).toBe("plain A1");
  });

  test("keeps the order a range was typed in", () => {
    expect(on1("=SUM(A10:A1)", rows(4, 1))).toBe("=SUM(A11:A1)");
  });
});

// Through the store, the engine and undo history
async function load(cells: [number, number, string | number][]) {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  for (const [row, col, value] of cells) {
    if (typeof value === "string" && value.startsWith("=")) {
      store.setCell(row, col, null, value);
    } else {
      store.setCell(row, col, value);
    }
  }
  formulaEngine.loadWorkbook();
}

const shown = (row: number, col: number) => {
  const cell = store.getCell(row, col);
  return cell?.formula ? cell.computedValue : (cell?.value ?? null);
};

describe("insert and delete rows and columns", () => {
  beforeEach(() =>
    load([
      [0, 0, 10],
      [1, 0, 20],
      [2, 0, 30],
      [3, 0, "=SUM(A1:A3)"],
      [3, 1, "=A2*2"],
    ]),
  );

  test("inserting a row keeps totals and results right", () => {
    insertRows(1);
    expect(store.getCell(4, 0)?.formula).toBe("=SUM(A1:A4)");
    expect(store.getCell(4, 1)?.formula).toBe("=A3*2");
    expect(shown(4, 0)).toBe(60);
    expect(shown(4, 1)).toBe(40);
    // The new row is part of the total
    formulaEngine.setCellValue(1, 0, 5);
    store.setCell(1, 0, 5);
    formulaEngine.updateAllComputedValues();
    expect(shown(4, 0)).toBe(65);
  });

  test("deleting a row shrinks ranges and breaks references to it", () => {
    deleteRows(1);
    expect(store.getCell(2, 0)?.formula).toBe("=SUM(A1:A2)");
    expect(store.getCell(2, 1)?.formula).toBe("=#REF!*2");
    expect(shown(2, 0)).toBe(40);
    expect(shown(2, 1)).toBe("#REF!");
  });

  test("several rows at once", () => {
    insertRows(0, 3);
    expect(shown(3, 0)).toBe(10);
    expect(store.getCell(6, 0)?.formula).toBe("=SUM(A4:A6)");
    deleteRows(3, 2);
    expect(store.getCell(4, 0)?.formula).toBe("=SUM(A4:A4)");
    expect(shown(4, 0)).toBe(30);
  });

  test("columns", () => {
    insertColumns(0, 2);
    expect(store.getCell(3, 2)?.formula).toBe("=SUM(C1:C3)");
    expect(store.getCell(3, 3)?.formula).toBe("=C2*2");
    expect(shown(3, 3)).toBe(40);
    deleteColumns(2);
    expect(shown(3, 2)).toBe("#REF!");
  });

  test("is one undo step, and redo puts it back", () => {
    insertRows(1, 2);
    expect(shown(5, 0)).toBe(60);
    expect(history.undo()).toBe(true);
    expect(store.getCell(3, 0)?.formula).toBe("=SUM(A1:A3)");
    expect(store.getCell(5, 0)).toBeUndefined();
    expect(shown(3, 1)).toBe(40);
    // The engine matches the store again: editing still recalculates
    formulaEngine.setCellValue(0, 0, 100);
    formulaEngine.updateAllComputedValues();
    expect(shown(3, 0)).toBe(150);
    formulaEngine.setCellValue(0, 0, 10);
    expect(history.redo()).toBe(true);
    expect(store.getCell(5, 0)?.formula).toBe("=SUM(A1:A5)");
  });

  test("references from other sheets follow", () => {
    addSheet("Report");
    const report = store.getActiveSheet().id;
    const data = store.getWorkbook().sheets[0].id;
    store.setCell(0, 0, null, "=Sheet1!A2+SUM(Sheet1!A1:A3)");
    formulaEngine.loadWorkbook();
    store.setActiveSheet(data);
    insertRows(0);
    const cell = store.getCell(0, 0, report);
    expect(cell?.formula).toBe("=Sheet1!A3+SUM(Sheet1!A2:A4)");
    expect(cell?.computedValue).toBe(80);
    history.undo();
    expect(store.getCell(0, 0, report)?.formula).toBe(
      "=Sheet1!A2+SUM(Sheet1!A1:A3)",
    );
  });

  test("frozen panes and sizes move", () => {
    store.setFrozen(2, 1);
    store.setRowHeight(2, 40);
    insertRows(0);
    expect(store.getFrozen()).toEqual({ rows: 3, cols: 1 });
    expect(store.getActiveSheet().rowHeights.get(3)).toBe(40);
    deleteColumns(0);
    expect(store.getFrozen().cols).toBe(0);
  });

  test("a filter shrinks with several deleted rows", () => {
    store.setCell(4, 0, 40);
    createFilter({ start: { row: 0, col: 0 }, end: { row: 4, col: 1 } });
    setColumnFilter(0, { hiddenValues: ["40"] });
    deleteRows(2, 2);
    expect(store.getFilter()?.range).toEqual({
      start: { row: 0, col: 0 },
      end: { row: 2, col: 1 },
    });
    expect(store.getFilter()?.hiddenRows).toEqual([2]);
  });

  test("renaming a tab drops snapshots that use the old name", () => {
    insertRows(0);
    renameSheet(store.getActiveSheet().id, "Data");
    expect(history.canUndo()).toBe(false);
  });
});
