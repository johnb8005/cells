import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Minus, Plus } from "lucide-react";
import { documentStore } from "./documentStore";
import { DEFAULT_PAGE_SETUP, PX_PER_CM, pageSize } from "./editor/pageSetup";
import {
  ZOOM_DEFAULT,
  ZOOM_PRESETS,
  fitPage,
  fitWidth,
  parseZoom,
  sliderToZoom,
  zoomIn,
  zoomOut,
  zoomStore,
  zoomToSlider,
} from "./editor/zoom";
import "./ZoomControl.css";

/** The current zoom level, in percent. */
export function useZoom(): number {
  return useSyncExternalStore(
    (listener) => zoomStore.subscribe(listener),
    () => zoomStore.get(),
  );
}

/** The page's size on paper, in CSS pixels at 100%. */
function pagePixels() {
  const size = pageSize(
    documentStore.getDocument().pageSetup ?? DEFAULT_PAGE_SETUP,
  );
  return { width: size.width * PX_PER_CM, height: size.height * PX_PER_CM };
}

/** The room the page has on screen (inside the scroller's padding). */
function roomForPage() {
  const scroller = document.querySelector<HTMLElement>(".doc-scroll");
  if (!scroller) return null;
  const style = getComputedStyle(scroller);
  const px = (v: string) => parseFloat(v) || 0;
  return {
    width:
      scroller.clientWidth - px(style.paddingLeft) - px(style.paddingRight),
    height:
      scroller.clientHeight - px(style.paddingTop) - px(style.paddingBottom),
  };
}

/** View > Zoom > Page width. */
export function zoomToPageWidth() {
  const room = roomForPage();
  if (room) zoomStore.set(fitWidth(room.width, pagePixels().width));
}

/** View > Zoom > One page. */
export function zoomToOnePage() {
  const room = roomForPage();
  if (room) zoomStore.set(fitPage(room, pagePixels()));
}

/**
 * Word's zoom slider, in the status bar: − and + step by 10%, the slider
 * has 100% in the middle, and the percentage opens a menu of levels, Page
 * width, One page and a box to type any level.
 */
export function ZoomControl() {
  const zoom = useZoom();
  const [menuOpen, setMenuOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    setTyped(String(zoomStore.get()));
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) =>
      e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const choose = (apply: () => void) => {
    apply();
    setMenuOpen(false);
  };

  return (
    <div className="zoom-control" ref={ref}>
      <button
        className="zoom-step"
        title="Zoom out"
        aria-label="Zoom out"
        onClick={() => zoomStore.set(zoomOut(zoom))}
      >
        <Minus size={12} />
      </button>
      <input
        className="zoom-slider"
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={zoomToSlider(zoom)}
        aria-label="Zoom"
        aria-valuetext={`${zoom}%`}
        onChange={(e) => zoomStore.set(sliderToZoom(Number(e.target.value)))}
        onDoubleClick={() => zoomStore.set(ZOOM_DEFAULT)}
        title="Zoom (double-click for 100%)"
      />
      <button
        className="zoom-step"
        title="Zoom in"
        aria-label="Zoom in"
        onClick={() => zoomStore.set(zoomIn(zoom))}
      >
        <Plus size={12} />
      </button>
      <button
        className="zoom-level"
        title="Zoom level"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
      >
        {zoom}%
      </button>
      {menuOpen && (
        <div className="zoom-menu" role="menu" aria-label="Zoom">
          {[...ZOOM_PRESETS].reverse().map((level) => (
            <button
              key={level}
              role="menuitemradio"
              aria-checked={zoom === level}
              className={zoom === level ? "on" : undefined}
              onClick={() => choose(() => zoomStore.set(level))}
            >
              {level}%
            </button>
          ))}
          <div className="zoom-menu-sep" />
          <button role="menuitem" onClick={() => choose(zoomToPageWidth)}>
            Page width
          </button>
          <button role="menuitem" onClick={() => choose(zoomToOnePage)}>
            One page
          </button>
          <div className="zoom-menu-sep" />
          <form
            className="zoom-custom"
            onSubmit={(e) => {
              e.preventDefault();
              const level = parseZoom(typed);
              if (level !== null) choose(() => zoomStore.set(level));
            }}
          >
            <label>
              Percent
              <input
                value={typed}
                inputMode="numeric"
                aria-label="Zoom percent"
                aria-invalid={parseZoom(typed) === null}
                onChange={(e) => setTyped(e.target.value)}
              />
            </label>
            <button type="submit">OK</button>
          </form>
        </div>
      )}
    </div>
  );
}
