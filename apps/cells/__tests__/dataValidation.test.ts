import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import {
  checkValue,
  fromExcelValidations,
  invalidMessage,
  parseItems,
  parseSource,
  ruleAt,
  toExcelValidation,
} from "../engine/validation";
import {
  activeSheetValidator,
  checkInput,
  getValidations,
  hasValidationsIn,
  listItems,
  removeValidationsIn,
  saveValidation,
  validationAt,
  validationNotice,
} from "../engine/validationOps";
import { commitCellInput } from "../engine/cellOps";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { insertRows } from "../engine/structureOps";
import { importWorksheet, writeWorksheet } from "../engine/xlsx";
import type { CellRange, ValidationRule } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

const cell = (
  value: string | number | null,
  display = String(value ?? ""),
) => ({
  value,
  display,
});

describe("rules", () => {
  test("typed items and list ranges", () => {
    expect(parseItems(" Yes, No ,, yes,Maybe ")).toEqual([
      "Yes",
      "No",
      "yes",
      "Maybe",
    ]);
    expect(parseSource("$F$2:$F$9")).toEqual({
      sheet: undefined,
      range: R(1, 5, 8, 5),
    });
    expect(parseSource("'My lists'!b3:a1")).toEqual({
      sheet: "My lists",
      range: R(0, 0, 2, 1),
    });
    expect(parseSource("nope")).toBeNull();
  });

  test("lists match ignoring case, blanks always pass", () => {
    const list = { type: "list" as const, items: ["Done", "1.5"] };
    expect(checkValue(list, cell("done"), list.items)).toBe(true);
    expect(checkValue(list, cell("Later"), list.items)).toBe(false);
    expect(checkValue(list, cell(1.5, "1.50"), list.items)).toBe(true);
    expect(checkValue(list, cell(null), list.items)).toBe(true);
  });

  test("number rules", () => {
    const between = {
      type: "number" as const,
      condition: { type: "between" as const, value: "1", value2: "10" },
    };
    expect(checkValue(between, cell(5))).toBe(true);
    expect(checkValue(between, cell(11))).toBe(false);
    expect(checkValue(between, cell("five"))).toBe(false);
    expect(invalidMessage(between)).toBe("Enter a number between 1 and 10.");
    const gt = {
      type: "number" as const,
      condition: { type: "gt" as const, value: "0" },
    };
    expect(checkValue(gt, cell(0))).toBe(false);
    expect(invalidMessage(gt)).toBe("Enter a number greater than 0.");
  });

  test("the newest rule over a cell wins", () => {
    const a: ValidationRule = {
      id: "a",
      range: R(0, 0, 9, 0),
      criteria: { type: "list", items: ["x"] },
      reject: true,
    };
    const b: ValidationRule = { ...a, id: "b", range: R(5, 0, 5, 0) };
    expect(ruleAt([a, b], 5, 0)?.id).toBe("b");
    expect(ruleAt([a, b], 4, 0)?.id).toBe("a");
    expect(ruleAt([a, b], 4, 1)).toBeUndefined();
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  store.setCell(0, 5, "Low");
  store.setCell(1, 5, "Medium");
  store.setCell(2, 5, "High");
  store.setCell(3, 5, "Low");
  formulaEngine.loadWorkbook();
}

describe("on the sheet", () => {
  beforeEach(load);

  test("a reject rule refuses bad input, a warning rule keeps and flags it", () => {
    const notices: string[] = [];
    const stop = validationNotice.subscribe((m) => notices.push(m));
    saveValidation(R(0, 0, 9, 0), { type: "list", items: ["Yes", "No"] }, true);
    commitCellInput(0, 0, "yes");
    expect(store.getCell(0, 0)?.value).toBe("yes");
    commitCellInput(0, 0, "Perhaps");
    expect(store.getCell(0, 0)?.value).toBe("yes");
    expect(notices).toEqual(["Enter an item from the list (Yes, No)."]);

    saveValidation(
      R(0, 1, 9, 1),
      {
        type: "number",
        condition: { type: "between", value: "1", value2: "10" },
      },
      false,
    );
    commitCellInput(0, 1, "42");
    expect(store.getCell(0, 1)?.value).toBe(42);
    expect(notices).toHaveLength(2);
    const validator = activeSheetValidator()!;
    expect(validator(0, 1)).toMatchObject({ list: false, invalid: true });
    expect(validator(0, 0)).toMatchObject({ list: true, invalid: false });
    expect(validator(0, 2)).toBeUndefined();
    // Formulas are checked once they have a result
    expect(checkInput(1, 1, "=A1")).toEqual({ ok: true });
    stop();
  });

  test("a list from a range, skipping blanks and repeats", () => {
    saveValidation(
      R(0, 0, 0, 0),
      { type: "listRange", source: "F1:F10" },
      true,
    );
    expect(listItems(validationAt(0, 0)!.criteria)).toEqual([
      "Low",
      "Medium",
      "High",
    ]);
    expect(checkInput(0, 0, "high")).toEqual({ ok: true });
    expect(checkInput(0, 0, "Urgent").ok).toBe(false);
  });

  test("saving, removing and undo; rules follow inserted rows", () => {
    const list = { type: "list" as const, items: ["a"] };
    const first = saveValidation(R(2, 0, 3, 0), list, true);
    // A new rule over the whole of an older one replaces it
    saveValidation(R(0, 0, 9, 0), list, false);
    expect(getValidations().map((r) => r.id)).not.toContain(first);
    expect(getValidations()).toHaveLength(1);
    history.undo();
    expect(getValidations().map((r) => r.id)).toEqual([first]);

    insertRows(0);
    expect(getValidations()[0].range).toEqual(R(3, 0, 4, 0));
    expect(hasValidationsIn(R(0, 0, 2, 5))).toBe(false);
    expect(hasValidationsIn(R(4, 0, 4, 0))).toBe(true);
    removeValidationsIn(R(4, 0, 4, 0));
    expect(getValidations()).toEqual([]);
  });
});

describe("xlsx", () => {
  beforeEach(load);

  const rules: ValidationRule[] = [
    {
      id: "1",
      range: R(1, 0, 20, 0),
      criteria: { type: "list", items: ["To do", "Doing", "Done"] },
      reject: true,
    },
    {
      id: "2",
      range: R(1, 1, 20, 2),
      criteria: {
        type: "number",
        condition: { type: "between", value: "0", value2: "100" },
      },
      reject: false,
    },
    {
      id: "3",
      range: R(1, 3, 5, 3),
      criteria: { type: "listRange", source: "Lists!A1:A5" },
      reject: true,
    },
    {
      id: "4",
      range: R(0, 4, 0, 4),
      criteria: { type: "number", condition: { type: "gte", value: "1" } },
      reject: true,
    },
  ];

  test("rules convert to Excel's model", () => {
    expect(toExcelValidation(rules[0])).toMatchObject({
      address: "A2:A21",
      validation: {
        type: "list",
        formulae: ['"To do,Doing,Done"'],
        errorStyle: "stop",
      },
    });
    expect(toExcelValidation(rules[2])?.validation.formulae).toEqual([
      "Lists!$A$1:$A$5",
    ]);
  });

  test("a saved workbook keeps its rules", async () => {
    store.getActiveSheet().validations = rules;
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    const buffer = await workbook.xlsx.writeBuffer();

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    store.reset();
    importWorksheet(loaded.worksheets[0]);
    const strip = (list: ValidationRule[]) =>
      list
        .map(({ id: _id, ...r }) => r)
        .sort((a, b) => a.range.start.col - b.range.start.col);
    expect(strip(getValidations())).toEqual(strip(rules));
  });

  test("Excel's whole-number rules and information style", () => {
    let n = 0;
    expect(
      fromExcelValidations(
        {
          B2: {
            type: "whole",
            operator: "lessThan",
            formulae: [10],
            errorStyle: "information",
          },
          B3: {
            type: "whole",
            operator: "lessThan",
            formulae: [10],
            errorStyle: "information",
          },
          C1: { type: "date", formulae: [1] },
        } as never,
        () => String(++n),
      ),
    ).toEqual([
      {
        id: "1",
        range: R(1, 1, 2, 1),
        criteria: { type: "number", condition: { type: "lt", value: "10" } },
        reject: false,
      },
    ]);
  });
});
