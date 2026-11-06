import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import {
  createConditionalFormatter,
  mixColors,
  scaleColor,
  scaleStats,
  shiftRules,
} from "../engine/conditionalFormat";
import {
  activeSheetFormatter,
  addRule,
  clearRulesIn,
  deleteRule,
  getRules,
  hasRulesIn,
  moveRule,
  updateRule,
} from "../engine/conditionalFormatOps";
import {
  fromExcelConditionalFormats,
  toExcelConditionalFormats,
} from "../engine/xlsxConditional";
import {
  parseRangeText,
  rangeToText,
} from "../components/ConditionalFormatPanel";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { insertRows, deleteColumns } from "../engine/structureOps";
import { importWorksheet, writeWorksheet } from "../engine/xlsx";
import type { CellRange, ConditionalFormatRule } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

const GREEN = { backgroundColor: "#b7e1cd", textColor: "#0d652d" };
const RED = { backgroundColor: "#f4c7c3" };

describe("colour scales", () => {
  test("mix colours and place numbers between min, mid and max", () => {
    expect(mixColors("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixColors("#ff0000", "#0000ff", 0)).toBe("#ff0000");
    expect(scaleStats([5, 1, 3, 10])).toEqual({ min: 1, mid: 4, max: 10 });
    expect(scaleStats([])).toBeNull();
    const stats = { min: 0, mid: 50, max: 100 };
    const twoColour = { min: "#ffffff", max: "#000000" };
    expect(scaleColor(0, stats, twoColour)).toBe("#ffffff");
    expect(scaleColor(100, stats, twoColour)).toBe("#000000");
    const threeColour = { min: "#ff0000", mid: "#ffff00", max: "#00ff00" };
    expect(scaleColor(50, stats, threeColour)).toBe("#ffff00");
    expect(scaleColor(25, stats, threeColour)).toBe("#ff8000");
  });
});

describe("the formatter", () => {
  const values: Record<string, string | number> = {
    "0,0": 5,
    "1,0": 50,
    "2,0": "late",
    "3,0": 100,
  };
  const source = {
    cell: (row: number, col: number) => {
      const value = values[`${row},${col}`] ?? null;
      return { value, display: value === null ? "" : String(value) };
    },
    numbersIn: () =>
      Object.values(values).filter((v): v is number => typeof v === "number"),
  };

  test("styles cells that meet the condition, in its range only", () => {
    const format = createConditionalFormatter(
      [
        {
          id: "a",
          range: R(0, 0, 9, 0),
          type: "condition",
          condition: { type: "gt", value: "10" },
          style: GREEN,
        },
      ],
      source,
    );
    expect(format(0, 0)).toBeUndefined();
    expect(format(1, 0)).toEqual(GREEN);
    // Text never passes a number test
    expect(format(2, 0)).toBeUndefined();
    expect(format(1, 1)).toBeUndefined();
  });

  test("earlier rules win, later ones fill in what they leave unset", () => {
    const format = createConditionalFormatter(
      [
        {
          id: "a",
          range: R(0, 0, 9, 0),
          type: "condition",
          condition: { type: "gte", value: "100" },
          style: RED,
        },
        {
          id: "b",
          range: R(0, 0, 9, 0),
          type: "condition",
          condition: { type: "notEmpty" },
          style: GREEN,
        },
      ],
      source,
    );
    expect(format(3, 0)).toEqual({ ...GREEN, ...RED });
    expect(format(0, 0)).toEqual(GREEN);
    expect(format(5, 0)).toBeUndefined();
  });

  test("text conditions ignore case", () => {
    const format = createConditionalFormatter(
      [
        {
          id: "a",
          range: R(0, 0, 9, 0),
          type: "condition",
          condition: { type: "textContains", value: "LAT" },
          style: RED,
        },
      ],
      source,
    );
    expect(format(2, 0)).toEqual(RED);
  });

  test("a colour scale shades only numbers", () => {
    const format = createConditionalFormatter(
      [
        {
          id: "s",
          range: R(0, 0, 9, 0),
          type: "colorScale",
          scale: { min: "#ffffff", max: "#000000" },
        },
      ],
      source,
    );
    expect(format(0, 0)).toEqual({ backgroundColor: "#ffffff" });
    expect(format(3, 0)).toEqual({ backgroundColor: "#000000" });
    expect(format(2, 0)).toBeUndefined();
  });

  test("rules move with inserted and deleted rows and columns", () => {
    const rule: ConditionalFormatRule = {
      id: "a",
      range: R(1, 1, 4, 2),
      type: "condition",
      condition: { type: "notEmpty" },
      style: RED,
    };
    expect(shiftRules([rule], "row", 0, 2)[0].range).toEqual(R(3, 1, 6, 2));
    expect(shiftRules([rule], "col", 2, 1)[0].range).toEqual(R(1, 1, 4, 3));
    expect(shiftRules([rule], "col", 1, -2)).toEqual([]);
  });
});

describe("range text", () => {
  test("reads cells, ranges and whole columns", () => {
    expect(parseRangeText("b2:a1")).toEqual(R(0, 0, 1, 1));
    expect(parseRangeText("$C$3")).toEqual(R(2, 2, 2, 2));
    expect(rangeToText(parseRangeText("B:C")!)).toBe("B:C");
    expect(rangeToText(R(0, 0, 9, 1))).toBe("A1:B10");
    expect(parseRangeText("nope")).toBeNull();
    expect(parseRangeText("A1:B2:C3")).toBeNull();
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  store.setCell(0, 0, 5);
  store.setCell(1, 0, 50);
  store.setCell(2, 0, null, "=A1*40");
  formulaEngine.loadWorkbook();
}

describe("rules on the sheet", () => {
  beforeEach(load);

  test("add, edit, reorder and delete are each one undo step", () => {
    const id = addRule({
      type: "condition",
      range: R(0, 0, 9, 0),
      condition: { type: "gt", value: "10" },
      style: GREEN,
    });
    expect(getRules()).toHaveLength(1);
    const format = activeSheetFormatter()!;
    expect(format(0, 0)).toBeUndefined();
    expect(format(1, 0)).toEqual(GREEN);
    // Formula results count: =A1*40 is 200
    expect(format(2, 0)).toEqual(GREEN);

    updateRule(id, {
      type: "condition",
      range: R(0, 0, 9, 0),
      condition: { type: "lt", value: "10" },
      style: RED,
    });
    expect(activeSheetFormatter()!(0, 0)).toEqual(RED);
    history.undo();
    expect(activeSheetFormatter()!(0, 0)).toBeUndefined();

    const second = addRule({
      type: "colorScale",
      range: R(0, 0, 2, 0),
      scale: { min: "#ffffff", max: "#57bb8a" },
    });
    moveRule(second, -1);
    expect(getRules()[0].id).toBe(second);
    deleteRule(second);
    expect(getRules().map((r) => r.id)).toEqual([id]);
    history.undo();
    expect(getRules()).toHaveLength(2);
    history.undo();
    expect(getRules()[0].id).toBe(id);
  });

  test("clearing the selection's rules, and following inserted rows", () => {
    addRule({
      type: "condition",
      range: R(0, 0, 2, 0),
      condition: { type: "notEmpty" },
      style: RED,
    });
    expect(hasRulesIn(R(5, 5, 6, 6))).toBe(false);
    expect(hasRulesIn(R(2, 0, 3, 3))).toBe(true);
    insertRows(0);
    expect(getRules()[0].range).toEqual(R(1, 0, 3, 0));
    deleteColumns(0);
    expect(getRules()).toEqual([]);
    history.undo();
    clearRulesIn(R(2, 0, 2, 0));
    expect(getRules()).toEqual([]);
  });
});

describe("xlsx", () => {
  beforeEach(load);

  const rules: ConditionalFormatRule[] = [
    {
      id: "1",
      range: R(0, 0, 9, 0),
      type: "condition",
      condition: { type: "between", value: "10", value2: "60" },
      style: { ...GREEN, bold: true },
    },
    {
      id: "2",
      range: R(0, 1, 9, 1),
      type: "condition",
      condition: { type: "textContains", value: 'say "hi"' },
      style: RED,
    },
    {
      id: "3",
      range: R(0, 1, 9, 1),
      type: "condition",
      condition: { type: "textStartsWith", value: "Inv" },
      style: { italic: true },
    },
    {
      id: "4",
      range: R(0, 2, 9, 2),
      type: "condition",
      condition: { type: "empty" },
      style: RED,
    },
    {
      id: "5",
      range: R(0, 3, 9, 3),
      type: "condition",
      condition: { type: "eq", value: "Done" },
      style: GREEN,
    },
    {
      id: "6",
      range: R(0, 4, 9, 5),
      type: "colorScale",
      scale: { min: "#e67c73", mid: "#ffd666", max: "#57bb8a" },
    },
  ];

  test("rules convert to Excel's model and back", () => {
    const excel = toExcelConditionalFormats(rules, (t) =>
      t.trim() !== "" && !isNaN(Number(t)) ? Number(t) : null,
    );
    expect(excel[0]).toMatchObject({
      ref: "A1:A10",
      rules: [{ type: "cellIs", operator: "between", formulae: ["10", "60"] }],
    });
    let n = 0;
    const back = fromExcelConditionalFormats(excel, () => String(++n));
    expect(back).toEqual(rules);
  });

  test("a saved workbook keeps its rules", async () => {
    store.getActiveSheet().conditionalFormats = rules;
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    const buffer = await workbook.xlsx.writeBuffer();

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    store.reset();
    importWorksheet(loaded.worksheets[0]);
    const imported = getRules();
    expect(imported.map(({ id: _id, ...r }) => r)).toEqual(
      rules.map(({ id: _id, ...r }) => r),
    );
  });
});
