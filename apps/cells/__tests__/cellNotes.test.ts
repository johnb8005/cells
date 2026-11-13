import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import { notesInRange, shiftNotes } from "../engine/notes";
import { clearNotesIn, getNote, hasNotesIn, setNote } from "../engine/noteOps";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { deleteColumns, insertRows } from "../engine/structureOps";
import { importWorksheet, writeWorksheet } from "../engine/xlsx";
import type { CellRange } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

describe("notes", () => {
  test("move with inserted and deleted rows and columns", () => {
    const notes = { "1,1": "a", "3,0": "b", "0,2": "c" };
    expect(shiftNotes(notes, "row", 2, 1)).toEqual({
      "1,1": "a",
      "4,0": "b",
      "0,2": "c",
    });
    expect(shiftNotes(notes, "col", 1, -1)).toEqual({
      "3,0": "b",
      "0,1": "c",
    });
    expect(notesInRange(notes, R(0, 0, 1, 1))).toEqual(["1,1"]);
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  store.setCell(0, 0, "Budget");
  formulaEngine.loadWorkbook();
}

describe("on the sheet", () => {
  beforeEach(load);

  test("add, edit and delete are each one undo step", () => {
    setNote(0, 0, "Approved by Ana\n");
    expect(getNote(0, 0)).toBe("Approved by Ana");
    setNote(0, 0, "Approved by Ben");
    history.undo();
    expect(getNote(0, 0)).toBe("Approved by Ana");
    setNote(0, 0, "");
    expect(getNote(0, 0)).toBeUndefined();
    expect(store.getActiveSheet().notes).toBeUndefined();
    history.undo();
    expect(getNote(0, 0)).toBe("Approved by Ana");
  });

  test("follow inserted rows, go with deleted columns, clear a range", () => {
    setNote(2, 1, "Check");
    setNote(5, 3, "Later");
    insertRows(0);
    expect(getNote(3, 1)).toBe("Check");
    deleteColumns(1);
    expect(getNote(3, 1)).toBeUndefined();
    expect(getNote(6, 2)).toBe("Later");
    expect(hasNotesIn(R(0, 0, 9, 9))).toBe(true);
    clearNotesIn(R(0, 0, 9, 9));
    expect(store.getActiveSheet().notes).toBeUndefined();
  });

  test("a saved workbook keeps its notes, even on empty cells", async () => {
    setNote(0, 0, "Approved by Ana\nQ3 numbers");
    setNote(4, 2, "Empty cell note");
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    const buffer = await workbook.xlsx.writeBuffer();

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    store.reset();
    importWorksheet(loaded.worksheets[0]);
    expect(store.getActiveSheet().notes).toEqual({
      "0,0": "Approved by Ana\nQ3 numbers",
      "4,2": "Empty cell note",
    });
    expect(store.getCell(0, 0)?.value).toBe("Budget");
    // The empty cell written for its note doesn't come back as text
    expect(store.getCell(4, 2)?.value ?? null).toBeNull();
  });
});
