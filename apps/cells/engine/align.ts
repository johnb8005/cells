import type { CellFormat } from "./types";

/**
 * Where a cell's value sits when nothing aligns it ("General" in Excel):
 * numbers and dates to the right, errors in the middle, text to the left.
 */
export function cellAlign(
  format: CellFormat | undefined,
  value: string | number | null | undefined,
  isError = false,
): "left" | "center" | "right" {
  if (format?.horizontalAlign) return format.horizontalAlign;
  if (isError) return "center";
  return typeof value === "number" ? "right" : "left";
}
