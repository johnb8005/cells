// The active sheet's grid geometry for the canvas and the cell editor:
// frozen panes from the sheet, sizes from the store (filtered-out rows are 0).

import { store } from "../../engine/store";
import { MAX_COLS, MAX_ROWS } from "../../engine/types";
import { Axis, screenStart } from "../../engine/viewport";

export { MAX_COLS, MAX_ROWS };

export const HEADER_HEIGHT = 24;
export const HEADER_WIDTH = 50;

export function colAxis(scroll: number): Axis {
  return {
    header: HEADER_WIDTH,
    frozen: store.getFrozen().cols,
    scroll,
    size: (col) => store.getColumnWidth(col),
    max: MAX_COLS,
  };
}

export function rowAxis(scroll: number): Axis {
  return {
    header: HEADER_HEIGHT,
    frozen: store.getFrozen().rows,
    scroll,
    size: (row) => store.getRowHeight(row),
    max: MAX_ROWS,
  };
}

/** Top-left corner of a cell on screen. */
export function cellScreenPos(
  row: number,
  col: number,
  scrollX: number,
  scrollY: number,
): { x: number; y: number } {
  return {
    x: screenStart(colAxis(scrollX), col),
    y: screenStart(rowAxis(scrollY), row),
  };
}
