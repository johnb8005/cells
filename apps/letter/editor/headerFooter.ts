// Insert > Header & footer: the text and page numbers printed at the top
// and bottom of every page. Pure helpers shared by the page view, printing
// (CSS @page margin boxes) and the Word export/import (docx.ts).

import type {
  BandLook,
  HeaderFooter,
  PageNumberAlign,
  PageSetup,
} from "../types";
import { cssFontFamily, LETTER_BODY_FONT } from "./pageSetup";

export const EMPTY_HEADER_FOOTER: HeaderFooter = {
  header: "",
  footer: "",
  pageNumbers: "none",
  pageNumberAlign: "right",
  pageNumberFormat: "number",
  differentFirstPage: false,
};

export type Band = "header" | "footer";

/** One piece of a header or footer line: text, or the page number. */
export type Part = { text: string } | { pageNumber: true };

export type Slots = Partial<Record<PageNumberAlign, Part[]>>;

/** Fill in missing fields (documents saved by older versions, imports). */
export function withDefaults(
  hf: Partial<HeaderFooter> | undefined,
): HeaderFooter {
  return { ...EMPTY_HEADER_FOOTER, ...hf };
}

/** Nothing to show: no header or footer text and no page numbers. */
export function isEmptyHeaderFooter(hf: HeaderFooter | undefined): boolean {
  return (
    !hf ||
    (!hf.header.trim() &&
      !hf.footer.trim() &&
      hf.pageNumbers === "none" &&
      !hf.headerHtml &&
      !hf.footerHtml &&
      !hf.firstHeaderHtml &&
      !hf.firstFooterHtml &&
      !hf.sections?.length)
  );
}

/**
 * The Word layout a band shows on a page (see HeaderFooter.headerHtml):
 * page 1's own with "Different first page", else the band's. Undefined
 * when the band is Letter's own text line.
 */
export function bandHtml(
  hf: HeaderFooter,
  band: Band,
  firstPage: boolean,
): string | undefined {
  if (firstPage && hf.differentFirstPage)
    return band === "header" ? hf.firstHeaderHtml : hf.firstFooterHtml;
  return band === "header" ? hf.headerHtml : hf.footerHtml;
}

/** A band's HTML with its page fields filled in ("Page 1 of 3"). */
export function fillPageFields(
  html: string,
  page: number | string,
  total: number | string,
): string {
  return html
    .replace(
      /(<span class="hf-page">)[^<]*(<\/span>)/g,
      (_, open, close) => `${open}${page}${close}`,
    )
    .replace(
      /(<span class="hf-pages">)[^<]*(<\/span>)/g,
      (_, open, close) => `${open}${total}${close}`,
    );
}

/**
 * What a header or footer line holds, by position: the text where it sits
 * (left unless the Word file put it elsewhere), the page number where it
 * was asked for (after the text when both share a position).
 */
export function bandSlots(hf: HeaderFooter, band: Band): Slots {
  const slots: Slots = {};
  const text = (band === "header" ? hf.header : hf.footer).trim();
  const textAlign =
    (band === "header" ? hf.headerAlign : hf.footerAlign) ?? "left";
  if (text) slots[textAlign] = [{ text }];
  if (hf.pageNumbers === band) {
    const align = hf.pageNumberAlign;
    slots[align] = [
      ...(slots[align] ?? []),
      ...(slots[align] ? [{ text: "  " }] : []),
      { pageNumber: true },
    ];
  }
  return slots;
}

/** How a page number reads: "3" or "Page 3 of 5". */
export function pageNumberText(
  hf: HeaderFooter,
  page: number | string,
  total: number | string,
): string {
  return hf.pageNumberFormat === "pageOfTotal"
    ? `Page ${page} of ${total}`
    : String(page);
}

/** A CSS string literal ("Acme \"Ltd\""). */
function cssString(text: string): string {
  return `"${text
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, "\\A ")}"`;
}

const BOX = {
  header: { left: "top-left", center: "top-center", right: "top-right" },
  footer: {
    left: "bottom-left",
    center: "bottom-center",
    right: "bottom-right",
  },
} as const;

/** The bands a later section shows: its own, with the document's page numbers. */
export function sectionHeaderFooter(
  hf: HeaderFooter,
  index: number,
): HeaderFooter | undefined {
  const own = hf.sections?.[index - 1];
  if (!own) return undefined;
  const {
    headerAlign: _h,
    footerAlign: _f,
    headerHtml: _hh,
    footerHtml: _fh,
    headerLook: _hl,
    footerLook: _fl,
    ...rest
  } = hf;
  return { ...rest, ...own, differentFirstPage: false, sections: undefined };
}

/** Which bands print as Word laid them out (see printSheets). */
export interface PrintedBands {
  header: boolean;
  footer: boolean;
}

const NO_BANDS: PrintedBands = { header: false, footer: false };

/**
 * Which bands print as Word laid them out, repeated on every page, rather
 * than as a line of text in the page margins: a band with Word's layout
 * (a logo, several lines, a rule) in every section, without page fields
 * (only the margins can count pages) and without "Different first page"
 * (a repeated band can't skip page 1).
 */
export function printedBands(hf: HeaderFooter | undefined): PrintedBands {
  if (!hf || hf.differentFirstPage) return NO_BANDS;
  const all = [hf, ...(hf.sections ?? [])];
  const laidOut = (band: Band) =>
    all.every((part) => {
      const html = band === "header" ? part.headerHtml : part.footerHtml;
      const text = band === "header" ? part.header : part.footer;
      if (!html) return !text.trim();
      return !/class="hf-pages?"/.test(html);
    }) &&
    all.some((part) => (band === "header" ? part.headerHtml : part.footerHtml));
  return {
    header: laidOut("header"),
    footer: laidOut("footer") && hf.pageNumbers !== "footer",
  };
}

/**
 * The document as printed sheets: one table per Word section, its header
 * in the table head and its footer in the table foot, which the browser
 * repeats at the top and bottom of every printed page. Each section starts
 * a new page with its own bands. Undefined when no band prints that way.
 */
export function printSheets(
  content: string,
  hf: HeaderFooter | undefined,
  doc: Document,
): string | undefined {
  const bands = printedBands(hf);
  if (!hf || (!bands.header && !bands.footer)) return undefined;
  const holder = doc.createElement("div");
  holder.innerHTML = content;
  // The content of each section, split at its section breaks
  const sections: string[][] = [[]];
  for (const node of Array.from(holder.childNodes)) {
    const el = node as Element;
    if (el.nodeType === 1 && el.matches?.(".page-break[data-section]"))
      sections.push([]);
    else
      sections[sections.length - 1]!.push(
        el.nodeType === 1 ? el.outerHTML : (node.textContent ?? ""),
      );
  }
  const part = (i: number) => (i === 0 ? hf : hf.sections?.[i - 1]);
  const band = (i: number, which: Band) => {
    const html = which === "header" ? part(i)?.headerHtml : part(i)?.footerHtml;
    return `<div class="print-band print-${which}"><div class="doc-band-doc">${html ?? ""}</div></div>`;
  };
  return sections
    .map((body, i) => {
      const head = bands.header
        ? `<thead><tr><td>${band(i, "header")}</td></tr></thead>`
        : "";
      const foot = bands.footer
        ? `<tfoot><tr><td>${band(i, "footer")}</td></tr></tfoot>`
        : "";
      const named = i > 0 ? ` data-section="${i}"` : "";
      return `<table class="print-sheet"${named}>${head}${foot}<tbody><tr><td class="wysiwyg-editor">${body.join("")}</td></tr></tbody></table>`;
    })
    .join("");
}

/**
 * The page margins printed sheets need: a band printed in the sheet sits
 * at Word's header (or footer) distance from the page edge, so the page's
 * own margin is that distance, and the band takes up the rest of Word's
 * margin (more when it is taller, pushing the text down as in Word).
 */
export function sheetsPageCss(setup: PageSetup, bands: PrintedBands): string {
  if (!bands.header && !bands.footer) return "";
  // Word's default distance when the file sets none
  const top = Math.min(setup.headerDistance ?? 1.25, setup.margins.top);
  const bottom = Math.min(setup.footerDistance ?? 1.25, setup.margins.bottom);
  const cm = (n: number) => `${Number(n.toFixed(3))}cm`;
  const rules: string[] = [];
  const page: string[] = [];
  if (bands.header) {
    page.push(`margin-top: ${cm(top)};`);
    rules.push(`.print-header { min-height: ${cm(setup.margins.top - top)}; }`);
  }
  if (bands.footer) {
    page.push(`margin-bottom: ${cm(bottom)};`);
    rules.push(
      `.print-footer { min-height: ${cm(setup.margins.bottom - bottom)}; }`,
    );
  }
  return `@page { ${page.join(" ")} }\n${rules.join("\n")}\n`;
}

/** Letter's own band: 9pt Arial in grey, which its Word export writes. */
const LETTER_LOOK: BandLook = { font: "Arial", size: 9, color: "5F6368" };

/**
 * How a one-line band from Word looks, from its HTML: the first text's
 * font, size and colour. Undefined for Letter's own look (a file Letter
 * saved), so it keeps following Letter.
 */
export function lookFromHtml(html: string): BandLook | undefined {
  const body = new DOMParser().parseFromString(
    `<body>${html}</body>`,
    "text/html",
  ).body;
  const walker = body.ownerDocument.createTreeWalker(body, 4);
  let text: Node | null = walker.nextNode();
  while (text && !text.textContent?.trim()) text = walker.nextNode();
  if (!text) return undefined;
  const look: BandLook = {};
  for (let el = text.parentElement; el && el !== body; el = el.parentElement) {
    const style = (el as HTMLElement).style;
    const family = style.fontFamily
      .split(",")[0]
      ?.trim()
      .replace(/^["']|["']$/g, "");
    if (family && !/^(sans-serif|serif|monospace)$/.test(family))
      look.font ??= family;
    const size = /^([\d.]+)pt$/.exec(style.fontSize)?.[1];
    if (size) look.size ??= Number(size);
    const color = hexColor(style.color);
    if (color) look.color ??= color;
    if (
      /^(B|STRONG)$/.test(el.tagName) ||
      /bold|[6-9]00/.test(style.fontWeight)
    )
      look.bold = true;
    if (/^(I|EM)$/.test(el.tagName) || style.fontStyle === "italic")
      look.italic = true;
  }
  // Letter writes Arial, which the import leaves out when it's the body font
  const letters =
    (look.font ?? LETTER_LOOK.font) === LETTER_LOOK.font &&
    look.size === LETTER_LOOK.size &&
    look.color === LETTER_LOOK.color &&
    !look.bold &&
    !look.italic;
  return letters ? undefined : look;
}

/** "#5f6368" or "rgb(95, 99, 104)" (how browsers give it back) as RRGGBB. */
function hexColor(css: string): string | undefined {
  const hex = /^#([0-9a-f]{6})$/i.exec(css)?.[1];
  if (hex) return hex.toUpperCase();
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(css);
  return rgb
    ? rgb
        .slice(1)
        .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()
    : undefined;
}

/**
 * A band look with only values safe in a stylesheet (it comes from a
 * file): a plain font name, a size in points and a hex colour.
 */
export function safeLook(look: BandLook): BandLook {
  return {
    ...(typeof look.font === "string" &&
      /^[\w .-]{1,64}$/.test(look.font) && { font: look.font }),
    ...(typeof look.size === "number" &&
      look.size > 0 &&
      look.size < 200 && { size: look.size }),
    ...(typeof look.color === "string" &&
      /^[0-9A-F]{6}$/i.test(look.color) && { color: look.color }),
    ...(look.bold === true && { bold: true }),
    ...(look.italic === true && { italic: true }),
  };
}

/** A band look as CSS declarations, with the document's font for none. */
export function lookCss(
  unsafe: BandLook,
  font: string = LETTER_BODY_FONT,
): string {
  const look = safeLook(unsafe);
  const css = [
    `font-family: ${cssFontFamily(look.font ?? font)}`,
    `font-size: ${look.size ?? 11}pt`,
    `color: #${look.color ?? "000000"}`,
  ];
  if (look.bold) css.push("font-weight: bold");
  if (look.italic) css.push("font-style: italic");
  return css.join("; ");
}

/** Where a band printed in the page margins sits, from the page edge. */
export interface BandDistances {
  /** Word's header distance, in cm. */
  header?: number;
  /** Word's footer distance, in cm. */
  footer?: number;
  /** The document's body font (PageSetup.font). */
  font?: string;
}

const ALIGNS = ["left", "center", "right"] as const;

/** One printed box's lines (CSS content, one per line) and its look. */
interface WordSlot {
  lines: (string | undefined)[];
  look: string;
}

/** How a piece of a band's text looks, from its own and its parents' styles. */
function lookOf(node: Node, block: Element, font: string): string {
  let family = "";
  let size = "";
  let color = "";
  let bold = false;
  let italic = false;
  for (
    let el = node.parentElement;
    el && el !== block.parentElement;
    el = el.parentElement
  ) {
    const style = (el as HTMLElement).style;
    family ||= style?.fontFamily ?? "";
    size ||= style?.fontSize ?? "";
    color ||= style?.color ?? "";
    bold ||=
      /^(B|STRONG)$/.test(el.tagName) ||
      /bold|[6-9]00/.test(style?.fontWeight ?? "");
    italic ||= /^(I|EM)$/.test(el.tagName) || style?.fontStyle === "italic";
  }
  const css = [
    `font-family: ${safeCss(family) || cssFontFamily(font)}`,
    `font-size: ${safeCss(size) || "11pt"}`,
    `color: ${safeCss(color) || "#000"}`,
  ];
  if (bold) css.push("font-weight: bold");
  if (italic) css.push("font-style: italic");
  return css.join("; ");
}

/** A style value safe to put in a stylesheet: no braces, semicolons or quotes but in font names. */
function safeCss(value: string): string {
  return /[{};<>\\]/.test(value) ? "" : value;
}

/**
 * A band Word laid out as lines of text (several lines, page fields,
 * fonts of its own) as @page margin boxes: each line's pieces in the
 * left, centre or right box by its alignment and tabs, line under line,
 * in the band's own font, with "Page X of Y" counted by the browser.
 * A Word frame (the page number box beside a line) shares the next line.
 * Undefined for a band only the page view can show (a picture, a table).
 */
export function wordBandSlots(
  html: string,
  font: string = LETTER_BODY_FONT,
): Partial<Record<PageNumberAlign, WordSlot>> | undefined {
  const body = new DOMParser().parseFromString(
    `<body>${html}</body>`,
    "text/html",
  ).body;
  if (body.querySelector("img, table, br")) return undefined;
  // Text, or a page counter
  type Piece = { parts: (string | { text: string })[]; look?: string };
  const rows: Partial<Record<PageNumberAlign, Piece>>[] = [];
  const heights: string[] = [];
  let joinNext = false;
  for (const block of Array.from(body.children)) {
    if (!/^(P|H[1-6])$/.test(block.tagName)) return undefined;
    const pieces: Piece[] = [{ parts: [] }];
    const visit = (node: Node) => {
      const el = node as Element;
      if (node.nodeType === 1 && /\bhf-pages?\b/.test(el.className)) {
        const piece = pieces[pieces.length - 1]!;
        piece.parts.push(
          el.classList.contains("hf-page") ? "counter(page)" : "counter(pages)",
        );
        piece.look ??= lookOf(el.firstChild ?? el, block, font);
        return;
      }
      if (node.nodeType === 3) {
        (node.textContent ?? "").split("\t").forEach((text, i) => {
          if (i > 0) pieces.push({ parts: [] });
          if (!text) return;
          const piece = pieces[pieces.length - 1]!;
          // Text next to text is one CSS string
          const last = piece.parts.length - 1;
          if (typeof piece.parts[last] === "object")
            (piece.parts[last] as { text: string }).text += text;
          else piece.parts.push({ text });
          if (text.trim()) piece.look ??= lookOf(node, block, font);
        });
        return;
      }
      for (const child of Array.from(node.childNodes)) visit(child);
    };
    visit(block);
    const own = (block as HTMLElement).style.textAlign;
    const align: PageNumberAlign =
      own === "center" ? "center" : own === "right" ? "right" : "left";
    const placed = pieces.filter((p) => p.parts.length);
    if (!placed.length) {
      rows.push({});
      continue;
    }
    // Pieces between tabs: Word's left, centre and right stops
    const at: readonly PageNumberAlign[] =
      pieces.length === 1
        ? [align]
        : pieces.length === 2
          ? ["left", "right"]
          : ALIGNS;
    const row: Partial<Record<PageNumberAlign, Piece>> = {};
    pieces.forEach((piece, i) => {
      if (!piece.parts.length) return;
      const slot = at[Math.min(i, at.length - 1)]!;
      const held = row[slot];
      if (held) held.parts.push(...piece.parts);
      else row[slot] = { ...piece, parts: [...piece.parts] };
    });
    const previous = rows[rows.length - 1];
    if (
      joinNext &&
      previous &&
      Object.keys(row).every((k) => !previous[k as PageNumberAlign])
    )
      Object.assign(previous, row);
    else {
      rows.push(row);
      heights.push((block as HTMLElement).style.lineHeight);
    }
    joinNext = /\bhf-frame-(left|right)\b/.test(block.className);
  }
  // Word ends a band with its empty paragraphs trimmed (bandPartHtml)
  while (rows.length && !Object.keys(rows[rows.length - 1]!).length) rows.pop();
  if (!rows.length) return undefined;
  const slots: Partial<Record<PageNumberAlign, WordSlot>> = {};
  for (const align of ALIGNS) {
    if (!rows.some((row) => row[align])) continue;
    const first = rows.find((row) => row[align]?.look)?.[align];
    slots[align] = {
      lines: rows.map((row) =>
        row[align]?.parts
          .map((part) =>
            typeof part === "string" ? part : cssString(part.text),
          )
          .join(" "),
      ),
      look: first?.look ?? lookOf(body, body, font),
    };
  }
  return slots;
}

/** Whether a band's Word layout prints in the page margins (wordBandSlots). */
function wordBand(hf: HeaderFooter, band: Band): string | undefined {
  const html = band === "header" ? hf.headerHtml : hf.footerHtml;
  if (!html) return undefined;
  // Letter's own page number, added to a Word band, prints as Letter's
  if (hf.pageNumbers === band && !/class="hf-pages?"/.test(html))
    return undefined;
  return html;
}

/** A margin box at Word's header or footer distance from the page edge. */
function edgeCss(band: Band, place: BandDistances): string {
  const distance = Number((place[band] ?? 1.25).toFixed(3));
  return band === "header"
    ? `vertical-align: top; padding-top: ${distance}cm;`
    : `vertical-align: bottom; padding-bottom: ${distance}cm;`;
}

/** The @page margin boxes for a header and footer, and which boxes they fill. */
function marginBoxes(
  hf: HeaderFooter,
  skip: PrintedBands = NO_BANDS,
  place: BandDistances = {},
): { boxes: string[]; used: string[] } {
  const pageNumber =
    hf.pageNumberFormat === "pageOfTotal"
      ? `"Page " counter(page) " of " counter(pages)`
      : "counter(page)";
  const boxes: string[] = [];
  const used: string[] = [];
  for (const band of ["header", "footer"] as const) {
    // A band printed as Word laid it out (printSheets) isn't in the margins
    if (skip[band]) continue;
    const html = wordBand(hf, band);
    const word = html ? wordBandSlots(html, place.font) : undefined;
    if (word) {
      // Word's lines, at its header or footer distance from the page edge
      const edge = edgeCss(band, place);
      for (const align of ALIGNS) {
        const slot = word[align];
        if (!slot) continue;
        const content = slot.lines
          .map((line) => line || '"\\00a0"')
          .join(' "\\A" ');
        const box = BOX[band][align];
        used.push(box);
        boxes.push(
          `  @${box} { content: ${content}; ${slot.look}; text-align: ${align}; ${edge} line-height: 1.2; white-space: pre; }`,
        );
      }
      continue;
    }
    const slots = bandSlots(hf, band);
    // A Word file's one-line band: its own font, at Word's distance
    const look = band === "header" ? hf.headerLook : hf.footerLook;
    const style = look
      ? `${lookCss(look, place.font)}; ${edgeCss(band, place)} line-height: 1.2;`
      : "font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #5f6368; vertical-align: middle;";
    for (const align of ALIGNS) {
      const parts = slots[align];
      if (!parts) continue;
      const content = parts
        .map((p) => ("pageNumber" in p ? pageNumber : cssString(p.text)))
        .join(" ");
      const box = BOX[band][align];
      used.push(box);
      boxes.push(
        `  @${box} { content: ${content}; ${style} text-align: ${align}; white-space: pre; }`,
      );
    }
  }
  return { boxes, used };
}

const ALL_BOXES = [...Object.values(BOX.header), ...Object.values(BOX.footer)];

/**
 * Print CSS for a header and footer: the browser draws them in the page
 * margins (@page margin boxes) with real page numbers. Empty for none.
 * A Word file's later sections print on named pages of their own, from
 * their section break on.
 */
export function printCss(
  hf: HeaderFooter | undefined,
  place: BandDistances = {},
): string {
  if (!hf || isEmptyHeaderFooter(hf)) return "";
  const skip = printedBands(hf);
  const { boxes, used } = marginBoxes(hf, skip, place);
  let css = `@page {\n${boxes.join("\n")}\n}\n`;
  if (hf.differentFirstPage) {
    // Page 1's own bands, as Word laid them out, else nothing
    const first = marginBoxes(
      {
        ...hf,
        header: "",
        footer: "",
        pageNumbers: "none",
        headerHtml: hf.firstHeaderHtml,
        footerHtml: hf.firstFooterHtml,
      },
      NO_BANDS,
      place,
    );
    const empty = used
      .filter((b) => !first.used.includes(b))
      .map((b) => `  @${b} { content: none; }`);
    css += `@page :first {\n${[...first.boxes, ...empty].join("\n")}\n}\n`;
  }
  hf.sections?.forEach((_, i) => {
    const section = sectionHeaderFooter(hf, i + 1)!;
    const own = marginBoxes(section, skip, place);
    const empty = ALL_BOXES.filter((b) => !own.used.includes(b)).map(
      (b) => `  @${b} { content: none; }`,
    );
    css += `@page letter-section-${i + 1} {\n${[...own.boxes, ...empty].join("\n")}\n}\n`;
    css += `.wysiwyg-editor .page-break[data-section="${i + 1}"] ~ * { page: letter-section-${i + 1}; }\n`;
    css += `.print-sheet[data-section="${i + 1}"] { page: letter-section-${i + 1}; }\n`;
  });
  return css;
}

/**
 * Screen CSS for a Word file's later sections: each section break shows
 * the section's header under it, where the new page starts.
 */
export function sectionScreenCss(hf: HeaderFooter | undefined): string {
  if (!hf?.sections?.length) return "";
  return hf.sections
    .map((own, i) => {
      const text = own.header.trim();
      if (!text) return "";
      const align = own.headerAlign ?? "left";
      return `.wysiwyg-editor .page-break[data-section="${i + 1}"]::before { content: ${cssString(text)}; text-align: ${align}; }`;
    })
    .filter(Boolean)
    .join("\n");
}
