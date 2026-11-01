import { describe, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { detectDelimiter, htmlTableRows, parseCSV } from "../engine/xlsx";
import {
  importSpreadsheetFile,
  sheetNameFromFile,
  UnsupportedSpreadsheetError,
} from "../engine/importFile";

describe("CSV separators", () => {
  test("comma, semicolon and tab files all split into columns", () => {
    expect(parseCSV("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseCSV("a;b;c\n1;2;3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
    expect(parseCSV("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(detectDelimiter('name,"x;y"\n')).toBe(",");
    expect(detectDelimiter("single")).toBe(",");
  });
});

describe("Excel web pages", () => {
  test("the first table's rows are read", () => {
    const register = !GlobalRegistrator.isRegistered;
    if (register) GlobalRegistrator.register();
    try {
      expect(
        htmlTableRows(
          "<html><body><table><tr><th>Item</th><th>Cost</th></tr><tr><td>Tea</td><td> 3 </td></tr></table></body></html>",
        ),
      ).toEqual([
        ["Item", "Cost"],
        ["Tea", "3"],
      ]);
    } finally {
      if (register) void GlobalRegistrator.unregister();
    }
  });
});

describe("importSpreadsheetFile", () => {
  test("an old binary .xls explains what to do", async () => {
    const ole = new Uint8Array([
      0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0,
    ]);
    const err = await importSpreadsheetFile(new File([ole], "old.xls")).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(UnsupportedSpreadsheetError);
    expect(err.message).toContain("Save it as .xlsx");
  });

  test("sheet names drop the extension", () => {
    expect(sheetNameFromFile("Budget.xls")).toBe("Budget");
    expect(sheetNameFromFile("data.csv")).toBe("data");
  });
});
