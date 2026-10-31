import { test, expect, describe } from "bun:test";
import {
  dateKindFromExcelFormat,
  editableSerial,
  formatSerial,
  fromSerial,
  localeDateOrder,
  parseDateInput,
  serialFromExcelDate,
  toSerial,
} from "../engine/dates";
import { computeFillLane } from "../engine/formulaUtils";

const OCT_29_2026 = 46324; // matches Excel and IronCalc

describe("serial numbers", () => {
  test("match Excel's 1900 date system", () => {
    expect(toSerial(2026, 10, 29)).toBe(OCT_29_2026);
    expect(toSerial(1900, 3, 1)).toBe(61);
    expect(toSerial(2026, 10, 29, 12)).toBe(OCT_29_2026 + 0.5);
  });

  test("round-trip through fromSerial", () => {
    expect(fromSerial(OCT_29_2026 + 0.75).toISOString()).toBe(
      "2026-10-29T18:00:00.000Z",
    );
  });
});

describe("localeDateOrder", () => {
  test("knows which way round locales write dates", () => {
    expect(localeDateOrder("en-US")).toBe("MDY");
    expect(localeDateOrder("en-GB")).toBe("DMY");
    expect(localeDateOrder("de-DE")).toBe("DMY");
    expect(localeDateOrder("ja-JP")).toBe("YMD");
  });
});

describe("parseDateInput", () => {
  const cases: [string, string, number, string][] = [
    ["2026-10-29", "en-US", OCT_29_2026, "date"],
    ["10/29/2026", "en-US", OCT_29_2026, "date"],
    ["29/10/2026", "en-GB", OCT_29_2026, "date"],
    ["29.10.2026", "de-DE", OCT_29_2026, "date"],
    ["29.10.26", "de-DE", OCT_29_2026, "date"],
    ["Oct 29, 2026", "en-US", OCT_29_2026, "date"],
    ["29 October 2026", "fr-FR", OCT_29_2026, "date"],
    ["2026-10-29 18:00", "en-US", OCT_29_2026 + 0.75, "datetime"],
    ["10/29/2026, 6:00 PM", "en-US", OCT_29_2026 + 0.75, "datetime"],
    ["14:30", "en-US", 14.5 / 24, "time"],
    ["2:30 pm", "en-US", 14.5 / 24, "time"],
  ];
  for (const [text, locale, serial, kind] of cases) {
    test(`${text} (${locale})`, () => {
      const parsed = parseDateInput(text, locale);
      expect(parsed?.kind).toBe(kind as any);
      expect(parsed?.serial).toBeCloseTo(serial, 9);
    });
  }

  test("rejects numbers, text and impossible dates", () => {
    for (const text of [
      "42",
      "3.5",
      "hello",
      "2026-02-30",
      "13/13/2026",
      "25:00",
      "Item 3",
    ]) {
      expect(parseDateInput(text, "en-US")).toBeNull();
    }
  });
});

describe("formatting and editing", () => {
  test("formats in the locale", () => {
    expect(formatSerial(OCT_29_2026, "date", "en-US")).toBe("10/29/2026");
    expect(formatSerial(OCT_29_2026, "date", "de-DE")).toBe("29.10.2026");
    expect(formatSerial(0.75, "time", "de-DE")).toBe("18:00");
  });

  test("editable text parses back to the same value in every locale", () => {
    for (const locale of [
      "en-US",
      "en-GB",
      "de-DE",
      "fr-FR",
      "ja-JP",
      "ko-KR",
      "zh-CN",
    ]) {
      for (const kind of ["date", "time", "datetime"] as const) {
        const serial =
          kind === "time"
            ? 0.6875
            : OCT_29_2026 + (kind === "datetime" ? 0.6875 : 0);
        const parsed = parseDateInput(
          editableSerial(serial, kind, locale),
          locale,
        );
        expect(parsed?.serial).toBeCloseTo(serial, 9);
        expect(parsed?.kind).toBe(kind);
      }
    }
  });
});

describe("XLSX helpers", () => {
  test("classifies Excel number formats", () => {
    expect(dateKindFromExcelFormat("m/d/yyyy")).toBe("date");
    expect(dateKindFromExcelFormat("d-mmm-yy")).toBe("date");
    expect(dateKindFromExcelFormat("h:mm AM/PM")).toBe("time");
    expect(dateKindFromExcelFormat("mm:ss")).toBe("time");
    expect(dateKindFromExcelFormat("yyyy-mm-dd hh:mm")).toBe("datetime");
    expect(dateKindFromExcelFormat("#,##0.00")).toBeNull();
    expect(dateKindFromExcelFormat('"Due "0')).toBeNull();
    expect(dateKindFromExcelFormat("General")).toBeNull();
  });

  test("reads ExcelJS dates by their UTC fields", () => {
    expect(serialFromExcelDate(new Date(Date.UTC(2026, 9, 29)))).toBe(
      OCT_29_2026,
    );
  });
});

describe("fill handle with dates", () => {
  test("a single date continues day by day", () => {
    const out = computeFillLane(
      [{ value: OCT_29_2026, format: { numberFormat: "date" } }],
      3,
      1,
      "row",
    );
    expect(out.map((c) => c.value)).toEqual([
      OCT_29_2026 + 1,
      OCT_29_2026 + 2,
      OCT_29_2026 + 3,
    ]);
  });

  test("a single plain number is still copied", () => {
    const out = computeFillLane([{ value: 5 }], 2, 1, "row");
    expect(out.map((c) => c.value)).toEqual([5, 5]);
  });
});
