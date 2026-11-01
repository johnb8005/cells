import { test, expect, describe } from "bun:test";
import {
  cellKey,
  colToLetter,
  letterToCol,
  cellAddressToString,
  parseCellAddress,
  generateUUID,
} from "../engine/types";

describe("cellKey", () => {
  test("creates correct key from row and col", () => {
    expect(cellKey(0, 0)).toBe("0,0");
    expect(cellKey(5, 10)).toBe("5,10");
    expect(cellKey(100, 26)).toBe("100,26");
  });
});

describe("colToLetter", () => {
  test("converts column index to letter", () => {
    expect(colToLetter(0)).toBe("A");
    expect(colToLetter(1)).toBe("B");
    expect(colToLetter(25)).toBe("Z");
    expect(colToLetter(26)).toBe("AA");
    expect(colToLetter(27)).toBe("AB");
    expect(colToLetter(51)).toBe("AZ");
    expect(colToLetter(52)).toBe("BA");
  });
});

describe("letterToCol", () => {
  test("converts letter to column index", () => {
    expect(letterToCol("A")).toBe(0);
    expect(letterToCol("B")).toBe(1);
    expect(letterToCol("Z")).toBe(25);
    expect(letterToCol("AA")).toBe(26);
    expect(letterToCol("AB")).toBe(27);
    expect(letterToCol("AZ")).toBe(51);
    expect(letterToCol("BA")).toBe(52);
  });
});

describe("cellAddressToString", () => {
  test("converts row/col to cell address string", () => {
    expect(cellAddressToString(0, 0)).toBe("A1");
    expect(cellAddressToString(0, 1)).toBe("B1");
    expect(cellAddressToString(9, 0)).toBe("A10");
    expect(cellAddressToString(0, 26)).toBe("AA1");
  });
});

describe("parseCellAddress", () => {
  test("parses cell address string to row/col", () => {
    expect(parseCellAddress("A1")).toEqual({ row: 0, col: 0 });
    expect(parseCellAddress("B1")).toEqual({ row: 0, col: 1 });
    expect(parseCellAddress("A10")).toEqual({ row: 9, col: 0 });
    expect(parseCellAddress("AA1")).toEqual({ row: 0, col: 26 });
  });

  test("returns null for invalid addresses", () => {
    expect(parseCellAddress("")).toBeNull();
    expect(parseCellAddress("123")).toBeNull();
  });
});

describe("generateUUID", () => {
  test("generates valid UUID format", () => {
    const uuid = generateUUID();
    expect(uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  test("generates unique UUIDs", () => {
    const uuid1 = generateUUID();
    const uuid2 = generateUUID();
    expect(uuid1).not.toBe(uuid2);
  });
});
