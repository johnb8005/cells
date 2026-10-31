import { describe, expect, test } from "bun:test";
import { parseFormulaReferences, quoteSheetName } from "../engine/types";

const texts = (formula: string) =>
  parseFormulaReferences(formula).map((r) => r.text);

describe("parseFormulaReferences", () => {
  test("finds cells and ranges", () => {
    expect(texts("=A1+SUM(B2:C5)")).toEqual(["A1", "B2:C5"]);
  });

  test("keeps $ anchors in the reference", () => {
    const refs = parseFormulaReferences("=SUM(B4:$B$5)*$A1");
    expect(refs.map((r) => r.text)).toEqual(["B4:$B$5", "$A1"]);
    expect(refs[0].range).toEqual({
      start: { row: 3, col: 1 },
      end: { row: 4, col: 1 },
    });
    expect(refs[0].start).toBe(5);
    expect(refs[0].end).toBe(12);
  });

  test("ignores function names and text in quotes", () => {
    expect(texts("=LOG10(A1)+ATAN2(B1,C1)")).toEqual(["A1", "B1", "C1"]);
    expect(texts('=CONCAT("A1", B1)')).toEqual(["B1"]);
  });

  test("gives repeated references the same colour", () => {
    const refs = parseFormulaReferences("=A1+B1+a1");
    expect(refs[0].color).toBe(refs[2].color);
    expect(refs[0].color).not.toBe(refs[1].color);
  });

  test("reads references to other sheets", () => {
    const refs = parseFormulaReferences(
      "=Data!A1+SUM('My ''Q1'' Data'!B2:B9)+C3",
    );
    expect(refs.map((r) => r.text)).toEqual([
      "Data!A1",
      "'My ''Q1'' Data'!B2:B9",
      "C3",
    ]);
    expect(refs.map((r) => r.sheet)).toEqual([
      "Data",
      "My 'Q1' Data",
      undefined,
    ]);
    expect(refs[1].range).toEqual({
      start: { row: 1, col: 1 },
      end: { row: 8, col: 1 },
    });
  });

  test("colours a sheet's A1 apart from the local A1", () => {
    const refs = parseFormulaReferences("=A1+Data!A1");
    expect(refs[0].color).not.toBe(refs[1].color);
  });

  test("returns nothing for plain values", () => {
    expect(texts("A1+B1")).toEqual([]);
  });
});

describe("quoteSheetName", () => {
  test("leaves simple names alone", () => {
    expect(quoteSheetName("Data")).toBe("Data");
    expect(quoteSheetName("Sheet2")).toBe("Sheet2");
  });

  test("quotes names with spaces, quotes or that look like cells", () => {
    expect(quoteSheetName("My Data")).toBe("'My Data'");
    expect(quoteSheetName("Bob's")).toBe("'Bob''s'");
    expect(quoteSheetName("Q1")).toBe("'Q1'");
    expect(quoteSheetName("2026")).toBe("'2026'");
  });
});
