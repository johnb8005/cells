import { test, expect, describe } from "bun:test";
import {
  adjustFormulaReferences,
  computeFillLane,
  toTSV,
  parseTSV,
  findJumpTarget,
} from "../engine/formulaUtils";

describe("adjustFormulaReferences", () => {
  test("shifts relative references by row and column", () => {
    expect(adjustFormulaReferences("=A1+B2", 1, 0)).toBe("=A2+B3");
    expect(adjustFormulaReferences("=A1+B2", 0, 1)).toBe("=B1+C2");
    expect(adjustFormulaReferences("=A1", 2, 3)).toBe("=D3");
  });

  test("respects $ anchors", () => {
    expect(adjustFormulaReferences("=$A$1", 5, 5)).toBe("=$A$1");
    expect(adjustFormulaReferences("=$A1", 1, 1)).toBe("=$A2");
    expect(adjustFormulaReferences("=A$1", 1, 1)).toBe("=B$1");
  });

  test("adjusts ranges inside functions", () => {
    expect(adjustFormulaReferences("=SUM(A1:B5)", 1, 0)).toBe("=SUM(A2:B6)");
    expect(adjustFormulaReferences("=SUM(A1:A10)/COUNT(B1:B10)", 0, 2)).toBe(
      "=SUM(C1:C10)/COUNT(D1:D10)",
    );
  });

  test("does not touch function names that look like references", () => {
    expect(adjustFormulaReferences("=LOG10(A1)", 1, 0)).toBe("=LOG10(A2)");
  });

  test("does not touch quoted strings", () => {
    expect(adjustFormulaReferences('=CONCAT("A1", B1)', 1, 1)).toBe(
      '=CONCAT("A1", C2)',
    );
  });

  test("references moved off-sheet become #REF!", () => {
    expect(adjustFormulaReferences("=A1", -1, 0)).toBe("=#REF!");
    expect(adjustFormulaReferences("=A1+B2", 0, -1)).toBe("=#REF!+A2");
  });

  test("non-formulas and zero deltas pass through", () => {
    expect(adjustFormulaReferences("hello A1", 1, 1)).toBe("hello A1");
    expect(adjustFormulaReferences("=A1+B2", 0, 0)).toBe("=A1+B2");
  });
});

describe("computeFillLane", () => {
  test("continues a linear numeric series downward", () => {
    const result = computeFillLane([{ value: 1 }, { value: 2 }], 3, 1, "row");
    expect(result.map((r) => r.value)).toEqual([3, 4, 5]);
  });

  test("continues a stepped series", () => {
    const result = computeFillLane(
      [{ value: 10 }, { value: 20 }, { value: 30 }],
      2,
      1,
      "row",
    );
    expect(result.map((r) => r.value)).toEqual([40, 50]);
  });

  test("extends a series backward when filling up", () => {
    const result = computeFillLane([{ value: 5 }, { value: 7 }], 2, -1, "row");
    expect(result.map((r) => r.value)).toEqual([3, 1]);
  });

  test("copies a single number instead of incrementing", () => {
    const result = computeFillLane([{ value: 42 }], 3, 1, "row");
    expect(result.map((r) => r.value)).toEqual([42, 42, 42]);
  });

  test("increments text with a trailing number", () => {
    const result = computeFillLane([{ value: "Week 1" }], 3, 1, "row");
    expect(result.map((r) => r.value)).toEqual(["Week 2", "Week 3", "Week 4"]);
  });

  test("shifts formula references by the fill offset", () => {
    const result = computeFillLane(
      [{ value: null, formula: "=A1*2" }],
      2,
      1,
      "row",
    );
    expect(result[0].formula).toBe("=A2*2");
    expect(result[1].formula).toBe("=A3*2");
  });

  test("shifts formula references along columns for horizontal fills", () => {
    const result = computeFillLane(
      [{ value: null, formula: "=A1*2" }],
      2,
      1,
      "col",
    );
    expect(result[0].formula).toBe("=B1*2");
    expect(result[1].formula).toBe("=C1*2");
  });

  test("repeats mixed content cyclically", () => {
    const result = computeFillLane(
      [{ value: "a" }, { value: "b" }],
      4,
      1,
      "row",
    );
    expect(result.map((r) => r.value)).toEqual(["a", "b", "a", "b"]);
  });

  test("carries formats along", () => {
    const result = computeFillLane(
      [
        { value: 1, format: { bold: true } },
        { value: 2, format: { bold: true } },
      ],
      1,
      1,
      "row",
    );
    expect(result[0].format).toEqual({ bold: true });
  });
});

describe("TSV round trip", () => {
  test("serializes and parses", () => {
    const rows = [
      ["a", "b"],
      ["1", "2"],
    ];
    expect(parseTSV(toTSV(rows))).toEqual(rows);
  });

  test("handles CRLF and trailing newline", () => {
    expect(parseTSV("a\tb\r\nc\td\r\n")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });
});

describe("findJumpTarget", () => {
  // Data in positions 2..5 and 8
  const filled = new Set([2, 3, 4, 5, 8]);
  const isFilled = (p: number) => filled.has(p);

  test("jumps from empty space to the next data block", () => {
    expect(findJumpTarget(0, 1, isFilled, 100)).toBe(2);
  });

  test("jumps to the far edge of the current block", () => {
    expect(findJumpTarget(2, 1, isFilled, 100)).toBe(5);
  });

  test("jumps across a gap from a block edge", () => {
    expect(findJumpTarget(5, 1, isFilled, 100)).toBe(8);
  });

  test("stops at the limit when no more data", () => {
    expect(findJumpTarget(8, 1, isFilled, 100)).toBe(100);
  });

  test("jumps backward", () => {
    expect(findJumpTarget(8, -1, isFilled, 100)).toBe(5);
    expect(findJumpTarget(5, -1, isFilled, 100)).toBe(2);
    expect(findJumpTarget(2, -1, isFilled, 100)).toBe(0);
  });
});
