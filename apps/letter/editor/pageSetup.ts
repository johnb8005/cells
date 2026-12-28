// File > Page setup, like Word's Layout > Size, Orientation and Margins:
// the paper the document is laid out and printed on. Pure helpers shared
// by the page view, printing (CSS @page), the HTML export and the Word
// export/import (docx.ts).

import type { Orientation, PageMargins, PageSetup, PaperSize } from "../types";

/** Paper sizes, portrait, in cm. */
export const PAPER: Record<
  PaperSize,
  { label: string; width: number; height: number }
> = {
  a4: { label: "A4 (21 × 29.7 cm)", width: 21, height: 29.7 },
  letter: { label: "Letter (8.5 × 11 in)", width: 21.59, height: 27.94 },
  legal: { label: "Legal (8.5 × 14 in)", width: 21.59, height: 35.56 },
  a5: { label: "A5 (14.8 × 21 cm)", width: 14.8, height: 21 },
};

export type MarginPreset = "normal" | "narrow" | "moderate" | "wide";

/** Word's margin presets (Normal is Letter's usual 2.5 cm). */
export const MARGIN_PRESETS: Record<
  MarginPreset,
  { label: string; margins: PageMargins }
> = {
  normal: {
    label: "Normal",
    margins: { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
  },
  narrow: {
    label: "Narrow",
    margins: { top: 1.27, bottom: 1.27, left: 1.27, right: 1.27 },
  },
  moderate: {
    label: "Moderate",
    margins: { top: 2.54, bottom: 2.54, left: 1.91, right: 1.91 },
  },
  wide: {
    label: "Wide",
    margins: { top: 2.54, bottom: 2.54, left: 5.08, right: 5.08 },
  },
};

export const DEFAULT_PAGE_SETUP: PageSetup = {
  size: "a4",
  orientation: "portrait",
  margins: MARGIN_PRESETS.normal.margins,
};

/** The text needs at least this much room on the page, in cm. */
const MIN_TEXT = 2;

/** Fill in missing fields (documents saved before page setup, imports). */
export function withPageDefaults(
  setup: Partial<PageSetup> | undefined,
): PageSetup {
  return {
    ...DEFAULT_PAGE_SETUP,
    ...setup,
    margins: { ...DEFAULT_PAGE_SETUP.margins, ...setup?.margins },
  };
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

const sameMargins = (a: PageMargins, b: PageMargins) =>
  same(a.top, b.top) &&
  same(a.bottom, b.bottom) &&
  same(a.left, b.left) &&
  same(a.right, b.right);

/** A4, portrait, normal margins: nothing to save. */
export function isDefaultPageSetup(setup: PageSetup | undefined): boolean {
  return (
    !setup ||
    (setup.size === DEFAULT_PAGE_SETUP.size &&
      setup.orientation === DEFAULT_PAGE_SETUP.orientation &&
      sameMargins(setup.margins, DEFAULT_PAGE_SETUP.margins) &&
      setup.headerDistance === undefined &&
      setup.footerDistance === undefined &&
      setup.font === undefined)
  );
}

/** Which preset the margins are, or "custom". */
export function marginPreset(margins: PageMargins): MarginPreset | "custom" {
  const found = (Object.keys(MARGIN_PRESETS) as MarginPreset[]).find((p) =>
    sameMargins(MARGIN_PRESETS[p].margins, margins),
  );
  return found ?? "custom";
}

/** The page's width and height in cm, turned for landscape. */
export function pageSize(setup: PageSetup): { width: number; height: number } {
  const { width, height } = PAPER[setup.size];
  return setup.orientation === "landscape"
    ? { width: height, height: width }
    : { width, height };
}

/** Why the margins can't be used on this page, or null when they can. */
export function marginsError(setup: PageSetup): string | null {
  const { margins } = setup;
  const values = [margins.top, margins.bottom, margins.left, margins.right];
  if (values.some((v) => !Number.isFinite(v) || v < 0)) {
    return "Margins must be numbers of 0 cm or more.";
  }
  const { width, height } = pageSize(setup);
  if (width - margins.left - margins.right < MIN_TEXT) {
    return "The left and right margins leave no room for text.";
  }
  if (height - margins.top - margins.bottom < MIN_TEXT) {
    return "The top and bottom margins leave no room for text.";
  }
  return null;
}

/** CSS pixels per cm (96 per inch). */
export const PX_PER_CM = 96 / 2.54;

const px = (cm: number) => Math.round(cm * PX_PER_CM);

/** The page view's size and margins, as CSS custom properties. */
export function pageStyle(setup: PageSetup): Record<string, string> {
  const { width, height } = pageSize(setup);
  const m = setup.margins;
  return {
    "--page-width": `${px(width)}px`,
    "--page-height": `${px(height)}px`,
    "--page-margin-top": `${px(m.top)}px`,
    "--page-margin-bottom": `${px(m.bottom)}px`,
    "--page-margin-left": `${px(m.left)}px`,
    "--page-margin-right": `${px(m.right)}px`,
    ...(setup.headerDistance !== undefined && {
      "--page-header": `${px(setup.headerDistance)}px`,
    }),
    ...(setup.footerDistance !== undefined && {
      "--page-footer": `${px(setup.footerDistance)}px`,
    }),
    ...(setup.font && { "--page-font": pageFontFamily(setup.font) }),
  };
}

/** Letter's own body font, which a document needn't keep. */
export const LETTER_BODY_FONT = "Arial";

/** A Word font name as a CSS font-family, with a fallback of its kind. */
export function cssFontFamily(name: string): string {
  const quoted = /^[\w-]+$/.test(name) ? name : `"${name.replace(/"/g, "")}"`;
  return `${quoted}, ${SERIF_FONTS.test(name) ? "serif" : "sans-serif"}`;
}

/**
 * A document's body font as CSS. A font the machine lacks falls back to
 * Times New Roman or Arial, which always have a stand-in of the same widths
 * (fonts/wordFonts.ts), so lines measure as they did in Letter's Arial.
 */
function pageFontFamily(name: string): string {
  return cssFontFamily(name).replace(
    /, (sans-serif|serif)$/,
    (_, kind: string) =>
      kind === "serif" ? ', "Times New Roman", serif' : ", Arial, sans-serif",
  );
}

/** Word fonts with serifs, so a missing one falls back to a serif face. */
const SERIF_FONTS =
  /times|georgia|garamond|cambria|book antiqua|palatino|bookman|century|baskerville|constantia|perpetua/i;

/**
 * A page setup with a Word file's body font, left out where it is
 * Letter's own.
 */
export function withDocumentFont(
  setup: PageSetup,
  font: string | undefined,
): PageSetup {
  const own = font && font.toLowerCase() !== LETTER_BODY_FONT.toLowerCase();
  return { ...setup, ...(own && { font }) };
}

const cm = (n: number) => `${Number(n.toFixed(2))}cm`;

/** The @page rule that prints on this paper with these margins. */
export function pageCss(setup: PageSetup): string {
  const { width, height } = pageSize(setup);
  const m = setup.margins;
  return `@page { size: ${cm(width)} ${cm(height)}; margin: ${cm(m.top)} ${cm(m.right)} ${cm(m.bottom)} ${cm(m.left)}; }`;
}

/** Width of the text between the margins, in cm. */
export function textWidth(setup: PageSetup): number {
  const m = setup.margins;
  return pageSize(setup).width - m.left - m.right;
}

// ---------- Word ----------

/** Twips (1/20 pt) per cm, Word's page unit. */
const TWIPS_PER_CM = 1440 / 2.54;

export const twips = (cm: number) => Math.round(cm * TWIPS_PER_CM);

/**
 * The page setup of a Word section (w:pgSz and w:pgMar, in twips): the
 * nearest paper size, the orientation and the margins in cm.
 */
export function pageSetupFromTwips(
  size: { w?: number; h?: number; orient?: string | null },
  margins: {
    top?: number;
    bottom?: number;
    left?: number;
    right?: number;
    header?: number;
    footer?: number;
  },
): PageSetup {
  const w = (size.w ?? twips(21)) / TWIPS_PER_CM;
  const h = (size.h ?? twips(29.7)) / TWIPS_PER_CM;
  const orientation: Orientation =
    size.orient === "landscape" || w > h ? "landscape" : "portrait";
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  // The closest paper we know
  const paper = (Object.keys(PAPER) as PaperSize[]).reduce((best, p) => {
    const d = (q: PaperSize) =>
      Math.abs(PAPER[q].width - short) + Math.abs(PAPER[q].height - long);
    return d(p) < d(best) ? p : best;
  }, "a4");
  const round = (t: number | undefined, fallback: number) =>
    t === undefined || !Number.isFinite(t)
      ? fallback
      : Math.round((Math.abs(t) / TWIPS_PER_CM) * 100) / 100;
  const d = DEFAULT_PAGE_SETUP.margins;
  // Word's default 1.25 cm (708 twips, which Letter writes too) is left
  // out, so a document saved by Letter opens as it was
  const distance = (t: number | undefined) => {
    if (t === undefined || !Number.isFinite(t) || t < 0) return undefined;
    const cm = Math.round((t / TWIPS_PER_CM) * 100) / 100;
    return same(cm, 1.25) ? undefined : cm;
  };
  const headerDistance = distance(margins.header);
  const footerDistance = distance(margins.footer);
  return {
    size: paper,
    orientation,
    margins: {
      top: round(margins.top, d.top),
      bottom: round(margins.bottom, d.bottom),
      left: round(margins.left, d.left),
      right: round(margins.right, d.right),
    },
    ...(headerDistance !== undefined && { headerDistance }),
    ...(footerDistance !== undefined && { footerDistance }),
  };
}
