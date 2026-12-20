// Excel's border line styles. A cell keeps each side's colour in
// borderTop/Right/Bottom/Left, and, when the line isn't Excel's thin one,
// its style in borderTopStyle/… (undefined is thin, so files from before
// styles were kept, and borders set from the toolbar, stay thin).

import type { CellFormat } from "./types";

/** Excel's line styles for a border, except thin (the default) */
export type BorderStyle =
  | "hair"
  | "dotted"
  | "dashed"
  | "dashDot"
  | "dashDotDot"
  | "medium"
  | "mediumDashed"
  | "mediumDashDot"
  | "mediumDashDotDot"
  | "slantDashDot"
  | "thick"
  | "double";

const STYLES = new Set<string>([
  "hair",
  "dotted",
  "dashed",
  "dashDot",
  "dashDotDot",
  "medium",
  "mediumDashed",
  "mediumDashDot",
  "mediumDashDotDot",
  "slantDashDot",
  "thick",
  "double",
]);

export type BorderSide = "Top" | "Right" | "Bottom" | "Left";

/** The style to keep for an Excel border style: undefined for thin or unknown */
export function borderStyleFromExcel(
  style: string | undefined,
): BorderStyle | undefined {
  return style && STYLES.has(style) ? (style as BorderStyle) : undefined;
}

/** One side's line: its colour and Excel style ("thin" when none is kept) */
export interface BorderLine {
  color: string;
  style: BorderStyle | "thin";
}

/** A cell's border on one side, or undefined when it has none */
export function borderLine(
  format: CellFormat | undefined,
  side: BorderSide,
): BorderLine | undefined {
  const color = format?.[`border${side}`];
  if (!color) return undefined;
  return { color, style: format?.[`border${side}Style`] ?? "thin" };
}

/** How a border style is drawn: line width in pixels, dash pattern, double */
export interface BorderPen {
  width: number;
  dash: number[];
  double: boolean;
}

/**
 * How Excel draws each style on screen at 100%: thin 1px, medium 2px,
 * thick 3px, double two 1px lines with a 1px gap, and the dashes and dots
 * at those widths.
 */
export function borderPen(style: BorderLine["style"]): BorderPen {
  switch (style) {
    case "hair":
      return { width: 1, dash: [1, 1], double: false };
    case "dotted":
      return { width: 1, dash: [1, 2], double: false };
    case "dashed":
      return { width: 1, dash: [3, 1], double: false };
    case "dashDot":
      return { width: 1, dash: [6, 2, 2, 2], double: false };
    case "dashDotDot":
      return { width: 1, dash: [6, 2, 2, 2, 2, 2], double: false };
    case "medium":
      return { width: 2, dash: [], double: false };
    case "mediumDashed":
      return { width: 2, dash: [6, 2], double: false };
    case "mediumDashDot":
    case "slantDashDot":
      return { width: 2, dash: [6, 2, 2, 2], double: false };
    case "mediumDashDotDot":
      return { width: 2, dash: [6, 2, 2, 2, 2, 2], double: false };
    case "thick":
      return { width: 3, dash: [], double: false };
    case "double":
      return { width: 3, dash: [], double: true };
    default:
      return { width: 1, dash: [], double: false };
  }
}

/** The CSS for one side's border when printing, e.g. "3px double #000000" */
export function borderCss(style: BorderLine["style"]): string {
  const pen = borderPen(style);
  if (pen.double) return "3px double";
  const kind =
    style === "hair" || style === "dotted"
      ? "dotted"
      : pen.dash.length
        ? "dashed"
        : "solid";
  return `${pen.width}px ${kind}`;
}
