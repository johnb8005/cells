// Insert > Table of contents: a list of the document's headings (Heading 1
// to 3) that links to them, like Word's automatic table. It lives in the
// document as a non-editable block and is rebuilt as the headings change.

export const TOC_LEVELS = 3;
export const TOC_TITLE = "Contents";

export interface TocEntry {
  id: string;
  level: number;
  text: string;
}

const HEADINGS = Array.from({ length: TOC_LEVELS }, (_, i) => `h${i + 1}`).join(
  ",",
);

function slug(text: string): string {
  const s = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s || "section";
}

const headingText = (h: Element) =>
  (h.textContent ?? "").replace(/\s+/g, " ").trim();

/**
 * Give each heading a unique id the table can link to. Keeps ids that are
 * already unique; a heading split in two (Enter in the middle) copies its
 * id, so the second one gets a new one. Returns whether anything changed.
 */
export function ensureHeadingIds(root: Element): boolean {
  const headings = Array.from(root.querySelectorAll(HEADINGS)).filter(
    (h) => !h.closest(".doc-toc"),
  );
  // Ids on anything else in the document are taken too
  const used = new Set(
    Array.from(root.querySelectorAll("[id]"))
      .filter((el) => !headings.includes(el))
      .map((el) => el.id),
  );
  let changed = false;
  for (const h of headings) {
    const id = h.getAttribute("id");
    if (id && /^[\w-]+$/.test(id) && !used.has(id)) {
      used.add(id);
      continue;
    }
    if (!headingText(h)) {
      if (id) {
        h.removeAttribute("id");
        changed = true;
      }
      continue;
    }
    const base = slug(headingText(h));
    let next = base;
    for (let n = 2; used.has(next); n++) next = `${base}-${n}`;
    used.add(next);
    h.setAttribute("id", next);
    changed = true;
  }
  return changed;
}

/** The headings the table lists, in document order (empty ones skipped). */
export function collectHeadings(root: Element): TocEntry[] {
  const entries: TocEntry[] = [];
  for (const h of Array.from(root.querySelectorAll(HEADINGS))) {
    if (h.closest(".doc-toc")) continue;
    const text = headingText(h);
    const id = h.getAttribute("id");
    if (!text || !id) continue;
    entries.push({ id, level: Number(h.tagName[1]), text });
  }
  return entries;
}

const escape = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** The inside of a table of contents block. */
export function tocInnerHtml(entries: TocEntry[]): string {
  const title = `<p class="doc-toc-title">${TOC_TITLE}</p>`;
  if (!entries.length) {
    return `${title}<p class="doc-toc-empty">Headings you add (Heading 1 to 3) appear here.</p>`;
  }
  return (
    title +
    entries
      .map(
        (e) =>
          `<p class="doc-toc-entry toc-${e.level}"><a href="#${e.id}">${escape(e.text)}</a></p>`,
      )
      .join("")
  );
}

/** A new table of contents block for a document. */
export function tocHtml(root: Element): string {
  ensureHeadingIds(root);
  return `<div class="doc-toc" contenteditable="false">${tocInnerHtml(collectHeadings(root))}</div>`;
}

/**
 * Bring every table of contents in the document up to date with its
 * headings. Only touches blocks whose content changed (so the caret and
 * undo history aren't disturbed while typing elsewhere). Returns whether
 * anything changed.
 */
export function refreshTocs(root: Element): boolean {
  const tocs = Array.from(root.querySelectorAll<HTMLElement>(".doc-toc"));
  if (!tocs.length) return false;
  let changed = ensureHeadingIds(root);
  const html = tocInnerHtml(collectHeadings(root));
  for (const toc of tocs) {
    if (toc.getAttribute("contenteditable") !== "false") {
      toc.setAttribute("contenteditable", "false");
    }
    if (toc.innerHTML !== html) {
      toc.innerHTML = html;
      changed = true;
    }
  }
  return changed;
}
