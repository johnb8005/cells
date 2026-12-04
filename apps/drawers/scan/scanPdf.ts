/**
 * A small PDF writer for scanned pages: one JPEG per page, each page sized to
 * A4 width with the height following the scan, so nothing is cropped or
 * stretched. JPEGs go in as they are (DCTDecode), so no PDF library is needed.
 */

export interface PdfPage {
  /** A baseline JPEG, as browsers' canvas.toBlob("image/jpeg") makes them. */
  jpeg: Uint8Array;
  /** The JPEG's size in pixels. */
  width: number;
  height: number;
}

/** A4 is 595.28 × 841.89 points. */
export const A4_WIDTH_PT = 595.28;

const encoder = new TextEncoder();

export function buildPdf(
  pages: PdfPage[],
  info: { title?: string; date?: Date } = {},
): Uint8Array<ArrayBuffer> {
  if (!pages.length) throw new Error("A PDF needs at least one page");
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string | (string | Uint8Array)[]) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    for (const part of Array.isArray(body) ? body : [body]) push(part);
    push("\nendobj\n");
  };

  // The binary comment tells tools the file holds binary data
  push("%PDF-1.4\n%");
  push(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // 1 catalog, 2 page tree, 3 info, then page, content and image per page
  const pageIds = pages.map((_, i) => 4 + i * 3);
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(
    2,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
  );
  const date = pdfDate(info.date ?? new Date());
  object(
    3,
    `<< /Producer (Desk Drawers) /CreationDate (${date})${
      info.title ? ` /Title ${pdfText(info.title)}` : ""
    } >>`,
  );

  pages.forEach((page, i) => {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const w = round(A4_WIDTH_PT);
    const h = round((A4_WIDTH_PT * page.height) / page.width);
    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(
      contentId,
      `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    );
    object(imageId, [
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg,
      "\nendstream",
    ]);
  });

  const count = 4 + pages.length * 3;
  const xref = length;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++)
    push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(
    `trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );

  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

function round(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** D:YYYYMMDDHHmmSSZ */
function pdfDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(
    d.getUTCHours(),
  )}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

/** A text string as UTF-16BE hex, which takes any character. */
function pdfText(text: string): string {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++)
    hex += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}
