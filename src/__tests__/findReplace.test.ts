import { beforeEach, describe, expect, test } from "bun:test";
import {
  replaceText,
  searchPattern,
  stepMatch,
  textMatches,
} from "../engine/findReplace";
import {
  type FindQuery,
  findMatches,
  nextMatch,
  replaceAll,
  replaceMatch,
} from "../engine/findOps";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { addSheet } from "../engine/sheetOps";

describe("searchPattern", () => {
  test("is case-insensitive by default and escapes the text", () => {
    const p = searchPattern("a.b")!;
    expect(textMatches("xA.Bx", p)).toBe(true);
    expect(textMatches("axb", p)).toBe(false);
  });

  test("match case and entire cell", () => {
    expect(
      textMatches("Apple", searchPattern("apple", { matchCase: true })!),
    ).toBe(false);
    const whole = searchPattern("apple", { entireCell: true })!;
    expect(textMatches("APPLE", whole)).toBe(true);
    expect(textMatches("apple pie", whole)).toBe(false);
  });

  test("regular expressions, and bad ones find nothing", () => {
    expect(
      textMatches("Q3-2026", searchPattern("q\\d-\\d+", { regex: true })!),
    ).toBe(true);
    expect(searchPattern("(", { regex: true })).toBeNull();
    expect(searchPattern("")).toBeNull();
  });
});

describe("replaceText", () => {
  test("replaces every occurrence, keeping $ literal", () => {
    expect(replaceText("a-a-A", searchPattern("a")!, "$1")).toBe("$1-$1-$1");
  });

  test("regex replacements can use groups", () => {
    const p = searchPattern("(\\w+)@(\\w+)", { regex: true })!;
    expect(replaceText("ann@corp", p, "$2:$1", { regex: true })).toBe(
      "corp:ann",
    );
  });
});

describe("stepMatch", () => {
  const m = [
    { sheetIndex: 0, row: 1, col: 0 },
    { sheetIndex: 0, row: 3, col: 2 },
    { sheetIndex: 1, row: 0, col: 0 },
  ];
  test("goes to the next match in reading order and wraps", () => {
    expect(stepMatch(m, { sheetIndex: 0, row: 1, col: 0 }, true)).toBe(m[1]);
    expect(stepMatch(m, { sheetIndex: 0, row: 9, col: 9 }, true)).toBe(m[2]);
    expect(stepMatch(m, { sheetIndex: 1, row: 5, col: 0 }, true)).toBe(m[0]);
    expect(stepMatch(m, { sheetIndex: 0, row: 1, col: 0 }, false)).toBe(m[2]);
    expect(
      stepMatch([], { sheetIndex: 0, row: 0, col: 0 }, true),
    ).toBeUndefined();
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  const rows: (string | number)[][] = [
    ["Region", "Units"],
    ["North", 10],
    ["north east", 20],
    ["South", "=B2+B3"],
  ];
  rows.forEach((cells, row) =>
    cells.forEach((value, col) =>
      typeof value === "string" && value.startsWith("=")
        ? store.setCell(row, col, null, value)
        : store.setCell(row, col, value),
    ),
  );
  formulaEngine.loadWorkbook();
  selection.setActiveCell(0, 0);
}

const q = (text: string, extra: Partial<FindQuery> = {}): FindQuery => ({
  text,
  options: {},
  scope: "all",
  ...extra,
});
const at = (query: FindQuery) => findMatches(query).map((m) => [m.row, m.col]);

describe("find and replace in the workbook", () => {
  beforeEach(load);

  test("finds what cells show, in reading order", () => {
    expect(at(q("north"))).toEqual([
      [1, 0],
      [2, 0],
    ]);
    // A formula's result is found, its text only with "formulas"
    expect(at(q("30"))).toEqual([[3, 1]]);
    expect(at(q("B2"))).toEqual([]);
    expect(at(q("B2", { options: { formulas: true } }))).toEqual([[3, 1]]);
  });

  test("options narrow the search", () => {
    expect(at(q("north", { options: { matchCase: true } }))).toEqual([[2, 0]]);
    expect(at(q("north", { options: { entireCell: true } }))).toEqual([[1, 0]]);
  });

  test("scopes: all sheets, this sheet, a range", () => {
    addSheet("Other");
    store.setCell(0, 0, "North pole");
    formulaEngine.loadWorkbook();
    expect(findMatches(q("north")).length).toBe(3);
    expect(findMatches(q("north", { scope: "sheet" })).length).toBe(1);
    const first = store.getWorkbook().sheets[0].id;
    const range = { start: { row: 2, col: 0 }, end: { row: 3, col: 1 } };
    expect(
      at(q("north", { scope: "range", range, rangeSheetId: first })),
    ).toEqual([[2, 0]]);
  });

  test("next match goes across tabs from the active cell", () => {
    addSheet("Other");
    store.setCell(4, 4, "north");
    const matches = findMatches(q("north"));
    store.setActiveSheet(store.getWorkbook().sheets[0].id);
    selection.setActiveCell(2, 0);
    expect(nextMatch(matches, true)?.sheetIndex).toBe(1);
    expect(nextMatch(matches, false)?.row).toBe(1);
  });

  test("replace all changes values, keeps numbers numeric and is one undo", () => {
    expect(replaceAll(q("north"), "West")).toBe(2);
    expect(store.getCell(1, 0)?.value).toBe("West");
    expect(store.getCell(2, 0)?.value).toBe("West east");
    expect(replaceAll(q("10"), "15")).toBe(1);
    expect(store.getCell(1, 1)?.value).toBe(15);
    expect(store.getCell(3, 1)?.computedValue).toBe(35);
    history.undo();
    expect(store.getCell(1, 1)?.value).toBe(10);
    expect(store.getCell(3, 1)?.computedValue).toBe(30);
    history.undo();
    expect(store.getCell(1, 0)?.value).toBe("North");
    expect(store.getCell(2, 0)?.value).toBe("north east");
  });

  test("formulas are only rewritten when searching within them", () => {
    expect(replaceAll(q("30"), "99")).toBe(0);
    const query = q("B3", { options: { formulas: true } });
    expect(replaceAll(query, "B2")).toBe(1);
    expect(store.getCell(3, 1)?.formula).toBe("=B2+B2");
    expect(store.getCell(3, 1)?.computedValue).toBe(20);
  });

  test("replace one cell", () => {
    const query = q("north");
    const [first] = findMatches(query);
    expect(replaceMatch(query, first, "Up")).toBe(true);
    expect(store.getCell(1, 0)?.value).toBe("Up");
    expect(store.getCell(2, 0)?.value).toBe("north east");
  });
});
