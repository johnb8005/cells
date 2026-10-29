import { describe, expect, test } from "bun:test";
import {
  compareSortValues,
  computeHiddenRows,
  currentRegion,
  detectHeaderRow,
  distinctColumnValues,
  matchesCondition,
  shiftIndex,
  sortOrder,
  type FilterCell,
  type SortValue,
} from "../engine/sortFilter";
import { moveRowFormula } from "../engine/formulaUtils";
import type { CellRange, ColumnFilter } from "../engine/types";

const cell = (value: SortValue, display = String(value ?? "")): FilterCell => ({
  value,
  display,
});

describe("compareSortValues", () => {
  const sorted = (values: SortValue[], ascending = true) =>
    [...values].sort((a, b) => compareSortValues(a, b, ascending));

  test("numbers come before text, text ignores case", () => {
    expect(sorted(["banana", 10, "Apple", 2])).toEqual([
      2,
      10,
      "Apple",
      "banana",
    ]);
  });

  test("text sorts naturally", () => {
    expect(sorted(["Item 10", "Item 2", "Item 1"])).toEqual([
      "Item 1",
      "Item 2",
      "Item 10",
    ]);
  });

  test("blank cells stay last in both directions", () => {
    expect(sorted([null, 3, "", 1])).toEqual([1, 3, null, ""]);
    expect(sorted([null, 3, "", 1], false)).toEqual([3, 1, null, ""]);
  });

  test("errors sort after text", () => {
    expect(sorted(["#DIV/0!", "b", 1])).toEqual([1, "b", "#DIV/0!"]);
  });
});

describe("sortOrder", () => {
  const rows: SortValue[][] = [
    ["West", 5],
    ["East", 9],
    ["West", 1],
    ["East", 9],
  ];
  const value = (i: number, col: number) => rows[i][col];

  test("sorts by one column and keeps ties in order", () => {
    expect(sortOrder(4, value, [{ col: 1, ascending: false }])).toEqual([
      1, 3, 0, 2,
    ]);
  });

  test("later keys break ties", () => {
    expect(
      sortOrder(4, value, [
        { col: 0, ascending: true },
        { col: 1, ascending: true },
      ]),
    ).toEqual([1, 3, 2, 0]);
  });
});

describe("detectHeaderRow", () => {
  test("text labels over numbers are a header", () => {
    expect(
      detectHeaderRow(
        ["Name", "Units"],
        [
          ["Ava", 3],
          ["Ben", 5],
        ],
      ),
    ).toBe(true);
  });

  test("a numeric first row is data", () => {
    expect(detectHeaderRow([1, 2], [[3, 4]])).toBe(false);
  });

  test("all-text data needs a bold first row", () => {
    const below = [["Ava", "North"]];
    expect(detectHeaderRow(["Name", "Region"], below)).toBe(false);
    expect(detectHeaderRow(["Name", "Region"], below, true)).toBe(true);
  });

  test("nothing below means no header", () => {
    expect(detectHeaderRow(["Name"], [])).toBe(false);
  });
});

describe("currentRegion", () => {
  // A table at B2:D4 with a gap row, and a stray value far away
  const filled = new Set(["1,1", "1,2", "1,3", "2,1", "3,1", "3,3", "9,9"]);
  const has = (r: number, c: number) => filled.has(`${r},${c}`);

  test("grows to the block around the cell", () => {
    expect(currentRegion(2, 1, has, 10, 10)).toEqual({
      start: { row: 1, col: 1 },
      end: { row: 3, col: 3 },
    });
  });

  test("an isolated cell is its own region", () => {
    expect(currentRegion(9, 9, has, 10, 10)).toEqual({
      start: { row: 9, col: 9 },
      end: { row: 9, col: 9 },
    });
  });
});

describe("matchesCondition", () => {
  test("text conditions ignore case", () => {
    const c = cell("North East");
    expect(matchesCondition(c, { type: "textContains", value: "east" })).toBe(
      true,
    );
    expect(matchesCondition(c, { type: "textStartsWith", value: "nor" })).toBe(
      true,
    );
    expect(matchesCondition(c, { type: "textEndsWith", value: "west" })).toBe(
      false,
    );
    expect(matchesCondition(c, { type: "textIs", value: "north east" })).toBe(
      true,
    );
    expect(
      matchesCondition(c, { type: "textNotContains", value: "south" }),
    ).toBe(true);
  });

  test("empty / not empty use what is shown", () => {
    expect(matchesCondition(cell(null), { type: "empty" })).toBe(true);
    expect(matchesCondition(cell(0), { type: "notEmpty" })).toBe(true);
  });

  test("number comparisons", () => {
    const c = cell(42);
    expect(matchesCondition(c, { type: "gt", value: "40" })).toBe(true);
    expect(matchesCondition(c, { type: "lte", value: "41" })).toBe(false);
    expect(
      matchesCondition(c, { type: "between", value: "50", value2: "40" }),
    ).toBe(true);
    expect(
      matchesCondition(c, { type: "notBetween", value: "1", value2: "10" }),
    ).toBe(true);
  });

  test("number comparisons never match text", () => {
    expect(matchesCondition(cell("abc"), { type: "gt", value: "1" })).toBe(
      false,
    );
  });

  test("equal to works on numbers and text", () => {
    expect(matchesCondition(cell(5), { type: "eq", value: "5" })).toBe(true);
    expect(matchesCondition(cell("East"), { type: "eq", value: "east" })).toBe(
      true,
    );
    expect(matchesCondition(cell(5), { type: "neq", value: "5" })).toBe(false);
  });

  test("a custom parser reads dates typed in the condition", () => {
    const parse = (text: string) => (text === "1/2/2026" ? 46024 : null);
    expect(
      matchesCondition(cell(46030), { type: "gt", value: "1/2/2026" }, parse),
    ).toBe(true);
  });
});

describe("filter rows", () => {
  // Header in row 0, data in rows 1-4: region (col 0), units (col 1)
  const data: SortValue[][] = [
    ["Region", "Units"],
    ["North", 5],
    ["South", 12],
    ["North", 20],
    [null, 8],
  ];
  const at = (row: number, col: number) => cell(data[row][col]);
  const range: CellRange = {
    start: { row: 0, col: 0 },
    end: { row: 4, col: 1 },
  };

  test("unticked values hide their rows", () => {
    const columns: Record<number, ColumnFilter> = {
      0: { hiddenValues: ["North"] },
    };
    expect(computeHiddenRows(range, columns, at)).toEqual([1, 3]);
  });

  test("blanks can be unticked", () => {
    expect(computeHiddenRows(range, { 0: { hiddenValues: [""] } }, at)).toEqual(
      [4],
    );
  });

  test("criteria on several columns all apply", () => {
    const columns: Record<number, ColumnFilter> = {
      0: { hiddenValues: ["South"] },
      1: { condition: { type: "gte", value: "8" } },
    };
    expect(computeHiddenRows(range, columns, at)).toEqual([1, 2]);
  });

  test("the values list skips rows other columns hide, sorted", () => {
    const columns: Record<number, ColumnFilter> = {
      1: { condition: { type: "lt", value: "15" } },
    };
    expect(
      distinctColumnValues(range, 0, columns, at).map((c) => c.display),
    ).toEqual(["North", "South", ""]);
    expect(
      distinctColumnValues(range, 1, columns, at).map((c) => c.display),
    ).toEqual(["5", "8", "12", "20"]);
  });
});

describe("shiftIndex", () => {
  test("inserting moves indexes at or after the insert", () => {
    expect(shiftIndex(4, 4, 1)).toBe(5);
    expect(shiftIndex(3, 4, 1)).toBe(3);
  });

  test("deleting drops the deleted index", () => {
    expect(shiftIndex(4, 4, -1)).toBeNull();
    expect(shiftIndex(6, 4, -1)).toBe(5);
  });
});

describe("moveRowFormula", () => {
  test("references to the formula's own row follow it", () => {
    expect(moveRowFormula("=C2*D2", 1, 4)).toBe("=C5*D5");
  });

  test("references to other rows stay put", () => {
    expect(moveRowFormula("=C2/$B$1+B1", 1, 4)).toBe("=C5/$B$1+B1");
  });

  test("$-anchored rows and other sheets stay put", () => {
    expect(moveRowFormula("=C$2+Data!C2", 1, 4)).toBe("=C$2+Data!C2");
  });

  test("running totals keep their anchored start", () => {
    expect(moveRowFormula("=SUM(B$2:B3)", 2, 6)).toBe("=SUM(B$2:B7)");
  });

  test("strings are left alone", () => {
    expect(moveRowFormula('="A2"&A2', 1, 2)).toBe('="A2"&A3');
  });
});
