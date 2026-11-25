// View > Zoom, like Word's zoom slider: how big the page is drawn on
// screen, from 10% to 500%. Zoom is a setting of this browser, not of the
// document, so it is kept in localStorage and never saved or shared, and
// printing is always at 100%.

export const ZOOM_MIN = 10;
export const ZOOM_MAX = 500;
export const ZOOM_DEFAULT = 100;

/** The levels in the zoom menu, like Word's Zoom dialog. */
export const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200] as const;

const STORAGE_KEY = "letters-zoom";

/** A zoom level rounded to a whole percent, within 10%–500%. */
export function clampZoom(percent: number): number {
  if (!Number.isFinite(percent)) return ZOOM_DEFAULT;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(percent)));
}

/**
 * The next level up (+ button, Ctrl+scroll): to the next multiple of 10,
 * like Word's slider.
 */
export function zoomIn(percent: number): number {
  return clampZoom(Math.floor(percent / 10) * 10 + 10);
}

/** The next level down, to the multiple of 10 below. */
export function zoomOut(percent: number): number {
  return clampZoom(Math.ceil(percent / 10) * 10 - 10);
}

/** What someone typed in the zoom box ("150", "150%", " 80 % "), or null. */
export function parseZoom(text: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*%?\s*$/.exec(text);
  if (!match) return null;
  const value = Number(match[1]!.replace(",", "."));
  return value > 0 ? clampZoom(value) : null;
}

/** Page width: the zoom at which the page just fills the width available. */
export function fitWidth(available: number, pageWidth: number): number {
  if (available <= 0 || pageWidth <= 0) return ZOOM_DEFAULT;
  return clampZoom(Math.floor((available / pageWidth) * 100));
}

/** One page: the zoom at which a whole page fits in the window. */
export function fitPage(
  available: { width: number; height: number },
  page: { width: number; height: number },
): number {
  return Math.min(
    fitWidth(available.width, page.width),
    fitWidth(available.height, page.height),
  );
}

/**
 * A slider position (0–100) for a zoom level, and back. Like Word's, the
 * middle of the slider is 100%: the left half runs 10–100%, the right half
 * 100–500%.
 */
export function zoomToSlider(percent: number): number {
  const z = clampZoom(percent);
  return z <= 100
    ? ((z - ZOOM_MIN) / (100 - ZOOM_MIN)) * 50
    : 50 + ((z - 100) / (ZOOM_MAX - 100)) * 50;
}

export function sliderToZoom(position: number): number {
  const p = Math.min(100, Math.max(0, position));
  // Snap to 100% near the middle, and to steps of 5% elsewhere
  if (Math.abs(p - 50) < 1.5) return 100;
  const z =
    p <= 50
      ? ZOOM_MIN + (p / 50) * (100 - ZOOM_MIN)
      : 100 + ((p - 50) / 50) * (ZOOM_MAX - 100);
  return clampZoom(Math.round(z / 5) * 5);
}

/**
 * How much an element is drawn bigger than its layout size (1 at 100%),
 * for code that turns screen positions into positions on the page.
 */
export function scaleOf(el: HTMLElement): number {
  const width = el.offsetWidth;
  if (!width) return 1;
  const scale = el.getBoundingClientRect().width / width;
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

// ---- The current zoom, shared by the page and the status bar ----

type Listener = (percent: number) => void;

function load(): number {
  try {
    const saved = Number(localStorage.getItem(STORAGE_KEY));
    return saved ? clampZoom(saved) : ZOOM_DEFAULT;
  } catch {
    return ZOOM_DEFAULT;
  }
}

let current = load();
const listeners = new Set<Listener>();

export const zoomStore = {
  get(): number {
    return current;
  },
  set(percent: number): void {
    const next = clampZoom(percent);
    if (next === current) return;
    current = next;
    try {
      if (next === ZOOM_DEFAULT) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      /* private mode: zoom just isn't remembered */
    }
    for (const listener of listeners) listener(next);
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Read localStorage again (tests, another tab). */
  reload(): void {
    this.set(load());
  },
};
