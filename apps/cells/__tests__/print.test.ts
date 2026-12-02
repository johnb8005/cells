import { beforeEach, describe, expect, test } from "bun:test";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import { history } from "../engine/history";
import { formulaEngine } from "../engine/formulas";
import { mergeCells } from "../engine/mergeOps";
import { hide } from "../engine/structureOps";
import {
  DEFAULT_PRINT_OPTIONS,
  buildPrintHtml,
  printRange,
  printableWidth,
} from "../engine/print";

const opts = (o: Partial<typeof DEFAULT_PRINT_OPTIONS> = {}) => ({
  ...DEFAULT_PRINT_OPTIONS,
  ...o,
});

beforeEach(async () => {
  await formulaEngine.initialize();
  store.reset();
  history.clear();
  selection.setSelection({
    start: { row: 0, col: 0 },
    end: { row: 0, col: 0 },
  });
});

function load() {
  store.setCell(0, 0, "Name");
  store.setCell(0, 1, "Amount");
  store.setCell(1, 0, "Rent");
  store.setCell(1, 1, 1200);
  store.setCell(2, 0, "Food");
  store.setCell(2, 1, 300);
  store.setCell(3, 1, null, "=SUM(B2:B3)");
  formulaEngine.loadWorkbook();
}

const rowsOf = (html: string) => html.match(/<tr[ >]/g)?.length ?? 0;

describe("print range", () => {
  test("an empty sheet prints nothing", () => {
    expect(printRange("sheet")).toBeNull();
    expect(buildPrintHtml(opts())).toBeNull();
  });

  test("the sheet runs from A1 to its last value, fill or border", () => {
    load();
    expect(printRange("sheet")).toEqual({
      start: { row: 0, col: 0 },
      end: { row: 3, col: 1 },
    });
    store.setCellFormat(5, 4, { backgroundColor: "#ffff00" });
    expect(printRange("sheet")?.end).toEqual({ row: 5, col: 4 });
    // Bold alone doesn't show on paper
    store.setCellFormat(9, 9, { bold: true });
    expect(printRange("sheet")?.end).toEqual({ row: 5, col: 4 });
  });

  test("the selection prints just the selected cells", () => {
    load();
    selection.setSelection({
      start: { row: 2, col: 1 },
      end: { row: 1, col: 0 },
    });
    const html = buildPrintHtml(opts({ area: "selection" }))!;
    expect(rowsOf(html)).toBe(2);
    expect(html).toContain("Rent");
    expect(html).not.toContain("Name");
  });
});

describe("print html", () => {
  test("shows the displayed values, formulas computed", () => {
    load();
    const html = buildPrintHtml(opts())!;
    expect(rowsOf(html)).toBe(4);
    expect(html).toContain(">1,500</td>");
    expect(html).not.toContain("SUM(");
  });

  test("numbers print on the right and text on the left, as on screen", () => {
    load();
    const html = buildPrintHtml(opts())!;
    expect(html).toContain('<td style="text-align:right">1,200</td>');
    expect(html).toContain('<td style="text-align:right">1,500</td>');
    expect(html).toContain("<td>Rent</td>");
  });

  test("keeps the cells' look and escapes their text", () => {
    store.setCell(0, 0, "<b>a & b</b>");
    store.setCellFormat(0, 0, {
      bold: true,
      textColor: "#ff0000",
      backgroundColor: "#00ff00",
      horizontalAlign: "right",
      borderBottom: "#000000",
    });
    const html = buildPrintHtml(opts())!;
    expect(html).toContain("&lt;b&gt;a &amp; b&lt;/b&gt;");
    expect(html).toContain("font-weight:bold");
    expect(html).toContain("color:#ff0000");
    expect(html).toContain("background:#00ff00");
    expect(html).toContain("text-align:right");
    expect(html).toContain("border-bottom:1px solid #000000");
  });

  test("a colour can't break out of its style", () => {
    store.setCell(0, 0, "x");
    store.setCellFormat(0, 0, { textColor: 'red"><script>alert(1)</script>' });
    const html = buildPrintHtml(opts())!;
    expect(html).not.toContain("<script>");
  });

  test("merged cells span, hidden rows and columns are left out", () => {
    load();
    store.setCell(5, 0, "Total");
    mergeCells({ start: { row: 5, col: 0 }, end: { row: 5, col: 1 } });
    hide("row", 2);
    const html = buildPrintHtml(opts())!;
    expect(html).toContain('colspan="2"');
    expect(html).not.toContain("Food");
    expect(rowsOf(html)).toBe(5); // rows 1-6 less the hidden one
    hide("col", 0);
    expect(buildPrintHtml(opts())).not.toContain("Rent");
  });

  test("frozen rows repeat on every page", () => {
    load();
    store.setFrozen(1, 0);
    const html = buildPrintHtml(opts())!;
    const head = html.slice(html.indexOf("<thead>"), html.indexOf("</thead>"));
    expect(head).toContain("Name");
    expect(head).not.toContain("Rent");
  });

  test("headings, gridlines, paper and orientation", () => {
    load();
    const html = buildPrintHtml(
      opts({
        headings: true,
        gridlines: true,
        paper: "letter",
        orientation: "landscape",
      }),
    )!;
    expect(html).toContain("<th>A</th><th>B</th>");
    expect(html).toContain('<th class="rh">4</th>');
    expect(html).toContain("size: 27.94cm 21.59cm");
    expect(html).toContain("border: 1px solid #d0d0d0");
    expect(buildPrintHtml(opts())).toContain("border: 1px solid transparent");
  });

  test("wide sheets shrink to the page width", () => {
    for (let c = 0; c < 20; c++) store.setCell(0, c, c);
    const width = printableWidth(opts());
    const total = Array.from({ length: 20 }, (_, c) =>
      store.getColumnWidth(c),
    ).reduce((a, b) => a + b, 0);
    const zoom = Number(buildPrintHtml(opts())!.match(/zoom: ([\d.]+)/)![1]);
    expect(zoom).toBeCloseTo(width / total, 3);
    expect(buildPrintHtml(opts({ fitWidth: false }))).toContain("zoom: 1;");
    // A narrow sheet is never blown up
    store.reset();
    store.setCell(0, 0, 1);
    expect(buildPrintHtml(opts())).toContain("zoom: 1;");
  });
});
