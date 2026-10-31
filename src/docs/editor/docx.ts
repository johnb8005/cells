// Word (.docx) export and import for Letter.
//
// Export walks the editor's HTML and builds a docx document with the same
// structure: styles, headings, bold/italic/underline/strike, colours,
// highlights, fonts and sizes, links, lists (nested, numbered lists restart
// per list), task lists, quotes, code blocks, tables, images, alignment,
// indentation, line spacing and page breaks.
// Import goes through mammoth to HTML and is then cleaned like a paste.

import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  PageBreak,
  Paragraph,
  ShadingType,
  Tab,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IRunOptions,
  type ParagraphChild,
} from "docx";
import { BLOCK_TAGS, sanitizeHtml } from "./html";

type Block = Paragraph | Table;

interface RunFormat {
  bold?: boolean;
  italics?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  highlight?: string;
  size?: number; // half-points
  font?: string;
  superScript?: boolean;
  subScript?: boolean;
  link?: string;
}

interface ParagraphProps {
  heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel];
  alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
  indentLeft?: number; // twips
  lineSpacing?: number; // 240 = single
  bullet?: number;
  numbering?: { level: number; instance: number };
  quote?: boolean;
  code?: boolean;
  runFormat?: RunFormat;
}

/** Usable width of an A4 page with 2.5 cm margins, in CSS pixels. */
const MAX_IMAGE_WIDTH = 605;

const NAMED_COLORS: Record<string, string> = {
  black: "000000",
  white: "FFFFFF",
  red: "FF0000",
  green: "008000",
  blue: "0000FF",
  yellow: "FFFF00",
  orange: "FFA500",
  purple: "800080",
  gray: "808080",
  grey: "808080",
};

/** CSS colour to RRGGBB, or undefined for transparent / unknown. */
export function cssColorToHex(
  value: string | null | undefined,
): string | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  if (v === "transparent" || v === "inherit" || v === "initial")
    return undefined;
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m)
    return m[1]!
      .split("")
      .map((c) => c + c)
      .join("")
      .toUpperCase();
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return m[1]!.toUpperCase();
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(
    v,
  );
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return undefined;
    return [m[1], m[2], m[3]]
      .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
  }
  return NAMED_COLORS[v];
}

const KEYWORD_SIZES: Record<string, number> = {
  "xx-small": 7,
  "x-small": 7.5,
  small: 10,
  medium: 12,
  large: 13.5,
  "x-large": 18,
  "xx-large": 24,
  "xxx-large": 36,
};

/** CSS font-size to points (relative sizes are ignored). */
export function cssSizeToPt(
  value: string | null | undefined,
): number | undefined {
  if (!value) return undefined;
  const v = value.trim().toLowerCase();
  if (KEYWORD_SIZES[v]) return KEYWORD_SIZES[v];
  const m = /^([\d.]+)(pt|px)$/.exec(v);
  if (!m) return undefined;
  const n = parseFloat(m[1]!);
  return m[2] === "pt" ? n : Math.round(n * 0.75 * 2) / 2;
}

function firstFont(value: string): string | undefined {
  const f = value
    .split(",")[0]
    ?.trim()
    .replace(/^["']|["']$/g, "");
  if (
    !f ||
    /^(-apple-system|blinkmacsystemfont|system-ui|sans-serif|serif|monospace)$/i.test(
      f,
    )
  )
    return undefined;
  return f;
}

function styleOf(el: Element, prop: string): string | undefined {
  return (el as HTMLElement).style?.getPropertyValue(prop) || undefined;
}

function inlineFormat(el: Element, base: RunFormat): RunFormat {
  const f: RunFormat = { ...base };
  switch (el.tagName) {
    case "B":
    case "STRONG":
      f.bold = true;
      break;
    case "I":
    case "EM":
      f.italics = true;
      break;
    case "U":
      f.underline = true;
      break;
    case "S":
    case "DEL":
    case "STRIKE":
      f.strike = true;
      break;
    case "SUP":
      f.superScript = true;
      break;
    case "SUB":
      f.subScript = true;
      break;
    case "CODE":
      f.font = "Courier New";
      break;
    case "MARK":
      f.highlight = "FFFF00";
      break;
    case "A":
      f.link = el.getAttribute("href") || undefined;
      break;
  }
  const weight = styleOf(el, "font-weight");
  if (weight)
    f.bold = weight === "bold" || weight === "bolder" || Number(weight) >= 600;
  const fontStyle = styleOf(el, "font-style");
  if (fontStyle) f.italics = fontStyle === "italic" || fontStyle === "oblique";
  const deco =
    styleOf(el, "text-decoration-line") || styleOf(el, "text-decoration");
  if (deco) {
    if (deco.includes("underline")) f.underline = true;
    if (deco.includes("line-through")) f.strike = true;
  }
  const color = cssColorToHex(styleOf(el, "color"));
  if (color) f.color = color;
  const bg = cssColorToHex(styleOf(el, "background-color"));
  if (bg) f.highlight = bg;
  const size = cssSizeToPt(styleOf(el, "font-size"));
  if (size) f.size = Math.round(size * 2);
  const family = styleOf(el, "font-family");
  if (family) f.font = firstFont(family) ?? f.font;
  return f;
}

function runOptions(f: RunFormat): IRunOptions {
  return {
    bold: f.bold,
    italics: f.italics,
    underline: f.underline ? {} : undefined,
    strike: f.strike,
    color: f.color ?? (f.link ? "1155CC" : undefined),
    shading: f.highlight
      ? { type: ShadingType.CLEAR, fill: f.highlight, color: "auto" }
      : undefined,
    size: f.size,
    font: f.font,
    superScript: f.superScript,
    subScript: f.subScript,
  };
}

function textRun(text: string, f: RunFormat): TextRun {
  const opts = runOptions(f.link ? { ...f, underline: true } : f);
  if (!text.includes("\t")) return new TextRun({ ...opts, text });
  const children: (string | Tab)[] = [];
  text.split("\t").forEach((part, i) => {
    if (i) children.push(new Tab());
    if (part) children.push(part);
  });
  return new TextRun({ ...opts, children });
}

// ---------- images ----------

type ImageType = "png" | "jpg" | "gif" | "bmp";

export function imageSize(
  bytes: Uint8Array,
): { width: number; height: number } | null {
  const u16 = (i: number) => (bytes[i]! << 8) | bytes[i + 1]!;
  const u32 = (i: number) =>
    ((bytes[i]! << 24) |
      (bytes[i + 1]! << 16) |
      (bytes[i + 2]! << 8) |
      bytes[i + 3]!) >>>
    0;
  // PNG
  if (bytes[0] === 0x89 && bytes[1] === 0x50)
    return { width: u32(16), height: u32(20) };
  // GIF
  if (bytes[0] === 0x47 && bytes[1] === 0x49)
    return {
      width: bytes[6]! | (bytes[7]! << 8),
      height: bytes[8]! | (bytes[9]! << 8),
    };
  // BMP
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const le = (i: number) =>
      bytes[i]! |
      (bytes[i + 1]! << 8) |
      (bytes[i + 2]! << 16) |
      (bytes[i + 3]! << 24);
    return { width: le(18), height: Math.abs(le(22)) };
  }
  // JPEG: find a start-of-frame marker
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1]!;
      const len = u16(i + 2);
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        ![0xc4, 0xc8, 0xcc].includes(marker)
      )
        return { width: u16(i + 7), height: u16(i + 5) };
      i += 2 + len;
    }
  }
  return null;
}

function imageType(mime: string, bytes: Uint8Array): ImageType | null {
  if (/png/.test(mime) || bytes[0] === 0x89) return "png";
  if (/jpe?g/.test(mime) || (bytes[0] === 0xff && bytes[1] === 0xd8))
    return "jpg";
  if (/gif/.test(mime) || bytes[0] === 0x47) return "gif";
  if (/bmp/.test(mime) || (bytes[0] === 0x42 && bytes[1] === 0x4d))
    return "bmp";
  return null;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function loadImage(
  src: string,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src);
  if (m) {
    const bytes = m[2]
      ? base64ToBytes(m[3]!)
      : new TextEncoder().encode(decodeURIComponent(m[3]!));
    return { bytes, mime: m[1]! };
  }
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      mime: res.headers.get("content-type") || "",
    };
  } catch {
    return null; // cross-origin images without CORS can't be embedded
  }
}

// ---------- walking the HTML ----------

class Builder {
  blocks: Block[] = [];
  private listInstance = 0;
  private images = new Map<string, Awaited<ReturnType<typeof loadImage>>>();

  constructor(private root: HTMLElement) {}

  async preloadImages() {
    const srcs = new Set(
      Array.from(this.root.querySelectorAll("img"))
        .map((img) => img.getAttribute("src"))
        .filter((s): s is string => !!s),
    );
    await Promise.all(
      Array.from(srcs).map(async (src) =>
        this.images.set(src, await loadImage(src)),
      ),
    );
  }

  private imageRun(img: HTMLImageElement): ParagraphChild | null {
    const src = img.getAttribute("src");
    const loaded = src ? this.images.get(src) : null;
    if (!loaded) return null;
    const type = imageType(loaded.mime, loaded.bytes);
    if (!type) return null;
    const natural = imageSize(loaded.bytes) ?? { width: 300, height: 200 };
    const attrW = parseFloat(
      img.getAttribute("width") || styleOf(img, "width") || "",
    );
    const attrH = parseFloat(img.getAttribute("height") || "");
    let width = attrW > 0 ? attrW : natural.width;
    let height =
      attrH > 0 ? attrH : (width * natural.height) / Math.max(1, natural.width);
    const pct = /([\d.]+)%/.exec(styleOf(img, "width") || "");
    if (pct) {
      width = (MAX_IMAGE_WIDTH * parseFloat(pct[1]!)) / 100;
      height = (width * natural.height) / Math.max(1, natural.width);
    }
    if (width > MAX_IMAGE_WIDTH) {
      height = (height * MAX_IMAGE_WIDTH) / width;
      width = MAX_IMAGE_WIDTH;
    }
    return new ImageRun({
      type,
      data: loaded.bytes,
      transformation: { width: Math.round(width), height: Math.round(height) },
      altText: img.alt
        ? { name: img.alt, description: img.alt, title: img.alt }
        : undefined,
    } as any);
  }

  /** Runs for the inline content of a node. */
  private inline(node: Node, f: RunFormat, out: ParagraphChild[]) {
    if (node.nodeType === 3) {
      const text = (node as Text).data;
      if (text) out.push(textRun(text, f));
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.tagName === "BR") {
      out.push(new TextRun({ break: 1 }));
      return;
    }
    if (el.tagName === "IMG") {
      const run = this.imageRun(el as HTMLImageElement);
      if (run) out.push(run);
      else if ((el as HTMLImageElement).alt)
        out.push(textRun(`[${(el as HTMLImageElement).alt}]`, f));
      return;
    }
    if (el.tagName === "INPUT") {
      if ((el as HTMLInputElement).type === "checkbox")
        out.push(textRun(el.hasAttribute("checked") ? "☑ " : "☐ ", f));
      return;
    }
    const nf = inlineFormat(el, f);
    if (el.tagName === "A" && nf.link) {
      const children: ParagraphChild[] = [];
      el.childNodes.forEach((c) => this.inline(c, nf, children));
      out.push(
        new ExternalHyperlink({ link: nf.link, children: children as any }),
      );
      return;
    }
    el.childNodes.forEach((c) => this.inline(c, nf, out));
  }

  private paragraphProps(
    el: Element | null,
    base: ParagraphProps,
  ): ParagraphProps {
    const p: ParagraphProps = { ...base };
    if (!el) return p;
    const align = (
      styleOf(el, "text-align") ||
      el.getAttribute("align") ||
      ""
    ).toLowerCase();
    if (align === "center") p.alignment = AlignmentType.CENTER;
    else if (align === "right") p.alignment = AlignmentType.RIGHT;
    else if (align === "justify") p.alignment = AlignmentType.JUSTIFIED;
    else if (align === "left") p.alignment = AlignmentType.LEFT;
    const margin = styleOf(el, "margin-left");
    if (margin) {
      const px = parseFloat(margin) * (margin.endsWith("pt") ? 4 / 3 : 1);
      if (px > 0) p.indentLeft = (p.indentLeft ?? 0) + Math.round(px * 15);
    }
    const lh = styleOf(el, "line-height");
    if (lh && /^[\d.]+$/.test(lh))
      p.lineSpacing = Math.round(parseFloat(lh) * 240);
    return p;
  }

  private makeParagraph(
    children: ParagraphChild[],
    p: ParagraphProps,
  ): Paragraph {
    return new Paragraph({
      children,
      heading: p.heading,
      alignment: p.alignment,
      indent: p.indentLeft ? { left: p.indentLeft } : undefined,
      spacing: p.lineSpacing ? { line: p.lineSpacing } : undefined,
      bullet: p.bullet !== undefined ? { level: p.bullet } : undefined,
      numbering: p.numbering
        ? {
            reference: "letter-ordered",
            level: p.numbering.level,
            instance: p.numbering.instance,
          }
        : undefined,
      border: p.quote
        ? {
            left: {
              style: BorderStyle.SINGLE,
              size: 12,
              color: "DADCE0",
              space: 8,
            },
          }
        : undefined,
      shading: p.code
        ? { type: ShadingType.CLEAR, fill: "F4F4F4", color: "auto" }
        : undefined,
    });
  }

  /** One paragraph from an element's inline content. */
  private paragraphFrom(el: Element, p: ParagraphProps) {
    const children: ParagraphChild[] = [];
    const f = {
      ...(p.runFormat ?? {}),
      ...inlineFormat(el, p.runFormat ?? {}),
    };
    el.childNodes.forEach((c) => this.inline(c, f, children));
    this.blocks.push(this.makeParagraph(children, p));
  }

  /** Walk block-level children of a container. */
  walk(container: Element, base: ParagraphProps) {
    let pending: Node[] = [];
    const flush = () => {
      if (!pending.length) return;
      const children: ParagraphChild[] = [];
      for (const n of pending) this.inline(n, base.runFormat ?? {}, children);
      pending = [];
      if (children.length) this.blocks.push(this.makeParagraph(children, base));
    };
    container.childNodes.forEach((node) => {
      if (node.nodeType === 1 && BLOCK_TAGS.has(node.nodeName)) {
        flush();
        this.block(node as HTMLElement, base);
      } else if (
        node.nodeType === 1 ||
        (node.nodeType === 3 && (node as Text).data.trim())
      ) {
        pending.push(node);
      }
    });
    flush();
  }

  private block(el: HTMLElement, base: ParagraphProps) {
    const p = this.paragraphProps(el, base);
    switch (el.tagName) {
      case "H1":
      case "H2":
      case "H3":
      case "H4":
      case "H5":
      case "H6": {
        const levels = [
          HeadingLevel.HEADING_1,
          HeadingLevel.HEADING_2,
          HeadingLevel.HEADING_3,
          HeadingLevel.HEADING_4,
          HeadingLevel.HEADING_5,
          HeadingLevel.HEADING_6,
        ];
        this.paragraphFrom(el, {
          ...p,
          heading: levels[Number(el.tagName[1]) - 1],
        });
        return;
      }
      case "P":
        if (el.classList.contains("doc-title")) {
          this.paragraphFrom(el, { ...p, heading: HeadingLevel.TITLE });
          return;
        }
        if (el.classList.contains("doc-subtitle")) {
          this.paragraphFrom(el, {
            ...p,
            runFormat: { ...p.runFormat, size: 30, color: "5F6368" },
          });
          return;
        }
        if (this.hasBlockChildren(el)) this.walk(el, p);
        else this.paragraphFrom(el, p);
        return;
      case "DIV":
        if (el.classList.contains("page-break")) {
          this.blocks.push(new Paragraph({ children: [new PageBreak()] }));
          return;
        }
        if (this.hasBlockChildren(el)) this.walk(el, p);
        else this.paragraphFrom(el, p);
        return;
      case "BLOCKQUOTE":
        this.walk(el, {
          ...p,
          quote: true,
          indentLeft: (p.indentLeft ?? 0) + 360,
          runFormat: { ...p.runFormat, color: "5F6368" },
        });
        return;
      case "PRE":
        // Each source line is its own line in one shaded paragraph
        this.blocks.push(
          this.makeParagraph(
            (el.textContent || "")
              .replace(/\n$/, "")
              .split("\n")
              .map(
                (line, i) =>
                  new TextRun({
                    text: line,
                    font: "Courier New",
                    size: 20,
                    break: i ? 1 : 0,
                  }),
              ),
            { ...p, code: true },
          ),
        );
        return;
      case "HR":
        this.blocks.push(
          new Paragraph({
            children: [],
            border: {
              bottom: {
                style: BorderStyle.SINGLE,
                size: 6,
                color: "BDC1C6",
                space: 1,
              },
            },
          }),
        );
        return;
      case "UL":
      case "OL":
        this.list(el, p, 0);
        return;
      case "TABLE":
        this.table(el);
        return;
      case "LI":
        this.list(el.parentElement ?? el, p, 0);
        return;
      default:
        this.walk(el, p);
    }
  }

  private hasBlockChildren(el: Element) {
    return Array.from(el.children).some((c) => BLOCK_TAGS.has(c.tagName));
  }

  private list(listEl: Element, base: ParagraphProps, level: number) {
    const ordered = listEl.tagName === "OL";
    const task = listEl.classList.contains("task-list");
    const instance = ++this.listInstance;
    for (const li of Array.from(listEl.children)) {
      if (li.tagName !== "LI") continue;
      const itemProps: ParagraphProps = {
        ...this.paragraphProps(li, base),
        bullet: undefined,
        numbering: undefined,
      };
      if (task)
        itemProps.indentLeft = (itemProps.indentLeft ?? 0) + 360 * (level + 1);
      else if (ordered) itemProps.numbering = { level, instance };
      else itemProps.bullet = level;

      const inlineNodes: Node[] = [];
      let first = true;
      const flushItem = () => {
        if (!inlineNodes.length && !first) return;
        const children: ParagraphChild[] = [];
        for (const n of inlineNodes)
          this.inline(n, base.runFormat ?? {}, children);
        inlineNodes.length = 0;
        const props = first
          ? itemProps
          : {
              ...itemProps,
              bullet: undefined,
              numbering: undefined,
              indentLeft: (itemProps.indentLeft ?? 0) + 720 * (level + 1),
            };
        this.blocks.push(this.makeParagraph(children, props));
        first = false;
      };
      li.childNodes.forEach((child) => {
        if (child.nodeName === "UL" || child.nodeName === "OL") {
          flushItem();
          this.list(child as Element, base, level + 1);
        } else if (child.nodeType === 1 && BLOCK_TAGS.has(child.nodeName)) {
          // loose lists: <li><p>…</p></li>
          inlineNodes.push(...Array.from(child.childNodes));
          flushItem();
        } else {
          inlineNodes.push(child);
        }
      });
      if (inlineNodes.length || first) flushItem();
    }
  }

  private table(tableEl: HTMLElement) {
    const rows: TableRow[] = [];
    const trs = Array.from(tableEl.querySelectorAll("tr")).filter(
      (tr) => tr.closest("table") === tableEl,
    );
    for (const tr of trs) {
      const cells: TableCell[] = [];
      const isHeader = tr.parentElement?.tagName === "THEAD";
      for (const cell of Array.from(tr.children)) {
        if (cell.tagName !== "TD" && cell.tagName !== "TH") continue;
        const inner = new Builder(cell as HTMLElement);
        inner.images = this.images;
        inner.listInstance = this.listInstance;
        inner.walk(cell, {
          runFormat: cell.tagName === "TH" ? { bold: true } : {},
        });
        this.listInstance = inner.listInstance;
        const bg = cssColorToHex(styleOf(cell, "background-color"));
        cells.push(
          new TableCell({
            children: inner.blocks.length
              ? inner.blocks
              : [new Paragraph({ children: [] })],
            columnSpan: Number(cell.getAttribute("colspan")) || undefined,
            rowSpan: Number(cell.getAttribute("rowspan")) || undefined,
            shading: bg
              ? { type: ShadingType.CLEAR, fill: bg, color: "auto" }
              : undefined,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
          }),
        );
      }
      if (cells.length)
        rows.push(
          new TableRow({ children: cells, tableHeader: isHeader || undefined }),
        );
    }
    if (rows.length)
      this.blocks.push(
        new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }),
      );
    // Word needs a paragraph between consecutive tables, and after a last one
    const next = tableEl.nextElementSibling;
    if (!next || next.tagName === "TABLE")
      this.blocks.push(new Paragraph({ children: [] }));
  }
}

/** Build a Word document from editor HTML. */
export async function htmlToDocx(
  html: string,
  title: string,
): Promise<Document> {
  const parsed = new DOMParser().parseFromString(
    `<body>${html}</body>`,
    "text/html",
  );
  const builder = new Builder(parsed.body);
  await builder.preloadImages();
  builder.walk(parsed.body, {});
  return new Document({
    title,
    creator: "Letters",
    // Same look as the editor (DocumentEditor.css): Arial 11pt, 1.15 lines
    styles: {
      default: {
        document: {
          run: { font: "Arial", size: 22, color: "202124" },
          paragraph: { spacing: { after: 160, line: 276 } },
        },
        title: { run: { font: "Arial", size: 52, color: "202124" } },
        heading1: {
          run: { font: "Arial", size: 40, bold: true, color: "202124" },
          paragraph: { spacing: { before: 400, after: 120 } },
        },
        heading2: {
          run: { font: "Arial", size: 32, bold: true, color: "202124" },
          paragraph: { spacing: { before: 360, after: 120 } },
        },
        heading3: {
          run: { font: "Arial", size: 28, bold: true, color: "434343" },
          paragraph: { spacing: { before: 320, after: 80 } },
        },
        heading4: {
          run: { font: "Arial", size: 24, bold: true, color: "666666" },
          paragraph: { spacing: { before: 280, after: 80 } },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: "letter-ordered",
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: [
              LevelFormat.DECIMAL,
              LevelFormat.LOWER_LETTER,
              LevelFormat.LOWER_ROMAN,
            ][level % 3]!,
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: {
              paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } },
            },
          })),
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 1417, bottom: 1417, left: 1417, right: 1417 }, // 2.5 cm
          },
        },
        children: builder.blocks.length
          ? builder.blocks
          : [new Paragraph({ children: [] })],
      },
    ],
  });
}

/** Read a .docx file into editor HTML (formatting, lists, tables, images). */
export async function docxToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.convertToHtml(
    // the browser build reads arrayBuffer, the Node build (tests) buffer
    {
      arrayBuffer,
      buffer:
        typeof Buffer !== "undefined" ? Buffer.from(arrayBuffer) : undefined,
    } as any,
    {
      styleMap: [
        "p[style-name='Title'] => p.doc-title:fresh",
        "p[style-name='Subtitle'] => p.doc-subtitle:fresh",
        "u => u",
        "strike => s",
      ],
    } as any,
  );
  return sanitizeHtml(result.value);
}
