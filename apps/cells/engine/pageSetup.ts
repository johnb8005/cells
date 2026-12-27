// Excel's Page Layout as a file carries it: the orientation, and the
// header and footer printed on every page (Insert > Header & Footer).
// Cells keeps them from the .xlsx file, prints them and saves them back.

import type { CellRange, HeaderFooterParts, SheetPageSetup } from "./types";
import { colToLetter, parseCellAddress } from "./types";

const SECTIONS = { L: "left", C: "center", R: "right" } as const;

/** Codes kept in the text: page, pages, sheet, date, time, file, path. */
const FIELD_CODES = new Set(["P", "N", "A", "D", "T", "F", "Z"]);

/**
 * Excel's header or footer string ("&L[Company]&RPage &P of &N") as its
 * left, centre and right parts. Field codes (&P, &N, &A, &D, &T, &F) stay
 * in the text; fonts, sizes, colours and styles (&"Arial,Bold", &12, &B,
 * &K000000…) are left out, as are pictures (&G).
 */
export function parseHeaderFooter(
  source: string | undefined,
): HeaderFooterParts {
  const parts: HeaderFooterParts = {};
  if (!source) return parts;
  // Text before any &L, &C or &R is centred, as in Excel
  let section: keyof HeaderFooterParts = "center";
  let text = "";
  const flush = () => {
    if (text) parts[section] = (parts[section] ?? "") + text;
    text = "";
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (ch !== "&") {
      text += ch;
      continue;
    }
    const code = source[i + 1] ?? "";
    if (code in SECTIONS) {
      flush();
      section = SECTIONS[code as keyof typeof SECTIONS];
      i++;
    } else if (code === "&" || FIELD_CODES.has(code)) {
      text += "&" + code;
      i++;
    } else if (code === '"') {
      // &"Font,Style"
      const end = source.indexOf('"', i + 2);
      i = end < 0 ? source.length : end;
    } else if (code === "K") {
      // &Krrggbb, or a theme colour &KxxSnnn
      i += 7;
    } else if (/\d/.test(code)) {
      while (/\d/.test(source[i + 1] ?? "")) i++;
    } else {
      // &B, &I, &U, &E, &S, &X, &Y, &G…
      i++;
    }
  }
  flush();
  for (const key of ["left", "center", "right"] as const) {
    if (!parts[key]?.trim()) delete parts[key];
  }
  return parts;
}

/** The parts back as Excel's string. */
export function writeHeaderFooter(
  parts: HeaderFooterParts | undefined,
): string {
  if (!parts) return "";
  return (
    (parts.left ? "&L" + parts.left : "") +
    (parts.center ? "&C" + parts.center : "") +
    (parts.right ? "&R" + parts.right : "")
  );
}

/** A CSS string literal. */
function cssString(text: string): string {
  return `"${text
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, "\\A ")}"`;
}

/**
 * A part as the content of a CSS @page margin box: &P and &N become the
 * page counters, &A the sheet's name, &F the workbook's, &D and &T today.
 */
export function headerFooterCss(
  text: string,
  names: { sheet: string; file: string },
  now = new Date(),
): string {
  const out: string[] = [];
  let literal = "";
  const push = (css: string) => {
    if (literal) out.push(cssString(literal));
    literal = "";
    out.push(css);
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const code = ch === "&" ? text[i + 1] : undefined;
    if (!code) {
      literal += ch;
      continue;
    }
    i++;
    if (code === "P") push("counter(page)");
    else if (code === "N") push("counter(pages)");
    else if (code === "A") literal += names.sheet;
    else if (code === "F" || code === "Z") literal += names.file;
    else if (code === "D") literal += now.toLocaleDateString();
    else if (code === "T")
      literal += now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    else literal += code === "&" ? "&" : "&" + code;
  }
  if (literal || !out.length) out.push(cssString(literal));
  return out.join(" ");
}

/** What ExcelJS reads of a sheet's page setup (worksheet.pageSetup). */
export interface ExcelPageSetup {
  orientation?: string;
  paperSize?: number;
  fitToPage?: boolean;
  fitToWidth?: number;
  fitToHeight?: number;
  scale?: number;
  printArea?: string;
  printTitlesRow?: string;
  margins?: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
  };
}

const PAPER_SIZES: Record<number, "letter" | "a4"> = { 1: "letter", 9: "a4" };

/** "A1:Q32" (or "$A$1:$Q$32", the first of several areas) as a range. */
function rangeFromA1(text: string | undefined): CellRange | null {
  const first = text?.split(/&&|,/)[0]?.replace(/\$/g, "").replace(/^.*!/, "");
  const [a, b] = (first ?? "").split(":");
  const start = a ? parseCellAddress(a.trim()) : null;
  const end = b ? parseCellAddress(b.trim()) : start;
  return start && end ? { start, end } : null;
}

/**
 * The print settings a sheet keeps from Excel: paper, print area, rows to
 * repeat, scale to fit or a percentage, and margins.
 */
export function printSetupFromExcel(
  ps: ExcelPageSetup | undefined,
): Partial<SheetPageSetup> {
  if (!ps) return {};
  const out: Partial<SheetPageSetup> = {};
  const paper = ps.paperSize && PAPER_SIZES[ps.paperSize];
  if (paper) out.paper = paper;
  const area = rangeFromA1(ps.printArea);
  if (area) out.printArea = area;
  const titles = /^\$?(\d+):\$?(\d+)$/.exec(ps.printTitlesRow?.trim() ?? "");
  if (titles)
    out.titleRows = {
      start: Number(titles[1]) - 1,
      end: Number(titles[2]) - 1,
    };
  if (ps.fitToPage)
    out.fit = { width: ps.fitToWidth ?? 1, height: ps.fitToHeight ?? 1 };
  else if (ps.scale && ps.scale !== 100) out.scale = ps.scale;
  const m = ps.margins;
  if (
    m &&
    [m.top, m.right, m.bottom, m.left].every((v) => typeof v === "number")
  )
    out.margins = {
      top: m.top!,
      right: m.right!,
      bottom: m.bottom!,
      left: m.left!,
    };
  return out;
}

/** The print settings to write back to Excel (worksheet.pageSetup). */
export function printSetupToExcel(setup: SheetPageSetup | undefined) {
  const out: Record<string, unknown> = {};
  if (!setup) return out;
  if (setup.paper) out.paperSize = setup.paper === "letter" ? 1 : 9;
  if (setup.printArea) {
    const { start, end } = setup.printArea;
    out.printArea = `${colToLetter(start.col)}${start.row + 1}:${colToLetter(end.col)}${end.row + 1}`;
  }
  if (setup.titleRows)
    out.printTitlesRow = `${setup.titleRows.start + 1}:${setup.titleRows.end + 1}`;
  if (setup.fit) {
    out.fitToPage = true;
    out.fitToWidth = setup.fit.width;
    out.fitToHeight = setup.fit.height;
  } else if (setup.scale) out.scale = setup.scale;
  if (setup.margins)
    out.margins = { ...setup.margins, header: 0.3, footer: 0.3 };
  return out;
}
