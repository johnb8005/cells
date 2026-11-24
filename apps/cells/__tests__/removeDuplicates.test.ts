import { beforeEach, describe, expect, test } from "bun:test";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import {
  findDuplicates,
  removeDuplicates,
  rowsToKeep,
} from "../engine/removeDuplicates";
import { cellDisplayText } from "../engine/dataOps";
import type { CellRange } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

function load(rows: (string | number | null)[][]) {
  store.reset();
  history.clear();
  rows.forEach((row, r) =>
    row.forEach((v, c) => {
      if (v !== null) store.setCell(r, c, v);
    }),
  );
  formulaEngine.loadWorkbook();
}

const grid = (r1: number, r2: number, cols: number) =>
  Array.from({ length: r2 - r1 + 1 }, (_, i) =>
    Array.from({ length: cols }, (_, c) => cellDisplayText(r1 + i, c)),
  );

beforeEach(async () => {
  await formulaEngine.initialize();
  load([
    ["Name", "City", "Amount"],
    ["Ana", "Lisbon", 10],
    ["Ben", "Porto", 20],
    ["ana ", "LISBON", 10],
    ["Ana", "Lisbon", 30],
    ["Ben", "Porto", 20],
  ]);
});

describe("finding duplicates", () => {
  test("all columns: text matches regardless of case and spaces", () => {
    expect(rowsToKeep(R(0, 0, 5, 2), [0, 1, 2], true)).toEqual([0, 1, 2, 4]);
    expect(findDuplicates(R(0, 0, 5, 2), [0, 1, 2], true)).toEqual({
      removed: 2,
      remaining: 3,
    });
  });

  test("fewer columns find more duplicates", () => {
    expect(findDuplicates(R(0, 0, 5, 2), [0], true)).toEqual({
      removed: 3,
      remaining: 2,
    });
  });

  test("without a header the first row is data too", () => {
    expect(rowsToKeep(R(1, 0, 5, 1), [0, 1], false)).toEqual([1, 2]);
  });
});

describe("removing duplicates", () => {
  test("keeps the first of each, moves the rest up and clears the end", () => {
    const result = removeDuplicates(R(0, 0, 5, 2), [0, 1, 2], true);
    expect(result).toEqual({ removed: 2, remaining: 3 });
    expect(grid(0, 5, 3)).toEqual([
      ["Name", "City", "Amount"],
      ["Ana", "Lisbon", "10"],
      ["Ben", "Porto", "20"],
      ["Ana", "Lisbon", "30"],
      ["", "", ""],
      ["", "", ""],
    ]);
  });

  test("undo brings every row back", () => {
    removeDuplicates(R(0, 0, 5, 2), [0], true);
    history.undo();
    expect(cellDisplayText(3, 0)).toBe("ana ");
    expect(cellDisplayText(5, 1)).toBe("Porto");
  });

  test("cells outside the range stay where they are", () => {
    store.setCell(5, 4, "Note");
    store.setCell(6, 0, "Below");
    removeDuplicates(R(0, 0, 5, 2), [0, 1, 2], true);
    expect(cellDisplayText(5, 4)).toBe("Note");
    expect(cellDisplayText(6, 0)).toBe("Below");
  });

  test("formulas move with their row", () => {
    load([
      [1, null, null],
      [1, null, null],
      [2, null, null],
    ]);
    store.setCell(2, 1, null, "=A3*10");
    formulaEngine.loadWorkbook();
    removeDuplicates(R(0, 0, 2, 1), [0], false);
    expect(store.getCell(1, 1)?.formula).toBe("=A2*10");
    expect(cellDisplayText(1, 0)).toBe("2");
  });

  test("nothing to remove changes nothing", () => {
    load([
      ["a", 1],
      ["b", 2],
    ]);
    expect(removeDuplicates(R(0, 0, 1, 1), [], false)).toEqual({
      removed: 0,
      remaining: 2,
    });
    expect(history.canUndo()).toBe(false);
  });
});
