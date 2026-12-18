import React, { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

// PDF previews drawn by pdf.js, for browsers with no PDF viewer of their own:
// Android's web view (the Android app) and Chrome on Android show nothing in
// an <iframe> of a PDF. Elsewhere the preview keeps the browser's viewer.

/** Whether this browser shows PDFs itself (in an <iframe>). */
export function hasPdfViewer(): boolean {
  return (
    typeof navigator === "undefined" || navigator.pdfViewerEnabled !== false
  );
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;

/**
 * pdf.js, loaded on first use (it's a chunk of its own). Its parser runs on
 * the page, not in a worker: a preview is one document at a time, and the
 * bundle then needs no separate worker file.
 */
export function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= Promise.all([
    import("pdfjs-dist"),
    // @ts-expect-error: the worker build ships no types
    import("pdfjs-dist/build/pdf.worker.mjs"),
  ])
    .then(([lib, worker]) => {
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
      return lib as PdfJs;
    })
    .catch((e: unknown) => {
      pdfjs = null;
      throw e;
    });
  return pdfjs;
}

/** Pages shown at most; past that, Download has the whole file. */
export const PDF_PAGE_LIMIT = 300;
/** Pixel density pages are drawn at, at most (memory on phones). */
const MAX_SCALE = 2;

export function PdfPages({
  blob,
  name,
  fallback,
}: {
  blob: Blob;
  name: string;
  /** Shown when the PDF can't be read (damaged, password protected). */
  fallback: React.ReactNode;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let task: { destroy(): Promise<void> } | null = null;
    setDoc(null);
    setFailed(false);
    (async () => {
      const lib = await loadPdfJs();
      const data = new Uint8Array(await blob.arrayBuffer());
      if (cancelled) return;
      const loading = lib.getDocument({ data });
      task = loading;
      const opened = await loading.promise;
      if (!cancelled) setDoc(opened);
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      // Frees the document (and pdf.js's parser behind it)
      void task?.destroy();
    };
  }, [blob]);

  if (failed) return <>{fallback}</>;
  if (!doc)
    return (
      <div className="dr-pdf" aria-busy="true">
        <p className="dr-preview-note">Opening {name}…</p>
      </div>
    );
  const shown = Math.min(doc.numPages, PDF_PAGE_LIMIT);
  return (
    <div className="dr-pdf" aria-label={name}>
      {Array.from({ length: shown }, (_, i) => (
        <PdfPage key={i} doc={doc} pageNumber={i + 1} />
      ))}
      {doc.numPages > shown && (
        <p className="dr-preview-note">
          Showing the first {shown} of {doc.numPages} pages. Download the file
          to see all of it.
        </p>
      )}
    </div>
  );
}

/**
 * One page: sized from the start, drawn while it's on screen (or close) and
 * cleared once it's far away, so a long document doesn't hold every page.
 */
function PdfPage({
  doc,
  pageNumber,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState(1 / Math.SQRT2);
  const [visible, setVisible] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setVisible(!!entry?.isIntersecting),
      { rootMargin: "100% 0px" },
    );
    const ro = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry?.contentRect.width ?? 0)),
    );
    io.observe(el);
    ro.observe(el);
    return () => {
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    doc
      .getPage(pageNumber)
      .then((page) => {
        const { width: w, height: h } = page.getViewport({ scale: 1 });
        if (!cancelled && w > 0 && h > 0) setRatio(w / h);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [doc, pageNumber]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    if (!visible || width === 0) {
      // Far off screen: give the pixels back
      el.width = 0;
      el.height = 0;
      return;
    }
    let cancelled = false;
    let task: { cancel(): void } | null = null;
    doc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const density = Math.min(window.devicePixelRatio || 1, MAX_SCALE);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: (width * density) / base.width,
        });
        el.width = Math.floor(viewport.width);
        el.height = Math.floor(viewport.height);
        const render = page.render({ canvas: el, viewport });
        task = render;
        return render.promise;
      })
      .catch(() => {
        // Cancelled, or a page pdf.js can't draw: it stays blank
      });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, visible, width]);

  return (
    <div
      ref={box}
      className="dr-pdf-page"
      style={{ aspectRatio: String(ratio) }}
    >
      <canvas ref={canvas} aria-label={`Page ${pageNumber}`} />
    </div>
  );
}
