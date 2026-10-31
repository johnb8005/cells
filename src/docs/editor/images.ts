// Pictures in Letter documents: files are shrunk and embedded as data URLs
// (the document lives in browser storage, and Word export needs the bytes).

/** Width of the page's text area (A4, 2.5 cm margins) in CSS pixels. */
export const PAGE_CONTENT_WIDTH = 605;

/** Longest side kept for pasted or uploaded pictures. */
const MAX_SIDE = 1600;

export const IMAGE_ACCEPT =
  "image/png,image/jpeg,image/gif,image/webp,image/bmp";

export interface PreparedImage {
  src: string;
  /** Size to show it at: natural size, at most the page width. */
  width: number;
  height: number;
}

/** Display size: natural size, scaled down to fit the page width. */
export function fitToPage(
  naturalWidth: number,
  naturalHeight: number,
  maxWidth = PAGE_CONTENT_WIDTH,
): { width: number; height: number } {
  if (!naturalWidth || !naturalHeight)
    return { width: maxWidth, height: Math.round(maxWidth * 0.66) };
  const scale = Math.min(1, maxWidth / naturalWidth);
  return {
    width: Math.round(naturalWidth * scale),
    height: Math.round(naturalHeight * scale),
  };
}

/** Width and height for a new width, keeping the picture's proportions. */
export function resizeKeepingRatio(
  width: number,
  height: number,
  newWidth: number,
): { width: number; height: number } {
  const w = Math.max(16, Math.round(newWidth));
  return {
    width: w,
    height: Math.max(1, Math.round((height * w) / Math.max(1, width))),
  };
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("This picture can't be read."));
    img.src = src;
  });
}

/**
 * A picture file as an embeddable data URL: big photos are scaled down
 * and re-encoded (JPEG, or PNG when the file was a PNG, to keep
 * transparency); GIFs are kept as they are so animations survive.
 */
export async function prepareImageFile(file: Blob): Promise<PreparedImage> {
  if (!file.type.startsWith("image/")) throw new Error("Not a picture");
  const original = await readAsDataUrl(file);
  const img = await loadImage(original);
  const { naturalWidth: w, naturalHeight: h } = img;
  const keep =
    file.type === "image/gif" ||
    ((file.type === "image/png" || file.type === "image/jpeg") &&
      Math.max(w, h) <= MAX_SIDE &&
      file.size < 400_000);
  let src = original;
  if (!keep) {
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This picture can't be read.");
    const png = file.type === "image/png";
    if (!png) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    src = png
      ? canvas.toDataURL("image/png")
      : canvas.toDataURL("image/jpeg", 0.85);
  }
  return { src, ...fitToPage(w, h) };
}

export function imageHtml(image: PreparedImage, alt = ""): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<img src="${esc(image.src)}" alt="${esc(alt)}" width="${image.width}" height="${image.height}">`;
}

/** Picture files among a paste's or drop's items. */
export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  return Array.from(data.files).filter((f) => f.type.startsWith("image/"));
}
