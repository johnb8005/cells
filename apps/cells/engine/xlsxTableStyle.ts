// Excel tables (Insert > Table) carry a named style, like TableStyleMedium2,
// instead of cell formats: Excel paints the header, banded rows and totals
// row from the style and the theme's colours. Cells has no table styles, so
// on import the look is written into the cells themselves.

import type { CellFormat } from "./types";

/** The theme colours a table style uses (xl/theme/theme1.xml). */
export interface ThemeColors {
  dk1: string;
  lt1: string;
  accents: string[];
}

/** Office's default theme, for files without one. */
export const OFFICE_THEME: ThemeColors = {
  dk1: "#000000",
  lt1: "#FFFFFF",
  accents: ["#4472C4", "#ED7D31", "#A5A5A5", "#FFC000", "#5B9BD5", "#70AD47"],
};

/** A table's style, as its tableStyleInfo says. */
export interface TableStyleInfo {
  name: string;
  rowStripes: boolean;
}

/** What a table style paints, part by part. */
export interface TableLook {
  header: CellFormat;
  body: CellFormat;
  stripe: CellFormat;
  totals: CellFormat;
}

/** The theme's colours: dk1, lt1 and accent1…6. */
export function parseThemeColors(xml: string): ThemeColors {
  const color = (name: string): string | undefined => {
    const block = new RegExp(
      `<(?:\\w+:)?${name}>([\\s\\S]*?)</(?:\\w+:)?${name}>`,
    ).exec(xml)?.[1];
    if (!block) return undefined;
    const hex =
      /<(?:\w+:)?srgbClr\b[^>]*\bval="([0-9A-Fa-f]{6})"/.exec(block)?.[1] ??
      /<(?:\w+:)?sysClr\b[^>]*\blastClr="([0-9A-Fa-f]{6})"/.exec(block)?.[1];
    return hex ? "#" + hex.toUpperCase() : undefined;
  };
  return {
    dk1: color("dk1") ?? OFFICE_THEME.dk1,
    lt1: color("lt1") ?? OFFICE_THEME.lt1,
    accents: OFFICE_THEME.accents.map((d, i) => color(`accent${i + 1}`) ?? d),
  };
}

/** A colour mixed toward white (tint > 0) or black (tint < 0), as Excel does. */
export function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const channel = (c: number) =>
    Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(channel);
  return (
    "#" +
    rgb
      .map((c) => c.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

/**
 * The look of one of Excel's built-in table styles. Each family comes in
 * seven colours (dark 1, then accents 1 to 6), repeated in groups of seven.
 * Custom styles, and "None", give null.
 */
export function tableLook(name: string, theme: ThemeColors): TableLook | null {
  const m = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(name);
  if (!m) return null;
  const n = Number(m[2]);
  const kind = m[1]!;
  if (n < 1 || n > (kind === "Light" ? 21 : kind === "Medium" ? 28 : 11)) {
    return null;
  }
  const group = Math.floor((n - 1) / 7);
  const index = (n - 1) % 7;
  const color = index === 0 ? theme.dk1 : theme.accents[index - 1]!;
  const white = theme.lt1;
  const filledHeader: CellFormat = {
    bold: true,
    textColor: white,
    backgroundColor: color,
  };
  const totals: CellFormat = { bold: true, borderTop: color };

  if (kind === "Light") {
    if (group === 1) {
      // Header filled, rows only outlined
      return { header: filledHeader, body: {}, stripe: {}, totals };
    }
    return {
      header: { bold: true, borderBottom: color },
      body: {},
      stripe: { backgroundColor: tint(color, 0.8) },
      totals,
    };
  }
  if (kind === "Medium") {
    if (group === 1) {
      return {
        header: filledHeader,
        body: { backgroundColor: tint(color, 0.8) },
        stripe: { backgroundColor: tint(color, 0.6) },
        totals,
      };
    }
    if (group === 3) {
      return {
        header: { bold: true, backgroundColor: tint(color, 0.6) },
        body: { backgroundColor: tint(color, 0.8) },
        stripe: { backgroundColor: tint(color, 0.6) },
        totals,
      };
    }
    return {
      header: filledHeader,
      body: {},
      stripe: { backgroundColor: tint(color, 0.8) },
      totals,
    };
  }
  // Dark: a near-black header over rows in the colour itself
  return {
    header: {
      bold: true,
      textColor: white,
      backgroundColor: tint(color, -0.5),
    },
    body: { textColor: white, backgroundColor: color },
    stripe: { textColor: white, backgroundColor: tint(color, -0.25) },
    totals: { ...totals, textColor: white, backgroundColor: tint(color, -0.5) },
  };
}

/**
 * The formats a styled table gives each of its cells, by "row,col".
 * ref is the whole table, header and totals rows included.
 */
export function tableCellFormats(
  box: { top: number; left: number; bottom: number; right: number },
  headerRow: boolean,
  totalsRow: boolean,
  style: TableStyleInfo,
  theme: ThemeColors,
): Map<string, CellFormat> {
  const out = new Map<string, CellFormat>();
  const look = tableLook(style.name, theme);
  if (!look) return out;
  const firstData = box.top + (headerRow ? 1 : 0);
  const lastData = box.bottom - (totalsRow ? 1 : 0);
  for (let r = box.top; r <= box.bottom; r++) {
    let format: CellFormat;
    if (headerRow && r === box.top) format = look.header;
    else if (totalsRow && r === box.bottom) format = look.totals;
    else if (r >= firstData && r <= lastData) {
      const banded = style.rowStripes && (r - firstData) % 2 === 0;
      format = banded ? { ...look.body, ...look.stripe } : look.body;
    } else continue;
    if (!Object.keys(format).length) continue;
    for (let c = box.left; c <= box.right; c++) out.set(`${r},${c}`, format);
  }
  return out;
}
