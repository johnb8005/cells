import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import {
  conditionFormula,
  conditionFromFormula,
  createConditionalFormatter,
  describeRule,
  mixColors,
  parseRangeText,
  rangeToText,
  rulesFromExcel,
  scaleColor,
  shiftRules,
} from "../engine/conditionalFormat";
import {
  clearRulesIn,
  conditionalCellView,
  deleteRule,
  draftRule,
  getRules,
  moveRule,
  saveRule,
} from "../engine/conditionalFormatOps";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { selection } from "../engine/selection";
import { commitCellInput } from "../engine/cellOps";
import { insertRows } from "../engine/structureOps";
import { importWorksheet, writeWorksheet } from "../engine/xlsx";
import type {
  CellRange,
  ConditionalRule,
  FilterCondition,
  SingleColorRule,
} from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

const single = (
  id: string,
  range: CellRange,
  condition: FilterCondition,
  backgroundColor = "#b7e1cd",
): SingleColorRule => ({
  id,
  range,
  kind: "single",
  condition,
  style: { backgroundColor },
});

const num = (t: string) => (t.trim() === "" || isNaN(+t) ? null : +t);

describe("conditional format helpers", () => {
  test("ranges read and write like A1:B2", () => {
    expect(parseRangeText("b2:d9")).toEqual(R(1, 1, 8, 3));
    expect(parseRangeText("$D$9:$B$2")).toEqual(R(1, 1, 8, 3));
    expect(parseRangeText("C3")).toEqual(R(2, 2, 2, 2));
    expect(parseRangeText("hello")).toBeNull();
    expect(parseRangeText("A0")).toBeNull();
    expect(rangeToText(R(1, 1, 8, 3))).toBe("B2:D9");
    expect(rangeToText(R(2, 2, 2, 2))).toBe("C3");
  });

  test("colour scales mix from the lowest to the highest value", () => {
    expect(mixColors("#000000", "#ffffff", 0.5)).toBe("#808080");
    const colors = { minColor: "#ff0000", maxColor: "#0000ff" };
    expect(scaleColor(0, 0, 10, colors)).toBe("#ff0000");
    expect(scaleColor(10, 0, 10, colors)).toBe("#0000ff");
    const three = { ...colors, midColor: "#00ff00" };
    expect(scaleColor(5, 0, 10, three)).toBe("#00ff00");
    // A range of equal numbers takes the lowest colour
    expect(scaleColor(3, 3, 3, colors)).toBe("#ff0000");
  });

  test("the first matching rule wins; blank cells can match", () => {
    const values: Record<string, number | string> = {
      "0,0": 5,
      "1,0": 50,
      "2,0": "Done",
    };
    const lookup = (r: number, c: number) => {
      const value = values[`${r},${c}`] ?? null;
      return { value, display: value === null ? "" : String(value) };
    };
    const format = createConditionalFormatter(
      [
        single("a", R(0, 0, 9, 0), { type: "gt", value: "10" }, "#ff0000"),
        single("b", R(0, 0, 9, 0), { type: "gt", value: "1" }, "#00ff00"),
        single("c", R(0, 0, 9, 0), { type: "textIs", value: "done" }),
        single("d", R(0, 0, 9, 0), { type: "empty" }, "#eeeeee"),
        // Not filled in yet: never matches
        single("e", R(0, 0, 9, 0), { type: "lt", value: "" }),
      ],
      lookup,
      num,
    );
    expect(format(0, 0)).toEqual({ backgroundColor: "#00ff00" });
    expect(format(1, 0)).toEqual({ backgroundColor: "#ff0000" });
    expect(format(2, 0)).toEqual({ backgroundColor: "#b7e1cd" });
    expect(format(5, 0)).toEqual({ backgroundColor: "#eeeeee" });
    // Outside every range
    expect(format(0, 1)).toBeUndefined();
  });

  test("colour scales shade numbers only", () => {
    const values = [0, 10, "n/a", 5];
    const format = createConditionalFormatter(
      [
        {
          id: "s",
          range: R(0, 0, 3, 0),
          kind: "scale",
          minColor: "#000000",
          maxColor: "#ffffff",
        },
      ],
      (r) => ({ value: values[r] ?? null, display: String(values[r] ?? "") }),
    );
    expect(format(0, 0)).toEqual({ backgroundColor: "#000000" });
    expect(format(1, 0)).toEqual({ backgroundColor: "#ffffff" });
    expect(format(2, 0)).toBeUndefined();
    expect(format(3, 0)).toEqual({ backgroundColor: "#808080" });
  });

  test("rules move with inserted and deleted rows", () => {
    const rules = [
      single("a", R(2, 0, 5, 1), { type: "notEmpty" }),
      single("b", R(10, 0, 10, 0), { type: "notEmpty" }),
    ];
    expect(shiftRules(rules, "row", 0, 2).map((r) => r.range)).toEqual([
      R(4, 0, 7, 1),
      R(12, 0, 12, 0),
    ]);
    // Deleting all of b's rows drops it
    expect(shiftRules(rules, "row", 10, -1).map((r) => r.id)).toEqual(["a"]);
    expect(shiftRules(rules, "col", 0, 1)[0].range).toEqual(R(2, 1, 5, 2));
  });

  test("describes rules for the list", () => {
    expect(
      describeRule(single("a", R(0, 0, 0, 0), { type: "gt", value: "100" })),
    ).toBe("Greater than 100");
    expect(
      describeRule(
        single("a", R(0, 0, 0, 0), {
          type: "between",
          value: "1",
          value2: "5",
        }),
      ),
    ).toBe("Is between 1 and 5");
  });

  test("Excel formulas read back to the same condition", () => {
    const conditions: FilterCondition[] = [
      { type: "empty" },
      { type: "notEmpty" },
      { type: "textContains", value: 'say "hi"' },
      { type: "textNotContains", value: "x" },
      { type: "textStartsWith", value: "Inv" },
      { type: "textEndsWith", value: ".pdf" },
      { type: "textIs", value: "Done" },
      { type: "eq", value: "3" },
      { type: "neq", value: "3" },
      { type: "neq", value: "No" },
      { type: "gt", value: "10" },
      { type: "gte", value: "1.5" },
      { type: "lt", value: "-2" },
      { type: "lte", value: "0" },
      { type: "between", value: "1", value2: "9" },
      { type: "notBetween", value: "1", value2: "9" },
    ];
    for (const condition of conditions) {
      const formula = conditionFormula(condition, "B2", num);
      expect(conditionFromFormula(formula, "B2")).toEqual(condition);
    }
    expect(conditionFormula({ type: "gt", value: "10" }, "B2", num)).toBe(
      "AND(ISNUMBER(B2),B2>10)",
    );
  });

  test("reads Excel's own cellIs and text rules", () => {
    const rules = rulesFromExcel(
      [
        {
          ref: "A1:A10",
          rules: [
            {
              type: "cellIs",
              operator: "greaterThan",
              formulae: ["100"],
              priority: 2,
              style: {
                fill: {
                  type: "pattern",
                  pattern: "solid",
                  bgColor: { argb: "FFFFC7CE" },
                },
              },
            },
            {
              type: "containsText",
              operator: "containsText",
              text: "late",
              priority: 1,
              style: { font: { bold: true, color: { argb: "FF9C0006" } } },
            },
            // Formula arguments can't be held by a rule: skipped
            {
              type: "cellIs",
              operator: "equal",
              formulae: ["$B$1"],
              priority: 3,
            },
            {
              type: "top10",
              rank: 10,
              percent: false,
              bottom: false,
              priority: 4,
            },
          ],
        },
      ],
      () => "id",
    );
    expect(rules).toEqual([
      {
        id: "id",
        range: R(0, 0, 9, 0),
        kind: "single",
        condition: { type: "textContains", value: "late" },
        style: { bold: true, textColor: "#9c0006" },
      },
      {
        id: "id",
        range: R(0, 0, 9, 0),
        kind: "single",
        condition: { type: "gt", value: "100" },
        style: { backgroundColor: "#ffc7ce" },
      },
    ]);
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  for (let r = 0; r < 4; r++) store.setCell(r, 0, (r + 1) * 10);
  store.setCell(4, 0, "total");
  store.setCell(5, 0, null, "=SUM(A1:A4)");
  formulaEngine.loadWorkbook();
  store.setCellWithComputed(
    5,
    0,
    null,
    "=SUM(A1:A4)",
    formulaEngine.getComputedValue(5, 0),
  );
  selection.setActiveCell(0, 0);
}

describe("conditional formatting on the sheet", () => {
  beforeEach(load);

  test("adding, editing and deleting rules are undoable", () => {
    const rule = single("a", R(0, 0, 5, 0), { type: "gt", value: "25" });
    saveRule(rule);
    expect(getRules()).toEqual([rule]);
    saveRule({ ...rule, condition: { type: "gt", value: "35" } });
    expect(getRules()[0]).toMatchObject({ condition: { value: "35" } });
    history.undo();
    expect(getRules()[0]).toMatchObject({ condition: { value: "25" } });
    deleteRule("a");
    expect(getRules()).toEqual([]);
    history.undo();
    expect(getRules()).toHaveLength(1);
    history.undo();
    expect(getRules()).toEqual([]);
  });

  test("the grid shows matching cells, formulas included, and follows edits", () => {
    saveRule(single("a", R(0, 0, 5, 0), { type: "gte", value: "30" }));
    let view = conditionalCellView();
    const fill = (r: number) =>
      view(store.getCell(r, 0), r, 0)?.format?.backgroundColor;
    expect(fill(0)).toBeUndefined();
    expect(fill(2)).toBe("#b7e1cd");
    // =SUM(A1:A4) is 100
    expect(fill(5)).toBe("#b7e1cd");
    commitCellInput(0, 0, "99");
    view = conditionalCellView();
    expect(fill(0)).toBe("#b7e1cd");
  });

  test("own formats stay; blank cells get the rule's", () => {
    store.setCellFormat(0, 0, { bold: true, backgroundColor: "#ffffff" });
    saveRule(single("a", R(0, 0, 9, 0), { type: "notEmpty" }));
    saveRule(single("b", R(0, 0, 9, 0), { type: "empty" }, "#eeeeee"));
    const view = conditionalCellView();
    expect(view(store.getCell(0, 0), 0, 0)?.format).toEqual({
      bold: true,
      backgroundColor: "#b7e1cd",
    });
    expect(view(undefined, 8, 0)).toEqual({
      value: null,
      format: { backgroundColor: "#eeeeee" },
    });
  });

  test("order, clearing a selection, and inserted rows", () => {
    saveRule(single("a", R(0, 0, 1, 0), { type: "notEmpty" }));
    saveRule(single("b", R(3, 0, 5, 0), { type: "notEmpty" }));
    moveRule("b", -1);
    expect(getRules().map((r) => r.id)).toEqual(["b", "a"]);
    insertRows(0, 2);
    expect(getRules().map((r) => r.range)).toEqual([
      R(5, 0, 7, 0),
      R(2, 0, 3, 0),
    ]);
    clearRulesIn(R(7, 0, 7, 3));
    expect(getRules().map((r) => r.id)).toEqual(["a"]);
  });

  test("a new rule for the selection", () => {
    const rule = draftRule(R(4, 2, 1, 0));
    expect(rule).toMatchObject({
      kind: "single",
      range: R(1, 0, 4, 2),
      condition: { type: "notEmpty" },
    });
    expect(draftRule(R(0, 0, 0, 0), "scale")).toMatchObject({ kind: "scale" });
  });

  test("rules survive saving as .xlsx and opening again", async () => {
    const rules: ConditionalRule[] = [
      {
        id: "1",
        range: R(0, 0, 5, 0),
        kind: "single",
        condition: { type: "between", value: "15", value2: "35" },
        style: { backgroundColor: "#fce8b2", bold: true, textColor: "#990000" },
      },
      single("2", R(0, 1, 9, 1), { type: "textContains", value: "late" }),
      {
        id: "3",
        range: R(0, 2, 9, 2),
        kind: "scale",
        minColor: "#e67c73",
        midColor: "#ffd666",
        maxColor: "#57bb8a",
      },
    ];
    for (const rule of rules) saveRule(rule);
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    const buffer = await workbook.xlsx.writeBuffer();

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    store.reset();
    importWorksheet(loaded.worksheets[0]);
    expect(getRules().map(({ id: _id, ...rest }) => rest)).toEqual(
      rules.map(({ id: _id, ...rest }) => rest),
    );
  });
});
