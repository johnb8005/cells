/** The browser side of the scanner: decoding photos and encoding pages. */
import {
  enhance,
  flatten,
  rotate,
  type Pixels,
  type Quad,
  type ScanFilter,
} from "./scanImage";
import { buildPdf, type PdfPage } from "./scanPdf";

/** Decode a photo, upright (EXIF), shrunk to fit within maxSide. */
export async function loadPixels(file: Blob, maxSide: number): Promise<Pixels> {
  const source = await decode(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source.image, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height);
    return { width, height, data: data.data };
  } finally {
    source.close();
  }
}

async function decode(file: Blob): Promise<{
  image: CanvasImageSource;
  width: number;
  height: number;
  close(): void;
}> {
  if (typeof createImageBitmap === "function") {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
    } catch {
      // Older engines don't know "from-image" (and turn photos upright anyway)
      bitmap = await createImageBitmap(file).catch(() => null);
    }
    if (bitmap) {
      const b = bitmap;
      return {
        image: b,
        width: b.width,
        height: b.height,
        close: () => b.close(),
      };
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("That file isn't a photo this browser can open");
  }
  return {
    image: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    close: () => URL.revokeObjectURL(url),
  };
}

/** Flatten, clean up and turn one page. */
export function processPage(
  pixels: Pixels,
  quad: Quad,
  turns: number,
  filter: ScanFilter,
  maxSide: number,
): Pixels {
  return rotate(enhance(flatten(pixels, quad, maxSide), filter), turns);
}

export function toCanvas(p: Pixels, canvas = document.createElement("canvas")) {
  canvas.width = p.width;
  canvas.height = p.height;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(p.width, p.height);
  image.data.set(p.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

async function toJpeg(p: Pixels, quality: number): Promise<Uint8Array> {
  const canvas = toCanvas(p);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  if (!blob) throw new Error("Couldn't encode the page");
  canvas.width = canvas.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

export interface ScanSource {
  file: Blob;
  quad: Quad;
  turns: number;
}

/** Long side of a saved page: about 200 dpi on A4. */
export const PAGE_MAX_SIDE = 2300;

/** Build the PDF from the photos, one page at a time to keep memory low. */
export async function makeScanPdf(
  pages: ScanSource[],
  filter: ScanFilter,
  title: string,
  onProgress?: (done: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const out: PdfPage[] = [];
  for (const page of pages) {
    // Let the progress paint between pages
    await new Promise((r) => setTimeout(r, 0));
    const photo = await loadPixels(page.file, PAGE_MAX_SIDE * 1.3);
    const result = processPage(
      photo,
      page.quad,
      page.turns,
      filter,
      PAGE_MAX_SIDE,
    );
    const jpeg = await toJpeg(result, filter === "bw" ? 0.9 : 0.82);
    out.push({ jpeg, width: result.width, height: result.height });
    onProgress?.(out.length);
  }
  return buildPdf(out, { title });
}

/** "Scan 2026-12-04 at 14.05" in local time. */
export function defaultScanName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `Scan ${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} at ${p(
    now.getHours(),
  )}.${p(now.getMinutes())}`;
}

/** The name with ".pdf" on the end, once. */
export function pdfFileName(name: string): string {
  const base = name.trim().replace(/[\\/:*?"<>|]+/g, "-") || defaultScanName();
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}
