// Real Excel files that Cells must open like Excel does. The fixture is
// shaped like Excel's own loan amortization template (see
// test/fixtures/compat/README.md).

import { beforeAll, describe, expect, test } from "bun:test";
import ExcelJS from "exceljs";
import {
  formatExcelNumber,
  numberFormatFromExcel,
  sections,
  splitFill,
} from "../engine/excelNumberFormat";
import { isBlankCell, textOverflow } from "../engine/overflow";
import {
  addressCells,
  dropUnknownFilters,
  normalizeXlsx,
  parseDefinedNames,
  parseTable,
  readPackageInfo,
  relativePath,
  relativeTargets,
  unprefixXml,
} from "../engine/xlsxPackage";
import {
  firstCellOfIndex,
  importFormula,
  isPlainRange,
  resolveStructuredRefs,
  sortDefinedNames,
  tableBox,
  type TableBox,
} from "../engine/xlsxFormulas";
import {
  buildPrintHtml,
  DEFAULT_PRINT_OPTIONS,
  printRange,
  sheetPrintOptions,
} from "../engine/print";
import {
  alignmentFromExcel,
  borderColorFromExcel,
  importXlsxData,
  workbookToXlsx,
  writeWorksheet,
} from "../engine/xlsx";
import {
  headerFooterCss,
  parseHeaderFooter,
  writeHeaderFooter,
} from "../engine/pageSetup";
import { cellAlign } from "../engine/align";
import {
  OFFICE_THEME,
  parseThemeColors,
  tableCellFormats,
  tableLook,
  tint,
} from "../engine/xlsxTableStyle";
import { formulaEngine } from "../engine/formulas";
import { store } from "../engine/store";
import { history } from "../engine/history";
import { cellDisplayText } from "../engine/dataOps";
import { editableText } from "../engine/cellOps";
import { isLocaleDateCode } from "../engine/dates";
import { applyCellData } from "../engine/cellOps";
import { absoluteFormula } from "../engine/iterate";
import { parseIterativeCalc, withIterativeCalc } from "../engine/xlsxPackage";
import { excelJsNumFmt } from "../engine/xlsx";
import { borderCss, borderPen, borderStyleFromExcel } from "../engine/borders";
import { parseChartXml, parseDrawingXml } from "../engine/xlsxCharts";
import { chartRows, parseChartRange } from "../charts/excelChartData";
import { drawingBox } from "../charts/SheetDrawings";
import {
  type ConditionalFormatRule,
  DEFAULT_ROW_HEIGHT,
  MAX_COLS,
  parseCellAddress,
} from "../engine/types";
import {
  barFraction,
  barWidth,
  createConditionalFormatter,
} from "../engine/conditionalFormat";
import {
  fromExcelConditionalFormats,
  toExcelConditionalFormats,
} from "../engine/xlsxConditional";

const FIXTURE = new URL(
  "../../../test/fixtures/compat/loan-schedule.xlsx",
  import.meta.url,
);
const RATES = new URL(
  "../../../test/fixtures/compat/bank-rate-sheet.xlsx",
  import.meta.url,
);
const SAMPLES = new URL(
  "../../../test/fixtures/compat/conditional-formatting-samples.xlsx",
  import.meta.url,
);

const INVOICE = new URL(
  "../../../test/fixtures/compat/invoice-template.xlsx",
  import.meta.url,
);

const OFFBOARDING = new URL(
  "../../../test/fixtures/compat/offboarding-checklist.xlsx",
  import.meta.url,
);

const CLINIC_ROTA = new URL(
  "../../../test/fixtures/compat/clinic-rota.xlsx",
  import.meta.url,
);

const CAP_TABLE = new URL(
  "../../../test/fixtures/compat/startup-cap-table.xlsx",
  import.meta.url,
);

const CASH_FLOW = new URL(
  "../../../test/fixtures/compat/monthly-cash-flow.xlsx",
  import.meta.url,
);

const CITIES = new URL(
  "../../../test/fixtures/compat/city-population-table.xlsx",
  import.meta.url,
);

describe("Excel number formats", () => {
  test("currency, thousands and decimals", () => {
    expect(formatExcelNumber(5000, '"$"#,##0.00')).toBe("$5,000.00");
    expect(formatExcelNumber(-5000, '"$"#,##0.00')).toBe("-$5,000.00");
    expect(formatExcelNumber(14030.7, '#,##0.00 "€"')).toBe("14,030.70 €");
    expect(formatExcelNumber(1234.5, "#,##0")).toBe("1,235");
    expect(formatExcelNumber(1234.5, "0.0")).toBe("1234.5");
    expect(formatExcelNumber(3, "[$€-407] #,##0.00")).toBe("€ 3.00");
  });

  test("a fill (*) marks where the text spreads across the cell", () => {
    const code = '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)';
    // One line where there is no cell to fill (find, copy, charts)
    expect(formatExcelNumber(1234.5, code)).toBe(" $1,234.50 ");
    expect(
      splitFill(formatExcelNumber(-1234.5, code, "en-US", { fill: true })),
    ).toEqual({ before: " $", fill: " ", after: "(1,234.50)" });
    expect(
      splitFill(formatExcelNumber(0, code, "en-US", { fill: true })),
    ).toEqual({ before: " $", fill: " ", after: "-   " });
    // A visible fill character, such as dots up to the number
    expect(
      splitFill(formatExcelNumber(42, "*.0", "en-US", { fill: true })),
    ).toEqual({ before: "", fill: ".", after: "42" });
    expect(splitFill("no fill")).toBeNull();
  });

  test("percentages multiply by 100, like Excel", () => {
    expect(formatExcelNumber(0.04, "0.00%")).toBe("4.00%");
    expect(formatExcelNumber(0.125, "0%")).toBe("13%");
  });

  test("accounting sections: negatives in brackets, zero as a dash", () => {
    const code = '#,##0.00_);[Red](#,##0.00);"-"_)';
    expect(sections(code)).toHaveLength(3);
    expect(formatExcelNumber(1500, code)).toBe("1,500.00 ");
    expect(formatExcelNumber(-1500, code)).toBe("(1,500.00)");
    expect(formatExcelNumber(0, code)).toBe("- ");
  });

  test("thousands scaling, scientific and General", () => {
    expect(formatExcelNumber(2500000, '#,##0,"K"')).toBe("2,500K");
    expect(formatExcelNumber(12345, "0.00E+00")).toBe("1.23E+04");
    expect(numberFormatFromExcel("General")).toBeNull();
    expect(numberFormatFromExcel("0.00%")).toBe("excel:0.00%");
  });
});

describe("Excel date and time formats", () => {
  // Monday 2 March 2026, 08:15:30
  const serial = 46083 + (8 * 3600 + 15 * 60 + 30) / 86_400;

  test("names, day/month order and a 24-hour clock come from the code", () => {
    expect(formatExcelNumber(serial, "dddd d mmmm yyyy")).toBe(
      "Monday 2 March 2026",
    );
    expect(formatExcelNumber(serial, "ddd d mmm")).toBe("Mon 2 Mar");
    expect(formatExcelNumber(serial, "dd/mm/yyyy")).toBe("02/03/2026");
    expect(formatExcelNumber(serial, "mmm-yy")).toBe("Mar-26");
    expect(formatExcelNumber(serial, "hh:mm")).toBe("08:15");
    expect(formatExcelNumber(serial, "h:mm AM/PM")).toBe("8:15 AM");
    expect(formatExcelNumber(serial, "yyyy-mm-dd hh:mm:ss")).toBe(
      "2026-03-02 08:15:30",
    );
    // A locale tag and a text section are not shown
    expect(formatExcelNumber(serial, "[$-809]dd mmmm yyyy;@")).toBe(
      "02 March 2026",
    );
  });

  test("elapsed hours go past 24", () => {
    expect(formatExcelNumber(1.5, "[h]:mm")).toBe("36:00");
  });

  test("the locale's own short date stays a plain date", () => {
    expect(isLocaleDateCode("mm-dd-yy")).toBe(true);
    expect(isLocaleDateCode("m/d/yyyy")).toBe(true);
    expect(isLocaleDateCode("dd/mm/yyyy")).toBe(false);
    expect(isLocaleDateCode("hh:mm")).toBe(false);
  });
});

describe("Excel's packages", () => {
  test("prefixed parts lose their prefix", () => {
    const app =
      '<?xml version="1.0"?><ap:Properties xmlns:vt="v" xmlns:ap="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><ap:Company>Acme</ap:Company></ap:Properties>';
    expect(unprefixXml(app)).toBe(
      '<?xml version="1.0"?><Properties xmlns:vt="v" xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Company>Acme</Company></Properties>',
    );
    const sheet =
      '<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="r"><x:sheetData><x:row r="1"><x:c r="A1" r:id="q"/></x:row></x:sheetData></x:worksheet>';
    expect(unprefixXml(sheet)).toContain('<row r="1"><c r="A1" r:id="q"/>');
    // Unknown namespaces and already unprefixed parts are left alone
    expect(unprefixXml('<a:theme xmlns:a="drawing"/>')).toBe(
      '<a:theme xmlns:a="drawing"/>',
    );
  });

  test("absolute relationship targets become relative", () => {
    expect(relativePath("xl/worksheets", "xl/tables/table1.xml")).toBe(
      "../tables/table1.xml",
    );
    expect(relativePath("xl", "xl/worksheets/sheet1.xml")).toBe(
      "worksheets/sheet1.xml",
    );
    expect(relativePath("", "xl/workbook.xml")).toBe("xl/workbook.xml");
    const rels =
      '<Relationships><Relationship Id="rId1" Target="/xl/tables/table11.xml"/><Relationship Id="rId2" TargetMode="External" Target="/x"/></Relationships>';
    expect(relativeTargets(rels, "xl/worksheets/_rels/sheet11.xml.rels")).toBe(
      '<Relationships><Relationship Id="rId1" Target="../tables/table11.xml"/><Relationship Id="rId2" TargetMode="External" Target="/x"/></Relationships>',
    );
  });

  test("names and tables are read as Excel wrote them", () => {
    expect(
      parseDefinedNames(
        `<definedNames><definedName name="Big" localSheetId="0">(A!$A$1*2)&gt;0</definedName></definedNames>`,
      ),
    ).toEqual([{ name: "Big", formula: "(A!$A$1*2)>0", localSheetId: 0 }]);
    const table = parseTable(
      '<table displayName="T" ref="B2:C5" totalsRowCount="1"><tableColumns><tableColumn name="Ending_x000a_Balance"/><tableColumn name="A &amp; B"/></tableColumns></table>',
      "Sheet1",
    );
    expect(table).toEqual({
      name: "T",
      sheet: "Sheet1",
      ref: "B2:C5",
      headerRow: true,
      totalsRow: true,
      columns: ["Ending\nBalance", "A & B"],
    });
  });

  test("the loan schedule only opens once tidied", async () => {
    const bytes = await Bun.file(FIXTURE).arrayBuffer();
    const plain = new ExcelJS.Workbook();
    expect(plain.xlsx.load(bytes)).rejects.toThrow();
    const fixed = new ExcelJS.Workbook();
    await fixed.xlsx.load(await normalizeXlsx(bytes));
    expect(fixed.worksheets[0]!.name).toBe("Loan Schedule");
    const info = await readPackageInfo(bytes);
    expect(info.tables[0]!.columns).toHaveLength(10);
    expect(info.definedNames.map((n) => n.name)).toContain("TotalInterest");
  });
});

describe("table references and names", () => {
  const table: TableBox = tableBox({
    name: "Pay",
    sheet: "Loan",
    ref: "B13:D23",
    headerRow: true,
    totalsRow: false,
    columns: ["Number", "Ending\nBalance", "Interest"],
  })!;
  const at = { sheet: "Loan", row: 14, col: 3 }; // D15

  test("become A1 references", () => {
    const r = (f: string) => resolveStructuredRefs(f, [table], at);
    expect(r("Pay[[#This Row],[Interest]]")).toBe("D15");
    expect(r("Pay[@Interest]")).toBe("D15");
    expect(r("[@[Ending Balance]]*2")).toBe("C15*2");
    expect(r("ROW(Pay[[#Headers],[Number]])")).toBe("ROW($B$13)");
    expect(r("SUM(Pay[Ending\nBalance])")).toBe("SUM($C$14:$C$23)");
    expect(r("SUM(Pay[[Number]:[Interest]])")).toBe("SUM($B$14:$D$23)");
    expect(r("ROWS(Pay[#All])")).toBe("ROWS($B$13:$D$23)");
    expect(r("COUNT(Pay)")).toBe("COUNT($B$14:$D$23)");
    expect(r('IF(A1="Pay[x]",1)')).toBe('IF(A1="Pay[x]",1)');
    expect(r("Pay[Nope]")).toBe("Pay[Nope]");
    expect(
      resolveStructuredRefs("SUM(Pay[Interest])", [table], {
        sheet: "Summary",
        row: 0,
        col: 0,
      }),
    ).toBe("SUM(Loan!$D$14:$D$23)");
  });

  test("names that are formulas are written out where they're used", () => {
    const names = sortDefinedNames([
      { name: "Rate", formula: "'Loan'!$E$6" },
      { name: "Good", formula: "('Loan'!$E$5*'Loan'!$E$6)>0" },
      { name: "Total", formula: "SUM(Pay[Interest])" },
      { name: "Twice", formula: "Total*2" },
      { name: "Broken", formula: "OFFSET('Loan'!#REF!,1,1)" },
      { name: "_xlnm.Print_Titles", formula: "'Loan'!$13:$13" },
    ]);
    expect([...names.ranges.keys()]).toEqual(["rate"]);
    expect([...names.formulas.keys()]).toEqual(["good", "total", "twice"]);
    const f = (formula: string) => importFormula(formula, names, [table], at);
    expect(f("IF(Good,Rate/12,0)")).toBe(
      "IF((('Loan'!$E$5*'Loan'!$E$6)>0),Rate/12,0)",
    );
    expect(f("Twice+'Loan'!Rate")).toBe("((SUM($D$14:$D$23))*2)+'Loan'!$E$6");
    expect(f('"Total"&Total')).toBe('"Total"&(SUM($D$14:$D$23))');
    expect(isPlainRange("'My sheet'!$A$1:$B$2")).toBe(true);
    expect(isPlainRange("SUM(A1)")).toBe(false);
  });

  test("a running total from INDEX(range,1,1) starts at the first cell", () => {
    expect(firstCellOfIndex("SUM(INDEX($I$14:$I$23,1,1):I15)")).toBe(
      "SUM($I$14:I15)",
    );
    expect(firstCellOfIndex("INDEX($I$14:$I$23,2,1)")).toBe(
      "INDEX($I$14:$I$23,2,1)",
    );
  });
});

describe("the loan amortization schedule", () => {
  beforeAll(async () => {
    await formulaEngine.initialize();
    store.reset();
    history.clear();
    await importXlsxData(await Bun.file(FIXTURE).arrayBuffer());
  });

  const at = (ref: string) => {
    const { row, col } = parseCellAddress(ref)!;
    return {
      value: store.getCell(row, col)?.computedValue ?? null,
      text: cellDisplayText(row, col),
    };
  };

  test("inputs show with the file's currency and percent formats", () => {
    expect(at("E5").text).toBe("$5,000.00");
    expect(at("E6").text).toBe("4.00%");
    expect(at("E11").text).toBe("$100.00");
  });

  test("the summary computes, through names that are formulas", () => {
    expect(at("I5").text).toBe("$425.75");
    expect(at("I6").value).toBe(12);
    expect(at("I7").value).toBe(10);
    expect(at("I8").text).toBe("$900.00");
    expect(at("I9").text).toBe("$89.62");
  });

  test("the payment table computes, through its table references", () => {
    expect(at("B14").value).toBe(1);
    expect(at("D14").text).toBe("$5,000.00");
    expect(at("I14").text).toBe("$16.67");
    expect(at("J14").text).toBe("$4,490.92");
    expect(at("K15").text).toBe("$31.64");
    expect(at("J23").text).toBe("$0.00");
    expect(at("K23").text).toBe("$89.62");
    expect(at("B24").value).toBeNull();
  });

  test("saving keeps the formats as Excel codes", () => {
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet("Loan Schedule");
    writeWorksheet(ws, store.getActiveSheet());
    expect(ws.getCell("E5").numFmt).toBe('"$"#,##0.00');
    expect(ws.getCell("E6").numFmt).toBe("0.00%");
  });
});

describe("rows and cells without addresses", () => {
  test("are numbered in order, like Excel", () => {
    expect(
      addressCells(
        '<sheetData><row><c t="s"><v>0</v></c><c/></row><row r="5"><c r="C5"/><c><v>1</v></c></row><row/></sheetData>',
      ),
    ).toBe(
      '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"/></row><row r="5"><c r="C5"/><c r="D5"><v>1</v></c></row><row r="6"/></sheetData>',
    );
    // Addressed sheets are left as they are; <cols> isn't a cell
    const sheet = '<cols><col min="1"/></cols><row r="1"><c r="A1"/></row>';
    expect(addressCells(sheet)).toBe(sheet);
  });
});

describe("text running on over empty cells", () => {
  const width = () => 100;
  const blankFrom = (first: number) => (c: number) => c >= first;
  test("left-aligned text runs right until a cell isn't empty", () => {
    expect(
      textOverflow(0, undefined, 250, 100, blankFrom(1), width, 50),
    ).toEqual({ left: 0, right: 200 });
    expect(
      textOverflow(0, "left", 250, 100, (c) => c === 1, width, 50),
    ).toEqual({ left: 0, right: 100 });
    expect(
      textOverflow(0, undefined, 90, 100, blankFrom(1), width, 50),
    ).toEqual({ left: 0, right: 0 });
  });

  test("right-aligned runs left, centred both ways", () => {
    expect(textOverflow(3, "right", 250, 100, () => true, width, 50)).toEqual({
      left: 200,
      right: 0,
    });
    expect(textOverflow(3, "center", 300, 100, () => true, width, 50)).toEqual({
      left: 100,
      right: 100,
    });
    expect(textOverflow(0, "right", 250, 100, () => true, width, 50)).toEqual({
      left: 0,
      right: 0,
    });
  });

  test("only over cells with no value or formula", () => {
    expect(isBlankCell(undefined)).toBe(true);
    expect(isBlankCell({ value: "" })).toBe(true);
    expect(isBlankCell({ value: 0 })).toBe(false);
    expect(isBlankCell({ value: null, formula: '=""' })).toBe(false);
  });
});

describe("the bank's rate sheet", () => {
  beforeAll(async () => {
    await formulaEngine.initialize();
    store.reset();
    history.clear();
    await importXlsxData(await Bun.file(RATES).arrayBuffer());
  });

  test("opens, though ExcelJS alone can't read it", async () => {
    const bytes = await Bun.file(RATES).arrayBuffer();
    expect(new ExcelJS.Workbook().xlsx.load(bytes)).rejects.toThrow();
    expect(store.getWorkbook().sheets.map((s) => s.name)).toEqual([
      "Market Rates",
      "Deposit Rates",
      "Fixed-Rate Advances",
      "Amortizing Advances",
      "Member Option Fixed-Rate Advanc",
      "Member Option Variable-Rate Adv",
      "Prime Rate Indexed Advances",
      "Convertible Advances",
      "LIBOR Indexed Advances",
      "Capped LIBOR Indexed Advances",
    ]);
  });

  test("every cell is where Excel puts it", () => {
    const text = (ref: string) => {
      const { row, col } = parseCellAddress(ref)!;
      return cellDisplayText(row, col);
    };
    expect(text("A1")).toBe("Market Rates");
    expect(text("A2")).toBe("Indications as of 01/31/2014 at 08:38 AM");
    expect(text("B3")).toBe("Rate");
    expect(text("A4")).toBe("Prime");
    expect(text("B4")).toBe("0.032500");
    expect(text("A5")).toBe("Overnight LIBOR");
    expect(text("B2")).toBe("");
  });
});

describe("Excel's conditional formatting samples", () => {
  beforeAll(async () => {
    await formulaEngine.initialize();
    store.reset();
    history.clear();
    await importXlsxData(await Bun.file(SAMPLES).arrayBuffer());
  });

  const sheet = (name: string) =>
    store.getWorkbook().sheets.find((s) => s.name === name)!;

  test("the file opens, every sheet of it", () => {
    expect(store.getWorkbook().sheets.map((s) => s.name)).toEqual([
      "Home",
      "Products1",
      "Products2",
      "Book tour",
      "Grades",
      "Customers1",
      "Quarters",
      "Bike rating",
      "FY months",
      "Regional sales",
      "Regional sales2",
      "Regional sales3",
      "Mountains",
      "Category sales",
      "Banded rows",
      "Compare to totals",
      "Products3",
      "Customers2",
    ]);
  });

  test("an icon filter Cells can't read is dropped, not fatal", () => {
    const xml =
      '<autoFilter ref="A1:C9"><filterColumn colId="0"><filters><filter val="x"/></filters></filterColumn>' +
      '<filterColumn colId="2"><iconFilter iconSet="3Arrows" iconId="0"/></filterColumn></autoFilter>';
    expect(dropUnknownFilters(xml)).toBe(
      '<autoFilter ref="A1:C9"><filterColumn colId="0"><filters><filter val="x"/></filters></filterColumn></autoFilter>',
    );
  });

  test("columns styled out to XFD stop at the grid's last column", () => {
    for (const s of store.getWorkbook().sheets) {
      expect(Math.max(-1, ...s.columnWidths.keys())).toBeLessThan(MAX_COLS);
    }
    // The widths the sheet sets still apply: Excel's 22.14 for H on
    expect(sheet("Customers1").columnWidths.get(7)).toBe(155);
  });

  test("data bars come in with their colours and end points", () => {
    const bars = (sheet("Mountains").conditionalFormats ?? []).filter(
      (r) => r.type === "dataBar",
    );
    expect(
      bars.map((r) => [r.range.start.col, r.type === "dataBar" && r.bar]),
    ).toEqual([
      // Highest priority first: I, G, F, E, D
      [
        8,
        {
          color: "#c00000",
          min: { type: "num", value: 0 },
          max: { type: "max" },
        },
      ],
      [
        6,
        {
          color: "#638ec6",
          min: { type: "percentile", value: 10 },
          max: { type: "percentile", value: 90 },
        },
      ],
      [
        5,
        {
          color: "#00b0f0",
          min: { type: "percentile", value: 20 },
          max: { type: "percentile", value: 80 },
        },
      ],
      [
        4,
        {
          color: "#ffff00",
          min: { type: "percent", value: 0 },
          max: { type: "percent", value: 100 },
        },
      ],
      [3, { color: "#63c384", min: { type: "min" }, max: { type: "max" } }],
    ]);
  });

  test("the tallest mountain gets the longest bar, the lowest the shortest", () => {
    const rules = sheet("Mountains").conditionalFormats!;
    const heights = Array.from({ length: 22 }, (_, i) =>
      Number(sheet("Mountains").cells.get(`${i + 2},2`)?.value),
    );
    const format = createConditionalFormatter(rules, {
      cell: (row) => ({ value: heights[row - 2], display: "" }),
      numbersIn: () => [...heights],
    });
    const everest = heights.indexOf(Math.max(...heights)) + 2;
    const cook = heights.indexOf(Math.min(...heights)) + 2;
    // D: lowest to highest
    expect(format(everest, 3)?.dataBar?.fraction).toBe(1);
    expect(format(cook, 3)?.dataBar?.fraction).toBe(0);
    // I: from 0, so the lowest mountain still gets a bar of its height
    expect(format(cook, 8)?.dataBar?.fraction).toBeCloseTo(3764 / 8848, 2);
    // Data bars don't colour the cell itself
    expect(format(everest, 3)?.backgroundColor).toBeUndefined();
  });
});

describe("data bars", () => {
  const sorted = [10, 20, 30, 40, 50];

  test("percentiles and percents set where the bar is empty and full", () => {
    const bar = {
      color: "#000000",
      min: { type: "percentile" as const, value: 25 },
      max: { type: "percent" as const, value: 50 },
    };
    // 25th percentile is 20, 50% of the way from 10 to 50 is 30
    expect(barFraction(15, sorted, bar)).toBe(0);
    expect(barFraction(25, sorted, bar)).toBe(0.5);
    expect(barFraction(45, sorted, bar)).toBe(1);
  });

  test("bars run from 10% to 90% of the cell, as Excel draws them", () => {
    expect(barWidth(0)).toBeCloseTo(0.1);
    expect(barWidth(1)).toBeCloseTo(0.9);
  });

  test("they save back to Excel and read in again unchanged", () => {
    const rule: ConditionalFormatRule = {
      id: "a",
      range: { start: { row: 2, col: 3 }, end: { row: 23, col: 3 } },
      type: "dataBar",
      bar: {
        color: "#00b0f0",
        min: { type: "percentile", value: 20 },
        max: { type: "max" },
      },
    };
    const excel = toExcelConditionalFormats([rule], () => null);
    const back = fromExcelConditionalFormats(excel, () => "a");
    expect(back).toEqual([rule]);
  });
});

describe("the city population report (Excel tables)", () => {
  const sheet = (name: string) =>
    store.getWorkbook().sheets.find((s) => s.name === name)!;
  const format = (name: string, address: string) => {
    const { row, col } = parseCellAddress(address)!;
    return sheet(name).cells.get(`${row},${col}`)?.format;
  };

  beforeAll(async () => {
    await formulaEngine.initialize();
    store.reset();
    history.clear();
    await importXlsxData(await Bun.file(CITIES).arrayBuffer());
  });

  test("reads each table's style, the theme and the default font", async () => {
    const info = await readPackageInfo(await Bun.file(CITIES).arrayBuffer());
    const style = { name: "TableStyleMedium2", rowStripes: false };
    expect(info.tables.map((t) => [t.name, t.style]).sort()).toEqual([
      ["BigCity", style],
      ["SmallCity", style],
    ]);
    expect(info.theme.accents[0]).toBe("#5B9BD5");
    expect(info.defaultFont).toEqual({ name: "Calibri", size: 11 });
  });

  test("table headers are filled and bold, totals bold over a line", () => {
    expect(format("Table", "C2")).toMatchObject({
      bold: true,
      textColor: "#FFFFFF",
      backgroundColor: "#5B9BD5",
    });
    expect(format("Table", "F15")).toMatchObject({
      bold: true,
      borderTop: "#5B9BD5",
    });
    // No banded rows in this file, and the cell's own format stays
    expect(format("Table", "D3")?.backgroundColor).toBeUndefined();
    expect(format("Table", "D3")?.numberFormat).toBeDefined();
  });

  test("cells in the workbook's own font take Cells' default size", () => {
    expect(format("Table", "D3")?.fontSize).toBeUndefined();
    expect(format("Table", "D3")?.fontFamily).toBeUndefined();
  });

  test("structured references compute the totals", () => {
    store.setActiveSheet(sheet("Formula").id);
    expect(cellDisplayText(4, 3).trim()).toBe("198,905,700");
    expect(cellDisplayText(2, 3)).toBe(
      "Total city proper population in world's 12 largest cities",
    );
  });
});

describe("table styles", () => {
  test("each family's colour comes from the theme", () => {
    expect(tableLook("TableStyleMedium2", OFFICE_THEME)?.header).toEqual({
      bold: true,
      textColor: "#FFFFFF",
      backgroundColor: "#4472C4",
    });
    expect(tableLook("TableStyleLight1", OFFICE_THEME)?.stripe).toEqual({
      backgroundColor: "#CCCCCC",
    });
    expect(tableLook("TableStyleMedium99", OFFICE_THEME)).toBeNull();
    expect(tableLook("MyCustomStyle", OFFICE_THEME)).toBeNull();
  });

  test("the first data row is the first band", () => {
    const formats = tableCellFormats(
      { top: 0, left: 0, bottom: 3, right: 0 },
      true,
      false,
      { name: "TableStyleMedium2", rowStripes: true },
      OFFICE_THEME,
    );
    expect(formats.get("1,0")?.backgroundColor).toBe(tint("#4472C4", 0.8));
    expect(formats.has("2,0")).toBe(false);
    expect(formats.get("3,0")?.backgroundColor).toBe(tint("#4472C4", 0.8));
  });

  test("theme colours are read from the theme part", () => {
    const xml =
      '<a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>' +
      '<a:accent2><a:srgbClr val="ed7d31"/></a:accent2></a:clrScheme>';
    const theme = parseThemeColors(xml);
    expect(theme.dk1).toBe("#000000");
    expect(theme.accents[1]).toBe("#ED7D31");
    expect(theme.accents[0]).toBe(OFFICE_THEME.accents[0]);
  });
});

describe("General alignment", () => {
  test("numbers right, errors centred, text left, as in Excel", () => {
    expect(cellAlign(undefined, 12)).toBe("right");
    expect(cellAlign(undefined, "#DIV/0!", true)).toBe("center");
    expect(cellAlign(undefined, "Total")).toBe("left");
    expect(cellAlign({ horizontalAlign: "left" }, 12)).toBe("left");
  });

  test("Excel's other alignments map onto Cells' three", () => {
    expect(alignmentFromExcel("centerContinuous")).toBe("center");
    expect(alignmentFromExcel("justify")).toBe("left");
    expect(alignmentFromExcel("general")).toBeUndefined();
  });
});

describe("the invoice template", () => {
  const format = (address: string) => {
    const { row, col } = parseCellAddress(address)!;
    return store.getCell(row, col)?.format;
  };

  beforeAll(async () => {
    await formulaEngine.initialize();
    store.reset();
    history.clear();
    await importXlsxData(await Bun.file(INVOICE).arrayBuffer());
  });

  test("the line items keep their borders, empty cells too", () => {
    for (const address of ["A10", "B10", "C14", "D19", "E19"])
      expect(format(address)).toMatchObject({
        borderTop: "#CBD5E1",
        borderRight: "#CBD5E1",
        borderBottom: "#CBD5E1",
        borderLeft: "#CBD5E1",
      });
    // Cells with no border in the file get none
    expect(format("B5")?.borderTop).toBeUndefined();
    expect(format("C22")?.backgroundColor).toBe("#FEF3C7");
  });

  test("the totals compute", () => {
    expect(cellDisplayText(20, 4)).toBe("0.00");
    expect(cellDisplayText(22, 4)).toBe("0.00");
  });

  test("borders save back to Excel", () => {
    const ws = new ExcelJS.Workbook().addWorksheet("Invoice");
    writeWorksheet(ws, store.getActiveSheet());
    expect(ws.getCell("B10").border).toEqual({
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
    });
  });

  test("printed, the lines show and the company name runs on", () => {
    const html = buildPrintHtml(DEFAULT_PRINT_OPTIONS)!;
    expect(html).toContain("border-top:1px solid #CBD5E1");
    // "Your Company Name" in a narrow column A runs over B to D
    expect(html).toMatch(
      /<td style="[^"]*overflow:visible"><div style="width:\d+px;overflow:hidden">Your Company Name<\/div><\/td>/,
    );
    // A number never runs on
    expect(html).not.toMatch(/<div[^>]*>1<\/div>/);
  });
});

describe("Excel border colours", () => {
  test("rgb, theme and automatic colours", () => {
    expect(
      borderColorFromExcel(
        { style: "thin", color: { argb: "FF1F3A5F" } },
        OFFICE_THEME,
      ),
    ).toBe("#1F3A5F");
    expect(
      borderColorFromExcel(
        { style: "thin", color: { theme: 4 } as never },
        OFFICE_THEME,
      ),
    ).toBe("#4472C4");
    expect(borderColorFromExcel({ style: "thin" }, OFFICE_THEME)).toBe(
      "#000000",
    );
    expect(borderColorFromExcel({}, OFFICE_THEME)).toBeUndefined();
  });
});

describe("Excel border styles", () => {
  // A cell's format, by A1 address, on a tab of the open workbook
  const format = (tab: string, address: string) => {
    const sheet = store.getWorkbook().sheets.find((s) => s.name === tab)!;
    store.setActiveSheet(sheet.id);
    const { row, col } = parseCellAddress(address)!;
    return store.getCell(row, col)?.format;
  };
  const open = async (url: URL) => {
    await formulaEngine.initialize();
    store.reset();
    history.clear();
    await importXlsxData(await Bun.file(url).arrayBuffer());
  };
  const saved = (tab: string, address: string) => {
    format(tab, address);
    const ws = new ExcelJS.Workbook().addWorksheet(tab);
    writeWorksheet(ws, store.getActiveSheet());
    return ws.getCell(address).border;
  };

  test("the cash flow's double line under Cash at end of period", async () => {
    await open(CASH_FLOW);
    expect(format("Cash Flow", "C37")).toMatchObject({
      borderBottom: "#000000",
      borderBottomStyle: "double",
    });
    // Its thin line above stays thin, with no style kept
    expect(format("Cash Flow", "C37")?.borderTopStyle).toBeUndefined();
    expect(saved("Cash Flow", "C37")?.bottom?.style).toBe("double");
    const html = buildPrintHtml(DEFAULT_PRINT_OPTIONS)!;
    expect(html).toContain("border-bottom:3px double #000000");
  });

  test("the cap table's medium boxes", async () => {
    await open(CAP_TABLE);
    expect(format("Post Money Cap Table", "A5")).toMatchObject({
      borderTopStyle: "medium",
      borderLeftStyle: "medium",
    });
    expect(format("Post Money Cap Table", "D9")?.borderRightStyle).toBe(
      "medium",
    );
    expect(format("Common", "K9")).toMatchObject({
      borderTopStyle: "medium",
      borderBottomStyle: "medium",
      borderLeftStyle: "medium",
      borderRightStyle: "medium",
    });
    const border = saved("Pro Forma - Series A Inputs", "F18");
    expect(border?.left?.style).toBe("medium");
    expect(border?.right?.style).toBe("medium");
  });

  test("the conditional formatting samples' double box", async () => {
    await open(SAMPLES);
    const f = format("Products2", "F2");
    for (const side of ["Top", "Right", "Bottom", "Left"] as const)
      expect(f?.[`border${side}Style`]).toBe("double");
    expect(saved("Products2", "F5")?.top?.style).toBe("double");
  });

  test("thin borders keep no style and save as thin", async () => {
    await open(INVOICE);
    expect(format("Invoice", "B10")?.borderTopStyle).toBeUndefined();
    expect(saved("Invoice", "B10")?.top?.style).toBe("thin");
  });

  test("how each style is drawn and printed", () => {
    expect(borderStyleFromExcel("thin")).toBeUndefined();
    expect(borderStyleFromExcel("bogus")).toBeUndefined();
    expect(borderStyleFromExcel("thick")).toBe("thick");
    expect(borderPen("thin")).toEqual({ width: 1, dash: [], double: false });
    expect(borderPen("medium").width).toBe(2);
    expect(borderPen("thick").width).toBe(3);
    expect(borderPen("double").double).toBe(true);
    expect(borderPen("dashed").dash.length).toBeGreaterThan(0);
    expect(borderCss("thin")).toBe("1px solid");
    expect(borderCss("thick")).toBe("3px solid");
    expect(borderCss("double")).toBe("3px double");
    expect(borderCss("dotted")).toBe("1px dotted");
    expect(borderCss("hair")).toBe("1px dotted");
    expect(borderCss("mediumDashed")).toBe("2px dashed");
  });
});

describe("the employee offboarding checklist", () => {
  const sheetNamed = (name: string) =>
    store.getWorkbook().sheets.find((s) => s.name === name)!;
  const open = async (data: ArrayBuffer) => {
    store.reset();
    history.clear();
    await importXlsxData(data);
  };

  beforeAll(async () => {
    await formulaEngine.initialize();
    await open(await Bun.file(OFFBOARDING).arrayBuffer());
  });

  test("opens its three sheets", () => {
    expect(store.getWorkbook().sheets.map((s) => s.name)).toEqual([
      "Departure",
      "Checklist",
      "How to use",
    ]);
  });

  test("rows grow to show their wrapped steps", () => {
    const checklist = sheetNamed("Checklist");
    // Row 7, "Disable the identity provider account and revoke every live
    // session and refresh token", wraps onto two lines in column C
    expect(checklist.rowHeights.get(6)).toBeGreaterThan(DEFAULT_ROW_HEIGHT);
    // Row 6 fits on one line and keeps the default height
    expect(checklist.rowHeights.get(5)).toBeUndefined();
    // Heights the file sets stay as they are (22pt and 32pt)
    expect(checklist.rowHeights.get(4)).toBe(29);
    expect(checklist.rowHeights.get(2)).toBe(43);
  });

  test("keeps the landscape page, the footer, fit to width and the margins", () => {
    expect(sheetNamed("Checklist").pageSetup).toEqual({
      orientation: "landscape",
      footer: {
        left: "[Company name]  |  Employee Offboarding Checklist",
        right: "Page &P of &N",
      },
      // "Fit all columns on one page", and Excel's normal margins
      fit: { width: 1, height: 0 },
      margins: { top: 0.75, right: 0.7, bottom: 0.75, left: 0.7 },
    });
  });

  test("prints the file's footer instead of the sheet name", () => {
    store.setActiveSheet(sheetNamed("Checklist").id);
    const html = buildPrintHtml(DEFAULT_PRINT_OPTIONS)!;
    expect(html).toContain(
      '@bottom-left { content: "[Company name]  |  Employee Offboarding Checklist";',
    );
    expect(html).toContain(
      '@bottom-right { content: "Page " counter(page) " of " counter(pages);',
    );
    expect(html).not.toContain("@top-left");
  });

  test("the page setup survives saving back to Excel", async () => {
    const blob = await workbookToXlsx();
    await open(await blob.arrayBuffer());
    expect(sheetNamed("Checklist").pageSetup?.footer?.right).toBe(
      "Page &P of &N",
    );
    expect(sheetNamed("Checklist").pageSetup?.orientation).toBe("landscape");
  });
});

describe("Excel headers and footers", () => {
  test("parts, with fonts and styles left out", () => {
    expect(
      parseHeaderFooter(
        '&L&"Arial,Bold"&12Acme && Co&C&KFF0000Confidential&R&D',
      ),
    ).toEqual({ left: "Acme && Co", center: "Confidential", right: "&D" });
    // Text before any section is centred
    expect(parseHeaderFooter("Page &P")).toEqual({ center: "Page &P" });
    expect(parseHeaderFooter(undefined)).toEqual({});
  });

  test("written back as Excel's string", () => {
    expect(writeHeaderFooter({ left: "A", right: "Page &P of &N" })).toBe(
      "&LA&RPage &P of &N",
    );
  });

  test("printed with page counters and the sheet name", () => {
    expect(
      headerFooterCss("&A: page &P of &N", { sheet: "Q1", file: "Book" }),
    ).toBe('"Q1: page " counter(page) " of " counter(pages)');
    expect(headerFooterCss("A && B", { sheet: "", file: "" })).toBe('"A & B"');
  });
});

describe("Excel's print setup", () => {
  const sheetNamed = (name: string) =>
    store.getWorkbook().sheets.find((s) => s.name === name)!;
  const open = async (data: ArrayBuffer) => {
    store.reset();
    history.clear();
    await importXlsxData(data);
  };
  const printed = (name: string) => {
    store.setActiveSheet(sheetNamed(name).id);
    const setup = sheetNamed(name).pageSetup;
    return buildPrintHtml(sheetPrintOptions(setup, DEFAULT_PRINT_OPTIONS))!;
  };
  const NOTES = "SAFEs & Notes";
  const POST = "Post Money Cap Table";

  beforeAll(async () => {
    await formulaEngine.initialize();
  });

  test("the cap table's print area, fit to one page, percentage and margins", async () => {
    await open(await Bun.file(CAP_TABLE).arrayBuffer());
    expect(sheetNamed(NOTES).pageSetup).toMatchObject({
      orientation: "landscape",
      printArea: { start: { row: 0, col: 0 }, end: { row: 31, col: 16 } },
      fit: { width: 1, height: 1 },
      margins: { top: 0.75, right: 0.25, bottom: 0.75, left: 0.25 },
    });
    // Not scaled to fit: Excel's "Adjust to 85%"
    expect(sheetNamed(POST).pageSetup).toMatchObject({ scale: 85 });
    expect(sheetNamed(POST).pageSetup?.fit).toBeUndefined();
  });

  test("printing follows it", () => {
    // Only the print area prints: the helper columns past Q stay off the page
    store.setActiveSheet(sheetNamed(NOTES).id);
    expect(printRange("sheet")).toEqual({
      start: { row: 0, col: 0 },
      end: { row: 31, col: 16 },
    });
    const notes = printed(NOTES);
    expect(notes).toContain("margin: 1.905cm 0.635cm 1.905cm 0.635cm;");
    // Fit on one page: shrunk to the page's height as well as its width
    const zoom = Number(/zoom: ([\d.]+)/.exec(notes)![1]);
    expect(zoom).toBeLessThan(1);
    expect(printed(POST)).toContain("zoom: 0.85;");
    expect(
      sheetPrintOptions(sheetNamed(POST).pageSetup, DEFAULT_PRINT_OPTIONS),
    ).toMatchObject({ fitWidth: false, scale: 85, orientation: "portrait" });
  });

  test("the rota repeats its header row on every page, after its title", async () => {
    await open(await Bun.file(CLINIC_ROTA).arrayBuffer());
    expect(sheetNamed("Rota").pageSetup?.titleRows).toEqual({
      start: 3,
      end: 3,
    });
    const html = printed("Rota");
    const head = /<thead>([\s\S]*?)<\/thead>/.exec(html)![1]!;
    expect(head.match(/<tr /g)).toHaveLength(1);
    // The title above it prints once, before the table with the header
    expect(html.indexOf('<table class="lead">')).toBeGreaterThan(0);
    expect(html.indexOf('<table class="lead">')).toBeLessThan(
      html.indexOf("<thead>"),
    );
  });

  test("it all survives saving back to Excel", async () => {
    await open(await Bun.file(CAP_TABLE).arrayBuffer());
    const notes = sheetNamed(NOTES).pageSetup;
    const post = sheetNamed(POST).pageSetup;
    await open(await (await workbookToXlsx()).arrayBuffer());
    expect(sheetNamed(NOTES).pageSetup).toMatchObject({
      printArea: notes!.printArea!,
      fit: notes!.fit!,
      margins: notes!.margins!,
    });
    expect(sheetNamed(POST).pageSetup?.scale).toBe(post!.scale!);
    await open(await Bun.file(CLINIC_ROTA).arrayBuffer());
    await open(await (await workbookToXlsx()).arrayBuffer());
    expect(sheetNamed("Rota").pageSetup?.titleRows).toEqual({
      start: 3,
      end: 3,
    });
  }, 30_000);
});

describe("the clinic rota and fridge log", () => {
  const sheetNamed = (name: string) =>
    store.getWorkbook().sheets.find((s) => s.name === name)!;
  const open = async (data: ArrayBuffer) => {
    store.reset();
    history.clear();
    await importXlsxData(data);
  };
  const shows = (sheet: string, row: number, col: number) => {
    store.setActiveSheet(sheetNamed(sheet).id);
    return cellDisplayText(row, col);
  };

  beforeAll(async () => {
    await formulaEngine.initialize();
    await open(await Bun.file(CLINIC_ROTA).arrayBuffer());
  });

  test("the week and the day headers read as the file writes them", () => {
    expect(shows("Rota", 1, 2)).toBe("Monday 2 March 2026");
    expect(shows("Rota", 3, 2)).toBe("Mon 2 Mar");
    expect(shows("Rota", 3, 6)).toBe("Fri 6 Mar");
  });

  test("the fridge log keeps day/month order and a 24-hour clock", () => {
    // 2 March, not 3 February
    expect(shows("Fridge log", 4, 0)).toBe("02/03/2026");
    expect(shows("Fridge log", 4, 1)).toBe("08:15");
    expect(shows("Fridge log", 5, 1)).toBe("17:45");
    expect(shows("Fridge log", 4, 2)).toBe("4.6 °C");
  });

  test("the dates stay dates when edited", () => {
    store.setActiveSheet(sheetNamed("Fridge log").id);
    const cell = store.getCell(4, 0);
    expect(cell?.format?.numberFormat).toBe("excel:dd/mm/yyyy");
    // The editor shows a date, not the serial number
    expect(editableText(cell)).toMatch(/2026/);
  });

  test("the formats survive saving back to Excel", async () => {
    const blob = await workbookToXlsx();
    await open(await blob.arrayBuffer());
    expect(shows("Rota", 1, 2)).toBe("Monday 2 March 2026");
    expect(shows("Fridge log", 4, 0)).toBe("02/03/2026");
    expect(shows("Fridge log", 4, 1)).toBe("08:15");
  });
});

describe("the monthly cash flow workbook", () => {
  const sheetNamed = (name: string) =>
    store.getWorkbook().sheets.find((s) => s.name === name)!;
  const open = async (data: ArrayBuffer) => {
    store.reset();
    history.clear();
    await importXlsxData(data);
  };

  beforeAll(async () => {
    await formulaEngine.initialize();
    await open(await Bun.file(CASH_FLOW).arrayBuffer());
  });

  test("the summary keeps its chart and its note", () => {
    const drawings = sheetNamed("Summary").drawings!;
    expect(drawings).toHaveLength(2);
    const [chart, note] = drawings;
    expect(chart!.chart!.title).toBe("Monthly cash movement");
    expect(chart!.anchor.from).toEqual({ col: 7, row: 1, dx: 0, dy: 0 });
    expect(chart!.anchor.to).toEqual({ col: 17, row: 19, dx: 32, dy: 0 });
    expect(note!.text).toBe(
      "Prepared from the client's QuickBooks Online records without audit or review. For management use only.",
    );
    expect(note!.textItalic).toBe(true);
    expect(note!.textSize).toBe(9);
    // The cash flow sheet has no drawing
    expect(sheetNamed("Cash Flow").drawings).toBeUndefined();
  });

  test("net change in bars, ending cash as a line on the right axis", () => {
    const chart = sheetNamed("Summary").drawings![0]!.chart!;
    expect(
      chart.series.map((s) => ({
        kind: s.kind,
        name: s.name,
        values: s.values,
        secondary: !!s.secondary,
        color: s.color,
      })),
    ).toEqual([
      {
        kind: "bar",
        name: "Net change",
        values: "Summary!$E$6:$E$17",
        secondary: false,
        color: "#7FA7C9",
      },
      {
        kind: "line",
        name: "Ending cash",
        values: "Summary!$F$6:$F$17",
        secondary: true,
        color: "#1F3B57",
      },
    ]);
    expect(chart.legend).toBe("bottom");
    expect(chart.gridlines).toBe(true);
    expect(chart.valueFormat).toBe("#,##0");
  });

  test("the chart plots the cells as they compute now", () => {
    const summary = sheetNamed("Summary");
    const { rows, names } = chartRows(summary.drawings![0]!.chart!, summary);
    expect(names).toEqual(["Net change", "Ending cash"]);
    expect(rows.map((r) => r.category)).toEqual([
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ]);
    // No books closed yet: no net change, and ending cash is #N/A (a gap)
    expect(rows[0]).toEqual({ category: "Jan", s0: 0, s1: null });
  });

  test("the chart's box spans the columns and rows it is anchored to", () => {
    const drawing = sheetNamed("Summary").drawings![0]!;
    const box = drawingBox(
      drawing,
      () => 100,
      () => 20,
    );
    expect(box).toEqual({
      col: 7,
      row: 1,
      dx: 0,
      dy: 0,
      width: 1032,
      height: 360,
    });
  });
});

describe("Excel chart parts", () => {
  test("references with and without quoted sheet names", () => {
    expect(parseChartRange("'Cash Flow'!$B$21:$M$21")).toEqual({
      sheet: "Cash Flow",
      startRow: 20,
      startCol: 1,
      endRow: 20,
      endCol: 12,
    });
    expect(parseChartRange("Summary!$A$6")).toEqual({
      sheet: "Summary",
      startRow: 5,
      startCol: 0,
      endRow: 5,
      endCol: 0,
    });
    expect(parseChartRange("not a range")).toBeNull();
  });

  test("a pie with a title of its own and a one-cell anchor", () => {
    const chart = parseChartXml(
      `<c:chartSpace><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Costs</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:pieChart><c:ser><c:tx><c:strRef><c:f>Data!$B$1</c:f><c:strCache><c:pt idx="0"><c:v>2025</c:v></c:pt></c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:f>Data!$A$2:$A$4</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>Data!$B$2:$B$4</c:f><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>5</c:v></c:pt><c:pt idx="2"><c:v>7</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:pieChart></c:plotArea></c:chart></c:chartSpace>`,
    )!;
    expect(chart.title).toBe("Costs");
    expect(chart.series[0]).toMatchObject({
      kind: "pie",
      name: "2025",
      nameRef: "Data!$B$1",
      categories: "Data!$A$2:$A$4",
      cachedValues: [5, null, 7],
    });
    const [object] = parseDrawingXml(
      `<xdr:wsDr><xdr:oneCellAnchor><xdr:from><xdr:col>2</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="4572000" cy="2743200"/><xdr:graphicFrame><a:graphic><a:graphicData><c:chart r:id="rId3"/></a:graphicData></a:graphic></xdr:graphicFrame></xdr:oneCellAnchor></xdr:wsDr>`,
    );
    expect(object).toEqual({
      anchor: {
        from: { col: 2, row: 3, dx: 10, dy: 0 },
        size: { width: 480, height: 288 },
      },
      chartRid: "rId3",
    });
  });
});

describe("the startup cap table", () => {
  const sheetNamed = (name: string) =>
    store.getWorkbook().sheets.find((s) => s.name === name)!;
  const open = async (data: ArrayBuffer) => {
    store.reset();
    history.clear();
    await importXlsxData(data);
  };
  // A cell's value and text, by A1 address, on a tab
  const at = (tab: string, address: string) => {
    store.setActiveSheet(sheetNamed(tab).id);
    const col = address.charCodeAt(0) - 65;
    const row = Number(address.slice(1)) - 1;
    return {
      value: sheetNamed(tab).cells.get(`${row},${col}`)?.computedValue,
      text: cellDisplayText(row, col),
    };
  };
  const NOTES = "SAFEs & Notes";
  const INPUTS = "Pro Forma - Series A Inputs";

  beforeAll(async () => {
    await formulaEngine.initialize();
    await open(await Bun.file(CAP_TABLE).arrayBuffer());
  });

  test("the workbook asks for iterative calculation", () => {
    expect(store.getWorkbook().iterativeCalc).toEqual({
      count: 100,
      delta: 0.001,
    });
  });

  test("the circular note conversion shows Excel's numbers, not #CIRC!", () => {
    for (const tab of store.getWorkbook().sheets)
      for (const cell of tab.cells.values())
        expect(cell.computedValue).not.toBe("#CIRC!");
    // The Series A price depends on the notes it converts
    expect(at(NOTES, "M3").text.trim()).toBe("$1.76");
    expect(at(NOTES, "L5").text.trim()).toBe("$0.26");
    expect(at(NOTES, "M5").text.trim()).toBe("$1.41");
    expect(at(NOTES, "N5").value).toBe(75687);
    expect(at(NOTES, "N6").value).toBe(454122);
  });

  test("changing the new money works the loop out again", () => {
    store.setActiveSheet(sheetNamed(INPUTS).id);
    applyCellData(19, 5, { value: 10_000_000 }); // F20, New Series A Money
    const price = at(NOTES, "M3").value as number;
    expect(price).not.toBeCloseTo(1.76, 2);
    // The loop has settled: each note converts at the new price
    const accrued = at(NOTES, "H6").value as number;
    const cap = at(NOTES, "L6").value as number;
    const discounted = at(NOTES, "M6").value as number;
    expect(discounted).toBeCloseTo(0.8 * price, 3);
    expect(at(NOTES, "N6").value).toBe(
      Math.ceil(accrued / Math.min(cap, discounted)),
    );
    store.setActiveSheet(sheetNamed(INPUTS).id);
    applyCellData(19, 5, { value: 5_000_000 });
    expect(at(NOTES, "M3").text.trim()).toBe("$1.76");
  });

  test("zero shares show Excel's dash, and Today its date and time", () => {
    expect(at("Common", "D12").text).toBe(" -   ");
    expect(sheetNamed("Common").cells.get("3,2")?.format?.numberFormat).toBe(
      "datetime",
    );
  });

  test("accounting formats put the $ at the left and the amount at the right", () => {
    const fill = (tab: string, address: string) => {
      store.setActiveSheet(sheetNamed(tab).id);
      const col = address.charCodeAt(0) - 65;
      const row = Number(address.slice(1)) - 1;
      return splitFill(cellDisplayText(row, col, { fill: true }));
    };
    // Principal, left-aligned in the file: the fill still spreads it
    expect(fill(NOTES, "E5")).toEqual({
      before: " $",
      fill: " ",
      after: "20,000 ",
    });
    expect(fill(NOTES, "E7")).toEqual({ before: " $", fill: " ", after: "- " });
    expect(fill(NOTES, "H5")).toEqual({
      before: " $",
      fill: " ",
      after: "20,000.00 ",
    });
    // Shares with no currency still keep the dash at the right
    expect(fill("Common", "D12")).toEqual({
      before: " ",
      fill: " ",
      after: "-   ",
    });
    // Elsewhere (find, copy, filters) the text stays on one line
    expect(at(NOTES, "E5").text).toBe(" $20,000 ");
  });

  test("printing spreads accounting formats too", () => {
    store.setActiveSheet(sheetNamed(NOTES).id);
    const html = buildPrintHtml(DEFAULT_PRINT_OPTIONS)!;
    expect(html).toContain(
      '<div class="fill"><span> $</span><span>20,000 </span></div>',
    );
  });

  test("iterative calculation survives saving back to Excel", async () => {
    const blob = await workbookToXlsx();
    await open(await blob.arrayBuffer());
    expect(store.getWorkbook().iterativeCalc).toEqual({
      count: 100,
      delta: 0.001,
    });
    expect(at(NOTES, "N6").value).toBe(454122);
  });
});

describe("iterative calculation", () => {
  test("calcPr's iterate, with Excel's defaults", () => {
    expect(
      parseIterativeCalc('<workbook><calcPr calcId="1"/></workbook>'),
    ).toBe(undefined);
    expect(
      parseIterativeCalc('<calcPr calcId="1" iterate="1" iterateCount="50"/>'),
    ).toEqual({ count: 50, delta: 0.001 });
    const xml = withIterativeCalc(
      '<workbook><calcPr calcId="171027"/></workbook>',
      { count: 100, delta: 0.001 },
    );
    expect(xml).toBe(
      '<workbook><calcPr calcId="171027" iterate="1" iterateCount="100" iterateDelta="0.001"/></workbook>',
    );
    expect(parseIterativeCalc(xml)).toEqual({ count: 100, delta: 0.001 });
  });

  test("a formula's copy works from anywhere on its sheet", () => {
    const copy = (f: string) =>
      absoluteFormula(f, formulaEngine.getFormulaTokens(f));
    expect(copy("=IF(L5>0,H5/MIN(L5,$M$3),0)")).toBe(
      "=IF($L$5>0,$H$5/MIN($L$5,$M$3),0)",
    );
    expect(copy("=SUM('Pro Forma'!C8:C$14)+Total")).toBe(
      "=SUM('Pro Forma'!$C$8:$C$14)+Total",
    );
    // Whole columns and ROW() depend on where the formula is
    expect(copy("=SUM(A:A)")).toBeNull();
    expect(copy("=ROW()*2")).toBeNull();
  });

  test("a workbook that doesn't iterate keeps #CIRC!", () => {
    store.reset();
    formulaEngine.loadWorkbook();
    applyCellData(0, 0, { formula: "=B1+1" });
    applyCellData(0, 1, { formula: "=A1" });
    expect(cellDisplayText(0, 0)).toBe("#CIRC!");
  });
});

describe("ExcelJS's built-in formats", () => {
  test("format 22 is a date and time, not an h", () => {
    expect(excelJsNumFmt('m/d/yy "h":mm')).toBe("m/d/yy h:mm");
    expect(isLocaleDateCode(excelJsNumFmt('m/d/yy "h":mm')!)).toBe(true);
  });

  test('"-"?? shows a dash for zero, with room for the digits', () => {
    const code = '_(* #,##0_);_(* \\(#,##0\\);_(* "-"??_);_(@_)';
    expect(formatExcelNumber(0, code)).toBe(" -   ");
    expect(formatExcelNumber(1234, code)).toBe(" 1,234 ");
  });
});
