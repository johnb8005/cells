// Text that's wider than its cell runs on over the empty cells next to it,
// as in Excel: a title in A1, "Indications as of 01/31/2014 at 08:38 AM"
// in a bank's rate sheet. Left-aligned text runs on to the right,
// right-aligned to the left, centred both ways. It stops at the first cell
// that isn't empty. Numbers, wrapped text and merged cells never run on.

import type { Cell } from "./types";

export interface Overflow {
  /** Extra width, in pixels, borrowed from the cells to the left. */
  left: number;
  /** Extra width, in pixels, borrowed from the cells to the right. */
  right: number;
}

const NONE: Overflow = { left: 0, right: 0 };

/** A cell text can run over: no value, no formula. */
export function isBlankCell(cell: Cell | undefined): boolean {
  if (!cell) return true;
  if (cell.formula) return false;
  return cell.value === null || cell.value === undefined || cell.value === "";
}

/**
 * How far a cell's text runs over its neighbours.
 * `textWidth` is the text's drawn width with padding, `cellWidth` the
 * cell's own width. `blank(col)` says whether a cell in the row is free to
 * run over, `width(col)` gives a column's width.
 */
export function textOverflow(
  col: number,
  align: string | undefined,
  textWidth: number,
  cellWidth: number,
  blank: (col: number) => boolean,
  width: (col: number) => number,
  maxCol: number,
): Overflow {
  const need = textWidth - cellWidth;
  if (need <= 0) return NONE;
  const take = (from: number, step: 1 | -1, wanted: number) => {
    let got = 0;
    for (let c = from; c >= 0 && c < maxCol && got < wanted; c += step) {
      if (!blank(c)) break;
      got += width(c);
    }
    return got;
  };
  if (align === "center") {
    const half = need / 2;
    return { left: take(col - 1, -1, half), right: take(col + 1, 1, half) };
  }
  if (align === "right") return { left: take(col - 1, -1, need), right: 0 };
  return { left: 0, right: take(col + 1, 1, need) };
}
