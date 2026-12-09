// Bullets and numbering, like Word's bullet and numbering libraries: the
// marker a list uses (1. 1) a. A. i. I., or • ○ ■ – ➢ ✓), and where its
// numbering starts (restart at 1, continue from the list before, or any
// value). The style is a data-style attribute on the <ul>/<ol>, the start
// the <ol>'s own start attribute, so both survive saving and copy/paste.

export type NumberStyle =
  | "decimal"
  | "decimal-paren"
  | "lower-alpha"
  | "upper-alpha"
  | "lower-roman"
  | "upper-roman"
  // Contracts' clause numbers: 1.1, 1.2 under clause 1, then (a), (i)
  | "outline"
  | "lower-alpha-parens"
  | "lower-roman-parens";

export type BulletStyle =
  "disc" | "circle" | "square" | "dash" | "arrow" | "check";

export type ListStyle = NumberStyle | BulletStyle;

export const NUMBER_STYLES: {
  id: NumberStyle;
  label: string;
  markers: [string, string, string];
}[] = [
  { id: "decimal", label: "Numbers: 1. 2. 3.", markers: ["1.", "2.", "3."] },
  {
    id: "decimal-paren",
    label: "Numbers: 1) 2) 3)",
    markers: ["1)", "2)", "3)"],
  },
  {
    id: "lower-alpha",
    label: "Lowercase letters: a. b. c.",
    markers: ["a.", "b.", "c."],
  },
  {
    id: "upper-alpha",
    label: "Capital letters: A. B. C.",
    markers: ["A.", "B.", "C."],
  },
  {
    id: "lower-roman",
    label: "Lowercase Roman: i. ii. iii.",
    markers: ["i.", "ii.", "iii."],
  },
  {
    id: "upper-roman",
    label: "Capital Roman: I. II. III.",
    markers: ["I.", "II.", "III."],
  },
  {
    id: "outline",
    label: "Clause numbers: 1.1 1.2 1.3",
    markers: ["1.1", "1.2", "1.3"],
  },
  {
    id: "lower-alpha-parens",
    label: "Letters in brackets: (a) (b) (c)",
    markers: ["(a)", "(b)", "(c)"],
  },
  {
    id: "lower-roman-parens",
    label: "Roman in brackets: (i) (ii) (iii)",
    markers: ["(i)", "(ii)", "(iii)"],
  },
];

/** Styles drawn with a ::marker of their own rather than list-style-type. */
const MARKER_CSS: Partial<Record<NumberStyle, string>> = {
  "decimal-paren": `counter(list-item) ") "`,
  // The numbers of the clauses it sits in, then its own: 1.12
  outline: `counters(list-item, ".") "  "`,
  "lower-alpha-parens": `"(" counter(list-item, lower-alpha) ")  "`,
  "lower-roman-parens": `"(" counter(list-item, lower-roman) ")  "`,
};

export const BULLET_STYLES: {
  id: BulletStyle;
  label: string;
  glyph: string;
}[] = [
  { id: "disc", label: "Filled circle", glyph: "•" },
  { id: "circle", label: "Hollow circle", glyph: "○" },
  { id: "square", label: "Square", glyph: "■" },
  { id: "dash", label: "Dash", glyph: "–" },
  { id: "arrow", label: "Arrow", glyph: "➢" },
  { id: "check", label: "Check mark", glyph: "✓" },
];

const NUMBER_IDS = new Set<string>(NUMBER_STYLES.map((s) => s.id));
const BULLET_IDS = new Set<string>(BULLET_STYLES.map((s) => s.id));

/** Whether `value` is a style a list of this tag can have. */
export function isListStyle(tag: string, value: string): boolean {
  if (tag === "OL") return NUMBER_IDS.has(value);
  if (tag === "UL") return BULLET_IDS.has(value);
  return false;
}

/** The style a list was given, or null for the default of its level. */
export function listStyleOf(list: Element): ListStyle | null {
  const value = list.getAttribute("data-style");
  return value && isListStyle(list.tagName, value)
    ? (value as ListStyle)
    : null;
}

/** Give a list a marker style (null: back to the default of its level). */
export function setListStyle(list: Element, style: ListStyle | null): void {
  if (style && isListStyle(list.tagName, style))
    list.setAttribute("data-style", style);
  else list.removeAttribute("data-style");
}

/** The number a list starts at. */
export function listStart(list: Element): number {
  const start = Number(list.getAttribute("start"));
  return Number.isInteger(start) && start > 0 ? start : 1;
}

function setStart(list: Element, start: number) {
  if (start > 1) list.setAttribute("start", String(Math.floor(start)));
  else list.removeAttribute("start");
}

const items = (list: Element) =>
  Array.from(list.children).filter((c) => c.tagName === "LI");

/**
 * Split a list so that `li` starts a list of its own (with the same tag and
 * style), and return that list. The first item's list is returned as it is.
 */
export function splitListAt(li: Element): Element {
  const list = li.parentElement!;
  if (items(list)[0] === li) return list;
  const rest = list.ownerDocument.createElement(list.tagName);
  for (const attr of Array.from(list.attributes))
    if (attr.name !== "start") rest.setAttribute(attr.name, attr.value);
  let n: ChildNode | null = li;
  while (n) {
    const next: ChildNode | null = n.nextSibling;
    rest.appendChild(n);
    n = next;
  }
  list.after(rest);
  return rest;
}

/** Restart numbering at 1 from this item, like Word. */
export function restartNumbering(li: Element): Element {
  const list = splitListAt(li);
  setStart(list, 1);
  return list;
}

/** Start numbering this item's list at `value`, splitting it there. */
export function setNumberingValue(li: Element, value: number): Element {
  const list = splitListAt(li);
  setStart(list, value);
  return list;
}

/** The nearest numbered list before this one at the same level. */
export function previousNumberedList(list: Element): Element | null {
  for (let el = list.previousElementSibling; el; el = el.previousElementSibling)
    if (el.tagName === "OL") return el;
  return null;
}

/**
 * Continue numbering from the numbered list before this one (Word's
 * "Continue numbering"). Returns false when there is no list before.
 */
export function continueNumbering(list: Element): boolean {
  const prev = previousNumberedList(list);
  if (!prev) return false;
  setStart(list, listStart(prev) + items(prev).length);
  return true;
}

const ROMAN: [number, string][] = [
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

function roman(n: number): string {
  let out = "";
  for (const [value, digits] of ROMAN)
    while (n >= value) {
      out += digits;
      n -= value;
    }
  return out;
}

function alpha(n: number): string {
  let out = "";
  while (n > 0) {
    n--;
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

/**
 * The marker of the n-th item (1-based) in a style, e.g. "iv." or "3)".
 * An outline number starts with the numbers of the items it sits in.
 */
export function numberMarker(
  style: NumberStyle,
  n: number,
  parents: number[] = [],
): string {
  switch (style) {
    case "decimal-paren":
      return `${n})`;
    case "outline":
      return [...parents, n].join(".");
    case "lower-alpha-parens":
      return `(${alpha(n)})`;
    case "lower-roman-parens":
      return `(${roman(n)})`;
    case "lower-alpha":
      return `${alpha(n)}.`;
    case "upper-alpha":
      return `${alpha(n).toUpperCase()}.`;
    case "lower-roman":
      return `${roman(n)}.`;
    case "upper-roman":
      return `${roman(n).toUpperCase()}.`;
    default:
      return `${n}.`;
  }
}

/** The default number style of a nesting level (1. then a. then i.), like Word. */
export function defaultNumberStyle(level: number): NumberStyle {
  return (["decimal", "lower-alpha", "lower-roman"] as const)[level % 3]!;
}

/** How deep a list is nested in other lists (0 for a top-level list). */
export function listDepth(list: Element): number {
  let depth = 0;
  for (let p = list.parentElement; p; p = p.parentElement)
    if (p.tagName === "UL" || p.tagName === "OL") depth++;
  return depth;
}

/** The style a list shows: its own, or the default of its level. */
export function shownListStyle(list: Element): ListStyle {
  const own = listStyleOf(list);
  if (own) return own;
  const depth = listDepth(list);
  return list.tagName === "OL"
    ? defaultNumberStyle(depth)
    : (["disc", "circle", "square"] as const)[depth % 3]!;
}

/**
 * The CSS that draws each style, for the editor and the exported page.
 * Bullets are strings so dashes, arrows and checks print as they look.
 */
export const LIST_STYLE_CSS = [
  ...NUMBER_STYLES.filter((s) => !MARKER_CSS[s.id]).map(
    (s) => `ol[data-style="${s.id}"] > li { list-style-type: ${s.id}; }`,
  ),
  ...Object.entries(MARKER_CSS).flatMap(([id, content]) => [
    `ol[data-style="${id}"] > li { list-style-type: decimal; }`,
    `ol[data-style="${id}"] > li::marker { content: ${content}; }`,
  ]),
  `ul[data-style="disc"] > li { list-style-type: disc; }`,
  `ul[data-style="circle"] > li { list-style-type: circle; }`,
  `ul[data-style="square"] > li { list-style-type: square; }`,
  `ul[data-style="dash"] > li { list-style-type: "–  "; }`,
  `ul[data-style="arrow"] > li { list-style-type: "➢  "; }`,
  `ul[data-style="check"] > li { list-style-type: "✓  "; }`,
].join("\n  ");
