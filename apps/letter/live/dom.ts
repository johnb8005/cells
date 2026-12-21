// The editor's page as live-editing blocks (see letterLive.ts): each
// top-level element is a block, named by its `data-b` attribute.
import type { Block } from "./letterLive";

export const BLOCK_ATTR = "data-b";

export function newBlockId(): string {
  return "b" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

/**
 * The page's blocks, naming any block that has no name yet (a new
 * paragraph, or one that copied its name from the one it was split from).
 */
export function readBlocks(root: HTMLElement): Block[] {
  const seen = new Set<string>();
  const blocks: Block[] = [];
  for (const el of Array.from(root.children) as HTMLElement[]) {
    let id = el.getAttribute(BLOCK_ATTR);
    if (!id || seen.has(id)) {
      id = newBlockId();
      el.setAttribute(BLOCK_ATTR, id);
    }
    seen.add(id);
    blocks.push({ id, html: el.outerHTML });
  }
  return blocks;
}

const ACTIVE_TAGS =
  "script, iframe, frame, frameset, object, embed, link, meta, base, form, noscript, template";
const URL_ATTRS = new Set([
  "href",
  "src",
  "xlink:href",
  "action",
  "formaction",
]);
// Browsers ignore tabs, newlines and control characters in a scheme
const UNSAFE_URL = /^(javascript|vbscript):|^data:text\/html/i;
const unsafeUrl = (value: string) =>
  UNSAFE_URL.test(value.replace(/[\s\u0000-\u001f]/g, ""));

/**
 * Remove what could run script from HTML another editor sent: script-like
 * elements, inline event handlers and javascript: links. The page's CSP
 * already refuses to run them; this keeps them out of the document too.
 * Works on inert content (a <template>'s), before it goes on the page.
 */
export function stripActive(root: DocumentFragment | Element): void {
  for (const el of Array.from(root.querySelectorAll(ACTIVE_TAGS))) el.remove();
  for (const el of Array.from(root.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name.startsWith("on") ||
        name === "srcdoc" ||
        (URL_ATTRS.has(name) && unsafeUrl(attr.value))
      )
        el.removeAttribute(attr.name);
    }
  }
}

/** A point in a block, as a count of characters from its start. */
export function textOffset(block: Node, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(block);
  try {
    range.setEnd(node, offset);
  } catch {
    return 0;
  }
  return range.toString().length;
}

/** The point `n` characters into `block` (its end when it's shorter). */
export function pointAt(
  block: Node,
  n: number,
): { node: Node; offset: number } {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let left = n;
  let last: Text | null = null;
  for (
    let t = walker.nextNode() as Text | null;
    t;
    t = walker.nextNode() as Text | null
  ) {
    if (left <= t.data.length) return { node: t, offset: left };
    left -= t.data.length;
    last = t;
  }
  if (last) return { node: last, offset: last.data.length };
  return { node: block, offset: 0 };
}

/** The top-level block holding `node`, if it's on the page. */
export function blockOf(
  root: HTMLElement,
  node: Node | null,
): HTMLElement | null {
  let n: Node | null = node;
  while (n && n.parentNode !== root) n = n.parentNode;
  return n && n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement) : null;
}

/** Where the selection is, by block name and characters into it. */
export interface BlockPoint {
  b: string;
  o: number;
}

export function pointOf(
  root: HTMLElement,
  node: Node | null,
  offset: number,
): BlockPoint | null {
  const block = blockOf(root, node);
  const b = block?.getAttribute(BLOCK_ATTR);
  if (!block || !b || !node) return null;
  return { b, o: textOffset(block, node, offset) };
}

function find(root: HTMLElement, b: string): HTMLElement | null {
  for (const el of Array.from(root.children) as HTMLElement[])
    if (el.getAttribute(BLOCK_ATTR) === b) return el;
  return null;
}

export function resolvePoint(
  root: HTMLElement,
  p: BlockPoint,
): { node: Node; offset: number } | null {
  const block = find(root, p.b);
  return block ? pointAt(block, p.o) : null;
}

/** Where offset `o` in `before` is in `after` (text changed in one place). */
export function shiftOffset(before: string, after: string, o: number): number {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let tail = 0;
  while (
    tail < max - start &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail++;
  if (o <= start) return o;
  if (o >= before.length - tail) return o + after.length - before.length;
  return Math.min(o, after.length - tail);
}

/**
 * Make the page show `blocks`, touching only the blocks that changed, and
 * keep the selection on the same text.
 */
export function writeBlocks(root: HTMLElement, blocks: Block[]): void {
  const sel = document.getSelection();
  const inside = !!sel?.anchorNode && root.contains(sel.anchorNode);
  const anchor = inside
    ? pointOf(root, sel!.anchorNode, sel!.anchorOffset)
    : null;
  const focus = inside ? pointOf(root, sel!.focusNode, sel!.focusOffset) : null;

  const existing = new Map<string, HTMLElement>();
  for (const el of Array.from(root.children) as HTMLElement[]) {
    const id = el.getAttribute(BLOCK_ATTR);
    if (id && !existing.has(id)) existing.set(id, el);
  }
  const tpl = document.createElement("template");
  const wanted: Element[] = blocks.map((b) => {
    const el = existing.get(b.id);
    if (el && el.outerHTML === b.html) return el;
    tpl.innerHTML = b.html;
    // The HTML comes from other editors: nothing in it may run
    stripActive(tpl.content);
    const made = tpl.content.firstElementChild ?? document.createElement("p");
    made.setAttribute(BLOCK_ATTR, b.id);
    // Someone else typed in the paragraph with the caret: keep it on the
    // same text (after what they typed before it)
    if (el)
      for (const p of [anchor, focus])
        if (p?.b === b.id)
          p.o = shiftOffset(el.textContent ?? "", made.textContent ?? "", p.o);
    return made;
  });
  const keep = new Set(wanted);
  for (const child of Array.from(root.childNodes))
    if (!keep.has(child as Element)) child.remove();
  wanted.forEach((el, i) => {
    if (root.children[i] !== el)
      root.insertBefore(el, root.children[i] ?? null);
  });

  if (anchor && focus && sel) {
    const a = resolvePoint(root, anchor);
    const f = resolvePoint(root, focus);
    if (a && f) {
      try {
        sel.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
      } catch {
        // the text moved: leave the selection where it is
      }
    }
  }
}
