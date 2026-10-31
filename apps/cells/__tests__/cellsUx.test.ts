import { test, expect, describe, beforeEach } from "bun:test";
import { selection } from "../engine/selection";
import { computeSelectionStats } from "../engine/selectionStats";
import { isErrorValue } from "../engine/formulaUtils";
import type { Cell } from "../engine/types";

describe("selection.commitMove", () => {
  beforeEach(() => selection.setActiveCell(0, 0));

  test("Enter after a Tab run returns to the starting column", () => {
    selection.setActiveCell(2, 1);
    selection.commitMove(0, 1);
    selection.commitMove(0, 1);
    selection.commitMove(1, 0);
    expect(selection.getActiveCell()).toEqual({ row: 3, col: 1 });
  });

  test("Enter without a Tab run moves straight down", () => {
    selection.setActiveCell(2, 3);
    selection.commitMove(1, 0);
    expect(selection.getActiveCell()).toEqual({ row: 3, col: 3 });
  });

  test("moving elsewhere breaks the Tab run", () => {
    selection.commitMove(0, 1);
    selection.setActiveCell(5, 5);
    selection.commitMove(1, 0);
    expect(selection.getActiveCell()).toEqual({ row: 6, col: 5 });
  });
});

describe("computeSelectionStats", () => {
  const cells = new Map<string, Cell>([
    ["0,0", { value: "Qty" }],
    ["1,0", { value: 3 }],
    ["2,0", { value: "5" }],
    ["3,0", { value: null, formula: "=A2+A3", computedValue: 8 }],
    ["9,9", { value: 100 }],
  ]);

  test("sums numbers and counts non-empty cells in range", () => {
    const stats = computeSelectionStats(cells, {
      start: { row: 0, col: 0 },
      end: { row: 3, col: 0 },
    });
    expect(stats).toEqual({
      count: 4,
      numericCount: 3,
      sum: 16,
      average: 16 / 3,
    });
  });

  test("has no average without numbers", () => {
    const stats = computeSelectionStats(cells, {
      start: { row: 0, col: 0 },
      end: { row: 0, col: 2 },
    });
    expect(stats.average).toBeNull();
    expect(stats.count).toBe(1);
  });
});

describe("isErrorValue", () => {
  test("recognises error codes that do not end in '!'", () => {
    for (const v of ["#DIV/0!", "#NAME?", "#N/A", "#REF!", "#VALUE!"]) {
      expect(isErrorValue(v)).toBe(true);
    }
  });

  test("ignores ordinary text and numbers", () => {
    for (const v of ["#hashtag", "Total!", "", 42, null]) {
      expect(isErrorValue(v)).toBe(false);
    }
  });
});
