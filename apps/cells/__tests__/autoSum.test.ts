import { beforeEach, describe, expect, test } from "bun:test";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import {
  guessRange,
  plannedTotals,
  proposedFormula,
  runAutoSum,
  writeTotals,
} from "../engine/autoSum";
import type { CellRange } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

beforeEach(async () => {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  // A1:C4 = Item Jan Feb / Rent 1200 1250 / Food 300 320 / Fun 80 95
  const rows: (string | number)[][] = [
    ["Item", "Jan", "Feb"],
    ["Rent", 1200, 1250],
    ["Food", 300, 320],
    ["Fun", 80, 95],
  ];
  rows.forEach((row, r) => row.forEach((v, c) => store.setCell(r, c, v)));
  formulaEngine.loadWorkbook();
  selection.setSelection(R(0, 0, 0, 0));
});

const formula = (r: number, c: number) => store.getCell(r, c)?.formula;
const value = (r: number, c: number) => store.getCell(r, c)?.computedValue;

describe("guessing the range", () => {
  test("the numbers above, stopping at the header", () => {
    expect(guessRange(4, 1)).toEqual(R(1, 1, 3, 1));
    expect(proposedFormula("SUM", 4, 1)).toBe("=SUM(B2:B4)");
  });

  test("the numbers to the left when nothing is above", () => {
    expect(guessRange(1, 3)).toEqual(R(1, 1, 1, 2));
    expect(proposedFormula("AVERAGE", 1, 3)).toBe("=AVERAGE(B2:C2)");
  });

  test("an empty proposal with no numbers next to the cell", () => {
    expect(guessRange(10, 10)).toBeNull();
    expect(proposedFormula("SUM", 10, 10)).toBe("=SUM()");
  });

  test("formulas count as numbers (subtotals)", () => {
    store.setCell(4, 1, null, "=SUM(B2:B4)");
    formulaEngine.loadWorkbook();
    expect(guessRange(5, 1)).toEqual(R(1, 1, 4, 1));
  });
});

describe("totals for a range", () => {
  test("a column of numbers gets its total below", () => {
    expect(writeTotals("SUM", R(1, 1, 3, 1))).toBe(1);
    expect(formula(4, 1)).toBe("=SUM(B2:B4)");
    expect(value(4, 1)).toBe(1580);
  });

  test("a block gets a total under each column with numbers", () => {
    expect(plannedTotals(R(0, 0, 3, 2)).map((t) => [t.row, t.col])).toEqual([
      [4, 1],
      [4, 2],
    ]);
    writeTotals("MAX", R(0, 0, 3, 2));
    expect(value(4, 2)).toBe(1250);
    expect(store.getCell(4, 0)).toBeUndefined();
  });

  test("an empty last row or column takes the totals", () => {
    writeTotals("SUM", R(1, 1, 4, 2));
    expect(formula(4, 1)).toBe("=SUM(B2:B4)");
    expect(formula(4, 2)).toBe("=SUM(C2:C4)");
    store.reset();
    store.setCell(0, 0, 1);
    store.setCell(0, 1, 2);
    store.setCell(1, 0, 3);
    store.setCell(1, 1, 4);
    formulaEngine.loadWorkbook();
    writeTotals("SUM", R(0, 0, 1, 2));
    expect(formula(0, 2)).toBe("=SUM(A1:B1)");
    expect(value(1, 2)).toBe(7);
  });

  test("a single row gets its total to the right", () => {
    writeTotals("COUNT", R(1, 0, 1, 2));
    expect(formula(1, 3)).toBe("=COUNT(A2:C2)");
    expect(value(1, 3)).toBe(2);
  });

  test("totals keep the numbers' format, and undo in one step", () => {
    store.setCellFormat(1, 1, { numberFormat: "currency" });
    writeTotals("SUM", R(1, 1, 3, 2));
    expect(store.getCell(4, 1)?.format?.numberFormat).toBe("currency");
    expect(store.getCell(4, 2)?.format?.numberFormat).toBeUndefined();
    history.undo();
    expect(store.getCell(4, 1)).toBeUndefined();
    expect(store.getCell(4, 2)).toBeUndefined();
  });

  test("nothing to total writes nothing", () => {
    expect(writeTotals("SUM", R(6, 6, 8, 8))).toBe(0);
  });
});

describe("the button", () => {
  test("on one cell it proposes the formula for editing", () => {
    selection.setSelection(R(4, 2, 4, 2));
    let edited: [number, number, string] | null = null;
    runAutoSum("SUM", (r, c, t) => (edited = [r, c, t]));
    expect(edited!).toEqual([4, 2, "=SUM(C2:C4)"]);
    expect(store.getCell(4, 2)).toBeUndefined();
  });

  test("on a range it writes the totals and selects them", () => {
    selection.setSelection(R(1, 1, 3, 2));
    runAutoSum("SUM", () => {
      throw new Error("no editing for a range");
    });
    expect(value(4, 1)).toBe(1580);
    expect(value(4, 2)).toBe(1665);
    expect(selection.getEffectiveRange()).toEqual(R(1, 1, 4, 2));
  });
});
