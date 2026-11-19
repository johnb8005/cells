// Review > Track changes, like Word's: while it is on, typed text is kept
// as an insertion and deleted text stays, struck through, as a deletion,
// each signed with its author and time. Accept or reject them one by one
// or all at once. Stored in the HTML:
//
//   <ins class="tc-ins" data-author="Ana" data-date="2026-11-19T…">new</ins>
//   <del class="tc-del" data-author="Ana" data-date="2026-11-19T…">old</del>
//
// Pure DOM helpers; the editor wires them to typing and the review bar.

export const INS_CLASS = "tc-ins";
export const DEL_CLASS = "tc-del";
export const CHANGE_SELECTOR = `ins.${INS_CLASS}, del.${DEL_CLASS}`;

/** Who made a change and when (ISO date). */
export interface ChangeMeta {
  author: string;
  date: string;
}

export interface TrackedChange {
  el: HTMLElement;
  kind: "insertion" | "deletion";
  author: string;
  date: string;
  text: string;
}

/** Text tracking never touches: footnote marks, comments, tables of contents. */
const OFF_LIMITS =
  "sup.fn-ref, .doc-comments, .doc-toc, [contenteditable='false']";

const parentEl = (node: Node | null): Element | null =>
  !node ? null : node.nodeType === 1 ? (node as Element) : node.parentElement;

function trackedAncestor(node: Node | null, cls: string): HTMLElement | null {
  return (parentEl(node)?.closest(
    cls === INS_CLASS ? `ins.${INS_CLASS}` : `del.${DEL_CLASS}`,
  ) ?? null) as HTMLElement | null;
}

function changeEl(
  doc: Document,
  kind: "ins" | "del",
  meta: ChangeMeta,
): HTMLElement {
  const el = doc.createElement(kind);
  el.className = kind === "ins" ? INS_CLASS : DEL_CLASS;
  el.dataset.author = meta.author;
  el.dataset.date = meta.date;
  return el;
}

const sameAuthor = (el: Element | null, meta: ChangeMeta) =>
  el instanceof HTMLElement && el.dataset.author === meta.author;

/** Every tracked change, in document order. */
export function listChanges(root: Element): TrackedChange[] {
  return Array.from(root.querySelectorAll<HTMLElement>(CHANGE_SELECTOR)).map(
    (el) => ({
      el,
      kind: el.tagName === "INS" ? "insertion" : "deletion",
      author: el.dataset.author || "Unknown",
      date: el.dataset.date || "",
      text: el.textContent ?? "",
    }),
  );
}

function unwrap(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  el.remove();
  parent.normalize();
}

/** Keep a change: an insertion becomes plain text, a deletion goes. */
export function acceptChange(el: Element): void {
  if (el.classList.contains(INS_CLASS)) unwrap(el);
  else if (el.classList.contains(DEL_CLASS)) el.remove();
}

/** Undo a change: an insertion goes, a deletion becomes plain text again. */
export function rejectChange(el: Element): void {
  if (el.classList.contains(INS_CLASS)) el.remove();
  else if (el.classList.contains(DEL_CLASS)) unwrap(el);
}

export function acceptAll(root: Element): number {
  const changes = listChanges(root);
  changes.forEach((c) => acceptChange(c.el));
  return changes.length;
}

export function rejectAll(root: Element): number {
  const changes = listChanges(root);
  changes.forEach((c) => rejectChange(c.el));
  return changes.length;
}

/** The document as it reads with every change accepted (for counts, exports). */
export function acceptedHtml(html: string): string {
  if (!html.includes(DEL_CLASS) && !html.includes(INS_CLASS)) return html;
  return html
    .replace(/<del class="tc-del"[^>]*>[\s\S]*?<\/del>/g, "")
    .replace(/<ins class="tc-ins"[^>]*>([\s\S]*?)<\/ins>/g, "$1");
}

/**
 * Mark the text of `range` deleted (Track changes on). Text someone
 * inserted while tracking just goes; text already deleted stays as it is.
 * Returns where the caret goes: before the deleted text (`backward`) or
 * after it.
 */
export function trackedDelete(
  root: Element,
  range: Range,
  meta: ChangeMeta,
  backward = true,
): { node: Node; offset: number } {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* SHOW_TEXT */);
  const pieces: { text: Text; start: number; end: number }[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    if (!text.data || !range.intersectsNode(text)) continue;
    if (text.parentElement?.closest(OFF_LIMITS)) continue;
    const start = text === range.startContainer ? range.startOffset : 0;
    const end = text === range.endContainer ? range.endOffset : text.length;
    if (start < end) pieces.push({ text, start, end });
  }
  // Where the caret goes if nothing is left to stand next to
  let caret: { node: Node; offset: number } = backward
    ? { node: range.startContainer, offset: range.startOffset }
    : { node: range.endContainer, offset: range.endOffset };
  let first: Node | null = null;
  let last: Node | null = null;
  for (const piece of pieces) {
    let { text } = piece;
    if (piece.end < text.length) text.splitText(piece.end);
    if (piece.start > 0) text = text.splitText(piece.start);
    const ins = trackedAncestor(text, INS_CLASS);
    if (ins) {
      // A tracked insertion is simply taken out again
      caret = { node: text.parentNode!, offset: indexOf(text) };
      text.remove();
      if (!ins.textContent && ins.parentNode) {
        caret = { node: ins.parentNode, offset: indexOf(ins) };
        ins.remove();
      }
      continue;
    }
    const del = trackedAncestor(text, DEL_CLASS);
    if (del) {
      first ??= del;
      last = del;
      continue;
    }
    // Next to a deletion by the same person: grow it
    const prev = text.previousSibling;
    const next = text.nextSibling;
    if (
      prev instanceof Element &&
      prev.matches(`del.${DEL_CLASS}`) &&
      sameAuthor(prev, meta)
    ) {
      prev.appendChild(text);
      first ??= prev;
      last = prev;
      if (
        next instanceof Element &&
        next.matches(`del.${DEL_CLASS}`) &&
        sameAuthor(next, meta)
      ) {
        while (next.firstChild) prev.appendChild(next.firstChild);
        next.remove();
      }
      continue;
    }
    if (
      next instanceof Element &&
      next.matches(`del.${DEL_CLASS}`) &&
      sameAuthor(next, meta)
    ) {
      next.insertBefore(text, next.firstChild);
      first ??= next;
      last = next;
      continue;
    }
    const del2 = changeEl(doc, "del", meta);
    text.replaceWith(del2);
    del2.appendChild(text);
    first ??= del2;
    last = del2;
  }
  if (backward && first?.parentNode) {
    caret = { node: first.parentNode, offset: indexOf(first) };
  } else if (!backward && last?.parentNode) {
    caret = { node: last.parentNode, offset: indexOf(last) + 1 };
  }
  return caret;
}

const indexOf = (node: Node) =>
  Array.prototype.indexOf.call(node.parentNode!.childNodes, node) as number;

/**
 * Insert `text` at a collapsed position as a tracked insertion (Track
 * changes on), joining the author's insertion it is in or next to.
 * Returns the caret after the text.
 */
export function trackedInsert(
  root: Element,
  at: { node: Node; offset: number },
  text: string,
  meta: ChangeMeta,
): { node: Node; offset: number } {
  const doc = root.ownerDocument;
  let { node, offset } = at;
  // Never type inside deleted text: go to its end
  const del = trackedAncestor(node, DEL_CLASS);
  if (del?.parentNode) {
    node = del.parentNode;
    offset = indexOf(del) + 1;
  }
  // Inside the author's own insertion: just add the text there
  const ins = trackedAncestor(node, INS_CLASS);
  if (ins && sameAuthor(ins, meta)) {
    if (node.nodeType === 3) {
      (node as Text).insertData(offset, text);
      return { node, offset: offset + text.length };
    }
    const t = doc.createTextNode(text);
    node.insertBefore(t, node.childNodes[offset] ?? null);
    return { node: t, offset: text.length };
  }
  // In a text node: split it there
  let parent: Node;
  let before: Node | null;
  if (node.nodeType === 3) {
    const t = node as Text;
    parent = t.parentNode!;
    if (offset === 0) before = t;
    else if (offset >= t.length) before = t.nextSibling;
    else before = t.splitText(offset);
  } else {
    parent = node;
    before = node.childNodes[offset] ?? null;
  }
  // Right after (or before) the author's insertion: extend it
  const prev = before ? before.previousSibling : parent.lastChild;
  if (
    prev instanceof Element &&
    prev.matches(`ins.${INS_CLASS}`) &&
    sameAuthor(prev, meta)
  ) {
    const last = prev.lastChild;
    if (last?.nodeType === 3) {
      (last as Text).appendData(text);
      return { node: last, offset: (last as Text).length };
    }
    const t = doc.createTextNode(text);
    prev.appendChild(t);
    return { node: t, offset: text.length };
  }
  if (
    before instanceof Element &&
    before.matches(`ins.${INS_CLASS}`) &&
    sameAuthor(before, meta)
  ) {
    const t = doc.createTextNode(text);
    before.insertBefore(t, before.firstChild);
    return { node: t, offset: text.length };
  }
  const el = changeEl(doc, "ins", meta);
  const t = doc.createTextNode(text);
  el.appendChild(t);
  // An empty paragraph's <br> placeholder goes once there is text
  if (
    before instanceof HTMLBRElement &&
    !before.nextSibling &&
    parent.childNodes.length === 1
  ) {
    parent.replaceChild(el, before);
  } else {
    parent.insertBefore(el, before);
  }
  return { node: t, offset: text.length };
}

/** The change at a node, if it is in one. */
export function changeAt(node: Node | null): HTMLElement | null {
  return (parentEl(node)?.closest(CHANGE_SELECTOR) as HTMLElement) ?? null;
}
