// The numbers behind a chart from an Excel file, read from the live cells
// its series point at (so editing a cell moves the chart), falling back to
// the values the file last saved when a reference can't be followed.

import { store } from "../engine/store";
import { letterToCol, type Sheet } from "../engine/types";
import type { ExcelChart } from "../engine/xlsxCharts";

/** A reference such as Summary!$A$6:$A$17 or 'Cash Flow'!$B$2. */
export interface ChartRange {
  sheet?: string;
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export function parseChartRange(ref: string): ChartRange | null {
  const m =
    /^(?:(?:'((?:[^']|'')+)'|([^!'][^!]*))!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/.exec(
      ref.trim(),
    );
  if (!m) return null;
  const sheet = m[1]?.replace(/''/g, "'") ?? m[2];
  const startCol = letterToCol(m[3]!);
  const startRow = Number(m[4]) - 1;
  const endCol = m[5] ? letterToCol(m[5]) : startCol;
  const endRow = m[6] ? Number(m[6]) - 1 : startRow;
  return {
    ...(sheet ? { sheet } : {}),
    startRow: Math.min(startRow, endRow),
    startCol: Math.min(startCol, endCol),
    endRow: Math.max(startRow, endRow),
    endCol: Math.max(startCol, endCol),
  };
}

type Value = string | number | null;

/** The cells of a one-row or one-column range, in order, as they compute. */
export function rangeValues(ref: string, home: Sheet): Value[] | null {
  const range = parseChartRange(ref);
  if (!range) return null;
  const sheet = range.sheet
    ? store
        .getWorkbook()
        .sheets.find((s) => s.name.toLowerCase() === range.sheet!.toLowerCase())
    : home;
  if (!sheet) return null;
  const out: Value[] = [];
  for (let r = range.startRow; r <= range.endRow; r++)
    for (let c = range.startCol; c <= range.endCol; c++) {
      const cell = store.getCell(r, c, sheet.id);
      const v =
        cell?.formula && cell.computedValue !== undefined
          ? cell.computedValue
          : cell?.value;
      out.push(typeof v === "number" || typeof v === "string" ? v : null);
    }
  return out;
}

const asNumber = (v: Value): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)))
    return Number(v);
  return null;
};

/** One point per category: its label, then each series' value as s0, s1 … */
export interface ChartPoint {
  category: string;
  [series: string]: string | number | null;
}

/** The chart's rows and each series' name, from the sheet the chart is on. */
export function chartRows(
  chart: ExcelChart,
  home: Sheet,
): { rows: ChartPoint[]; names: string[] } {
  const columns = chart.series.map((s) => {
    const live = s.values ? rangeValues(s.values, home) : null;
    return live ? live.map(asNumber) : (s.cachedValues ?? []);
  });
  const first = chart.series[0];
  const liveCategories = first?.categories
    ? rangeValues(first.categories, home)
    : null;
  const categories = (liveCategories ?? first?.cachedCategories ?? []).map(
    (v) => (v === null ? "" : String(v)),
  );
  const count = Math.max(categories.length, ...columns.map((c) => c.length));
  const rows: ChartPoint[] = Array.from({ length: count }, (_, i) => {
    const row: ChartPoint = { category: categories[i] ?? String(i + 1) };
    columns.forEach((column, s) => (row[`s${s}`] = column[i] ?? null));
    return row;
  });
  const names = chart.series.map((s, i) => {
    const live = s.nameRef ? rangeValues(s.nameRef, home)?.[0] : null;
    return live !== null && live !== undefined && live !== ""
      ? String(live)
      : (s.name ?? `Series ${i + 1}`);
  });
  return { rows, names };
}
