// An open PDF and what Reader keeps of it: its pages and their text, each
// fetched from pdf.js once, and the pages' sizes.
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
} from "pdfjs-dist";
import type { TextContent, TextItem } from "pdfjs-dist/types/src/display/api";
import { loadPdfJs } from "@desk/platform/pdf/pdfjs";
import {
  pageText,
  type PageText,
  type Size,
  type TextPiece,
} from "./readerLogic";

export interface PageTextInfo extends PageText {
  content: TextContent;
  pieces: TextPiece[];
}

export class PdfDoc {
  private pages = new Map<number, Promise<PDFPageProxy>>();
  private texts = new Map<number, Promise<PageTextInfo>>();

  constructor(
    readonly pdf: PDFDocumentProxy,
    /** Each page's size in points, as the file turns it. */
    readonly sizes: Size[],
    private task: PDFDocumentLoadingTask,
  ) {}

  get numPages(): number {
    return this.pdf.numPages;
  }

  page(n: number): Promise<PDFPageProxy> {
    let page = this.pages.get(n);
    if (!page) {
      page = this.pdf.getPage(n);
      this.pages.set(n, page);
    }
    return page;
  }

  /** The page's text, in the pieces pdf.js draws it in. */
  text(n: number): Promise<PageTextInfo> {
    let text = this.texts.get(n);
    if (!text) {
      text = this.page(n)
        .then((page) => page.getTextContent())
        .then((content) => {
          const pieces = content.items.filter(
            (item): item is TextItem => "str" in item,
          );
          return { content, pieces, ...pageText(pieces) };
        });
      text.catch(() => this.texts.delete(n));
      this.texts.set(n, text);
    }
    return text;
  }

  /** The page number a destination (from the outline or a link) points at. */
  async destinationPage(
    dest: unknown,
  ): Promise<{ page: number; top: number | null } | null> {
    try {
      const explicit =
        typeof dest === "string" ? await this.pdf.getDestination(dest) : dest;
      if (!Array.isArray(explicit) || explicit.length === 0) return null;
      const [ref, kind, ...args] = explicit as [
        unknown,
        { name?: string } | undefined,
        ...(number | null)[],
      ];
      const index =
        typeof ref === "number"
          ? ref
          : await this.pdf.getPageIndex(
              ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0],
            );
      // /XYZ left top zoom, /FitH top, /FitBH top: a spot on the page
      let top: number | null = null;
      if (kind?.name === "XYZ" && typeof args[1] === "number") top = args[1];
      else if (
        (kind?.name === "FitH" || kind?.name === "FitBH") &&
        typeof args[0] === "number"
      )
        top = args[0];
      return { page: index + 1, top };
    } catch {
      return null;
    }
  }

  destroy(): void {
    // Frees the document (and pdf.js's parser behind it)
    void this.task.destroy();
  }
}

/** Thrown while a PDF needs its password; `retry` tries another one. */
export interface PasswordRequest {
  /** The password given was wrong (not the first ask). */
  wrong: boolean;
  submit(password: string): void;
  cancel(): void;
}

/**
 * Opens a PDF. `onPassword` is called when the file is locked with a
 * password, and again when the one given is wrong.
 */
export async function openPdf(
  data: Uint8Array,
  onPassword: (request: PasswordRequest) => void,
): Promise<{ doc: PdfDoc; task: PDFDocumentLoadingTask }> {
  const lib = await loadPdfJs();
  const task = lib.getDocument({
    // pdf.js may take the buffer over: give it a copy
    data: data.slice(),
    // Fonts drawn from the file itself, not from the system's
    disableFontFace: false,
  });
  task.onPassword = (update: (password: string) => void, reason: number) => {
    onPassword({
      wrong: reason === lib.PasswordResponses.INCORRECT_PASSWORD,
      submit: update,
      cancel: () => void task.destroy(),
    });
  };
  const pdf = await task.promise;
  const first = await pdf.getPage(1);
  const { width, height } = first.getViewport({ scale: 1 });
  const sizes: Size[] = Array.from({ length: pdf.numPages }, () => ({
    width,
    height,
  }));
  const doc = new PdfDoc(pdf, sizes, task);
  return { doc, task };
}

/**
 * Reads every page's size (they can differ), calling `onSizes` as they come
 * in. Stops when `signal` aborts.
 */
export async function readPageSizes(
  doc: PdfDoc,
  onSizes: (sizes: Size[]) => void,
  signal: AbortSignal,
): Promise<void> {
  const sizes = [...doc.sizes];
  let changed = false;
  for (let n = 2; n <= doc.numPages; n++) {
    if (signal.aborted) return;
    const page = await doc.page(n).catch(() => null);
    if (!page) continue;
    const { width, height } = page.getViewport({ scale: 1 });
    const old = sizes[n - 1]!;
    if (old.width !== width || old.height !== height) {
      sizes[n - 1] = { width, height };
      changed = true;
    }
    // Hand them over now and then, not for every page
    if (changed && (n % 50 === 0 || n === doc.numPages)) {
      onSizes([...sizes]);
      changed = false;
    }
  }
  if (changed && !signal.aborted) onSizes([...sizes]);
}
