// Bulleted, numbered and check lists for the Letter editor.
//
// The browser's list commands nest <ul> inside <p> and lose the caret, so
// the editor does lists itself: wrap paragraphs into list items, switch a
// list's kind, lift items back out to paragraphs, and indent/outdent items
// by moving them into (or out of) a nested list.

export type ListKind = "ul" | "ol" | "task";

const LIST = /^(UL|OL)$/;

export function listKind(list: Element): ListKind {
  if (list.tagName === "OL") return "ol";
  return list.classList.contains("task-list") ? "task" : "ul";
}

function makeList(doc: Document, kind: ListKind): HTMLElement {
  const list = doc.createElement(kind === "ol" ? "ol" : "ul");
  if (kind === "task") list.className = "task-list";
  return list;
}

function checkbox(doc: Document) {
  const box = doc.createElement("input");
  box.type = "checkbox";
  return box;
}

function leadingCheckbox(li: Element): Element | null {
  const first = li.firstElementChild;
  return first?.tagName === "INPUT" &&
    (first as HTMLInputElement).type === "checkbox"
    ? first
    : null;
}

/** Make sure an item has something to put the caret in. */
function ensureContent(el: Element) {
  const meaningful = Array.from(el.childNodes).some(
    (n) =>
      (n.nodeType === 3 && (n as Text).data.length) ||
      (n.nodeType === 1 && !(n.nodeName === "INPUT")),
  );
  if (!meaningful) el.appendChild(el.ownerDocument.createElement("br"));
}

/** Change a list's kind in place (ul ↔ ol, checkboxes on/off). */
export function setListKind(list: HTMLElement, kind: ListKind): HTMLElement {
  let el = list;
  const wantTag = kind === "ol" ? "OL" : "UL";
  if (list.tagName !== wantTag) {
    el = list.ownerDocument.createElement(wantTag);
    for (const attr of Array.from(list.attributes))
      // A bullet style means nothing to a numbered list, and back
      if (attr.name !== "data-style" && attr.name !== "start")
        el.setAttribute(attr.name, attr.value);
    while (list.firstChild) el.appendChild(list.firstChild);
    list.replaceWith(el);
  }
  el.classList.toggle("task-list", kind === "task");
  if (!el.classList.length) el.removeAttribute("class");
  for (const li of Array.from(el.children)) {
    if (li.tagName !== "LI") continue;
    const box = leadingCheckbox(li);
    if (kind === "task" && !box)
      li.insertBefore(checkbox(el.ownerDocument), li.firstChild);
    if (kind !== "task" && box) {
      box.remove();
      // drop the space that followed the checkbox
      const t = li.firstChild;
      if (t?.nodeType === 3)
        (t as Text).data = (t as Text).data.replace(/^ /, "");
      ensureContent(li);
    }
  }
  return el;
}

/** Turn a list item back into a paragraph, splitting its list around it. */
export function liftItem(li: HTMLElement): HTMLElement {
  const doc = li.ownerDocument;
  const list = li.parentElement!;
  const tail = list.cloneNode(false) as HTMLElement;
  while (li.nextSibling) tail.appendChild(li.nextSibling);

  const p = doc.createElement("p");
  const nested: Element[] = [];
  const box = leadingCheckbox(li);
  if (box) box.remove();
  for (const child of Array.from(li.childNodes)) {
    if (child.nodeType === 1 && LIST.test(child.nodeName))
      nested.push(child as Element);
    else if (child.nodeType === 1 && /^(P|H[1-6])$/.test(child.nodeName)) {
      // <li><p>text</p></li>: keep the paragraph's own element
      if (!p.hasChildNodes()) {
        for (const attr of Array.from((child as Element).attributes))
          p.setAttribute(attr.name, attr.value);
      }
      while (child.firstChild) p.appendChild(child.firstChild);
      child.remove();
    } else p.appendChild(child);
  }
  if (p.firstChild?.nodeType === 3)
    (p.firstChild as Text).data = (p.firstChild as Text).data.replace(/^ /, "");
  ensureContent(p);
  if (li.style.cssText) p.style.cssText = li.style.cssText;

  list.after(p);
  let after: Element = p;
  for (const n of nested) {
    after.after(n);
    after = n;
  }
  if (tail.childNodes.length) after.after(tail);
  li.remove();
  if (!list.children.length) list.remove();
  return p;
}

/** Wrap consecutive sibling blocks into list items of a new list. */
function wrapBlocks(blocks: HTMLElement[], kind: ListKind): HTMLElement[] {
  const doc = blocks[0]!.ownerDocument;
  const items: HTMLElement[] = [];
  let list: HTMLElement | null = null;
  let last: Element | null = null;
  for (const block of blocks) {
    if (/^(TD|TH)$/.test(block.tagName)) {
      // inside a table cell the list goes inside the cell
      const l = makeList(doc, kind);
      const li = doc.createElement("li");
      while (block.firstChild) li.appendChild(block.firstChild);
      ensureContent(li);
      l.appendChild(li);
      block.appendChild(l);
      items.push(li);
      list = null;
      continue;
    }
    if (!list || last?.nextElementSibling !== block) {
      // join a list of the same kind right before this block
      const prev = block.previousElementSibling;
      if (prev && LIST.test(prev.tagName) && listKind(prev) === kind)
        list = prev as HTMLElement;
      else {
        list = makeList(doc, kind);
        block.before(list);
      }
    }
    const li = doc.createElement("li");
    if (block.style.cssText) li.style.cssText = block.style.cssText;
    if (/^H[1-6]$/.test(block.tagName) || block.classList.length) {
      // keep headings as headings inside the item
      li.appendChild(block);
    } else {
      while (block.firstChild) li.appendChild(block.firstChild);
      block.remove();
    }
    ensureContent(li);
    list.appendChild(li);
    items.push(li);
    last = list;
  }
  return items;
}

function itemOf(block: HTMLElement): HTMLElement | null {
  if (block.tagName === "LI") return block;
  const li = block.parentElement;
  return li?.tagName === "LI" ? li : null;
}

/**
 * The list button: if every selected block is an item of a list of this
 * kind, the items become paragraphs again; otherwise they all become items
 * of a list of this kind. Returns the elements that now hold the text.
 */
export function toggleList(
  blocks: HTMLElement[],
  kind: ListKind,
): HTMLElement[] {
  if (!blocks.length) return [];
  const items = blocks.map(itemOf);
  const allItems = items.every((li): li is HTMLElement => !!li);
  if (allItems && items.every((li) => listKind(li.parentElement!) === kind)) {
    return items.map((li) => liftItem(li));
  }
  // Items of other lists switch kind; paragraphs are wrapped
  const lists = new Set<HTMLElement>();
  const plain: HTMLElement[] = [];
  blocks.forEach((b, i) => {
    const li = items[i];
    if (li) lists.add(li.parentElement!);
    else plain.push(b);
  });
  for (const l of lists) setListKind(l, kind);
  const wrapped = plain.length ? wrapBlocks(plain, kind) : [];
  if (kind === "task") {
    for (const li of wrapped)
      if (!leadingCheckbox(li))
        li.insertBefore(checkbox(li.ownerDocument), li.firstChild);
  }
  return [...items.filter((x): x is HTMLElement => !!x), ...wrapped];
}

/** Nest an item under the item above it (Tab). */
export function indentItem(li: HTMLElement): boolean {
  const prev = li.previousElementSibling as HTMLElement | null;
  if (!prev || prev.tagName !== "LI") return false;
  const parentList = li.parentElement!;
  let sub = prev.lastElementChild as HTMLElement | null;
  if (!sub || !LIST.test(sub.tagName)) {
    sub = parentList.cloneNode(false) as HTMLElement;
    prev.appendChild(sub);
  }
  sub.appendChild(li);
  return true;
}

/** Move an item one level out (Shift+Tab); top-level items become paragraphs. */
export function outdentItem(li: HTMLElement): HTMLElement {
  const list = li.parentElement!;
  const parentLi = list.parentElement;
  if (!parentLi || parentLi.tagName !== "LI") return liftItem(li);
  // items after this one stay nested, now under this item
  if (li.nextElementSibling) {
    const rest = list.cloneNode(false) as HTMLElement;
    while (li.nextSibling) rest.appendChild(li.nextSibling);
    li.appendChild(rest);
  }
  parentLi.after(li);
  if (!list.children.length) list.remove();
  return li;
}

/** Indent or outdent the items among blocks; returns false if none were items. */
export function indentItems(blocks: HTMLElement[], delta: 1 | -1): boolean {
  const items = Array.from(
    new Set(blocks.map(itemOf).filter((x): x is HTMLElement => !!x)),
  );
  if (!items.length) return false;
  // a parent and its child both selected: only move the parent
  const top = items.filter(
    (li) => !items.some((o) => o !== li && o.contains(li)),
  );
  for (const li of top) {
    if (delta > 0) indentItem(li);
    else outdentItem(li);
  }
  return true;
}
