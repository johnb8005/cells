// Charts and text boxes from an Excel file, drawn over the grid where the
// file anchors them and scrolled with the cells. The charts plot the live
// cells their series point at. They don't take clicks: the cells under
// them stay selectable.

import { useEffect, useReducer } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  XAxis,
  YAxis,
} from "recharts";
import { store } from "../engine/store";
import { formatExcelNumber } from "../engine/excelNumberFormat";
import type { ExcelChart, SheetDrawing } from "../engine/xlsxCharts";
import {
  HEADER_HEIGHT,
  HEADER_WIDTH,
  cellScreenPos,
} from "../components/Grid/layout";
import { chartRows } from "./excelChartData";
import "./SheetDrawings.css";

// Excel's default series colours (the Office theme's accents)
const OFFICE_COLORS = [
  "#4472C4",
  "#ED7D31",
  "#A5A5A5",
  "#FFC000",
  "#5B9BD5",
  "#70AD47",
];

/** A drawing's box on the sheet, in pixels from the top-left of A1. */
export function drawingBox(
  drawing: SheetDrawing,
  colWidth: (col: number) => number,
  rowHeight: (row: number) => number,
): {
  col: number;
  row: number;
  dx: number;
  dy: number;
  width: number;
  height: number;
} {
  const { from, to, size } = drawing.anchor;
  let width = size?.width ?? 0;
  let height = size?.height ?? 0;
  if (to) {
    width = to.dx - from.dx;
    for (let c = from.col; c < to.col; c++) width += colWidth(c);
    height = to.dy - from.dy;
    for (let r = from.row; r < to.row; r++) height += rowHeight(r);
  }
  return {
    col: from.col,
    row: from.row,
    dx: from.dx,
    dy: from.dy,
    width: Math.max(0, width),
    height: Math.max(0, height),
  };
}

function ExcelChartView({
  chart,
  sheetId,
}: {
  chart: ExcelChart;
  sheetId: string;
}) {
  const sheet = store.getWorkbook().sheets.find((s) => s.id === sheetId);
  if (!sheet) return null;
  const { rows, names } = chartRows(chart, sheet);
  const colorOf = (i: number) =>
    chart.series[i]?.color ?? OFFICE_COLORS[i % OFFICE_COLORS.length]!;
  const tick = (v: number) =>
    chart.valueFormat
      ? formatExcelNumber(v, chart.valueFormat)
      : v.toLocaleString();
  const legend = chart.legend && (
    <Legend
      verticalAlign={
        chart.legend === "top"
          ? "top"
          : chart.legend === "bottom"
            ? "bottom"
            : "middle"
      }
      align={
        chart.legend === "left"
          ? "left"
          : chart.legend === "right"
            ? "right"
            : "center"
      }
      layout={
        chart.legend === "left" || chart.legend === "right"
          ? "vertical"
          : "horizontal"
      }
      wrapperStyle={{ fontSize: 11 }}
    />
  );

  const pie = chart.series.find((s) => s.kind === "pie");
  if (pie) {
    const data = rows.map((r) => ({
      name: r.category,
      value: Number(r.s0) || 0,
    }));
    return (
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            isAnimationActive={false}
            innerRadius={chart.doughnut ? "50%" : 0}
            outerRadius="80%"
          >
            {data.map((_, i) => (
              <Cell key={i} fill={OFFICE_COLORS[i % OFFICE_COLORS.length]} />
            ))}
          </Pie>
          {legend}
        </PieChart>
      </ResponsiveContainer>
    );
  }

  const secondary = chart.series.some((s) => s.secondary);
  const horizontal = !!chart.horizontal;
  const stackId =
    chart.stacking &&
    chart.series.some((s) => s.kind === "bar" || s.kind === "area")
      ? "stack"
      : undefined;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={rows}
        layout={horizontal ? "vertical" : "horizontal"}
        stackOffset={chart.stacking === "percent" ? "expand" : undefined}
        margin={{ top: 8, right: 12, bottom: 4, left: 4 }}
      >
        {chart.gridlines && (
          <CartesianGrid
            stroke="#DDDDDD"
            {...(horizontal ? {} : { yAxisId: "left" })}
            vertical={horizontal}
            horizontal={!horizontal}
          />
        )}
        {horizontal ? (
          <>
            <YAxis dataKey="category" type="category" tick={{ fontSize: 11 }} />
            <XAxis type="number" tickFormatter={tick} tick={{ fontSize: 11 }} />
          </>
        ) : (
          <>
            <XAxis dataKey="category" tick={{ fontSize: 11 }} />
            <YAxis
              yAxisId="left"
              tickFormatter={tick}
              tick={{ fontSize: 11 }}
            />
            {secondary && (
              <YAxis
                yAxisId="right"
                orientation="right"
                tickFormatter={tick}
                tick={{ fontSize: 11 }}
              />
            )}
          </>
        )}
        {chart.series.map((s, i) => {
          const key = `s${i}`;
          const axis = horizontal
            ? {}
            : { yAxisId: s.secondary ? "right" : "left" };
          const common = {
            key,
            dataKey: key,
            name: names[i],
            isAnimationActive: false,
            ...axis,
          };
          if (s.kind === "bar")
            return <Bar {...common} fill={colorOf(i)} stackId={stackId} />;
          if (s.kind === "area")
            return (
              <Area
                {...common}
                type="linear"
                stroke={colorOf(i)}
                fill={colorOf(i)}
                fillOpacity={0.6}
                stackId={stackId}
              />
            );
          if (s.kind === "scatter")
            return <Scatter {...common} fill={colorOf(i)} />;
          return (
            <Line
              {...common}
              type="linear"
              stroke={colorOf(i)}
              strokeWidth={2}
              dot={{ r: 3, fill: colorOf(i) }}
              connectNulls={false}
            />
          );
        })}
        {legend}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function SheetDrawings({
  scrollX,
  scrollY,
}: {
  scrollX: number;
  scrollY: number;
}) {
  // Redraw when the cells, the sizes or the tab change
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => store.subscribe(refresh), []);

  const sheet = store.getActiveSheet();
  const drawings = sheet.drawings;
  if (!drawings?.length) return null;
  return (
    <div
      className="sheet-drawings"
      style={{ left: HEADER_WIDTH, top: HEADER_HEIGHT }}
      aria-hidden="true"
    >
      {drawings.map((drawing, i) => {
        const box = drawingBox(
          drawing,
          (c) => store.getColumnWidth(c),
          (r) => store.getRowHeight(r),
        );
        if (!box.width || !box.height) return null;
        const at = cellScreenPos(box.row, box.col, scrollX, scrollY);
        const style = {
          left: at.x - HEADER_WIDTH + box.dx,
          top: at.y - HEADER_HEIGHT + box.dy,
          width: box.width,
          height: box.height,
        };
        if (drawing.chart)
          return (
            <div key={i} className="sheet-chart" style={style}>
              {drawing.chart.title && (
                <div className="sheet-chart-title">{drawing.chart.title}</div>
              )}
              <div className="sheet-chart-plot">
                <ExcelChartView chart={drawing.chart} sheetId={sheet.id} />
              </div>
            </div>
          );
        return (
          <div
            key={i}
            className="sheet-text-box"
            style={{
              ...style,
              fontStyle: drawing.textItalic ? "italic" : undefined,
              fontSize: drawing.textSize ? `${drawing.textSize}pt` : undefined,
            }}
          >
            {drawing.text}
          </div>
        );
      })}
    </div>
  );
}
