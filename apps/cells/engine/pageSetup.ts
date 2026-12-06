// Excel's Page Layout as a file carries it: the orientation, and the
// header and footer printed on every page (Insert > Header & Footer).
// Cells keeps them from the .xlsx file, prints them and saves them back.

import type { HeaderFooterParts } from "./types";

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
