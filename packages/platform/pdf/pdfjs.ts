// pdf.js, shared by the apps that draw PDFs: Drawers' preview and Reader.

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;

/**
 * pdf.js, loaded on first use (it's a chunk of its own). Its parser runs on
 * the page, not in a worker: one document at a time, and the bundle then
 * needs no separate worker file.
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
