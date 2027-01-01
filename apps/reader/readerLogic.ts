// The parts of Reader that are plain arithmetic and text: zoom steps and
// fitting, finding words in a page's text, and the page each document was
// left on. Tested without a browser (see __tests__/readerLogic.test.ts).

/** CSS pixels per PDF point at 100%: PDFs measure in 1/72 inch, CSS in 1/96. */
export const PDF_TO_CSS = 96 / 72;

/** The zoom levels Zoom in and Zoom out step through (1 is 100%). */
export const ZOOM_STEPS = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4,
  5,
];
export const MIN_ZOOM = ZOOM_STEPS[0]!;
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;

/** How pages are sized: to the window's width, whole pages, or a zoom. */
export type ZoomMode = "width" | "page" | number;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** The next zoom step up from `zoom`. */
export function zoomIn(zoom: number): number {
  return ZOOM_STEPS.find((z) => z > zoom + 0.001) ?? MAX_ZOOM;
}

/** The next zoom step down from `zoom`. */
export function zoomOut(zoom: number): number {
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom - 0.001) ?? MIN_ZOOM;
}

export interface Size {
  width: number;
  height: number;
}

/** A page's size turned by `rotation` degrees (a multiple of 90). */
export function rotated(size: Size, rotation: number): Size {
  return rotation % 180 === 0
    ? size
    : { width: size.height, height: size.width };
}

/** Room kept around the pages: each side, and above and below a page. */
export const PAGE_MARGIN = 16;

/**
 * The zoom (1 = 100%) that shows `page` (in points) the way `mode` asks, in
 * a window of `view` CSS pixels.
 */
export function zoomFor(mode: ZoomMode, page: Size, view: Size): number {
  if (typeof mode === "number") return clampZoom(mode);
  if (page.width <= 0 || page.height <= 0 || view.width <= 0) return 1;
  const byWidth = (view.width - 2 * PAGE_MARGIN) / (page.width * PDF_TO_CSS);
  if (mode === "width") return clampZoom(byWidth);
  const byHeight = (view.height - 2 * PAGE_MARGIN) / (page.height * PDF_TO_CSS);
  return clampZoom(Math.min(byWidth, byHeight));
}

/** "125%" */
export function zoomLabel(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}

/**
 * The size a canvas is drawn at for a page `cssWidth` × `cssHeight` on
 * screen: the screen's pixel density, less when the page would take more
 * than `maxPixels` (browsers refuse very large canvases, phones run out of
 * memory).
 */
export function canvasDensity(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number,
  maxPixels = 16_000_000,
): number {
  const area = cssWidth * cssHeight;
  if (area <= 0) return devicePixelRatio;
  return Math.min(devicePixelRatio, Math.sqrt(maxPixels / area));
}

// ---------- the page on screen ----------

/**
 * The page the reader is on: the last page whose top is above the upper
 * third of the window (so a page counts once it fills most of the view).
 * `tops` are the pages' top edges in scroll coordinates, in order.
 */
export function pageAt(
  tops: number[],
  scrollTop: number,
  viewHeight: number,
): number {
  const line = scrollTop + viewHeight / 3;
  let page = 0;
  for (let i = 0; i < tops.length; i++) {
    if (tops[i]! <= line) page = i;
    else break;
  }
  return page + 1;
}

/** A page number typed in the box, or null when it isn't one. */
export function parsePageNumber(text: string, pages: number): number | null {
  const n = Number(text.trim());
  if (!Number.isInteger(n)) return null;
  return Math.min(pages, Math.max(1, n));
}

// ---------- search ----------

/** A piece of a page's text, as pdf.js gives it (getTextContent). */
export interface TextPiece {
  str: string;
  hasEOL?: boolean;
}

/** A page's text in one string, and where each piece starts in it. */
export interface PageText {
  text: string;
  starts: number[];
}

/**
 * The page's text, pieces joined in order. A piece that ends a line is
 * followed by a space, so words on two lines don't run together.
 */
export function pageText(pieces: TextPiece[]): PageText {
  let text = "";
  const starts: number[] = [];
  for (const piece of pieces) {
    starts.push(text.length);
    text += piece.str;
    if (piece.hasEOL && !/\s$/.test(text)) text += " ";
  }
  return { text, starts };
}

/**
 * For matching: lower case, and any run of spaces as one space. Returns the
 * folded text and, for each of its characters, where it was in `text`.
 */
export function foldText(text: string): { folded: string; at: number[] } {
  let folded = "";
  const at: number[] = [];
  let space = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      if (space) continue;
      space = true;
      folded += " ";
      at.push(i);
      continue;
    }
    space = false;
    const lower = ch.toLowerCase();
    // Keep one character per character, so positions map back
    folded += lower.length === 1 ? lower : ch;
    at.push(i);
  }
  return { folded, at };
}

/** A search hit: characters [start, end) of the page's text. */
export interface TextMatch {
  start: number;
  end: number;
}

/** Every place `query` is in `text`, ignoring case and extra spaces. */
export function findInText(text: string, query: string): TextMatch[] {
  const needle = foldText(query.trim()).folded;
  if (!needle) return [];
  const { folded, at } = foldText(text);
  const matches: TextMatch[] = [];
  let from = 0;
  for (;;) {
    const i = folded.indexOf(needle, from);
    if (i < 0) break;
    const last = i + needle.length - 1;
    matches.push({ start: at[i]!, end: at[last]! + 1 });
    from = i + needle.length;
  }
  return matches;
}

/** Part of one text piece: characters [from, to) of piece `piece`. */
export interface PieceRange {
  piece: number;
  from: number;
  to: number;
}

/** The pieces a match covers, and which characters of each. */
export function matchPieces(
  page: PageText,
  pieces: TextPiece[],
  match: TextMatch,
): PieceRange[] {
  const ranges: PieceRange[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const start = page.starts[i]!;
    const end = start + pieces[i]!.str.length;
    if (end <= match.start || start >= match.end) continue;
    ranges.push({
      piece: i,
      from: Math.max(0, match.start - start),
      to: Math.min(end, match.end) - start,
    });
  }
  return ranges;
}

// ---------- files ----------

/** Whether the bytes start like a PDF ("%PDF-" in the first kilobyte). */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}

/** The title for a file name: "Report" for "Report.pdf". */
export function titleOf(name: string): string {
  return name.replace(/\.pdf$/i, "").trim() || "Untitled";
}

// ---------- where each document was left ----------

const POSITIONS_KEY = "desk-reader-positions";
/** Documents whose page is remembered, most recent first. */
export const MAX_POSITIONS = 100;

interface Position {
  id: string;
  page: number;
}

function readPositions(storage: Storage): Position[] {
  try {
    const list = JSON.parse(storage.getItem(POSITIONS_KEY) || "[]");
    return Array.isArray(list)
      ? list.filter(
          (p): p is Position =>
            typeof p?.id === "string" && Number.isInteger(p?.page),
        )
      : [];
  } catch {
    return [];
  }
}

/** The page a document (by its pdf.js fingerprint) was left on, or null. */
export function rememberedPage(
  id: string,
  storage: Storage = localStorage,
): number | null {
  return readPositions(storage).find((p) => p.id === id)?.page ?? null;
}

/** Remembers the page a document is on, for the next time it's opened. */
export function rememberPage(
  id: string,
  page: number,
  storage: Storage = localStorage,
): void {
  const list = readPositions(storage).filter((p) => p.id !== id);
  list.unshift({ id, page });
  try {
    storage.setItem(
      POSITIONS_KEY,
      JSON.stringify(list.slice(0, MAX_POSITIONS)),
    );
  } catch {
    // Storage full or blocked: it opens on page 1 next time
  }
}
