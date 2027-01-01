// Printing: every page drawn as a picture at print resolution, put in a
// print-only part of the page, then the browser's print dialog. This works
// the same in browsers, the desktop app and the Android app, none of which
// can be relied on to print a PDF file by themselves.
import type { PdfDoc } from "./pdfDoc";

/** Dots per inch pages are drawn at for printing. */
const PRINT_DPI = 150;

export async function printDocument(
  doc: PdfDoc,
  rotation: number,
  onProgress: (done: number, total: number) => void,
): Promise<void> {
  const total = doc.numPages;
  const urls: string[] = [];
  const sheet = document.createElement("div");
  sheet.className = "rd-print";
  const style = document.createElement("style");
  try {
    let first: { width: number; height: number } | null = null;
    for (let n = 1; n <= total; n++) {
      const page = await doc.page(n);
      const turn = (page.rotate + rotation) % 360;
      const base = page.getViewport({ scale: 1, rotation: turn });
      first ??= base;
      const viewport = page.getViewport({
        scale: PRINT_DPI / 72,
        rotation: turn,
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport, intent: "print" }).promise;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92),
      );
      canvas.width = canvas.height = 0;
      if (!blob) throw new Error("Couldn't draw a page to print");
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      sheet.append(img);
      onProgress(n, total);
    }
    // Paper the way the first page is: tall or wide
    const landscape = first && first.width > first.height;
    style.textContent = `@page { margin: 0; size: ${landscape ? "landscape" : "portrait"}; }`;
    document.head.append(style);
    document.body.append(sheet);
    document.body.classList.add("rd-printing");
    await Promise.all(
      [...sheet.querySelectorAll("img")].map((img) =>
        img.decode().catch(() => {}),
      ),
    );
    // Some web views print after print() returns: tidy up once they're done
    const done = new Promise<void>((resolve) => {
      window.addEventListener("afterprint", () => resolve(), { once: true });
      setTimeout(resolve, 60_000);
    });
    window.print();
    await done;
  } finally {
    document.body.classList.remove("rd-printing");
    sheet.remove();
    style.remove();
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
}
