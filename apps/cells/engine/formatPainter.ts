// Format painter, like Excel's and Google Sheets' paintbrush: copy the look
// of the selected cells (font, colours, borders, alignment, number format…)
// and brush it onto the next cells you select. Click the brush for one use,
// double-click it to keep painting until Esc. Each paint is one undo step.

import type { CellFormat, CellRange } from "./types";
import { store } from "./store";
import { history } from "./history";
import { normalizeRange } from "./cellOps";

/** The source's formats by position, row by row (undefined = no format). */
export type FormatGrid = (CellFormat | undefined)[][];

/** What a cell's look is, without what isn't look (its link). */
function lookOf(format: CellFormat | undefined): CellFormat | undefined {
  if (!format) return undefined;
  const { link: _link, ...look } = format;
  return Object.keys(look).length ? look : undefined;
}

/** The formats of a range, to paint elsewhere. */
export function readFormats(range: CellRange): FormatGrid {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  const grid: FormatGrid = [];
  for (let row = minRow; row <= maxRow; row++) {
    const line: (CellFormat | undefined)[] = [];
    for (let col = minCol; col <= maxCol; col++) {
      const look = lookOf(store.getCell(row, col)?.format);
      line.push(look && { ...look });
    }
    grid.push(line);
  }
  return grid;
}

/**
 * Where the formats go: a single cell takes the source's shape from there;
 * a bigger range is filled, repeating the source like a pattern.
 */
export function paintTarget(grid: FormatGrid, target: CellRange): CellRange {
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(target);
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  if (minRow === maxRow && minCol === maxCol) {
    return {
      start: { row: minRow, col: minCol },
      end: { row: minRow + rows - 1, col: minCol + cols - 1 },
    };
  }
  return {
    start: { row: minRow, col: minCol },
    end: { row: maxRow, col: maxCol },
  };
}

/**
 * Paint `grid` onto `target` (one undo step). Cells keep their contents
 * and links; everything else about their look becomes the source's.
 * Returns the range painted.
 */
export function paintFormats(grid: FormatGrid, target: CellRange): CellRange {
  const range = paintTarget(grid, target);
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  if (!rows || !cols) return range;
  const { minRow, maxRow, minCol, maxCol } = normalizeRange(range);
  history.startCapture(range);
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const look = grid[(row - minRow) % rows][(col - minCol) % cols];
      const existing = store.getCell(row, col);
      const link = existing?.format?.link;
      const format: CellFormat | undefined =
        look || link ? { ...look, ...(link && { link }) } : undefined;
      if (!existing && !format) continue;
      const next = { ...(existing ?? { value: null }) };
      if (format) next.format = format;
      else delete next.format;
      store.restoreCell(row, col, next);
    }
  }
  history.endCapture(range);
  return range;
}

type Listener = () => void;

/** The brush: on with a source's formats, or off. */
class FormatPainter {
  private source: {
    sheetId: string;
    range: CellRange;
    grid: FormatGrid;
  } | null = null;
  /** Double-clicked: keeps painting until turned off */
  private sticky = false;
  private listeners = new Set<Listener>();

  /** Pick up the formats of `range`. */
  start(range: CellRange, sticky = false): void {
    this.source = {
      sheetId: store.getActiveSheet().id,
      range,
      grid: readFormats(range),
    };
    this.sticky = sticky;
    this.notify();
  }

  stop(): void {
    if (!this.source) return;
    this.source = null;
    this.sticky = false;
    this.notify();
  }

  isActive(): boolean {
    return !!this.source;
  }

  isSticky(): boolean {
    return !!this.source && this.sticky;
  }

  /**
   * The cells the formats came from, when they are on the sheet shown
   * (drawn with a dashed border).
   */
  sourceRange(): CellRange | null {
    const source = this.source;
    return source && source.sheetId === store.getActiveSheet().id
      ? source.range
      : null;
  }

  /**
   * Paint onto the cells just selected. The brush turns off afterwards
   * unless it was double-clicked. Returns the range painted, if any.
   */
  paint(target: CellRange): CellRange | null {
    if (!this.source) return null;
    const painted = paintFormats(this.source.grid, target);
    if (!this.sticky) this.stop();
    else this.notify();
    return painted;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => l());
  }
}

export const formatPainter = new FormatPainter();
