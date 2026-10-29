import { describe, expect, test } from "bun:test";
import { parseFormulaReferences } from "../engine/types";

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

  test("returns nothing for plain values", () => {
    expect(texts("A1+B1")).toEqual([]);
  });
});
