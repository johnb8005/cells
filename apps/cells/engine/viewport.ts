// Grid geometry along one axis (rows or columns) with frozen panes. Pure, so
// the canvas, the cell editor and the tests share one set of rules:
//
// - indexes before `frozen` never scroll and sit right after the header;
// - the rest scroll by `scroll` and are clipped at the frozen edge;
// - a size of 0 is a hidden row (filtered out) and takes no space.

export interface Axis {
  /** Header band (column letters / row numbers) in px */
  header: number;
  /** Frozen rows or columns */
  frozen: number;
  /** Scroll offset of the unfrozen part */
  scroll: number;
  size: (index: number) => number;
  /** Last usable index */
  max: number;
}

/** Position of an index in the unscrolled sheet (header included). */
export function offsetOf(axis: Axis, index: number): number {
  let pos = axis.header;
  for (let i = 0; i < index; i++) pos += axis.size(i);
  return pos;
}

/** Where the frozen part ends and the scrolling part starts, on screen. */
export function frozenEdge(axis: Axis): number {
  return offsetOf(axis, axis.frozen);
}

/** Screen position of an index's leading edge. */
export function screenStart(axis: Axis, index: number): number {
  const pos = offsetOf(axis, index);
  return index < axis.frozen ? pos : pos - axis.scroll;
}

/**
 * The visible screen span of indexes first..last, clipped so a scrolled
 * part never shows over the frozen part. Null when nothing is visible.
 */
export function screenSpan(
  axis: Axis,
  first: number,
  last: number,
): { start: number; end: number } | null {
  let start = screenStart(axis, first);
  let end = screenStart(axis, last) + axis.size(last);
  const edge = frozenEdge(axis);
  if (first >= axis.frozen) start = Math.max(start, edge);
  // Spans both parts: the frozen bit plus whatever scrolled into view
  else if (last >= axis.frozen) end = Math.max(end, edge);
  if (end <= start) return null;
  return { start, end };
}

/** The index under a screen position (past the header). */
export function indexAt(axis: Axis, screen: number): number {
  const edge = frozenEdge(axis);
  const inFrozen = screen < edge;
  const pos = Math.max(axis.header, inFrozen ? screen : screen + axis.scroll);
  let index = 0;
  let current = axis.header;
  while (index < axis.max) {
    const size = axis.size(index);
    if (current + size > pos && size > 0) break;
    current += size;
    index++;
  }
  // A scrolled position can't land on a frozen index
  return inFrozen ? index : Math.max(index, axis.frozen);
}

/** Indexes worth drawing in the scrolling part for a viewport `length` px long. */
export function visibleScrollRange(
  axis: Axis,
  length: number,
): { first: number; last: number } {
  const edge = frozenEdge(axis);
  let index = axis.frozen;
  let pos = edge - axis.scroll;
  while (index < axis.max && pos + axis.size(index) <= edge) {
    pos += axis.size(index);
    index++;
  }
  const first = index;
  while (index < axis.max && pos < length) {
    pos += axis.size(index);
    index++;
  }
  return { first, last: Math.max(first, index) };
}

/**
 * Scroll needed to bring an index fully into view, or the current scroll if
 * it already is (frozen indexes never need scrolling).
 */
export function scrollToReveal(
  axis: Axis,
  index: number,
  length: number,
): number {
  if (index < axis.frozen) return axis.scroll;
  const edge = frozenEdge(axis);
  const start = offsetOf(axis, index) - edge;
  const end = start + axis.size(index);
  const room = length - edge;
  if (start < axis.scroll) return Math.max(0, start);
  if (end - axis.scroll > room) return Math.max(0, end - room);
  return axis.scroll;
}

/** The frozen count that a drag of the freeze bar to `screen` px snaps to. */
export function freezeCountAt(axis: Axis, screen: number): number {
  const edge = frozenEdge(axis);
  let best = 0;
  let bestDist = Math.abs(screen - axis.header);
  for (let i = 1; i <= axis.max; i++) {
    const boundary =
      i <= axis.frozen ? offsetOf(axis, i) : offsetOf(axis, i) - axis.scroll;
    if (i > axis.frozen && boundary <= edge) continue;
    const dist = Math.abs(screen - boundary);
    if (dist < bestDist) {
      best = i;
      bestDist = dist;
    }
    if (boundary > screen + 200) break;
  }
  return best;
}

/**
 * The index whose trailing edge is within `tolerance` px of a screen
 * position (a resize handle), or null. Hidden (size 0) indexes never match.
 */
export function boundaryAt(
  axis: Axis,
  screen: number,
  tolerance = 4,
): number | null {
  const edge = frozenEdge(axis);
  for (let i = 0; i < axis.frozen; i++) {
    const end = screenStart(axis, i) + axis.size(i);
    if (axis.size(i) > 0 && Math.abs(end - screen) <= tolerance) return i;
  }
  const { first, last } = visibleScrollRange(axis, screen + tolerance + 1);
  let pos = screenStart(axis, first);
  for (let i = first; i <= last; i++) {
    const size = axis.size(i);
    pos += size;
    if (size === 0 || pos <= edge) continue;
    if (Math.abs(pos - screen) <= tolerance) return i;
  }
  return null;
}
