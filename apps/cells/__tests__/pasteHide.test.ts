import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { clipboard } from "../engine/clipboard";
import { hiddenRuns } from "../engine/structure";
import {
  deleteRows,
  hasHidden,
  hide,
  insertColumns,
  unhide,
} from "../engine/structureOps";
import { importWorksheet, writeWorksheet } from "../engine/xlsx";

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  clipboard.clearMarker();
  // A1:B2 = 1 2 / =A1*10 =B1*10, A1 bold
  store.setCell(0, 0, 1);
  store.setCell(0, 1, 2);
  store.setCell(1, 0, null, "=A1*10");
  store.setCell(1, 1, null, "=B1*10");
  store.setCellFormat(0, 0, { bold: true });
  formulaEngine.loadWorkbook();
}

function copyRange(r1: number, c1: number, r2: number, c2: number) {
  selection.setSelection({
    start: { row: r1, col: c1 },
    end: { row: r2, col: c2 },
  });
  clipboard.copy("copy");
}

const cell = (row: number, col: number) => store.getCell(row, col);

describe("paste special", () => {
  beforeEach(load);

  test("values only pastes results and keeps the target's look", () => {
    store.setCellFormat(5, 0, { italic: true });
    copyRange(0, 0, 1, 1);
    selection.setActiveCell(5, 0);
    clipboard.paste(null, "values");
    expect(cell(6, 0)?.formula).toBeUndefined();
    expect(cell(6, 0)?.value).toBe(10);
    expect(cell(6, 1)?.value).toBe(20);
    expect(cell(5, 0)?.format).toEqual({ italic: true });
    history.undo();
    expect(cell(6, 0)).toBeUndefined();
  });

  test("format only leaves contents alone", () => {
    store.setCell(5, 0, "keep");
    copyRange(0, 0, 0, 0);
    selection.setActiveCell(5, 0);
    clipboard.paste(null, "formats");
    expect(cell(5, 0)?.value).toBe("keep");
    expect(cell(5, 0)?.format?.bold).toBe(true);
  });

  test("transposed swaps rows and columns and moves references", () => {
    copyRange(0, 0, 1, 1);
    selection.setActiveCell(5, 5);
    clipboard.paste(null, "transpose");
    // A1 B1 / A2 B2 becomes F6 G6 = 1, =A1*10 / F7 G7 = 2, =B1*10
    expect(cell(5, 5)?.value).toBe(1);
    expect(cell(6, 5)?.value).toBe(2);
    // References into the copied block follow their cells: A1 is now F6
    expect(cell(5, 6)?.formula).toBe("=F6*10");
    expect(cell(5, 6)?.computedValue).toBe(10);
    expect(cell(6, 6)?.formula).toBe("=F7*10");
    expect(cell(6, 6)?.computedValue).toBe(20);
    expect(selection.getEffectiveRange()).toEqual({
      start: { row: 5, col: 5 },
      end: { row: 6, col: 6 },
    });
  });

  test("references outside the block shift like a normal paste", () => {
    store.setCell(0, 3, null, "=$A$1+A1+C9");
    formulaEngine.loadWorkbook();
    copyRange(0, 3, 0, 3);
    selection.setActiveCell(2, 4);
    clipboard.paste(null, "transpose");
    expect(cell(2, 4)?.formula).toBe("=$A$1+B3+D11");
  });

  test("text from other apps can be transposed", () => {
    selection.setActiveCell(8, 0);
    clipboard.paste("a\tb\tc", "transpose");
    expect([cell(8, 0)?.value, cell(9, 0)?.value, cell(10, 0)?.value]).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  test("a cut pasted as values leaves the source in place", () => {
    selection.setActiveCell(0, 1);
    clipboard.copy("cut");
    selection.setActiveCell(4, 4);
    clipboard.paste(null, "values");
    expect(cell(0, 1)?.value).toBe(2);
    expect(cell(4, 4)?.value).toBe(2);
  });
});

describe("hide and unhide", () => {
  beforeEach(load);

  test("hidden rows and columns take no space and are skipped", () => {
    hide("row", 1, 2);
    hide("col", 1);
    expect(store.getRowHeight(1)).toBe(0);
    expect(store.getRowHeight(2)).toBe(0);
    expect(store.getColumnWidth(1)).toBe(0);
    selection.setActiveCell(0, 0);
    selection.moveActiveCell(1, 0);
    expect(selection.getActiveCell().row).toBe(3);
    selection.moveActiveCell(0, 1);
    expect(selection.getActiveCell().col).toBe(2);
    expect(hasHidden("row", 0, 5)).toBe(true);
    unhide("row", 0, 5);
    expect(store.getRowHeight(1)).toBe(24);
    history.undo();
    expect(store.getRowHeight(1)).toBe(0);
  });

  test("move with inserted and deleted rows/columns", () => {
    hide("row", 3);
    hide("col", 2);
    deleteRows(0);
    insertColumns(0, 2);
    expect(store.getActiveSheet().hiddenRows).toEqual([2]);
    expect(store.getActiveSheet().hiddenCols).toEqual([4]);
  });

  test("runs of hidden indexes for the header arrows", () => {
    const hidden = new Set([2, 3, 7]);
    expect(hiddenRuns((i) => hidden.has(i), 0, 9)).toEqual([
      [2, 3],
      [7, 7],
    ]);
  });

  test("round-trip through xlsx", async () => {
    // (the xlsx writer drops empty rows, so hide one with data)
    hide("row", 1);
    hide("col", 3);
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
    store.reset();
    importWorksheet(loaded.worksheets[0]);
    expect(store.getActiveSheet().hiddenRows).toEqual([1]);
    expect(store.getActiveSheet().hiddenCols).toEqual([3]);
  });
});
