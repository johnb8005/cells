// Word table styles ("Light Grid Accent 1", "Grid Table 4", "Table Grid"):
// a table's look comes from its style in styles.xml, with parts for the
// header row, banded rows and columns, the first and last column and row.
// Mammoth reads none of it, so before the import each styled table's cells
// get what their style gives them written in as their own formatting: the
// fill (w:shd), the lines on each side (w:tcBorders), and bold, italic and
// colour on their runs. The table then draws only those lines.

/** One side's line: Word's w:val (single, double, thick…), size in eighths of a point, colour RRGGBB. */
export interface Line {
  val: string;
  sz: number;
  color: string;
}

type Side = "top" | "bottom" | "left" | "right" | "insideH" | "insideV";
type Lines = Partial<Record<Side, Line | null>>; // null: no line

interface RunLook {
  bold?: boolean;
  italic?: boolean;
  color?: string;
}

interface Part {
  fill?: string;
  lines: Lines;
  run: RunLook;
}

export interface TableStyle {
  basedOn?: string;
  whole: Part;
  parts: Partial<Record<string, Part>>;
  rowBand: number;
  colBand: number;
}

const attr = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const firstTag = (xml: string, tag: string) =>
  new RegExp(`<w:${tag}(?=[\\s/>])[^>]*>`).exec(xml)?.[0];
const innerOf = (xml: string, tag: string) =>
  new RegExp(`<w:${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</w:${tag}>`).exec(xml)?.[1];
const on = (tag: string | undefined) =>
  tag === undefined
    ? undefined
    : !/^(0|false|off)$/.test(attr(tag, "w:val") ?? "1");

const SIDES: Record<string, Side> = {
  top: "top",
  bottom: "bottom",
  left: "left",
  right: "right",
  start: "left",
  end: "right",
  insideH: "insideH",
  insideV: "insideV",
};

/** The lines a tblBorders or tcBorders element sets. */
function linesOf(xml: string | undefined): Lines {
  const out: Lines = {};
  if (!xml) return out;
  for (const m of xml.matchAll(/<w:(\w+)\b[^>]*\/?>/g)) {
    const side = SIDES[m[1]!];
    if (!side) continue;
    const val = attr(m[0], "w:val") ?? "none";
    if (/^(nil|none)$/.test(val)) {
      out[side] = null;
      continue;
    }
    const color = attr(m[0], "w:color");
    out[side] = {
      val,
      sz: Number(attr(m[0], "w:sz") ?? 4) || 4,
      color:
        color && /^[0-9A-Fa-f]{6}$/.test(color)
          ? color.toUpperCase()
          : "000000",
    };
  }
  return out;
}

function fillOf(tcPr: string | undefined): string | undefined {
  const shd = tcPr && firstTag(tcPr, "shd");
  const fill = shd && attr(shd, "w:fill");
  return fill && /^[0-9A-Fa-f]{6}$/.test(fill) ? fill.toUpperCase() : undefined;
}

function runLookOf(rPr: string | undefined): RunLook {
  if (!rPr) return {};
  const color = attr(firstTag(rPr, "color") ?? "", "w:val");
  return {
    bold: on(firstTag(rPr, "b")),
    italic: on(firstTag(rPr, "i")),
    color:
      color && /^[0-9A-Fa-f]{6}$/.test(color) ? color.toUpperCase() : undefined,
  };
}

function partOf(xml: string): Part {
  const tcPr = innerOf(xml, "tcPr");
  const tblPr = innerOf(xml, "tblPr");
  return {
    fill: fillOf(tcPr),
    lines: {
      ...linesOf(innerOf(tblPr ?? "", "tblBorders")),
      ...linesOf(innerOf(tcPr ?? "", "tcBorders")),
    },
    run: runLookOf(innerOf(xml, "rPr")),
  };
}

/** Every table style in styles.xml, by id. */
export function readTableStyles(stylesXml: string): Map<string, TableStyle> {
  const out = new Map<string, TableStyle>();
  const re = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g;
  for (const m of stylesXml.matchAll(re)) {
    if (attr(m[1]!, "w:type") !== "table") continue;
    const id = attr(m[1]!, "w:styleId");
    if (!id) continue;
    let body = m[2]!;
    const parts: TableStyle["parts"] = {};
    body = body.replace(
      /<w:tblStylePr\b([^>]*)>([\s\S]*?)<\/w:tblStylePr>/g,
      (_, tag: string, inside: string) => {
        const type = attr(tag, "w:type");
        if (type) parts[type] = partOf(inside);
        return "";
      },
    );
    const band = (tag: string) =>
      Number(attr(firstTag(body, tag) ?? "", "w:val") ?? 1) || 1;
    out.set(id, {
      basedOn: attr(firstTag(body, "basedOn") ?? "", "w:val"),
      whole: partOf(body),
      parts,
      rowBand: band("tblStyleRowBandSize"),
      colBand: band("tblStyleColBandSize"),
    });
  }
  return out;
}

/** A style with what it's based on filled in (its own settings win). */
function resolved(
  styles: Map<string, TableStyle>,
  id: string,
  depth = 0,
): TableStyle | undefined {
  const style = styles.get(id);
  if (!style) return undefined;
  const base =
    style.basedOn && depth < 10
      ? resolved(styles, style.basedOn, depth + 1)
      : undefined;
  if (!base) return style;
  const merge = (a: Part | undefined, b: Part): Part => ({
    fill: b.fill ?? a?.fill,
    lines: { ...a?.lines, ...b.lines },
    run: { ...a?.run, ...stripUndefined(b.run) },
  });
  const parts: TableStyle["parts"] = { ...base.parts };
  for (const [k, p] of Object.entries(style.parts))
    parts[k] = merge(base.parts[k], p!);
  return {
    whole: merge(base.whole, style.whole),
    parts,
    rowBand: style.rowBand,
    colBand: style.colBand,
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

/** Which of the style's parts tblLook turns on (Word's default: 04A0). */
function lookOf(tblPr: string) {
  const look = firstTag(tblPr, "tblLook");
  const hex = look && attr(look, "w:val");
  const bits = hex && /^[0-9A-Fa-f]+$/.test(hex) ? parseInt(hex, 16) : 0x04a0;
  const flag = (name: string, bit: number) => {
    const v = look && attr(look, `w:${name}`);
    return v !== undefined ? !/^(0|false)$/.test(v) : (bits & bit) !== 0;
  };
  return {
    firstRow: flag("firstRow", 0x20),
    lastRow: flag("lastRow", 0x40),
    firstColumn: flag("firstColumn", 0x80),
    lastColumn: flag("lastColumn", 0x100),
    noHBand: flag("noHBand", 0x200),
    noVBand: flag("noVBand", 0x400),
  };
}

/** The children of `tag` in xml at table depth `level` (1 inside the table itself), with their spans. */
function topLevel(
  xml: string,
  tag: "tr" | "tc",
  level = 0,
): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const re = new RegExp(`<(/?)w:(tbl|${tag})(?=[\\s>])[^>]*>`, "g");
  let depth = 0;
  let start = -1;
  for (const m of xml.matchAll(re)) {
    const close = m[1] === "/";
    if (m[2] === "tbl") {
      depth += close ? -1 : 1;
      continue;
    }
    if (depth !== level) continue;
    if (!close) start = m.index!;
    else if (start >= 0) {
      out.push({ start, end: m.index! + m[0].length });
      start = -1;
    }
  }
  return out;
}

/** Where each top-level <w:tbl> is (nested ones are inside their cells). */
function tablesIn(xml: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let depth = 0;
  let start = -1;
  for (const m of xml.matchAll(/<(\/?)w:tbl(?=[\s>])[^>]*>/g)) {
    if (m[1] !== "/") {
      if (!depth++) start = m.index!;
    } else if (!--depth) {
      out.push({ start, end: m.index! + m[0].length });
    }
  }
  return out;
}

const borderXml = (side: string, line: Line | null | undefined) =>
  line
    ? `<w:${side} w:val="${line.val}" w:sz="${line.sz}" w:space="0" w:color="${line.color}"/>`
    : `<w:${side} w:val="nil"/>`;

/** A run with the part's bold, italic and colour, where it sets none itself. */
function styleRun(run: string, look: RunLook): string {
  const add: string[] = [];
  const rPr = innerOf(run, "rPr") ?? "";
  if (look.bold !== undefined && !firstTag(rPr, "b"))
    add.push(look.bold ? "<w:b/>" : '<w:b w:val="0"/>');
  if (look.italic !== undefined && !firstTag(rPr, "i"))
    add.push(look.italic ? "<w:i/>" : '<w:i w:val="0"/>');
  if (look.color && !firstTag(rPr, "color"))
    add.push(`<w:color w:val="${look.color}"/>`);
  if (!add.length) return run;
  if (/<w:rPr>/.test(run))
    return run.replace("<w:rPr>", `<w:rPr>${add.join("")}`);
  if (/<w:rPr\/>/.test(run))
    return run.replace("<w:rPr/>", `<w:rPr>${add.join("")}</w:rPr>`);
  return run.replace(
    /^<w:r(\s[^>]*)?>/,
    (open) => `${open}<w:rPr>${add.join("")}</w:rPr>`,
  );
}

/** One table with its style written into its cells. */
function styleTable(
  table: string,
  styles: Map<string, TableStyle>,
  defaultStyle: string | undefined,
): string {
  const tblPrMatch = /<w:tblPr>([\s\S]*?)<\/w:tblPr>/.exec(table);
  const tblPr = tblPrMatch?.[1] ?? "";
  const id = attr(firstTag(tblPr, "tblStyle") ?? "", "w:val") ?? defaultStyle;
  const style = id ? resolved(styles, id) : undefined;
  // Nested tables first, inside their cells
  const inner = (cell: string) => styleTables(cell, styles, defaultStyle);
  const rows = topLevel(table, "tr", 1);
  if (!style || !rows.length) {
    if (!rows.length) return table;
    let out = "";
    let at = 0;
    for (const row of rows) {
      out +=
        table.slice(at, row.start) +
        restyleRowCells(table.slice(row.start, row.end), inner);
      at = row.end;
    }
    return out + table.slice(at);
  }
  const look = lookOf(tblPr);
  // The table's own borders win over its style's
  const tableLines: Lines = {
    ...style.whole.lines,
    ...linesOf(innerOf(tblPr, "tblBorders")),
  };
  const n = rows.length;
  let out = "";
  let at = 0;
  rows.forEach((row, r) => {
    const rowXml = table.slice(row.start, row.end);
    const cells = topLevel(rowXml, "tc");
    const header = look.firstRow && r === 0;
    const footer = look.lastRow && r === n - 1 && n > 1;
    const bandRow = r - (look.firstRow ? 1 : 0);
    let rowOut = "";
    let cat = 0;
    cells.forEach((cell, c) => {
      const m = cells.length;
      const kinds: string[] = [];
      if (!look.noVBand) {
        const bandCol = c - (look.firstColumn ? 1 : 0);
        if (bandCol >= 0 && !(look.lastColumn && c === m - 1))
          kinds.push(
            Math.floor(bandCol / style.colBand) % 2 ? "band2Vert" : "band1Vert",
          );
      }
      if (!look.noHBand && !header && !footer && bandRow >= 0)
        kinds.push(
          Math.floor(bandRow / style.rowBand) % 2 ? "band2Horz" : "band1Horz",
        );
      if (look.firstColumn && c === 0) kinds.push("firstCol");
      if (look.lastColumn && c === m - 1 && m > 1) kinds.push("lastCol");
      if (header) kinds.push("firstRow");
      if (footer) kinds.push("lastRow");
      if (header && look.firstColumn && c === 0) kinds.push("nwCell");
      if (header && look.lastColumn && c === m - 1) kinds.push("neCell");
      if (footer && look.firstColumn && c === 0) kinds.push("swCell");
      if (footer && look.lastColumn && c === m - 1) kinds.push("seCell");
      let fill = style.whole.fill;
      let run: RunLook = { ...style.whole.run };
      // Lines from the table's edges and inside lines
      const lines: Record<
        "top" | "bottom" | "left" | "right",
        Line | null | undefined
      > = {
        top: r === 0 ? tableLines.top : tableLines.insideH,
        bottom: r === n - 1 ? tableLines.bottom : tableLines.insideH,
        left: c === 0 ? tableLines.left : tableLines.insideV,
        right: c === m - 1 ? tableLines.right : tableLines.insideV,
      };
      for (const kind of kinds) {
        const part = style.parts[kind];
        if (!part) continue;
        fill = part.fill ?? fill;
        run = { ...run, ...stripUndefined(part.run) };
        const p = part.lines;
        for (const side of ["top", "bottom", "left", "right"] as const)
          if (side in p) lines[side] = p[side];
        // A part's inside lines run between the cells it covers: across
        // a column part's rows, down a row part's columns
        const rowPart = /Row$|Horz$/.test(kind);
        const colPart = /Col$|Vert$/.test(kind);
        if ("insideH" in p && colPart) {
          if (r > 0 && !header) lines.top = p.insideH;
          if (r < n - 1 && !footer) lines.bottom = p.insideH;
        }
        if ("insideV" in p && rowPart) {
          if (c > 0) lines.left = p.insideV;
          if (c < m - 1) lines.right = p.insideV;
        }
      }
      let cellXml = rowXml.slice(cell.start, cell.end);
      const tcPr = /<w:tcPr>([\s\S]*?)<\/w:tcPr>/.exec(cellXml)?.[1];
      const own = linesOf(innerOf(tcPr ?? "", "tcBorders"));
      const ownFill = fillOf(tcPr);
      const sides = (["top", "left", "bottom", "right"] as const)
        .map((side) => borderXml(side, side in own ? own[side] : lines[side]))
        .join("");
      const props = [
        `<w:tcBorders>${sides}</w:tcBorders>`,
        !ownFill && fill
          ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`
          : "",
      ].join("");
      const cleaned = (tcPr ?? "").replace(
        /<w:tcBorders>[\s\S]*?<\/w:tcBorders>|<w:tcBorders\/>/,
        "",
      );
      cellXml =
        tcPr !== undefined
          ? cellXml.replace(
              /<w:tcPr>[\s\S]*?<\/w:tcPr>/,
              `<w:tcPr>${cleaned}${props}</w:tcPr>`,
            )
          : cellXml.replace(
              /^<w:tc(\s[^>]*)?>/,
              (open) => `${open}<w:tcPr>${props}</w:tcPr>`,
            );
      // Runs in this cell (not in a nested table) get the part's look
      cellXml = inner(cellXml);
      if (run.bold !== undefined || run.italic !== undefined || run.color)
        cellXml = outsideTables(cellXml, (piece) =>
          piece.replace(/<w:r(?=[\s>])[^>]*>[\s\S]*?<\/w:r>/g, (r) =>
            styleRun(r, run),
          ),
        );
      rowOut += rowXml.slice(cat, cell.start) + cellXml;
      cat = cell.end;
    });
    out += table.slice(at, row.start) + rowOut + rowXml.slice(cat);
    at = row.end;
  });
  out += table.slice(at);
  // Only the cells' own lines are drawn now
  const none =
    '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
  return out.replace(/<w:tblPr>([\s\S]*?)<\/w:tblPr>/, (_, props: string) => {
    const cleaned = props.replace(
      /<w:tblBorders>[\s\S]*?<\/w:tblBorders>|<w:tblBorders\/>/,
      "",
    );
    return `<w:tblPr>${cleaned}${none}</w:tblPr>`;
  });
}

function restyleRowCells(row: string, inner: (cell: string) => string): string {
  let out = "";
  let at = 0;
  for (const cell of topLevel(row, "tc")) {
    out += row.slice(at, cell.start) + inner(row.slice(cell.start, cell.end));
    at = cell.end;
  }
  return out + row.slice(at);
}

/** Apply `fn` to the parts of xml outside any table. */
function outsideTables(xml: string, fn: (piece: string) => string): string {
  let out = "";
  let at = 0;
  for (const t of tablesIn(xml)) {
    out += fn(xml.slice(at, t.start)) + xml.slice(t.start, t.end);
    at = t.end;
  }
  return out + fn(xml.slice(at));
}

/** Every table in xml with its style written into its cells. */
export function styleTables(
  xml: string,
  styles: Map<string, TableStyle>,
  defaultStyle?: string,
): string {
  if (!styles.size || !xml.includes("<w:tbl")) return xml;
  let out = "";
  let at = 0;
  for (const t of tablesIn(xml)) {
    out +=
      xml.slice(at, t.start) +
      styleTable(xml.slice(t.start, t.end), styles, defaultStyle);
    at = t.end;
  }
  return out + xml.slice(at);
}
