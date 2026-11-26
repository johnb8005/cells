import { beforeEach, describe, expect, test } from "bun:test";
import {
  formatPainter,
  paintFormats,
  paintTarget,
  readFormats,
} from "../engine/formatPainter";
import { commitCellInput } from "../engine/cellOps";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { addSheet } from "../engine/sheetOps";
import type { CellRange } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

const fmt = (row: number, col: number) => store.getCell(row, col)?.format;

beforeEach(async () => {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  formulaEngine.loadWorkbook();
  formatPainter.stop();
});

describe("format painter", () => {
  test("a single cell takes the source's shape", () => {
    expect(paintTarget([[undefined, undefined]], R(4, 4, 4, 4))).toEqual(
      R(4, 4, 4, 5),
    );
    // A bigger target is filled, whatever the source's size
    expect(paintTarget([[undefined]], R(1, 1, 3, 2))).toEqual(R(1, 1, 3, 2));
  });

  test("paints the look but keeps contents and links", () => {
    commitCellInput(0, 0, "Total");
    store.setCellFormat(0, 0, {
      bold: true,
      backgroundColor: "#ffff00",
      numberFormat: "0.00",
      link: "https://example.com",
    });
    commitCellInput(2, 0, "12");
    store.setCellFormat(2, 0, { italic: true, link: "https://acme.test" });

    paintFormats(readFormats(R(0, 0, 0, 0)), R(2, 0, 2, 0));
    expect(store.getCell(2, 0)?.value).toBe(12);
    expect(fmt(2, 0)).toEqual({
      bold: true,
      backgroundColor: "#ffff00",
      numberFormat: "0.00",
      link: "https://acme.test",
    });
    // The source's link wasn't copied to a cell without one
    paintFormats(readFormats(R(0, 0, 0, 0)), R(3, 0, 3, 0));
    expect(fmt(3, 0)?.link).toBeUndefined();
    expect(fmt(3, 0)?.bold).toBe(true);
  });

  test("an unformatted source clears the target's format", () => {
    commitCellInput(1, 1, "x");
    store.setCellFormat(1, 1, { bold: true, textColor: "#ff0000" });
    paintFormats(readFormats(R(5, 5, 5, 5)), R(1, 1, 1, 1));
    expect(fmt(1, 1)).toBeUndefined();
    expect(store.getCell(1, 1)?.value).toBe("x");
    // Painting nothing onto empty cells creates no cells
    paintFormats(readFormats(R(5, 5, 5, 5)), R(8, 8, 9, 9));
    expect(store.getCell(8, 8)).toBeUndefined();
  });

  test("a pattern repeats over a bigger range, in one undo step", () => {
    store.setCellFormat(0, 0, { bold: true });
    store.setCellFormat(1, 0, { backgroundColor: "#eeeeee" });
    history.clear();
    paintFormats(readFormats(R(0, 0, 1, 0)), R(3, 2, 6, 3));
    for (const col of [2, 3]) {
      expect(fmt(3, col)).toEqual({ bold: true });
      expect(fmt(4, col)).toEqual({ backgroundColor: "#eeeeee" });
      expect(fmt(5, col)).toEqual({ bold: true });
      expect(fmt(6, col)).toEqual({ backgroundColor: "#eeeeee" });
    }
    history.undo();
    expect(store.getCell(3, 2)).toBeUndefined();
    expect(store.getCell(6, 3)).toBeUndefined();
  });

  test("one click paints once; a double-click keeps painting", () => {
    store.setCellFormat(0, 0, { underline: true });
    formatPainter.start(R(0, 0, 0, 0));
    expect(formatPainter.isActive()).toBe(true);
    expect(formatPainter.sourceRange()).toEqual(R(0, 0, 0, 0));
    expect(formatPainter.paint(R(2, 2, 2, 2))).toEqual(R(2, 2, 2, 2));
    expect(fmt(2, 2)).toEqual({ underline: true });
    expect(formatPainter.isActive()).toBe(false);
    expect(formatPainter.paint(R(3, 3, 3, 3))).toBeNull();

    formatPainter.start(R(0, 0, 0, 0), true);
    formatPainter.paint(R(4, 4, 4, 4));
    formatPainter.paint(R(5, 5, 5, 5));
    expect(formatPainter.isSticky()).toBe(true);
    expect(fmt(5, 5)).toEqual({ underline: true });
    formatPainter.stop();
    expect(formatPainter.isActive()).toBe(false);
  });

  test("formats picked up on one sheet paint on another", () => {
    store.setCellFormat(0, 0, { italic: true });
    formatPainter.start(R(0, 0, 0, 0));
    addSheet("Other");
    // The source's dashed border only shows on its own sheet
    expect(formatPainter.sourceRange()).toBeNull();
    formatPainter.paint(R(1, 1, 1, 1));
    expect(fmt(1, 1)).toEqual({ italic: true });
  });

  test("later changes to the source don't change what's painted", () => {
    store.setCellFormat(0, 0, { bold: true });
    formatPainter.start(R(0, 0, 0, 0));
    store.setCellFormat(0, 0, { italic: true });
    formatPainter.paint(R(1, 0, 1, 0));
    expect(fmt(1, 0)).toEqual({ bold: true });
  });
});
