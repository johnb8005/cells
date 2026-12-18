// Insert > Header & footer: the text and page numbers printed at the top
// and bottom of every page. Pure helpers shared by the page view, printing
// (CSS @page margin boxes) and the Word export/import (docx.ts).

import type { HeaderFooter, PageNumberAlign } from "../types";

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
      !hf.firstFooterHtml)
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

/**
 * Print CSS for a header and footer: the browser draws them in the page
 * margins (@page margin boxes) with real page numbers. Empty for none.
 */
export function printCss(hf: HeaderFooter | undefined): string {
  if (!hf || isEmptyHeaderFooter(hf)) return "";
  const pageNumber =
    hf.pageNumberFormat === "pageOfTotal"
      ? `"Page " counter(page) " of " counter(pages)`
      : "counter(page)";
  const boxes: string[] = [];
  const used: string[] = [];
  for (const band of ["header", "footer"] as const) {
    const slots = bandSlots(hf, band);
    for (const align of ["left", "center", "right"] as const) {
      const parts = slots[align];
      if (!parts) continue;
      const content = parts
        .map((p) => ("pageNumber" in p ? pageNumber : cssString(p.text)))
        .join(" ");
      const box = BOX[band][align];
      used.push(box);
      boxes.push(
        `  @${box} { content: ${content}; font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #5f6368; text-align: ${align}; vertical-align: middle; white-space: pre; }`,
      );
    }
  }
  let css = `@page {\n${boxes.join("\n")}\n}\n`;
  if (hf.differentFirstPage) {
    css += `@page :first {\n${used.map((b) => `  @${b} { content: none; }`).join("\n")}\n}\n`;
  }
  return css;
}
