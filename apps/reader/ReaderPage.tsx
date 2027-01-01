import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PageViewport } from "pdfjs-dist";
import { loadPdfJs } from "@desk/platform/pdf/pdfjs";
import type { PdfDoc } from "./pdfDoc";
import {
  PDF_TO_CSS,
  canvasDensity,
  rotated,
  type PieceRange,
  type Size,
} from "./readerLogic";

// One page of the document: drawn on a canvas while it's on screen (or
// close), with the text laid over it invisibly so it can be selected and
// copied, the file's links, and the search hits on it highlighted.

interface LinkBox {
  left: number;
  top: number;
  width: number;
  height: number;
  url?: string;
  dest?: unknown;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PageProps {
  doc: PdfDoc;
  pageNumber: number;
  /** The page's size in points, as the file turns it. */
  size: Size;
  zoom: number;
  /** Turned by the reader, on top of the file's own turn. */
  rotation: number;
  /** The scrolling element the pages are in. */
  root: HTMLElement | null;
  /** The search hits on this page, each as the text pieces it covers. */
  matches: PieceRange[][];
  /** Which of `matches` is the one selected, or -1. */
  activeMatch: number;
  /** Changes each time the selected hit should be brought into view. */
  revealToken: number;
  onDestination: (dest: unknown) => void;
}

export function ReaderPage({
  doc,
  pageNumber,
  size,
  zoom,
  rotation,
  root,
  matches,
  activeMatch,
  revealToken,
  onDestination,
}: PageProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvasBox = useRef<HTMLDivElement>(null);
  const textBox = useRef<HTMLDivElement>(null);
  const textDivs = useRef<HTMLElement[]>([]);
  const activeRef = useRef<HTMLDivElement>(null);
  const revealed = useRef(-1);
  const [near, setNear] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [textReady, setTextReady] = useState(0);
  const [links, setLinks] = useState<LinkBox[]>([]);
  const [highlights, setHighlights] = useState<
    { rect: Rect; active: boolean }[]
  >([]);

  const shown = rotated(size, rotation);
  const scale = zoom * PDF_TO_CSS;
  const cssWidth = Math.floor(shown.width * scale);
  const cssHeight = Math.floor(shown.height * scale);

  // Drawn while within a screen or so of the view
  useEffect(() => {
    const el = box.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(
      ([entry]) => setNear(!!entry?.isIntersecting),
      { root, rootMargin: "150% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  // The picture, the text and the links
  useEffect(() => {
    const holder = canvasBox.current;
    const textHolder = textBox.current;
    if (!holder || !textHolder) return;
    if (!near) {
      // Far off screen: give the pixels back
      holder.replaceChildren();
      textHolder.replaceChildren();
      textDivs.current = [];
      setDrawn(false);
      setLinks([]);
      return;
    }
    let cancelled = false;
    let renderTask: { cancel(): void } | null = null;
    let textLayer: { cancel(): void } | null = null;
    (async () => {
      const [page, lib] = await Promise.all([
        doc.page(pageNumber),
        loadPdfJs(),
      ]);
      if (cancelled) return;
      const viewport: PageViewport = page.getViewport({
        scale,
        rotation: (page.rotate + rotation) % 360,
      });
      // A new canvas, swapped in once drawn: the old one (stretched) stays
      // up meanwhile, so zooming doesn't flash white
      const canvas = document.createElement("canvas");
      const density = canvasDensity(
        viewport.width,
        viewport.height,
        window.devicePixelRatio || 1,
      );
      canvas.width = Math.floor(viewport.width * density);
      canvas.height = Math.floor(viewport.height * density);
      canvas.setAttribute("aria-hidden", "true");
      const render = page.render({
        canvas,
        viewport,
        transform: density === 1 ? undefined : [density, 0, 0, density, 0, 0],
      });
      renderTask = render;
      await render.promise;
      if (cancelled) return;
      holder.replaceChildren(canvas);
      setDrawn(true);

      // Text to select and search, over the picture
      const text = await doc.text(pageNumber);
      if (cancelled) return;
      const layerDiv = document.createElement("div");
      layerDiv.className = "textLayer";
      const layer = new lib.TextLayer({
        textContentSource: text.content,
        container: layerDiv,
        viewport,
      });
      textLayer = layer;
      await layer.render();
      if (cancelled) return;
      textHolder.replaceChildren(layerDiv);
      textDivs.current = layer.textDivs as HTMLElement[];
      setTextReady((n) => n + 1);

      // The file's links
      const annotations = await page.getAnnotations({ intent: "display" });
      if (cancelled) return;
      const boxes: LinkBox[] = [];
      for (const a of annotations as {
        subtype?: string;
        rect?: number[];
        url?: string;
        unsafeUrl?: string;
        dest?: unknown;
      }[]) {
        if (a.subtype !== "Link" || !a.rect) continue;
        const url = a.url;
        if (!url && a.dest == null) continue;
        const [ax, ay, bx, by] = a.rect as [number, number, number, number];
        const [x1, y1] = viewport.convertToViewportPoint(ax, ay) as number[];
        const [x2, y2] = viewport.convertToViewportPoint(bx, by) as number[];
        boxes.push({
          left: Math.min(x1!, x2!),
          top: Math.min(y1!, y2!),
          width: Math.abs(x2! - x1!),
          height: Math.abs(y2! - y1!),
          url: url && /^(https?|mailto):/i.test(url) ? url : undefined,
          dest: url ? undefined : a.dest,
        });
      }
      setLinks(boxes.filter((b) => b.url || b.dest != null));
    })().catch(() => {
      // Cancelled, or a page pdf.js can't draw: it stays blank
    });
    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [doc, pageNumber, near, scale, rotation]);

  // Search hits, measured on the text once it's laid out
  useLayoutEffect(() => {
    const page = box.current;
    const divs = textDivs.current;
    if (!page || !divs.length || !matches.length) {
      setHighlights([]);
      return;
    }
    const origin = page.getBoundingClientRect();
    const found: { rect: Rect; active: boolean }[] = [];
    matches.forEach((ranges, m) => {
      for (const { piece, from, to } of ranges) {
        const node = divs[piece]?.firstChild;
        if (!node || node.nodeType !== Node.TEXT_NODE) continue;
        const length = node.textContent?.length ?? 0;
        const range = document.createRange();
        range.setStart(node, Math.min(from, length));
        range.setEnd(node, Math.min(to, length));
        for (const r of range.getClientRects()) {
          if (r.width === 0 && r.height === 0) continue;
          found.push({
            rect: {
              left: r.left - origin.left,
              top: r.top - origin.top,
              width: r.width,
              height: r.height,
            },
            active: m === activeMatch,
          });
        }
      }
    });
    setHighlights(found);
  }, [matches, activeMatch, textReady]);

  // The selected hit comes into view, once each time it's asked for (not
  // when the page is drawn again after scrolling back to it)
  useEffect(() => {
    if (activeMatch < 0 || revealed.current === revealToken) return;
    if (!activeRef.current) return;
    revealed.current = revealToken;
    activeRef.current.scrollIntoView({ block: "center", inline: "nearest" });
  }, [highlights, activeMatch, revealToken]);

  let firstActive = true;
  return (
    <div
      ref={box}
      className={`rd-page${drawn ? " is-drawn" : ""}`}
      style={
        {
          width: cssWidth,
          height: cssHeight,
          "--total-scale-factor": scale,
          "--scale-round-x": "1px",
          "--scale-round-y": "1px",
        } as React.CSSProperties
      }
      data-page={pageNumber}
      role="img"
      aria-roledescription="page"
      aria-label={`Page ${pageNumber}`}
    >
      <div ref={canvasBox} className="rd-canvas" />
      <div className="rd-highlights" aria-hidden>
        {highlights.map(({ rect, active }, i) => {
          const ref = active && firstActive ? activeRef : undefined;
          if (active) firstActive = false;
          return (
            <div
              key={i}
              ref={ref}
              className={`rd-hit${active ? " is-active" : ""}`}
              style={rect}
            />
          );
        })}
      </div>
      <div ref={textBox} className="rd-text" />
      <div className="rd-links">
        {links.map((link, i) =>
          link.url ? (
            <a
              key={i}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              title={link.url}
              style={{
                left: link.left,
                top: link.top,
                width: link.width,
                height: link.height,
              }}
            />
          ) : (
            <a
              key={i}
              href="#"
              title="Go to the place this link points at"
              onClick={(e) => {
                e.preventDefault();
                onDestination(link.dest);
              }}
              style={{
                left: link.left,
                top: link.top,
                width: link.width,
                height: link.height,
              }}
            />
          ),
        )}
      </div>
      {!drawn && <span className="rd-page-number">{pageNumber}</span>}
    </div>
  );
}

/** A small picture of a page, for the sidebar. */
export function ReaderThumb({
  doc,
  pageNumber,
  size,
  rotation,
  root,
  current,
  onSelect,
}: {
  doc: PdfDoc;
  pageNumber: number;
  size: Size;
  rotation: number;
  root: HTMLElement | null;
  current: boolean;
  onSelect: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const shown = rotated(size, rotation);
  const width = THUMB_WIDTH;
  const height = Math.round((shown.height / shown.width) * width);

  useEffect(() => {
    const el = button.current;
    if (!el || !root) return;
    const io = new IntersectionObserver(
      ([entry]) => setNear(!!entry?.isIntersecting),
      { root, rootMargin: "100% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    if (current)
      button.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    if (!near) {
      el.replaceChildren();
      return;
    }
    let cancelled = false;
    let task: { cancel(): void } | null = null;
    doc
      .page(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const base = page.getViewport({
          scale: 1,
          rotation: (page.rotate + rotation) % 360,
        });
        const density = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({
          scale: (width * density) / base.width,
          rotation: (page.rotate + rotation) % 360,
        });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const render = page.render({ canvas, viewport });
        task = render;
        return render.promise.then(() => {
          if (!cancelled) el.replaceChildren(canvas);
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, near, rotation, width]);

  return (
    <button
      ref={button}
      className={`rd-thumb${current ? " is-current" : ""}`}
      onClick={onSelect}
      aria-label={`Page ${pageNumber}`}
      aria-current={current ? "page" : undefined}
    >
      <div ref={holder} className="rd-thumb-img" style={{ width, height }} />
      <span className="rd-thumb-number">{pageNumber}</span>
    </button>
  );
}

const THUMB_WIDTH = 120;
