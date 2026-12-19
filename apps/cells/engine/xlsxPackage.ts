// Tidy an .xlsx package before ExcelJS reads it. Excel opens these files,
// but ExcelJS (4.4) fails on them, so a real file wouldn't open in Cells:
//
// - Parts written with a namespace prefix, like <ap:Properties> in
//   docProps/app.xml (Microsoft's own templates) or <x:worksheet> (files
//   made with the .NET Open XML SDK, which many business systems export).
//   ExcelJS matches element names without looking at namespaces.
// - Relationships with absolute targets, like Target="/xl/tables/table1.xml"
//   (Microsoft's templates again). ExcelJS only resolves relative ones.
// - Rows and cells without their r="…" address, as exports from business
//   systems write them (a bank's rate sheet, say). The address is optional:
//   Excel counts rows and cells in order. ExcelJS refused the whole file.
// - Filters ExcelJS doesn't know, like a table filtered by icon
//   (<iconFilter>), by colour or by date group (Microsoft's conditional
//   formatting samples). The rows the filter hides stay hidden; only the
//   filter's criteria are dropped.
//
// Only parts that need it are rewritten; anything else is passed through.

import {
  parseChartXml,
  parseDrawingXml,
  type SheetDrawing,
} from "./xlsxCharts";
import JSZip from "jszip";
import type { IterativeCalc } from "./types";
import {
  OFFICE_THEME,
  parseThemeColors,
  type TableStyleInfo,
  type ThemeColors,
} from "./xlsxTableStyle";

const SPREADSHEET_NS =
  "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NAMESPACES = [
  SPREADSHEET_NS,
  "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties",
  "http://schemas.openxmlformats.org/package/2006/relationships",
  "http://schemas.openxmlformats.org/package/2006/content-types",
];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Make a part's default namespace unprefixed: when its root element is
 * written as <p:root xmlns:p="…known namespace…">, drop the "p:" from every
 * element of that namespace. Returns the text unchanged otherwise.
 */
export function unprefixXml(xml: string): string {
  const root = /<([A-Za-z_][\w.-]*):[A-Za-z_][\w.-]*[\s>/]/.exec(
    xml.replace(/<\?[^?]*\?>/g, ""),
  );
  if (!root) return xml;
  const prefix = root[1]!;
  const decl = new RegExp(
    `xmlns:${escapeRegExp(prefix)}\\s*=\\s*("([^"]*)"|'([^']*)')`,
  ).exec(xml);
  const ns = decl?.[2] ?? decl?.[3];
  if (!ns || !NAMESPACES.includes(ns)) return xml;
  // A default namespace already on the root would clash
  const start = xml.indexOf(`<${prefix}:`);
  const rootTag = xml.slice(start, xml.indexOf(">", start) + 1);
  if (/\sxmlns\s*=/.test(rootTag)) return xml;
  const p = escapeRegExp(prefix);
  return xml
    .replace(new RegExp(`<(/?)${p}:`, "g"), "<$1")
    .replace(new RegExp(`xmlns:${p}(\\s*=)`, "g"), "xmlns$1")
    .replace(new RegExp(`(\\s)${p}:([\\w.-]+\\s*=)`, "g"), "$1$2");
}

/** The folder a part sits in, for the .rels file that describes it. */
function sourceFolder(relsPath: string): string {
  // xl/worksheets/_rels/sheet1.xml.rels → xl/worksheets
  const folder = relsPath.replace(/(^|\/)_rels\/[^/]+$/, "");
  return folder === relsPath ? "" : folder;
}

/** A path from `fromFolder` to `target` (both from the package root). */
export function relativePath(fromFolder: string, target: string): string {
  const from = fromFolder ? fromFolder.split("/") : [];
  const to = target.split("/");
  let i = 0;
  while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  return [...from.slice(i).map(() => ".."), ...to.slice(i)].join("/");
}

/**
 * Rewrite absolute relationship targets ("/xl/media/image1.png") as
 * relative ones ("../media/image1.png"). External links are left alone.
 */
export function relativeTargets(rels: string, relsPath: string): string {
  const folder = sourceFolder(relsPath);
  return rels.replace(/<Relationship\b[^>]*>/g, (tag) => {
    if (/TargetMode\s*=\s*["']External["']/.test(tag)) return tag;
    return tag.replace(
      /(\sTarget\s*=\s*)(["'])\/([^"']*)\2/,
      (_, attr: string, q: string, path: string) =>
        `${attr}${q}${relativePath(folder, path)}${q}`,
    );
  });
}

const colLetters = (n: number) => {
  let s = "";
  for (n += 1; n > 0; n = Math.floor((n - 1) / 26))
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

const colIndex = (letters: string) =>
  [...letters.toUpperCase()].reduce(
    (n, ch) => n * 26 + ch.charCodeAt(0) - 64,
    0,
  ) - 1;

/**
 * A worksheet with every row and cell given its address. Excel lets both
 * be left out: a row is the one after the row before, a cell the one after
 * the cell before (the first ones are row 1 and column A).
 */
export function addressCells(sheet: string): string {
  if (!/<row(?=[\s>/])(?![^>]*\sr=)|<c(?=[\s>/])(?![^>]*\sr=)/.test(sheet))
    return sheet;
  let row = 0;
  let col = -1;
  return sheet.replace(
    /<(row|c)(?=[\s>/])([^>]*?)(\/?)>/g,
    (tag, name: string, attrs: string, close: string) => {
      const r = /\sr\s*=\s*"([^"]*)"/.exec(attrs)?.[1];
      if (name === "row") {
        row = r ? Number(r) : row + 1;
        col = -1;
        return r ? tag : `<row r="${row}"${attrs}${close}>`;
      }
      if (r) {
        const letters = /^\$?([A-Za-z]+)/.exec(r)?.[1];
        if (letters) col = colIndex(letters);
        return tag;
      }
      col++;
      return `<c r="${colLetters(col)}${row}"${attrs}${close}>`;
    },
  );
}

/**
 * An autoFilter without the filter columns ExcelJS can't read: anything
 * but a list of values (<filters> of <filter>) or <customFilters>.
 */
export function dropUnknownFilters(xml: string): string {
  if (!xml.includes("<filterColumn")) return xml;
  return xml.replace(
    /<filterColumn\b[^>]*?(?:\/>|>([\s\S]*?)<\/filterColumn>)/g,
    (column, body: string | undefined) => {
      if (!body) return column;
      const children = body.match(/<([\w:]+)/g) ?? [];
      const known = children.every((tag) =>
        /^<(filters|filter|customFilters|customFilter)$/.test(tag),
      );
      return known ? column : "";
    },
  );
}

/**
 * The package with the parts ExcelJS can't read fixed, or the same bytes
 * when nothing needed fixing (or the file isn't a zip at all, which
 * ExcelJS then reports).
 */
export async function normalizeXlsx(data: ArrayBuffer): Promise<ArrayBuffer> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    return data;
  }
  let changed = false;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const name = entry.name.replace(/^\//, "");
    const isRels = name.endsWith(".rels");
    if (!isRels && !name.endsWith(".xml")) continue;
    if (name.startsWith("customXml/")) continue;
    const text = await entry.async("string");
    let fixed = unprefixXml(text);
    if (isRels) fixed = relativeTargets(fixed, name);
    if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) fixed = addressCells(fixed);
    if (/^xl\/(worksheets|tables)\/[^/]+\.xml$/.test(name))
      fixed = dropUnknownFilters(fixed);
    if (fixed !== text) {
      zip.file(entry.name, fixed);
      changed = true;
    }
  }
  if (!changed) return data;
  return zip.generateAsync({ type: "arraybuffer" });
}

// ---- What ExcelJS doesn't read (or reads wrongly) from a package ----

/** A defined name as written in xl/workbook.xml. */
export interface RawDefinedName {
  name: string;
  /** The formula after "=" (a range, a constant or any formula). */
  formula: string;
  /** Index of the sheet it belongs to, when it's local to one. */
  localSheetId?: number;
}

/** An Excel table (Insert > Table): where it is and its column names. */
export interface RawTable {
  name: string;
  sheet: string;
  /** "B13:K23", headers and totals included. */
  ref: string;
  headerRow: boolean;
  totalsRow: boolean;
  columns: string[];
  /** Its built-in or custom style, when it has one. */
  style?: TableStyleInfo;
}

/** The workbook's default font: the one its plain cells are in. */
export interface DefaultFont {
  name?: string;
  size?: number;
}

/** Everything readPackageInfo finds. */
export interface PackageInfo {
  definedNames: RawDefinedName[];
  tables: RawTable[];
  theme: ThemeColors;
  defaultFont: DefaultFont;
  /** Each sheet's charts and text boxes, by sheet name. */
  drawings: Map<string, SheetDrawing[]>;
  /** Iterative calculation, when the workbook turns it on. */
  iterativeCalc?: IterativeCalc;
}

/**
 * Iterative calculation from workbook.xml's <calcPr iterate="1">, with
 * Excel's defaults (100 times, 0.001) for what it leaves out.
 */
export function parseIterativeCalc(
  workbookXml: string,
): IterativeCalc | undefined {
  const tag = /<(?:\w+:)?calcPr\b[^>]*>/.exec(workbookXml)?.[0];
  const iterate = tag && attr(tag, "iterate");
  if (!iterate || !/^(1|true)$/i.test(iterate)) return undefined;
  const count = Number(attr(tag, "iterateCount") ?? 100);
  const delta = Number(attr(tag, "iterateDelta") ?? 0.001);
  return {
    count: Number.isFinite(count) && count > 0 ? Math.min(count, 32767) : 100,
    delta: Number.isFinite(delta) && delta >= 0 ? delta : 0.001,
  };
}

/** A saved .xlsx with iterative calculation turned on in its workbook.xml. */
export async function writeIterativeCalc(
  data: ArrayBuffer | Uint8Array,
  calc: IterativeCalc,
): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(data);
  const xml = await zip.file("xl/workbook.xml")?.async("string");
  if (xml) zip.file("xl/workbook.xml", withIterativeCalc(xml, calc));
  return zip.generateAsync({ type: "arraybuffer" });
}

/** Turn iterative calculation on in a workbook.xml, as Excel writes it. */
export function withIterativeCalc(
  workbookXml: string,
  calc: IterativeCalc,
): string {
  const attrs = `iterate="1" iterateCount="${calc.count}" iterateDelta="${calc.delta}"`;
  const tag = /<calcPr\b[^>]*?(\/?)>/.exec(workbookXml);
  if (tag) {
    const kept = tag[0]
      .replace(/\s(iterate|iterateCount|iterateDelta)="[^"]*"/g, "")
      .replace(/\s*\/?>$/, "");
    return workbookXml.replace(tag[0], `${kept} ${attrs}${tag[1]}>`);
  }
  return workbookXml.replace(
    /<\/workbook>\s*$/,
    `<calcPr ${attrs}/></workbook>`,
  );
}

const unescapeXml = (s: string) =>
  s
    .replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n: string) =>
      String.fromCharCode(parseInt(n, 16)),
    )
    .replace(/&amp;/g, "&");

function attr(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  const v = m?.[2] ?? m?.[3];
  return v === undefined ? undefined : unescapeXml(v);
}

/** The defined names of a workbook.xml, exactly as Excel wrote them. */
export function parseDefinedNames(workbookXml: string): RawDefinedName[] {
  const names: RawDefinedName[] = [];
  const re = /<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g;
  for (let m = re.exec(workbookXml); m; m = re.exec(workbookXml)) {
    const name = attr(m[1]!, "name");
    if (!name) continue;
    const local = attr(m[1]!, "localSheetId");
    names.push({
      name,
      formula: unescapeXml(m[2]!).replace(/^=/, ""),
      ...(local !== undefined ? { localSheetId: Number(local) } : {}),
    });
  }
  return names;
}

/** A table part (xl/tables/table1.xml). */
export function parseTable(xml: string, sheet: string): RawTable | null {
  const tag = /<table\b[^>]*>/.exec(xml)?.[0];
  if (!tag) return null;
  const name = attr(tag, "displayName") ?? attr(tag, "name");
  const ref = attr(tag, "ref");
  if (!name || !ref) return null;
  const columns: string[] = [];
  const re = /<tableColumn\b[^>]*>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    columns.push(attr(m[0], "name") ?? "");
  }
  const styleTag = /<tableStyleInfo\b[^>]*>/.exec(xml)?.[0];
  const styleName = styleTag && attr(styleTag, "name");
  return {
    name,
    sheet,
    ref,
    headerRow: attr(tag, "headerRowCount") !== "0",
    totalsRow: Number(attr(tag, "totalsRowCount") ?? 0) > 0,
    columns,
    ...(styleName
      ? {
          style: {
            name: styleName,
            rowStripes: !["0", "false"].includes(
              attr(styleTag!, "showRowStripes") ?? "0",
            ),
          },
        }
      : {}),
  };
}

/** The first font of xl/styles.xml, which plain cells use. */
export function parseDefaultFont(stylesXml: string): DefaultFont {
  const fonts = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(stylesXml)?.[1];
  const font = fonts && /<font\b[^>]*>([\s\S]*?)<\/font>/.exec(fonts)?.[1];
  if (!font) return {};
  const size = Number(/<sz\b[^>]*\bval="([^"]+)"/.exec(font)?.[1]);
  const name = /<name\b[^>]*\bval="([^"]+)"/.exec(font)?.[1];
  return {
    ...(name ? { name: unescapeXml(name) } : {}),
    ...(size > 0 ? { size } : {}),
  };
}

/** Where a relationship's target is, from the package root. */
function resolveTarget(fromFolder: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = fromFolder ? fromFolder.split("/") : [];
  for (const piece of target.split("/")) {
    if (piece === "..") parts.pop();
    else if (piece !== ".") parts.push(piece);
  }
  return parts.join("/");
}

function relsTargets(xml: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /<Relationship\b[^>]*>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const id = attr(m[0], "Id");
    const target = attr(m[0], "Target");
    if (id && target) map.set(id, target);
  }
  return map;
}

/**
 * The workbook's defined names and tables, read from the package itself:
 * ExcelJS loses names that are formulas and most of a table's columns.
 */
export async function readPackageInfo(data: ArrayBuffer): Promise<PackageInfo> {
  const none: PackageInfo = {
    definedNames: [],
    tables: [],
    theme: OFFICE_THEME,
    defaultFont: {},
    drawings: new Map(),
  };
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    return none;
  }
  const read = (path: string) =>
    (zip.file(path) ?? zip.file("/" + path))?.async("string") ??
    Promise.resolve(undefined);
  const workbookXml = await read("xl/workbook.xml");
  if (!workbookXml) return none;
  const definedNames = parseDefinedNames(workbookXml);

  const tables: RawTable[] = [];
  const drawings = new Map<string, SheetDrawing[]>();
  const workbookRels = relsTargets(
    (await read("xl/_rels/workbook.xml.rels")) ?? "",
  );
  const sheetRe = /<sheet\b[^>]*>/g;
  for (let m = sheetRe.exec(workbookXml); m; m = sheetRe.exec(workbookXml)) {
    const sheetName = attr(m[0], "name");
    const rid = attr(m[0], "r:id");
    const target = rid && workbookRels.get(rid);
    if (!sheetName || !target) continue;
    const sheetPath = resolveTarget("xl", target);
    const folder = sheetPath.replace(/\/[^/]*$/, "");
    const file = sheetPath.slice(folder.length + 1);
    const rels = await read(`${folder}/_rels/${file}.rels`);
    if (!rels) continue;
    for (const tableTarget of relsTargets(rels).values()) {
      if (!/tables\/[^/]+\.xml$/.test(tableTarget)) continue;
      const xml = await read(resolveTarget(folder, tableTarget));
      const table = xml && parseTable(xml, sheetName);
      if (table) tables.push(table);
    }
    // Charts and text boxes on the sheet's drawing
    for (const drawingTarget of relsTargets(rels).values()) {
      if (!/drawings\/[^/]+\.xml$/.test(drawingTarget)) continue;
      const drawingPath = resolveTarget(folder, drawingTarget);
      const xml = await read(drawingPath);
      if (!xml) continue;
      const drawingFolder = drawingPath.replace(/\/[^/]*$/, "");
      const drawingFile = drawingPath.slice(drawingFolder.length + 1);
      const drawingRels = relsTargets(
        (await read(`${drawingFolder}/_rels/${drawingFile}.rels`)) ?? "",
      );
      const found: SheetDrawing[] = drawings.get(sheetName) ?? [];
      for (const object of parseDrawingXml(xml)) {
        if (object.chartRid) {
          const target = drawingRels.get(object.chartRid);
          const chartXml =
            target && (await read(resolveTarget(drawingFolder, target)));
          const chart = chartXml && parseChartXml(chartXml);
          if (chart) found.push({ anchor: object.anchor, chart });
        } else if (object.text) {
          const { chartRid: _, ...box } = object;
          found.push(box);
        }
      }
      if (found.length) drawings.set(sheetName, found);
    }
  }
  const themeTarget = [...workbookRels.values()].find((t) =>
    /theme\/[^/]+\.xml$/.test(t),
  );
  const themeXml =
    themeTarget && (await read(resolveTarget("xl", themeTarget)));
  const stylesXml = await read("xl/styles.xml");
  return {
    definedNames,
    tables,
    theme: themeXml ? parseThemeColors(themeXml) : OFFICE_THEME,
    defaultFont: stylesXml ? parseDefaultFont(stylesXml) : {},
    drawings,
    iterativeCalc: parseIterativeCalc(workbookXml),
  };
}
