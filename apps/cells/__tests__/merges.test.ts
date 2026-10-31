import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import {
  expandToMerges,
  mergeRanges,
  shiftMerges,
  wrapLines,
} from "../engine/merges";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import {
  isMergedRange,
  mergeCells,
  mergeLosesData,
  setWrap,
  unmergeCells,
} from "../engine/mergeOps";
import { commitCellInput } from "../engine/cellOps";
import { insertColumns, insertRows } from "../engine/structureOps";
import { importWorksheet, writeWorksheet } from "../engine/xlsx";
import type { CellRange } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

describe("merge helpers", () => {
  test("a selection grows to take in the merges it touches", () => {
    const merges = [R(1, 1, 2, 3), R(3, 3, 5, 3)];
    expect(expandToMerges(R(0, 0, 1, 1), merges)).toEqual(R(0, 0, 2, 3));
    // Growing into one merge can reach the next
    expect(expandToMerges(R(2, 2, 3, 2), merges)).toEqual(R(1, 1, 5, 3));
    expect(expandToMerges(R(8, 8, 9, 9), merges)).toEqual(R(8, 8, 9, 9));
  });

  test("merge all, horizontally, vertically", () => {
    expect(mergeRanges(R(2, 2, 0, 0), "all")).toEqual([R(0, 0, 2, 2)]);
    expect(mergeRanges(R(0, 0, 1, 2), "horizontal")).toEqual([
      R(0, 0, 0, 2),
      R(1, 0, 1, 2),
    ]);
    expect(mergeRanges(R(0, 0, 0, 2), "vertical")).toEqual([]);
  });

  test("merges move with inserted and deleted rows/columns", () => {
    expect(shiftMerges([R(2, 0, 4, 1)], "row", 3, 2)).toEqual([R(2, 0, 6, 1)]);
    expect(shiftMerges([R(2, 0, 4, 1)], "row", 0, 1)).toEqual([R(3, 0, 5, 1)]);
    expect(shiftMerges([R(2, 0, 3, 0)], "row", 3, -1)).toEqual([]);
    expect(shiftMerges([R(0, 1, 0, 3)], "col", 0, -2)).toEqual([R(0, 0, 0, 1)]);
  });

  test("wrapLines breaks at spaces, line breaks and inside long words", () => {
    const measure = (t: string) => t.length * 10;
    expect(wrapLines("one two three", 75, measure)).toEqual([
      "one two",
      "three",
    ]);
    expect(wrapLines("a\nb", 100, measure)).toEqual(["a", "b"]);
    expect(wrapLines("abcdefghij", 40, measure)).toEqual([
      "abcd",
      "efgh",
      "ij",
    ]);
    expect(wrapLines("", 40, measure)).toEqual([""]);
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  store.setCell(0, 0, "Title");
  store.setCell(0, 1, "lost");
  store.setCell(1, 0, 5);
  store.setCell(2, 0, null, "=A2*2");
  formulaEngine.loadWorkbook();
  selection.setActiveCell(0, 0);
}

describe("merging cells", () => {
  beforeEach(load);

  test("keeps the top-left value, undo brings the rest back", () => {
    expect(mergeLosesData(R(0, 0, 0, 2))).toBe(true);
    expect(mergeLosesData(R(0, 2, 0, 3))).toBe(false);
    mergeCells(R(0, 0, 0, 2));
    expect(store.getMerges()).toEqual([R(0, 0, 0, 2)]);
    expect(store.getCell(0, 1)).toBeUndefined();
    expect(store.getCell(0, 0)?.value).toBe("Title");
    expect(isMergedRange(R(0, 0, 0, 2))).toBe(true);
    history.undo();
    expect(store.getMerges()).toEqual([]);
    expect(store.getCell(0, 1)?.value).toBe("lost");
    history.redo();
    unmergeCells(R(0, 1, 0, 1));
    expect(store.getMerges()).toEqual([]);
    expect(store.getCell(0, 0)?.value).toBe("Title");
  });

  test("selection and arrow keys treat a merge as one cell", () => {
    mergeCells(R(0, 0, 1, 2));
    selection.setActiveCell(1, 1);
    expect(selection.getActiveCell()).toEqual({ row: 0, col: 0 });
    selection.moveActiveCell(0, 1);
    expect(selection.getActiveCell()).toEqual({ row: 0, col: 3 });
    selection.moveActiveCell(0, -1);
    expect(selection.getActiveCell()).toEqual({ row: 0, col: 0 });
    selection.moveActiveCell(1, 0);
    expect(selection.getActiveCell()).toEqual({ row: 2, col: 0 });
    selection.startSelection(2, 1);
    selection.extendSelection(1, 1);
    expect(selection.getEffectiveRange()).toEqual(R(0, 0, 2, 2));
    expect(selection.isCellSelected(0, 2)).toBe(true);
  });

  test("merging a formula's input updates the result", () => {
    store.setCell(1, 1, 7);
    formulaEngine.loadWorkbook();
    mergeCells(R(1, 0, 1, 1));
    expect(store.getCell(2, 0)?.computedValue).toBe(10);
  });

  test("merges follow inserted rows and columns", () => {
    mergeCells(R(0, 0, 0, 2));
    insertRows(0);
    insertColumns(1);
    expect(store.getMerges()).toEqual([R(1, 0, 1, 3)]);
  });
});

describe("wrap text", () => {
  beforeEach(load);

  test("grows the row to fit and shrinks it back when unwrapped", () => {
    commitCellInput(
      3,
      0,
      "A long note that needs several lines in a narrow column",
    );
    setWrap(R(3, 0, 3, 0), true);
    expect(store.getCell(3, 0)?.format?.wrap).toBe(true);
    const tall = store.getRowHeight(3);
    expect(tall).toBeGreaterThan(40);
    // Typing more text grows it again
    commitCellInput(3, 0, "Short");
    expect(store.getRowHeight(3)).toBe(24);
    setWrap(R(3, 0, 3, 0), false);
    expect(store.getCell(3, 0)?.format?.wrap).toBeUndefined();
    history.undo();
    expect(store.getCell(3, 0)?.format?.wrap).toBe(true);
  });
});

describe("xlsx round trip", () => {
  beforeEach(load);

  test("keeps merges and wrapping", async () => {
    mergeCells(R(0, 0, 0, 2));
    setWrap(R(1, 0, 1, 0), true);
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    const buffer = await workbook.xlsx.writeBuffer();

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    store.reset();
    importWorksheet(loaded.worksheets[0]);
    expect(store.getMerges()).toEqual([R(0, 0, 0, 2)]);
    expect(store.getCell(0, 0)?.value).toBe("Title");
    // The merged-away cells are not filled with copies of the title
    expect(store.getCell(0, 1)?.value ?? null).toBeNull();
    expect(store.getCell(1, 0)?.format?.wrap).toBe(true);
  });
});
