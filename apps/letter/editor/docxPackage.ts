// Tidy a .docx before mammoth reads it. Word shows these files one way and
// mammoth, left alone, another:
//
// - Numbered headings, the way contracts number their clauses (1. / 1.1 /
//   a.), either from the paragraph or from the heading style. Mammoth
//   drops the numbers of any paragraph it maps to a heading, so a contract
//   lost every clause number. The numbers are written into the text, as
//   Word shows them.
// - Paragraphs in a heading style whose own formatting makes them body text
//   (not bold, no bigger than normal text): Google Docs exports each clause
//   of a contract like that. They became huge bold headings; they are read
//   as ordinary paragraphs.
// - Table rows marked <w:tblHeader w:val="0"/> ("not a header row", which
//   Google Docs writes on every row): mammoth took them all as header rows,
//   so every cell of every table came out bold.
// - House paragraph styles ("OA Title", "Company Heading" …), which
//   mammoth reads as plain paragraphs: an offer letter lost its title and
//   headings. A style Word treats as a heading (an outline level) or that
//   looks like one (bigger, or bold and bigger, than body text) maps to a
//   heading or the title.
// - Numbered paragraphs with body text between them (1. Position … text …
//   2. Schedule …). Mammoth starts a new list after each, so every item
//   read "1.". Each list paragraph gets a marker with its number and style
//   from Word's list definition, which the import turns into the list's
//   start and marker style.
// - Paragraph alignment and spacing, which mammoth drops: centred figures,
//   justified text, and paragraphs with no space after them (old Word
//   documents), whose tables of figures only line up row by row then. Each
//   paragraph gets a marker with them, which the import turns into styles.
//   The marker also keeps empty paragraphs, the blank lines Word shows.
// - The Title style set to small bold text, as old templates do: it stays
//   a bold line instead of becoming a 26pt title.
//
// Only document.xml is rewritten.

import JSZip from "jszip";

const ON = (val: string | undefined) =>
  val === undefined || !/^(0|false|off|none)$/i.test(val);

function attrOf(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1];
}

/** The first <w:tag …> (or <w:tag/>) element in `xml`, as written. */
function first(xml: string, tag: string): string | undefined {
  return new RegExp(`<w:${tag}(?=[\\s/>])[^>]*>`).exec(xml)?.[0];
}

/** An element's inner XML: <w:tag …>inner</w:tag>. */
function inner(xml: string, tag: string): string | undefined {
  return new RegExp(`<w:${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</w:${tag}>`).exec(
    xml,
  )?.[1];
}

const val = (el: string | undefined) => (el ? attrOf(el, "w:val") : undefined);

/** Bold (true/false) as a run's properties set it, or undefined. */
function boldOf(rPr: string | undefined): boolean | undefined {
  const b = rPr && first(rPr, "b");
  return b ? ON(val(b)) : undefined;
}

/** Italic (true/false) as a run's properties set it, or undefined. */
function italicOf(rPr: string | undefined): boolean | undefined {
  const i = rPr && first(rPr, "i");
  return i ? ON(val(i)) : undefined;
}

/** Capitals as a run's properties set them: all, small, none or undefined. */
function capsOf(rPr: string | undefined): "all" | "small" | "none" | undefined {
  const caps = rPr && first(rPr, "caps");
  if (caps && ON(val(caps))) return "all";
  const small = rPr && first(rPr, "smallCaps");
  if (small && ON(val(small))) return "small";
  return caps || small ? "none" : undefined;
}

/** Font size in half-points as a run's properties set it, or undefined. */
function sizeOf(rPr: string | undefined): number | undefined {
  const sz = rPr && first(rPr, "sz");
  const v = val(sz);
  return v ? Number(v) : undefined;
}

/** Text colour as RRGGBB, or undefined (none, or "auto"). */
function colorOf(rPr: string | undefined): string | undefined {
  const v = val(rPr ? first(rPr, "color") : undefined);
  return v && /^[0-9A-Fa-f]{6}$/.test(v) ? v.toUpperCase() : undefined;
}

/** A theme's body (minor) and heading (major) fonts. */
export interface ThemeFonts {
  minor?: string;
  major?: string;
}

/** The theme's Latin fonts, from word/theme/theme1.xml. */
export function readThemeFonts(xml: string): ThemeFonts {
  const latin = (tag: string) => {
    const font = inner(xml, `a:${tag}`);
    const face = font && /<a:latin\b[^>]*\btypeface="([^"]*)"/.exec(font)?.[1];
    return face || undefined;
  };
  return { minor: latin("minorFont"), major: latin("majorFont") };
}

/**
 * The font a run's properties set (w:rFonts, for Latin text), or
 * undefined. A theme font (Word's "Calibri (Body)") is looked up in the
 * theme.
 */
function fontOf(
  rPr: string | undefined,
  theme: ThemeFonts = {},
): string | undefined {
  const fonts = rPr && first(rPr, "rFonts");
  if (!fonts) return undefined;
  const named = attrOf(fonts, "w:ascii") ?? attrOf(fonts, "w:hAnsi");
  if (named) return named;
  const themed = attrOf(fonts, "w:asciiTheme") ?? attrOf(fonts, "w:hAnsiTheme");
  if (!themed) return undefined;
  return /^major/.test(themed) ? theme.major : theme.minor;
}

// ---------- styles ----------

interface Style {
  name: string;
  basedOn?: string;
  bold?: boolean;
  italic?: boolean;
  /** Capitals (w:caps, w:smallCaps) */
  caps?: "all" | "small" | "none";
  size?: number;
  /** Text colour, RRGGBB (w:color) */
  color?: string;
  /** Font family (w:rFonts) */
  font?: string;
  numId?: string;
  ilvl?: number;
  /** Word's outline level (0 for a level 1 heading). */
  outline?: number;
  /** Paragraph alignment (w:jc) */
  align?: string;
  /** Space before and after the paragraph, twips */
  before?: number;
  after?: number;
  /** No space between paragraphs of this style (w:contextualSpacing) */
  contextual?: boolean;
  paragraph: boolean;
  /** A table style's borders: drawn (true), all off (false), or not set. */
  borders?: boolean;
}

export interface Styles {
  byId: Map<string, Style>;
  /** The default paragraph style's id ("Normal"). */
  normal?: string;
  /** Document default font size, half-points. */
  defaultSize: number;
  /** Document default font family, if it sets one. */
  defaultFont?: string;
  /** Document default space before and after paragraphs, twips. */
  defaultBefore: number;
  defaultAfter: number;
  /** The table style tables without one use ("TableNormal"). */
  defaultTable?: string;
}

const BORDER_SIDES = /^(top|left|bottom|right|start|end|insideH|insideV)$/;

/** Whether tblBorders (or tcBorders) draw a line: undefined when absent. */
export function bordersOf(tblPr: string | undefined): boolean | undefined {
  const borders = tblPr && inner(tblPr, "tblBorders");
  if (borders === undefined) return undefined;
  for (const m of borders.matchAll(/<w:(\w+)\b[^>]*>/g)) {
    if (!BORDER_SIDES.test(m[1]!)) continue;
    if (!/^(nil|none)$/.test(val(m[0]) ?? "none")) return true;
  }
  return false;
}

/** Space before and after a paragraph as its properties set it (twips). */
function spacingOf(pPr: string | undefined): {
  before?: number;
  after?: number;
} {
  const spacing = pPr && first(pPr, "spacing");
  if (!spacing) return {};
  const twips = (name: string) => {
    const v = attrOf(spacing, `w:${name}`);
    return v !== undefined && /^-?\d+$/.test(v) ? Number(v) : undefined;
  };
  return { before: twips("before"), after: twips("after") };
}

function contextualOf(pPr: string | undefined): boolean | undefined {
  const tag = pPr && first(pPr, "contextualSpacing");
  return tag ? ON(val(tag) ?? "1") : undefined;
}

export function readStyles(xml: string, theme: ThemeFonts = {}): Styles {
  const byId = new Map<string, Style>();
  let normal: string | undefined;
  let defaultTable: string | undefined;
  const re = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const tag = m[1]!;
    const body = m[2]!;
    const id = attrOf(tag, "w:styleId");
    if (!id) continue;
    const isDefault = attrOf(tag, "w:default");
    if (attrOf(tag, "w:type") === "paragraph" && isDefault && ON(isDefault))
      normal = id;
    if (attrOf(tag, "w:type") === "table" && isDefault && ON(isDefault))
      defaultTable = id;
    const rPr = inner(body, "rPr");
    const pPr = inner(body, "pPr") ?? "";
    const numPr = inner(pPr, "numPr");
    byId.set(id, {
      name: val(first(body, "name")) ?? id,
      basedOn: val(first(body, "basedOn")),
      bold: boldOf(rPr),
      italic: italicOf(rPr),
      caps: capsOf(rPr),
      size: sizeOf(rPr),
      color: colorOf(rPr),
      font: fontOf(rPr, theme),
      numId: numPr ? val(first(numPr, "numId")) : undefined,
      ilvl: numPr ? Number(val(first(numPr, "ilvl")) ?? 0) : undefined,
      outline: (() => {
        const v = val(first(pPr, "outlineLvl"));
        return v === undefined ? undefined : Number(v);
      })(),
      align: val(first(pPr, "jc")),
      ...spacingOf(pPr),
      contextual: contextualOf(pPr),
      paragraph: attrOf(tag, "w:type") === "paragraph",
      borders: bordersOf(inner(body, "tblPr")),
    });
  }
  const defaults = inner(xml, "rPrDefault");
  const pDefaults = spacingOf(inner(xml, "pPrDefault"));
  return {
    byId,
    normal,
    defaultSize: sizeOf(defaults) ?? 20,
    defaultFont: fontOf(defaults, theme),
    defaultBefore: pDefaults.before ?? 0,
    defaultAfter: pDefaults.after ?? 0,
    defaultTable,
  };
}

/** A style property, looked up through the styles it's based on. */
function inherited<K extends keyof Style>(
  styles: Styles,
  id: string | undefined,
  key: K,
): Style[K] | undefined {
  for (let i = 0; id && i < 20; i++) {
    const style = styles.byId.get(id);
    if (!style) return undefined;
    if (style[key] !== undefined) return style[key];
    id = style.basedOn;
  }
  return undefined;
}

const HEADING = /^heading [1-6]$/i;
/** Styles Letter maps to headings and titles (mammoth drops their numbers). */
const TITLED = /^(heading [1-9]|title|subtitle)$/i;

/**
 * What Letter makes of each house paragraph style that mammoth doesn't
 * know: "title", or a heading level 1–6. Styles that read as body text
 * aren't listed.
 */
export function houseStyles(styles: Styles): Map<string, "title" | number> {
  const out = new Map<string, "title" | number>();
  const normalSize =
    inherited(styles, styles.normal, "size") ?? styles.defaultSize;
  const looks: [string, number][] = [];
  for (const [id, style] of styles.byId) {
    if (!style.paragraph || id === styles.normal) continue;
    if (
      TITLED.test(style.name) ||
      /list|caption|toc|footnote|header|footer|quote/i.test(style.name)
    )
      continue;
    const outline = inherited(styles, id, "outline");
    if (outline !== undefined && outline >= 0 && outline < 6) {
      out.set(id, outline + 1);
      continue;
    }
    const size = inherited(styles, id, "size") ?? normalSize;
    const bold = inherited(styles, id, "bold") ?? false;
    if (size >= normalSize * 2) out.set(id, "title");
    else if (size >= normalSize * 1.25 || (bold && size > normalSize))
      looks.push([id, size]);
  }
  // Headings by look: the biggest is level 1, the next size level 2 …
  const sizes = [...new Set(looks.map(([, size]) => size))].sort(
    (a, b) => b - a,
  );
  for (const [id, size] of looks)
    out.set(id, Math.min(6, sizes.indexOf(size) + 1));
  return out;
}

/** Mammoth style-map lines for the house styles. */
export function houseStyleMap(styles: Styles): string[] {
  return Array.from(houseStyles(styles), ([id, kind]) => {
    const name = styles.byId.get(id)!.name;
    // A name mammoth's style map can't quote stays a paragraph
    if (/['\\]/.test(name)) return "";
    return `p[style-name='${name}'] => ${
      kind === "title" ? "p.doc-title" : `h${kind}`
    }:fresh`;
  }).filter(Boolean);
}

// ---------- numbering ----------

interface Level {
  start: number;
  format: string;
  text: string;
  suffix: string;
  rPr: string;
}

export interface Numbering {
  /** abstractNumId → its levels */
  abstracts: Map<string, Level[]>;
  /** numId → its abstractNumId and any start overrides by level */
  nums: Map<string, { abstract: string; starts: Map<number, number> }>;
}

export function readNumbering(xml: string): Numbering {
  const abstracts = new Map<string, Level[]>();
  const absRe = /<w:abstractNum\b([^>]*)>([\s\S]*?)<\/w:abstractNum>/g;
  for (let m = absRe.exec(xml); m; m = absRe.exec(xml)) {
    const id = attrOf(m[1]!, "w:abstractNumId");
    if (id === undefined) continue;
    const levels: Level[] = [];
    const lvlRe = /<w:lvl\b([^>]*)>([\s\S]*?)<\/w:lvl>/g;
    for (let l = lvlRe.exec(m[2]!); l; l = lvlRe.exec(m[2]!)) {
      const body = l[2]!;
      levels[Number(attrOf(l[1]!, "w:ilvl") ?? 0)] = {
        start: Number(val(first(body, "start")) ?? 1),
        format: val(first(body, "numFmt")) ?? "decimal",
        text: val(first(body, "lvlText")) ?? "",
        suffix: val(first(body, "suff")) ?? "tab",
        rPr: inner(body, "rPr") ?? "",
      };
    }
    abstracts.set(id, levels);
  }
  const nums = new Map<
    string,
    { abstract: string; starts: Map<number, number> }
  >();
  const numRe = /<w:num\b([^>]*)>([\s\S]*?)<\/w:num>/g;
  for (let m = numRe.exec(xml); m; m = numRe.exec(xml)) {
    const id = attrOf(m[1]!, "w:numId");
    const abstract = val(first(m[2]!, "abstractNumId"));
    if (id === undefined || abstract === undefined) continue;
    const starts = new Map<number, number>();
    const ovRe = /<w:lvlOverride\b([^>]*)>([\s\S]*?)<\/w:lvlOverride>/g;
    for (let o = ovRe.exec(m[2]!); o; o = ovRe.exec(m[2]!)) {
      const start = val(first(o[2]!, "startOverride"));
      if (start !== undefined)
        starts.set(Number(attrOf(o[1]!, "w:ilvl") ?? 0), Number(start));
    }
    nums.set(id, { abstract, starts });
  }
  return { abstracts, nums };
}

function alpha(n: number): string {
  // Word repeats the letter past z: aa, bb …
  const letter = String.fromCharCode(97 + ((n - 1) % 26));
  return letter.repeat(Math.floor((n - 1) / 26) + 1);
}

function roman(n: number): string {
  const parts: [number, string][] = [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ];
  let out = "";
  for (const [value, text] of parts)
    while (n >= value) {
      out += text;
      n -= value;
    }
  return out;
}

/** One level's number in a Word number format (decimal, lowerLetter …). */
export function formatNumber(n: number, format: string): string {
  switch (format) {
    case "lowerLetter":
      return alpha(n);
    case "upperLetter":
      return alpha(n).toUpperCase();
    case "lowerRoman":
      return roman(n);
    case "upperRoman":
      return roman(n).toUpperCase();
    case "decimalZero":
      return String(n).padStart(2, "0");
    case "none":
      return "";
    default:
      return String(n);
  }
}

/** Counts paragraphs through Word's lists, giving each its number. */
export class ListCounter {
  private counters = new Map<string, number[]>();
  constructor(private numbering: Numbering) {}

  /**
   * The next number of list `numId` at `ilvl`, as Word shows it ("1.1",
   * "a. "), with the level's suffix and run properties; null for no list.
   */
  next(
    numId: string,
    ilvl: number,
  ): {
    text: string;
    suffix: string;
    rPr: string;
    value: number;
    format: string;
    pattern: string;
  } | null {
    const num = this.numbering.nums.get(numId);
    const levels = num && this.numbering.abstracts.get(num.abstract);
    const level = levels?.[ilvl];
    if (!num || !levels || !level) return null;
    // Lists sharing a definition continue each other unless one restarts
    const key = num.starts.size ? `n${numId}` : `a${num.abstract}`;
    const counts = this.counters.get(key) ?? [];
    this.counters.set(key, counts);
    const startOf = (l: number) => num.starts.get(l) ?? levels[l]?.start ?? 1;
    counts[ilvl] =
      counts[ilvl] === undefined ? startOf(ilvl) : counts[ilvl]! + 1;
    counts.length = ilvl + 1;
    const value = counts[ilvl]!;
    const info = {
      suffix: level.suffix,
      rPr: level.rPr,
      value,
      format: level.format,
      pattern: level.text,
    };
    if (level.format === "bullet") return { text: level.text, ...info };
    const text = level.text.replace(/%(\d)/g, (_, d: string) => {
      const l = Number(d) - 1;
      const n = counts[l] ?? startOf(l);
      return formatNumber(n, levels[l]?.format ?? "decimal");
    });
    return { text, ...info };
  }
}

// ---------- the document ----------

/**
 * Marks a list paragraph's number for the import:
 * \uE000value;format;text\uE001, as in \uE0002;decimal;2.\uE001.
 */
export const LIST_MARK = /\uE000(\d+);([A-Za-z]*);([^\uE001]*)\uE001/;

const listMark = (value: number, format: string, text: string) =>
  `\uE000${value};${format};${text.replace(/[\uE000\uE001]/g, "").trim()}\uE001`;

const escapeText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Whether a paragraph in a heading style reads as body text: no bigger than
 * body text, and not all bold. Contracts written in Google Docs put every
 * clause ("1.1 Payment. Company will pay…") in Heading 1 like that.
 */
function looksLikeBodyText(
  paragraph: string,
  styleId: string,
  styles: Styles,
): boolean {
  const styleBold = inherited(styles, styleId, "bold") ?? false;
  const styleSize = inherited(styles, styleId, "size") ?? styles.defaultSize;
  const normalSize =
    inherited(styles, styles.normal, "size") ?? styles.defaultSize;
  let plain = false;
  const runRe = /<w:r(?=[\s>])[^>]*>([\s\S]*?)<\/w:r>/g;
  for (let m = runRe.exec(paragraph); m; m = runRe.exec(paragraph)) {
    const run = m[1]!;
    const t = /<w:t(?=[\s>])[^>]*>([^<]*)<\/w:t>/.exec(run)?.[1];
    if (!t?.trim()) continue;
    const rPr = inner(run, "rPr");
    if ((sizeOf(rPr) ?? styleSize) > normalSize) return false;
    if (!(boldOf(rPr) ?? styleBold)) plain = true;
  }
  return plain;
}

/**
 * A heading paragraph as body text: no style, and the runs that were bold
 * through the style made bold themselves.
 */
function asBodyText(paragraph: string, styleBold: boolean): string {
  const out = paragraph.replace(/<w:pStyle\b[^>]*\/>/, "");
  if (!styleBold) return out;
  return out.replace(
    /(<w:r(?=[\s>])[^>]*>)(?:<w:rPr>([\s\S]*?)<\/w:rPr>)?/g,
    (all, open: string, rPr: string | undefined) =>
      boldOf(rPr) !== undefined
        ? all
        : `${open}<w:rPr><w:b/>${rPr ?? ""}</w:rPr>`,
  );
}

/**
 * A paragraph's layout Word shows and mammoth drops: alignment (left,
 * center, right, justify) and space before and after in points, marked as
 * a run at the start of the paragraph for the import to apply. ";s" says
 * the paragraph sets its own spacing (a contract's numbered clauses), which
 * list items keep; other list items stay as close as Letter's. ";t" gives
 * the paragraph's own left tab stop in points and its leader (dot, hyphen,
 * underscore): forms line their fields up on one, "Patient ........ Jane".
 */
export const PARAGRAPH_MARK =
  /\uE002([a-z]*);(-?[\d.]+);(-?[\d.]+)(;s)?(?:;t([\d.]+)(?::([a-z]+))?)?\uE003/;

const LEADERS: Record<string, string> = {
  dot: "dot",
  middleDot: "dot",
  hyphen: "hyphen",
  underscore: "underscore",
  heavy: "underscore",
};

/**
 * The paragraph's own tab stop as ";t<points>[:leader]", when it sets left
 * stops only: the first, which the other stops repeat in Letter. Centre,
 * right and decimal stops aren't marked.
 */
function tabMark(pPr: string): string {
  const tabs = inner(pPr, "tabs");
  if (!tabs) return "";
  const stops: { pos: number; leader?: string }[] = [];
  for (const m of tabs.matchAll(/<w:tab\b[^>]*>/g)) {
    const kind = val(m[0]);
    if (kind === "clear") continue;
    if (kind !== "left" && kind !== "start") return "";
    const pos = Number(attrOf(m[0], "w:pos"));
    if (!(pos > 0)) return "";
    stops.push({ pos, leader: LEADERS[attrOf(m[0], "w:leader") ?? ""] });
  }
  if (!stops.length) return "";
  const stop = stops.sort((a, b) => a.pos - b.pos)[0]!;
  return `;t${stop.pos / 20}${stop.leader ? `:${stop.leader}` : ""}`;
}

const ALIGNMENTS: Record<string, string> = {
  left: "left",
  start: "left",
  center: "center",
  right: "right",
  end: "right",
  both: "justify",
  distribute: "justify",
};

function paragraphMark(
  pPr: string,
  styleId: string | undefined,
  styles: Styles,
  tableStyle?: string,
): string {
  const own = spacingOf(pPr);
  const id = styleId ?? styles.normal;
  const jc = val(first(pPr, "jc")) ?? inherited(styles, id, "align");
  const align = ALIGNMENTS[jc ?? ""] ?? "";
  // In a table, the table style's spacing comes before Normal's and the
  // document's defaults (Word's "Table Grid" has no space after)
  const spacing = (key: "before" | "after") =>
    own[key] ??
    (id !== styles.normal ? inherited(styles, id, key) : undefined) ??
    (tableStyle ? inherited(styles, tableStyle, key) : undefined) ??
    inherited(styles, styles.normal, key) ??
    (key === "before" ? styles.defaultBefore : styles.defaultAfter);
  const before = spacing("before");
  const after = spacing("after");
  // Space the paragraph sets itself, unless List Paragraph's "don't add
  // space between paragraphs of the same style" takes it away
  const contextual =
    contextualOf(pPr) ?? inherited(styles, id, "contextual") ?? false;
  const ownSpacing =
    (own.before !== undefined || own.after !== undefined) && !contextual;
  return `\uE002${align === "left" ? "" : align};${before / 20};${after / 20}${ownSpacing ? ";s" : ""}${tabMark(pPr)}\uE003`;
}

/**
 * Whether a paragraph in the Title style is really a bold line of body
 * text: its text no bigger than body text (old Word templates set Title to
 * small bold capitals).
 */
function looksLikeBodyTitle(
  paragraph: string,
  styleId: string,
  styles: Styles,
): boolean {
  const styleSize = inherited(styles, styleId, "size") ?? styles.defaultSize;
  const normalSize =
    inherited(styles, styles.normal, "size") ?? styles.defaultSize;
  const runRe = /<w:r(?=[\s>])[^>]*>([\s\S]*?)<\/w:r>/g;
  let any = false;
  for (let m = runRe.exec(paragraph); m; m = runRe.exec(paragraph)) {
    const run = m[1]!;
    if (!/<w:t(?=[\s>])[^>]*>[^<]*\S/.test(run)) continue;
    any = true;
    if ((sizeOf(inner(run, "rPr")) ?? styleSize) > normalSize) return false;
  }
  return any;
}

/** A run with `text` put first in a paragraph, after its properties. */
function prepend(paragraph: string, text: string): string {
  const run = `<w:r><w:t xml:space="preserve">${escapeText(text)}</w:t></w:r>`;
  return /<\/w:pPr>/.test(paragraph)
    ? paragraph.replace(/<\/w:pPr>/, `</w:pPr>${run}`)
    : paragraph.replace(/^<w:p(?=[\s>])[^>]*>/, (open) => open + run);
}

/**
 * document.xml with numbered headings' numbers written in, headings that
 * look like body text made body text, and "not a header" rows unmarked.
 * Every paragraph is marked with its alignment and spacing (which keeps
 * empty paragraphs, the blank lines Word shows).
 */
export function tidyDocumentXml(
  xml: string,
  styles: Styles,
  numbering: Numbering,
  headings: Map<string, "title" | number> = new Map(),
  theme: ThemeFonts = {},
): string {
  const headingKind = (id: string | undefined): HeadingKind | undefined => {
    if (!id) return undefined;
    const house = headings.get(id);
    if (house !== undefined) return house;
    const name = styles.byId.get(id)?.name ?? "";
    if (!TITLED.test(name)) return undefined;
    const level = /\d/.exec(name);
    return level ? Number(level[0]) : (name.toLowerCase() as HeadingKind);
  };
  const counter = new ListCounter(numbering);
  let out = xml
    .replace(/<w:tblHeader\b[^>]*\/>/g, (tag) => (ON(val(tag)) ? tag : ""))
    // An empty paragraph written <w:p/> is still a blank line
    .replace(/<w:p(\s[^>]*)?\/>/g, (_, attrs = "") => `<w:p${attrs}></w:p>`);
  const layout = tableLayout(out, styles);
  out = out.replace(
    /<w:p(?=[\s>])[^>]*>[\s\S]*?<\/w:p>/g,
    (p, offset: number) => {
      if (p.includes("<w:txbxContent")) return p;
      const pPr = inner(p, "pPr") ?? "";
      const styleId = val(first(pPr, "pStyle"));
      const table = layout.tableAt(offset);
      const mark = paragraphMark(pPr, styleId, styles, table?.style);
      const tidied = tidyParagraph(p, pPr, styleId);
      // A heading made body text has body text's look to set against
      const heading = /<w:pStyle\b/.test(tidied)
        ? headingKind(styleId)
        : undefined;
      let fixed = prepend(
        markRunFormats(tidied, styles, styleId, heading, theme),
        mark,
      );
      // The first paragraph of a cell carries the cell's fill, and of a
      // table's first cell whether the table has borders
      const cell = layout.cellAt(offset);
      if (cell?.firstParagraph === offset) {
        if (cell.fill) fixed = prepend(fixed, cellMark("fill", cell.fill));
        for (const border of cell.borders ?? [])
          fixed = prepend(fixed, cellMark("border", border));
        if (cell.first && table && !table.borders)
          fixed = prepend(fixed, cellMark("borders", "none"));
      }
      return fixed;
    },
  );
  return out;

  function tidyParagraph(
    p: string,
    pPr: string,
    styleId: string | undefined,
  ): string {
    const styleName = styleId ? (styles.byId.get(styleId)?.name ?? "") : "";
    const numPr = inner(pPr, "numPr");
    const numId =
      (numPr && val(first(numPr, "numId"))) ??
      inherited(styles, styleId, "numId");
    const ilvl = Number(
      (numPr && val(first(numPr, "ilvl"))) ??
        inherited(styles, styleId, "ilvl") ??
        0,
    );
    const number = numId && numId !== "0" ? counter.next(numId, ilvl) : null;
    if (!styleId || !(TITLED.test(styleName) || headings.has(styleId))) {
      // A list item: its number, for the import to number the list from
      if (!number || number.format === "bullet") return p;
      const run = `<w:r><w:t xml:space="preserve">${escapeText(listMark(number.value, number.format, number.text))}</w:t></w:r>`;
      return /<\/w:pPr>/.test(p)
        ? p.replace(/<\/w:pPr>/, `</w:pPr>${run}`)
        : p.replace(/^<w:p(?=[\s>])[^>]*>/, (open) => open + run);
    }

    let fixed = p;
    if (number) {
      // The number, formatted like the paragraph mark plus its level
      const mark = inner(pPr, "rPr") ?? "";
      const gap =
        number.suffix === "nothing"
          ? ""
          : number.suffix === "space"
            ? " "
            : " ";
      const run = `<w:r><w:rPr>${number.rPr}${mark}</w:rPr><w:t xml:space="preserve">${escapeText(number.text.trimEnd() + gap)}</w:t></w:r>`;
      fixed = fixed.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, "");
      fixed = /<\/w:pPr>/.test(fixed)
        ? fixed.replace(/<\/w:pPr>/, `</w:pPr>${run}`)
        : fixed.replace(/^<w:p(?=[\s>])[^>]*>/, (open) => open + run);
    }
    const styleBold = inherited(styles, styleId, "bold") ?? false;
    if (HEADING.test(styleName) && looksLikeBodyText(p, styleId, styles))
      fixed = asBodyText(fixed, styleBold);
    else if (
      /^title$/i.test(styleName) &&
      looksLikeBodyTitle(p, styleId, styles)
    )
      fixed = asBodyText(fixed, styleBold);
    return fixed;
  }
}

/**
 * Run colours, sizes and fonts, which mammoth drops, around each run's
 * text: \uE006color;size;font;looks\uE007 text \uE008 (color RRGGBB or
 * empty, size in points or empty, font family or empty). Only what differs
 * from Letter's own body text (Arial 11pt, black) is marked: the colour,
 * size and font from the run, its paragraph style or the document's
 * defaults. A heading's colour and size count against Letter's own heading
 * look instead, so Word's blue 13pt Heading 2 shows as in Word, and
 * Letter's own files keep their headings as they are.
 *
 * "looks" are what the paragraph style sets and mammoth doesn't read (it
 * reads only a run's own bold and italic): b bold, n not bold (a heading
 * Word doesn't make bold, which Letter's would be), i italic, c all
 * capitals, s small capitals.
 */
export const RUN_START =
  /\uE006([0-9A-F]{6})?;([\d.]*)(?:;([^;\uE007]*))?(?:;([bnics]*))?\uE007/;
export const RUN_END = "\uE008";

/** Letter's body text, half-points and font (DocumentEditor.css). */
const LETTER_SIZE = 22;
const LETTER_FONT = "Arial";

/** Letter's look for a title or heading level: half-points and colour. */
export type HeadingKind = "title" | "subtitle" | number;
const LETTER_HEADINGS: Record<string, { size: number; color: string }> = {
  title: { size: 52, color: "202124" },
  subtitle: { size: 30, color: "5F6368" },
  1: { size: 40, color: "202124" },
  2: { size: 32, color: "202124" },
  3: { size: 28, color: "434343" },
  4: { size: 24, color: "666666" },
};
const headingLook = (kind: HeadingKind) =>
  LETTER_HEADINGS[typeof kind === "number" ? Math.min(kind, 4) : kind]!;

function markRunFormats(
  paragraph: string,
  styles: Styles,
  styleId: string | undefined,
  heading: HeadingKind | undefined,
  theme: ThemeFonts,
): string {
  const look = heading === undefined ? undefined : headingLook(heading);
  const normalSize =
    inherited(styles, styles.normal, "size") ?? styles.defaultSize;
  const id = styleId ?? styles.normal;
  const bodySize = inherited(styles, id, "size") ?? normalSize;
  const bodyColor = inherited(styles, id, "color");
  const bodyFont =
    inherited(styles, id, "font") ??
    inherited(styles, styles.normal, "font") ??
    styles.defaultFont;
  // Letter's headings are bold, its titles and body text aren't
  const letterBold = typeof heading === "number";
  const styleBold = inherited(styles, id, "bold") ?? false;
  const styleItalic = inherited(styles, id, "italic") ?? false;
  const styleCaps = inherited(styles, id, "caps");
  return paragraph.replace(/<w:r(?=[\s>])[^>]*>[\s\S]*?<\/w:r>/g, (run) => {
    const rPr = inner(run, "rPr") ?? "";
    const ownColor = colorOf(rPr);
    // A heading whose style sets no colour is black in Word, not Letter's
    // grey for small headings. Black is Letter's own text colour (#202124).
    const colored = (
      ownColor ??
      bodyColor ??
      (look ? "202124" : undefined)
    )?.replace(/^000000$/, "202124");
    const own = look?.color ?? "202124";
    const color = colored && colored !== own ? colored : "";
    const sz = sizeOf(rPr) ?? bodySize;
    const size = sz !== (look?.size ?? LETTER_SIZE) ? String(sz / 2) : "";
    const face = fontOf(rPr, theme) ?? bodyFont;
    const font =
      face && face.toLowerCase() !== LETTER_FONT.toLowerCase()
        ? face.replace(/[^\w .&'-]/g, "")
        : "";
    let looks = "";
    const ownBold = boldOf(rPr);
    const bold = ownBold ?? styleBold;
    if (letterBold && !bold) looks += "n";
    else if (!letterBold && bold && ownBold === undefined) looks += "b";
    if (italicOf(rPr) === undefined && styleItalic) looks += "i";
    const caps = capsOf(rPr) ?? styleCaps;
    if (caps === "all") looks += "c";
    else if (caps === "small") looks += "s";
    if (!color && !size && !font && !looks) return run;
    const texts = Array.from(run.matchAll(/<w:t(?=[\s>])[^>]*>/g));
    if (!texts.length) return run;
    const open = texts[0]!;
    const lastOpen = texts[texts.length - 1]!;
    const close = run.indexOf("</w:t>", lastOpen.index!);
    if (close < 0) return run;
    const at = open.index! + open[0].length;
    return (
      run.slice(0, at) +
      `\uE006${color};${size}${font || looks ? `;${font}` : ""}${looks ? `;${looks}` : ""}\uE007` +
      run.slice(at, close) +
      RUN_END +
      run.slice(close)
    );
  });
}

/** A mark mammoth carries through as text: \uE004kind:value\uE005. */
export const CELL_MARK = /\uE004(\w+):([\w-]*)\uE005/g;
const cellMark = (kind: string, value: string) =>
  `\uE004${kind}:${value}\uE005`;

interface TableInfo {
  start: number;
  end: number;
  style?: string;
  borders: boolean;
}

interface CellInfo {
  start: number;
  end: number;
  fill?: string;
  /** Its own lines (tcBorders), as "side-RRGGBB" */
  borders?: string[];
  /** The first cell of its table. */
  first: boolean;
  /** Where its first paragraph starts. */
  firstParagraph?: number;
}

const CELL_SIDES: Record<string, string> = {
  top: "top",
  bottom: "bottom",
  left: "left",
  right: "right",
  start: "left",
  end: "right",
};

/**
 * A cell's own lines (w:tcBorders), as "side-RRGGBB": an invoice's rule
 * under each line, say. Automatic colour is black.
 */
export function cellBorders(tcPr: string): string[] {
  const borders = inner(tcPr, "tcBorders");
  if (!borders) return [];
  const out: string[] = [];
  for (const m of borders.matchAll(/<w:(\w+)\b[^>]*\/?>/g)) {
    const side = CELL_SIDES[m[1]!];
    if (!side || /^(nil|none)$/.test(val(m[0]) ?? "none")) continue;
    const color = attrOf(m[0], "w:color");
    const hex =
      color && /^[0-9A-Fa-f]{6}$/.test(color) ? color.toUpperCase() : "000000";
    out.push(`${side}-${hex}`);
  }
  return out;
}

/**
 * Where document.xml's tables and cells are, with each table's style and
 * whether it draws borders, and each cell's fill (w:shd), so paragraphs can
 * be marked with them.
 */
function tableLayout(xml: string, styles: Styles) {
  const tables: TableInfo[] = [];
  const cells: CellInfo[] = [];
  const tableStack: TableInfo[] = [];
  const cellStack: CellInfo[] = [];
  const cellsSeen = new Map<TableInfo, number>();
  const re = /<(\/?)w:(tbl|tc|p)(?=[\s>])[^>]*>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const [tag, close, name] = m;
    if (name === "p") {
      const cell = cellStack[cellStack.length - 1];
      if (!close && cell && cell.firstParagraph === undefined)
        cell.firstParagraph = m.index;
      continue;
    }
    if (close) {
      const open = name === "tbl" ? tableStack.pop() : cellStack.pop();
      if (open) open.end = m.index;
      continue;
    }
    const rest = xml.slice(m.index + tag!.length);
    if (name === "tbl") {
      const tblPr = inner(rest.slice(0, rest.search(/<w:tr[\s>]|$/)), "tblPr");
      const style = val(first(tblPr ?? "", "tblStyle")) ?? styles.defaultTable;
      const borders =
        bordersOf(tblPr) ?? inherited(styles, style, "borders") ?? false;
      const table: TableInfo = {
        start: m.index,
        end: xml.length,
        style,
        borders,
      };
      tables.push(table);
      tableStack.push(table);
    } else {
      const table = tableStack[tableStack.length - 1];
      const tcPr = /^\s*<w:tcPr>([\s\S]*?)<\/w:tcPr>/.exec(rest)?.[1] ?? "";
      const fill = attrOf(first(tcPr, "shd") ?? "", "w:fill");
      const borders = cellBorders(tcPr);
      const n = table ? (cellsSeen.get(table) ?? 0) : 0;
      if (table) cellsSeen.set(table, n + 1);
      const cell: CellInfo = {
        start: m.index,
        end: xml.length,
        first: n === 0,
        ...(fill &&
        /^[0-9A-Fa-f]{6}$/.test(fill) &&
        !/^(auto|FFFFFF)$/i.test(fill)
          ? { fill: fill.toUpperCase() }
          : {}),
        ...(borders.length && { borders }),
      };
      cells.push(cell);
      cellStack.push(cell);
    }
  }
  const innermost = <T extends { start: number; end: number }>(
    list: T[],
    at: number,
  ): T | undefined => {
    let found: T | undefined;
    for (const item of list) if (item.start < at && at < item.end) found = item;
    return found;
  };
  return {
    tableAt: (at: number) => innermost(tables, at),
    cellAt: (at: number) => innermost(cells, at),
  };
}

/**
 * The first page's own header (a practice's or firm's letterhead, set with
 * "Different first page") as the top of the body: Letter has one plain
 * text header, and the letterhead is what page 1 of the letter shows.
 * Pictures in it keep working: their relationships are copied over.
 */
export function withFirstPageHeader(
  documentXml: string,
  documentRels: string,
  headerXml: string,
  headerRels: string,
): { documentXml: string; documentRels: string } | null {
  const body = /<w:hdr\b[^>]*>([\s\S]*)<\/w:hdr>/.exec(headerXml)?.[1];
  if (
    !body ||
    !/<w:t(?=[\s>])[^>]*>[^<]*\S|<w:drawing\b|<v:imagedata\b/.test(body)
  )
    return null;
  const targets = new Map<string, string>();
  for (const m of headerRels.matchAll(/<Relationship\b[^>]*\/?>/g)) {
    const id = attrOf(m[0], "Id");
    if (id) targets.set(id, m[0]);
  }
  let rels = documentRels;
  const renamed = body.replace(
    /\b(r:(?:embed|id|link))="([^"]+)"/g,
    (all, name: string, id: string) => {
      const rel = targets.get(id);
      if (!rel) return all;
      const fresh = `rIdLetterhead${id.replace(/\W/g, "")}`;
      if (!rels.includes(`Id="${fresh}"`))
        rels = rels.replace(
          /<\/Relationships>/,
          rel.replace(/\sId="[^"]*"/, ` Id="${fresh}"`) + "</Relationships>",
        );
      return `${name}="${fresh}"`;
    },
  );
  const doc = documentXml.replace(/<w:body>/, (open) => open + renamed);
  return doc === documentXml ? null : { documentXml: doc, documentRels: rels };
}

/** The header part a section uses on its first page, when it has one. */
function firstPageHeaderPath(
  documentXml: string,
  documentRels: string,
): string | undefined {
  const sections = documentXml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g);
  const section = sections?.[sections.length - 1];
  if (!section) return undefined;
  const titlePg = first(section, "titlePg");
  if (!titlePg || !ON(val(titlePg))) return undefined;
  const ref = Array.from(
    section.matchAll(/<w:headerReference\b[^>]*>/g),
    (m) => m[0],
  ).find((tag) => attrOf(tag, "w:type") === "first");
  const id = ref && attrOf(ref, "r:id");
  if (!id) return undefined;
  const rel = Array.from(
    documentRels.matchAll(/<Relationship\b[^>]*>/g),
    (m) => m[0],
  ).find((tag) => attrOf(tag, "Id") === id);
  const target = rel && attrOf(rel, "Target");
  return target ? "word/" + target.replace(/^\/?(word\/)?/, "") : undefined;
}

/**
 * The package with document.xml tidied for mammoth (or the same bytes),
 * and the style-map lines for its house styles.
 */
export async function tidyDocx(
  data: ArrayBuffer,
): Promise<{ data: ArrayBuffer; styleMap: string[] }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    return { data, styleMap: [] };
  }
  let main = await zip.file("word/document.xml")?.async("string");
  if (!main) return { data, styleMap: [] };
  let changed = false;
  const relsPath = "word/_rels/document.xml.rels";
  const rels = (await zip.file(relsPath)?.async("string")) ?? "";
  const headerPath = firstPageHeaderPath(main, rels);
  const header = headerPath && (await zip.file(headerPath)?.async("string"));
  if (headerPath && header) {
    const headerRels =
      (await zip
        .file(headerPath.replace(/([^/]+)$/, "_rels/$1.rels"))
        ?.async("string")) ?? "";
    const spliced = withFirstPageHeader(main, rels, header, headerRels);
    if (spliced) {
      main = spliced.documentXml;
      zip.file(relsPath, spliced.documentRels);
      changed = true;
    }
  }
  const theme = readThemeFonts(
    (await zip.file("word/theme/theme1.xml")?.async("string")) ?? "",
  );
  const styles = readStyles(
    (await zip.file("word/styles.xml")?.async("string")) ?? "",
    theme,
  );
  const numbering = readNumbering(
    (await zip.file("word/numbering.xml")?.async("string")) ?? "",
  );
  const styleMap = houseStyleMap(styles);
  const headings = houseStyles(styles);
  const fixed = tidyDocumentXml(main, styles, numbering, headings, theme);
  if (fixed === main && !changed) return { data, styleMap };
  zip.file("word/document.xml", fixed);
  return { data: await zip.generateAsync({ type: "arraybuffer" }), styleMap };
}

// ---------- tables ----------

/**
 * Each table's column widths in percent of the table, in document order
 * (a table inside a cell comes after the table holding it), from its grid.
 * Mammoth drops them, so every column came out the same width.
 */
export function tableColumnWidths(xml: string): number[][] {
  const out: number[][] = [];
  const re = /<w:tbl>|<w:tbl\s[^>]*>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const rest = xml.slice(m.index + m[0].length);
    // The grid comes before the first row, and before any table inside
    const head = rest.slice(0, rest.search(/<w:tr[\s>]|$/));
    const grid = inner(head, "tblGrid") ?? "";
    const widths = Array.from(grid.matchAll(/<w:gridCol\b[^>]*>/g), (g) =>
      Number(attrOf(g[0], "w:w") ?? 0),
    );
    const total = widths.reduce((a, b) => a + b, 0);
    out.push(
      total > 0 && widths.every((w) => w > 0)
        ? widths.map((w) => Math.round((w / total) * 1000) / 10)
        : [],
    );
  }
  return out;
}
