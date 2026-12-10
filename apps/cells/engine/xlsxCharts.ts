// Excel's own charts (xl/charts/chartN.xml), placed by a sheet's drawing
// (xl/drawings/drawingN.xml): what each chart plots, from which cells, and
// where it sits on the sheet, so Cells can draw it from the live cells.
// Pure parsing only; the package walk is in xlsxPackage.ts.

/** A corner of a drawing: a cell and an offset into it in pixels. */
export interface AnchorPoint {
  col: number;
  row: number;
  /** Offset into the cell, in pixels. */
  dx: number;
  dy: number;
}

/** Where a chart or text box sits: from one corner to the other. */
export interface DrawingAnchor {
  from: AnchorPoint;
  /** The bottom-right corner, or a size in pixels from `from`. */
  to?: AnchorPoint;
  size?: { width: number; height: number };
}

export type ExcelSeriesKind = "bar" | "line" | "area" | "pie" | "scatter";

export interface ExcelChartSeries {
  kind: ExcelSeriesKind;
  /** The series name: text, or a cell reference like Summary!$B$5. */
  name?: string;
  nameRef?: string;
  /** Category labels (x) and values (y), as references such as Summary!$A$6:$A$17. */
  categories?: string;
  values: string;
  /** Category labels and values as the file last saved them. */
  cachedCategories?: string[];
  cachedValues?: (number | null)[];
  /** #RRGGBB, when the file sets one. */
  color?: string;
  /** Plotted against the right-hand value axis. */
  secondary?: boolean;
}

export interface ExcelChart {
  title?: string;
  series: ExcelChartSeries[];
  /** Bars run sideways (Excel's bar chart) instead of up (column chart). */
  horizontal?: boolean;
  /** Bars and areas stack: on top of each other, or to 100%. */
  stacking?: "stacked" | "percent";
  /** A doughnut rather than a pie. */
  doughnut?: boolean;
  legend?: "top" | "bottom" | "left" | "right";
  gridlines?: boolean;
  /** The value axis number format, e.g. #,##0. */
  valueFormat?: string;
}

/** A chart or a text box from a sheet's drawing. */
export interface SheetDrawing {
  anchor: DrawingAnchor;
  chart?: ExcelChart;
  /** A text box's text, paragraphs joined by newlines. */
  text?: string;
  textItalic?: boolean;
  /** The text size in points. */
  textSize?: number;
}

const EMU_PER_PIXEL = 9525;

const unescape = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** The first <tag …>…</tag> (any namespace prefix), with its contents. */
function element(xml: string, tag: string): string | undefined {
  const re = new RegExp(
    `<(?:\\w+:)?${tag}\\b[^>]*?(?:/>|>[\\s\\S]*?</(?:\\w+:)?${tag}>)`,
  );
  return re.exec(xml)?.[0];
}

/** Every <tag>…</tag> (any namespace prefix), not nested in itself. */
function elements(xml: string, tag: string): string[] {
  const re = new RegExp(
    `<(?:\\w+:)?${tag}\\b[^>]*?(?:/>|>[\\s\\S]*?</(?:\\w+:)?${tag}>)`,
    "g",
  );
  return xml.match(re) ?? [];
}

/** The val="…" of the first <tag/>. */
function val(xml: string | undefined, tag: string): string | undefined {
  if (!xml) return undefined;
  const open = new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>`).exec(xml)?.[0];
  return open ? /\bval="([^"]*)"/.exec(open)?.[1] : undefined;
}

/** The text of the first <tag>text</tag>. */
function text(xml: string | undefined, tag: string): string | undefined {
  if (!xml) return undefined;
  const m = new RegExp(
    `<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`,
  ).exec(xml);
  return m ? unescape(m[1]!) : undefined;
}

/** A shape's fill or line colour: <a:srgbClr val="7FA7C9"/>. */
function colorOf(spPr: string | undefined): string | undefined {
  if (!spPr) return undefined;
  const fill = element(spPr, "solidFill") ?? "";
  const rgb = val(fill, "srgbClr");
  return rgb && /^[0-9A-Fa-f]{6}$/.test(rgb)
    ? `#${rgb.toUpperCase()}`
    : undefined;
}

/** The points of a <c:strCache>/<c:numCache>, by index. */
function cachePoints(cache: string | undefined): string[] {
  if (!cache) return [];
  const count = Number(val(cache, "ptCount") ?? 0);
  const out: string[] = Array.from({ length: count }, () => "");
  for (const pt of elements(cache, "pt")) {
    const idx = Number(/\bidx="(\d+)"/.exec(pt)?.[1]);
    const v = text(pt, "v");
    if (Number.isInteger(idx) && v !== undefined) out[idx] = v;
  }
  return out;
}

/** A data source (<c:cat>, <c:val>, <c:xVal>, <c:yVal>): its reference and cache. */
function source(xml: string | undefined): {
  ref?: string;
  cache: string[];
} {
  if (!xml) return { cache: [] };
  const ref = text(xml, "f");
  const cache = element(xml, "strCache") ?? element(xml, "numCache");
  const literal = element(xml, "strLit") ?? element(xml, "numLit");
  return { ref: ref?.trim(), cache: cachePoints(cache ?? literal) };
}

const GROUPS: [string, ExcelSeriesKind][] = [
  ["barChart", "bar"],
  ["bar3DChart", "bar"],
  ["lineChart", "line"],
  ["line3DChart", "line"],
  ["areaChart", "area"],
  ["area3DChart", "area"],
  ["pieChart", "pie"],
  ["pie3DChart", "pie"],
  ["doughnutChart", "pie"],
  ["scatterChart", "scatter"],
];

/** A chart part (xl/charts/chart1.xml), or null when it has nothing to plot. */
export function parseChartXml(xml: string): ExcelChart | null {
  const plotArea = element(xml, "plotArea");
  if (!plotArea) return null;
  // Value axes on the right hold the secondary series
  const rightAxes = new Set<string>();
  for (const ax of elements(plotArea, "valAx")) {
    if (val(ax, "axPos") === "r" && val(ax, "delete") !== "1") {
      const id = val(ax, "axId");
      if (id) rightAxes.add(id);
    }
  }
  const chart: ExcelChart = { series: [] };
  for (const [tag, kind] of GROUPS) {
    for (const group of elements(plotArea, tag)) {
      const axes = [...group.matchAll(/<(?:\w+:)?axId\b[^>]*\bval="([^"]*)"/g)]
        .map((m) => m[1]!)
        .filter(Boolean);
      const secondary = axes.some((id) => rightAxes.has(id));
      if (kind === "bar") {
        if (val(group, "barDir") === "bar") chart.horizontal = true;
      }
      const grouping = val(group, "grouping");
      if (grouping === "stacked" || grouping === "percentStacked")
        chart.stacking = grouping === "stacked" ? "stacked" : "percent";
      if (tag === "doughnutChart") chart.doughnut = true;
      for (const ser of elements(group, "ser")) {
        const nameXml = element(ser, "tx");
        const nameRef = nameXml ? text(nameXml, "f")?.trim() : undefined;
        const name =
          (nameXml &&
            (text(element(nameXml, "strCache"), "v") ?? text(nameXml, "v"))) ||
          undefined;
        const cat = source(element(ser, "cat") ?? element(ser, "xVal"));
        const values = source(element(ser, "val") ?? element(ser, "yVal"));
        if (!values.ref && !values.cache.length) continue;
        const spPr = element(
          ser.replace(
            /<(?:\w+:)?(?:dPt|marker|dLbls)\b[\s\S]*?<\/(?:\w+:)?(?:dPt|marker|dLbls)>/g,
            "",
          ),
          "spPr",
        );
        chart.series.push({
          kind,
          ...(name ? { name } : {}),
          ...(nameRef ? { nameRef } : {}),
          ...(cat.ref ? { categories: cat.ref } : {}),
          values: values.ref ?? "",
          ...(cat.cache.length ? { cachedCategories: cat.cache } : {}),
          ...(values.cache.length
            ? {
                cachedValues: values.cache.map((v) =>
                  v === "" || isNaN(Number(v)) ? null : Number(v),
                ),
              }
            : {}),
          ...(colorOf(spPr) ? { color: colorOf(spPr) } : {}),
          ...(secondary ? { secondary: true } : {}),
        });
      }
    }
  }
  if (!chart.series.length) return null;
  // The title: its own text, or the only series' name (Excel's auto title)
  const title = element(xml.replace(plotArea, ""), "title");
  const titleRuns = title
    ? elements(title, "t")
        .map((t) => text(t, "t") ?? "")
        .join("")
    : "";
  const autoDeleted = val(xml, "autoTitleDeleted") === "1";
  if (titleRuns) chart.title = titleRuns;
  else if (title && !autoDeleted && chart.series.length === 1)
    chart.title = chart.series[0]!.name;
  const legend = element(xml, "legend");
  if (legend) {
    const pos = val(legend, "legendPos") ?? "r";
    chart.legend =
      ({ t: "top", b: "bottom", l: "left", r: "right", tr: "right" } as const)[
        pos as "t" | "b" | "l" | "r" | "tr"
      ] ?? "right";
  }
  const valAx = elements(plotArea, "valAx")[0];
  if (valAx && element(valAx, "majorGridlines")) chart.gridlines = true;
  const numFmt =
    valAx && /<(?:\w+:)?numFmt\b[^>]*formatCode="([^"]*)"/.exec(valAx)?.[1];
  if (numFmt && numFmt !== "General") chart.valueFormat = unescape(numFmt);
  return chart;
}

function anchorPoint(xml: string | undefined): AnchorPoint | undefined {
  if (!xml) return undefined;
  const num = (tag: string) => Number(text(xml, tag) ?? 0) || 0;
  return {
    col: num("col"),
    row: num("row"),
    dx: Math.round(num("colOff") / EMU_PER_PIXEL),
    dy: Math.round(num("rowOff") / EMU_PER_PIXEL),
  };
}

/** One anchored object of a drawing part, with the chart's r:id if it's a chart. */
export interface RawDrawingObject {
  anchor: DrawingAnchor;
  chartRid?: string;
  text?: string;
  textItalic?: boolean;
  textSize?: number;
}

/** The charts and text boxes of a drawing part (xl/drawings/drawing1.xml). */
export function parseDrawingXml(xml: string): RawDrawingObject[] {
  const out: RawDrawingObject[] = [];
  const anchors = [
    ...elements(xml, "twoCellAnchor"),
    ...elements(xml, "oneCellAnchor"),
  ];
  for (const a of anchors) {
    const from = anchorPoint(element(a, "from"));
    if (!from) continue;
    const to = anchorPoint(element(a, "to"));
    const ext = /<(?:\w+:)?ext\b[^>]*\bcx="(\d+)"[^>]*\bcy="(\d+)"/.exec(
      a.replace(
        /<(?:\w+:)?(?:graphic|xfrm)\b[\s\S]*?<\/(?:\w+:)?(?:graphic|xfrm)>/g,
        "",
      ),
    );
    const anchor: DrawingAnchor = to
      ? { from, to }
      : ext
        ? {
            from,
            size: {
              width: Math.round(Number(ext[1]) / EMU_PER_PIXEL),
              height: Math.round(Number(ext[2]) / EMU_PER_PIXEL),
            },
          }
        : { from };
    if (!anchor.to && !anchor.size) continue;
    const chartTag = /<(?:\w+:)?chart\b[^>]*\br:id="([^"]+)"/.exec(a);
    if (chartTag) {
      out.push({ anchor, chartRid: chartTag[1]! });
      continue;
    }
    const body = element(a, "txBody");
    if (body) {
      const paragraphs = elements(body, "p").map((p) =>
        elements(p, "t")
          .map((t) => text(t, "t") ?? "")
          .join(""),
      );
      const content = paragraphs.join("\n").trim();
      if (!content) continue;
      const rPr = /<(?:\w+:)?rPr\b[^>]*>/.exec(body)?.[0] ?? "";
      const size = Number(/\bsz="(\d+)"/.exec(rPr)?.[1]);
      out.push({
        anchor,
        text: content,
        ...(/\bi="1"/.test(rPr) ? { textItalic: true } : {}),
        ...(size > 0 ? { textSize: size / 100 } : {}),
      });
    }
  }
  return out;
}
