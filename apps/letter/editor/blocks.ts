// Paragraph-level helpers for the Letter editor: which blocks a selection
// covers, paragraph styles, indentation, line spacing, task lists, and the
// formatting state the toolbar shows.

export type BlockStyle = "p" | "title" | "subtitle" | "h1" | "h2" | "h3" | "h4";

export const BLOCK_STYLES: {
  id: BlockStyle;
  label: string;
  shortcut?: string;
}[] = [
  { id: "p", label: "Normal text", shortcut: "0" },
  { id: "title", label: "Title" },
  { id: "subtitle", label: "Subtitle" },
  { id: "h1", label: "Heading 1", shortcut: "1" },
  { id: "h2", label: "Heading 2", shortcut: "2" },
  { id: "h3", label: "Heading 3", shortcut: "3" },
  { id: "h4", label: "Heading 4", shortcut: "4" },
];

/** Blocks that hold a line of text (the things styles and spacing apply to). */
const TEXT_BLOCK = /^(P|H[1-6]|LI|PRE|DIV|TD|TH|BLOCKQUOTE)$/;
const CONTAINER =
  /^(P|H[1-6]|LI|PRE|DIV|BLOCKQUOTE|UL|OL|TABLE|THEAD|TBODY|TFOOT|TR|TD|TH)$/;

/** Indentation step: half an inch, like Word and Google Docs. */
export const INDENT_PX = 48;

function hasBlockChild(el: Element) {
  return Array.from(el.children).some((c) => CONTAINER.test(c.tagName));
}

/** The innermost text block containing node (inside root). */
export function blockOf(
  root: HTMLElement,
  node: Node | null,
): HTMLElement | null {
  let n: Node | null = node;
  while (n && n !== root) {
    if (n.nodeType === 1 && TEXT_BLOCK.test((n as Element).tagName)) {
      const el = n as HTMLElement;
      if (el.tagName !== "BLOCKQUOTE" || !hasBlockChild(el)) return el;
    }
    n = n.parentNode;
  }
  return null;
}

/** Text blocks the range touches, in document order. */
export function blocksInRange(root: HTMLElement, range: Range): HTMLElement[] {
  const start = blockOf(root, range.startContainer);
  if (range.collapsed) return start ? [start] : [];
  const out: HTMLElement[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    if (!TEXT_BLOCK.test(el.tagName)) continue;
    if (el.tagName !== "LI" && hasBlockChild(el)) continue;
    if (!rangeTouches(range, el)) continue;
    if (el.tagName === "LI") {
      // an item counts when its own text is selected, not just its sub-items
      const own = Array.from(el.childNodes).filter(
        (n) => !/^(UL|OL)$/.test(n.nodeName),
      );
      if (
        own.length < el.childNodes.length &&
        !own.some((n) => range.intersectsNode(n))
      )
        continue;
    }
    out.push(el);
  }
  // A range ending at offset 0 of a block doesn't really include it
  const last = out[out.length - 1];
  if (
    out.length > 1 &&
    last &&
    range.endOffset === 0 &&
    last.contains(range.endContainer)
  )
    out.pop();
  if (!out.length && start) out.push(start);
  return out;
}

function rangeTouches(range: Range, el: Element): boolean {
  const doc = el.ownerDocument;
  const r = doc.createRange();
  r.selectNodeContents(el);
  // el ends before range starts, or starts after range ends → no overlap
  return (
    range.compareBoundaryPoints(Range.END_TO_START, r) <= 0 &&
    range.compareBoundaryPoints(Range.START_TO_END, r) >= 0
  );
}

export function blockStyleOf(block: HTMLElement | null): BlockStyle {
  if (!block) return "p";
  const tag = block.tagName;
  if (/^H[1-4]$/.test(tag)) return tag.toLowerCase() as BlockStyle;
  if (/^H[5-6]$/.test(tag)) return "h4";
  if (block.classList.contains("doc-title")) return "title";
  if (block.classList.contains("doc-subtitle")) return "subtitle";
  // a heading inside a list item
  const inner = block.querySelector(
    ":scope > h1, :scope > h2, :scope > h3, :scope > h4",
  );
  if (inner) return inner.tagName.toLowerCase() as BlockStyle;
  return "p";
}

/** Give each block the paragraph style, keeping its content and inline style. */
export function setBlockStyle(blocks: HTMLElement[], style: BlockStyle) {
  const tag =
    style === "title" || style === "subtitle" ? "P" : style.toUpperCase();
  for (const block of blocks) {
    // list items and cells keep their element; style the paragraph inside
    let target = block;
    if (/^(LI|TD|TH)$/.test(block.tagName)) {
      const inner = block.querySelector<HTMLElement>(
        ":scope > p, :scope > h1, :scope > h2, :scope > h3, :scope > h4",
      );
      if (inner) target = inner;
      else {
        if (style === "p") continue;
        const wrapper = block.ownerDocument.createElement(tag);
        const nested = Array.from(block.childNodes).filter(
          (n) => !(n.nodeName === "UL" || n.nodeName === "OL"),
        );
        nested.forEach((n) => wrapper.appendChild(n));
        block.insertBefore(wrapper, block.firstChild);
        target = wrapper;
      }
    }
    let el = target;
    if (target.tagName !== tag && /^(P|H[1-6]|DIV|PRE)$/.test(target.tagName)) {
      el = target.ownerDocument.createElement(tag);
      for (const attr of Array.from(target.attributes))
        el.setAttribute(attr.name, attr.value);
      if (target.tagName === "PRE") {
        el.textContent = target.textContent;
      } else {
        while (target.firstChild) el.appendChild(target.firstChild);
      }
      target.replaceWith(el);
    } else if (target.tagName !== tag) {
      continue;
    }
    el.classList.remove("doc-title", "doc-subtitle");
    if (style === "title") el.classList.add("doc-title");
    if (style === "subtitle") el.classList.add("doc-subtitle");
    if (!el.classList.length) el.removeAttribute("class");
  }
}

function marginLeft(el: HTMLElement): number {
  return parseFloat(el.style.marginLeft || "0") || 0;
}

/** Indent (delta 1) or outdent (-1) blocks that aren't list items. */
export function indentBlocks(blocks: HTMLElement[], delta: number) {
  for (const el of blocks) {
    const next = Math.max(0, marginLeft(el) + delta * INDENT_PX);
    el.style.marginLeft = next ? `${next}px` : "";
    if (!el.getAttribute("style")) el.removeAttribute("style");
  }
}

export const LINE_SPACINGS = [
  { value: "1", label: "Single" },
  { value: "1.15", label: "1.15" },
  { value: "1.5", label: "1.5" },
  { value: "2", label: "Double" },
];

export function setLineHeight(blocks: HTMLElement[], value: string | null) {
  for (const el of blocks) {
    el.style.lineHeight = value ?? "";
    // Word's spacing from an opened file no longer applies
    el.style.removeProperty("--word-line");
    if (!el.getAttribute("style")) el.removeAttribute("style");
  }
}

export function lineHeightOf(block: HTMLElement | null): string | null {
  let n: HTMLElement | null = block;
  while (n) {
    if (n.style?.lineHeight) return n.style.lineHeight;
    n = n.parentElement;
    if (n?.isContentEditable === false || n?.getAttribute("contenteditable"))
      break;
  }
  return null;
}

/** A checkbox at the start of every item of task lists (Enter makes items without). */
export function ensureTaskCheckboxes(root: HTMLElement): boolean {
  let changed = false;
  for (const li of Array.from(root.querySelectorAll("ul.task-list > li"))) {
    const first = li.firstElementChild;
    const hasBox =
      li.querySelector(":scope > input[type=checkbox]") ||
      (first?.tagName === "P" &&
        first.querySelector(":scope > input[type=checkbox]"));
    if (!hasBox) {
      const box = li.ownerDocument.createElement("input");
      box.type = "checkbox";
      li.insertBefore(box, li.firstChild);
      changed = true;
    }
  }
  return changed;
}

export function closestList(
  root: HTMLElement,
  node: Node | null,
): HTMLElement | null {
  let n: Node | null = node;
  while (n && n !== root) {
    if (n.nodeName === "UL" || n.nodeName === "OL") return n as HTMLElement;
    n = n.parentNode;
  }
  return null;
}
