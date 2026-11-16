import { beforeEach, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import { autoLink, linkLabel, normalizeLink } from "../engine/links";
import {
  hasLinksIn,
  linkAt,
  openLink,
  parseLinkInput,
  removeLinks,
  setLink,
} from "../engine/linkOps";
import { commitCellInput } from "../engine/cellOps";
import { defineName } from "../engine/nameOps";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { selection } from "../engine/selection";
import { formulaEngine } from "../engine/formulas";
import { addSheet } from "../engine/sheetOps";
import { importWorksheet, writeWorksheet } from "../engine/xlsx";
import type { CellRange } from "../engine/types";

const R = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { row: r1, col: c1 },
  end: { row: r2, col: c2 },
});

describe("link addresses", () => {
  test("web, email and workbook addresses; nothing unsafe", () => {
    expect(normalizeLink("example.com")).toBe("https://example.com");
    expect(normalizeLink("www.example.com/a?b=1")).toBe(
      "https://www.example.com/a?b=1",
    );
    expect(normalizeLink("http://intranet.local/x")).toBe(
      "http://intranet.local/x",
    );
    expect(normalizeLink("ana@example.com")).toBe("mailto:ana@example.com");
    expect(normalizeLink("#'My data'!B2")).toBe("#'My data'!B2");
    expect(normalizeLink("javascript:alert(1)")).toBeNull();
    expect(normalizeLink("data:text/html,x")).toBeNull();
    expect(normalizeLink("hello world")).toBeNull();
    expect(normalizeLink("Budget")).toBeNull();
    expect(linkLabel("https://example.com/")).toBe("example.com");
  });

  test("typed addresses that link themselves, like Excel", () => {
    expect(autoLink("https://example.com/report")).toBe(
      "https://example.com/report",
    );
    expect(autoLink("www.example.com")).toBe("https://www.example.com");
    expect(autoLink("ana@example.com")).toBe("mailto:ana@example.com");
    expect(autoLink("example.com")).toBeNull();
    expect(autoLink("see https://example.com")).toBeNull();
  });
});

async function load() {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  formulaEngine.loadWorkbook();
}

describe("on the sheet", () => {
  beforeEach(load);

  test("insert, edit and remove a link, each one undo step", () => {
    commitCellInput(0, 0, "Q3 report");
    setLink(0, 0, "https://example.com/q3");
    expect(linkAt(0, 0)).toBe("https://example.com/q3");
    expect(store.getCell(0, 0)?.value).toBe("Q3 report");

    setLink(0, 0, "https://example.com/q4", "Q4 report");
    expect(store.getCell(0, 0)?.value).toBe("Q4 report");
    history.undo();
    expect(store.getCell(0, 0)?.value).toBe("Q3 report");
    expect(linkAt(0, 0)).toBe("https://example.com/q3");

    // Editing the text keeps the link, like Excel
    commitCellInput(0, 0, "Quarterly report");
    expect(linkAt(0, 0)).toBe("https://example.com/q3");

    expect(hasLinksIn(R(0, 0, 3, 3))).toBe(true);
    removeLinks(R(0, 0, 3, 3));
    expect(linkAt(0, 0)).toBeUndefined();
    expect(store.getCell(0, 0)?.value).toBe("Quarterly report");
    history.undo();
    expect(linkAt(0, 0)).toBe("https://example.com/q3");
  });

  test("an empty cell shows the address; a number stays a number", () => {
    setLink(1, 0, "mailto:ana@example.com");
    expect(store.getCell(1, 0)?.value).toBe("ana@example.com");
    setLink(2, 0, "https://example.com", "42");
    expect(store.getCell(2, 0)?.value).toBe(42);
  });

  test("typing a web or email address makes a link", () => {
    commitCellInput(0, 1, "https://example.com/plan");
    expect(linkAt(0, 1)).toBe("https://example.com/plan");
    commitCellInput(1, 1, "Just text");
    expect(linkAt(1, 1)).toBeUndefined();
  });

  test("links to cells and named ranges go there", () => {
    const first = store.getActiveSheet().id;
    addSheet("Totals");
    const totals = store.getActiveSheet().id;
    store.setActiveSheet(first);
    expect(parseLinkInput("Totals!B2")).toBe("#Totals!B2");
    expect(parseLinkInput("#B5")).toBe("#B5");
    expect(parseLinkInput("#Nowhere!A1")).toEqual({
      error: 'There is no cell or named range "Nowhere!A1".',
    });
    expect(parseLinkInput("example.com")).toBe("https://example.com");
    expect(typeof parseLinkInput("not a link")).toBe("object");

    openLink("#Totals!B2:C3");
    expect(store.getActiveSheet().id).toBe(totals);
    expect(selection.getEffectiveRange()).toEqual(R(1, 1, 2, 2));

    store.setActiveSheet(first);
    defineName("Sales", R(4, 0, 9, 0));
    expect(parseLinkInput("Sales")).toBe("#Sales");
    openLink("#sales");
    expect(selection.getEffectiveRange()).toEqual(R(4, 0, 9, 0));
  });

  test("a saved workbook keeps its links", async () => {
    commitCellInput(0, 0, "Docs");
    setLink(0, 0, "https://example.com/docs");
    setLink(1, 0, "mailto:ana@example.com", "Ana");
    commitCellInput(2, 0, "123");
    setLink(2, 0, "https://example.com/123");
    const workbook = new ExcelJS.Workbook();
    writeWorksheet(workbook.addWorksheet("Sheet1"), store.getActiveSheet());
    const buffer = await workbook.xlsx.writeBuffer();

    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as ArrayBuffer);
    store.reset();
    importWorksheet(loaded.worksheets[0]!);
    expect(
      [0, 1, 2].map((r) => [store.getCell(r, 0)?.value, linkAt(r, 0)]),
    ).toEqual([
      ["Docs", "https://example.com/docs"],
      ["Ana", "mailto:ana@example.com"],
      [123, "https://example.com/123"],
    ]);
  });
});
