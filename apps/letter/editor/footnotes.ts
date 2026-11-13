// Insert > Footnote (Ctrl+Alt+F), like Word: a numbered mark in the text
// and the note's text in a list at the end of the document. Marks are
// numbered in document order, and the list follows them: deleting a mark
// deletes its note.
//
// In the document:
//   <sup class="fn-ref" data-fn="ID" contenteditable="false">1</sup>
//   …
//   <div class="doc-footnotes"><ol><li data-fn="ID">Note text</li></ol></div>

export const FOOTNOTES_CLASS = "doc-footnotes";

let counter = 0;
/** A new footnote id (unique within a document). */
export function newFootnoteId(): string {
  counter = (counter + 1) % 1e6;
  return `fn${Date.now().toString(36)}${counter.toString(36)}`;
}

/** A footnote mark to insert at the caret. */
export function footnoteRefHtml(id: string): string {
  return `<sup class="fn-ref" data-fn="${id}" contenteditable="false">*</sup>`;
}

/** The footnote marks in the text, in document order. */
export function footnoteRefs(root: Element): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>("sup.fn-ref")).filter(
    (sup) => !sup.closest(`.${FOOTNOTES_CLASS}`),
  );
}

const isEmpty = (el: Element) =>
  !(el.textContent ?? "").trim() && !el.querySelector("img");

/**
 * Bring the footnotes in line with their marks: number the marks, keep one
 * note per mark in the same order, drop notes whose mark is gone, and keep
 * the list at the end of the document. Only changes what differs, so the
 * caret stays put while typing. Returns whether anything changed.
 */
export function refreshFootnotes(root: Element): boolean {
  const doc = root.ownerDocument;
  let changed = false;
  const refs = footnoteRefs(root);
  let box = root.querySelector<HTMLElement>(`:scope > .${FOOTNOTES_CLASS}`);
  // A stray list (pasted inside something else) is moved to the end
  for (const other of Array.from(
    root.querySelectorAll<HTMLElement>(`.${FOOTNOTES_CLASS}`),
  )) {
    if (other === box) continue;
    if (!box) {
      box = other;
    } else {
      for (const li of Array.from(other.querySelectorAll("li"))) {
        box.querySelector("ol")?.appendChild(li);
      }
      other.remove();
    }
    changed = true;
  }

  if (!refs.length) {
    if (box) {
      box.remove();
      changed = true;
    }
    return changed;
  }

  // Each mark gets its own id and its number
  const seen = new Set<string>();
  refs.forEach((sup, i) => {
    let id = sup.dataset.fn;
    if (!id || !/^[\w-]+$/.test(id) || seen.has(id)) {
      id = newFootnoteId();
      sup.dataset.fn = id;
      changed = true;
    }
    seen.add(id);
    const number = String(i + 1);
    if (sup.textContent !== number) {
      sup.textContent = number;
      changed = true;
    }
    if (sup.getAttribute("contenteditable") !== "false") {
      sup.setAttribute("contenteditable", "false");
      changed = true;
    }
  });

  if (!box) {
    box = doc.createElement("div");
    box.className = FOOTNOTES_CLASS;
    changed = true;
  }
  if (box.parentElement !== root || box !== root.lastElementChild) {
    root.appendChild(box);
    changed = true;
  }
  let ol = box.querySelector(":scope > ol");
  if (!ol) {
    ol = doc.createElement("ol");
    box.appendChild(ol);
    changed = true;
  }
  // Anything else in the box (typed after the list) goes into the last note
  for (const child of Array.from(box.childNodes)) {
    if (child === ol) continue;
    const last = ol.lastElementChild;
    if (last && !(child.nodeType === 1 && isEmpty(child as Element))) {
      last.appendChild(child);
    } else {
      child.remove();
    }
    changed = true;
  }

  // Notes by id; a note without one (Enter in a note) joins the one above
  const notes = new Map<string, HTMLElement>();
  for (const li of Array.from(ol.children) as HTMLElement[]) {
    const id = li.dataset.fn;
    if (li.tagName === "LI" && id && !notes.has(id)) {
      notes.set(id, li);
      continue;
    }
    const prev = li.previousElementSibling;
    if (prev && !isEmpty(li)) {
      prev.appendChild(doc.createElement("br"));
      while (li.firstChild) prev.appendChild(li.firstChild);
    }
    li.remove();
    changed = true;
  }

  const wanted = refs.map((sup) => sup.dataset.fn!);
  for (const [id, li] of notes) {
    if (!wanted.includes(id)) {
      li.remove();
      notes.delete(id);
      changed = true;
    }
  }
  wanted.forEach((id, i) => {
    let li = notes.get(id);
    if (!li) {
      li = doc.createElement("li");
      li.dataset.fn = id;
      li.appendChild(doc.createElement("br"));
      notes.set(id, li);
      changed = true;
    }
    if (ol!.children[i] !== li) {
      ol!.insertBefore(li, ol!.children[i] ?? null);
      changed = true;
    }
  });
  return changed;
}

/** The note for a mark, and the mark for a note. */
export function noteFor(root: Element, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    `.${FOOTNOTES_CLASS} li[data-fn="${id}"]`,
  );
}

export function refFor(root: Element, id: string): HTMLElement | null {
  return footnoteRefs(root).find((sup) => sup.dataset.fn === id) ?? null;
}

/**
 * Word footnotes as mammoth reads them (marks linking to "#footnote-N", a
 * list of "footnote-N" items with a back link) into Letter's footnotes.
 * Runs before sanitizing, which would drop the ids.
 */
export function importMammothFootnotes(root: Element): void {
  const doc = root.ownerDocument;
  const items = Array.from(
    root.querySelectorAll<HTMLElement>('li[id^="footnote-"]'),
  );
  if (!items.length) return;
  for (const a of Array.from(
    root.querySelectorAll<HTMLAnchorElement>('a[id^="footnote-ref-"]'),
  )) {
    const id = (a.getAttribute("href") ?? "").replace(/^#/, "");
    const sup = doc.createElement("sup");
    sup.className = "fn-ref";
    sup.dataset.fn = id.replace(/[^\w-]/g, "");
    sup.textContent = "*";
    (a.closest("sup") ?? a).replaceWith(sup);
  }
  const box = doc.createElement("div");
  box.className = FOOTNOTES_CLASS;
  const ol = doc.createElement("ol");
  box.appendChild(ol);
  const lists = new Set<Element>();
  for (const item of items) {
    // The "↑" link back to the mark
    for (const back of Array.from(
      item.querySelectorAll('a[href^="#footnote-ref-"]'),
    )) {
      back.remove();
    }
    const li = doc.createElement("li");
    li.dataset.fn = item.id.replace(/[^\w-]/g, "");
    // One paragraph per note becomes its text (more are joined by lines)
    const paras = item.querySelectorAll(":scope > p");
    if (paras.length) {
      paras.forEach((p, i) => {
        if (i) li.appendChild(doc.createElement("br"));
        while (p.firstChild) li.appendChild(p.firstChild);
      });
    } else {
      while (item.firstChild) li.appendChild(item.firstChild);
    }
    ol.appendChild(li);
    if (item.parentElement) lists.add(item.parentElement);
    item.remove();
  }
  for (const list of lists) if (!list.children.length) list.remove();
  root.appendChild(box);
}
