// Review > New comment (Ctrl+Alt+M), like Word: select text, write a
// comment about it in the margin, reply, resolve or delete it. Comments
// live in the document's HTML, so they are saved, undone and redone with it.
//
// In the document:
//   <span class="comment-anchor" data-comment="ID">the commented text</span>
//   …
//   <div class="doc-comments" contenteditable="false">   (not shown; the
//     <div class="doc-comment" data-comment="ID">          margin shows it)
//       <p data-author="Ana" data-date="2026-11-15T09:30:00.000Z">Text</p>
//       <p …>A reply</p>
//     </div>
//   </div>
//
// A comment can cover text in several paragraphs: each piece is its own
// span with the same id.

export const COMMENTS_CLASS = "doc-comments";
export const ANCHOR_CLASS = "comment-anchor";
const THREAD_CLASS = "doc-comment";
const ID = /^[\w-]+$/;

let counter = 0;
/** A new comment id (unique within a document). */
export function newCommentId(): string {
  counter = (counter + 1) % 1e6;
  return `c${Date.now().toString(36)}${counter.toString(36)}`;
}

export interface CommentEntry {
  author: string;
  /** ISO date and time */
  date: string;
  text: string;
}

export interface CommentThread {
  id: string;
  resolved: boolean;
  /** The commented text */
  quote: string;
  /** The comment, then its replies */
  entries: CommentEntry[];
}

/** Where comments can't go: footnotes, tables of contents, the comments. */
const OFF_LIMITS = `.${COMMENTS_CLASS}, .doc-footnotes, .doc-toc, sup.fn-ref`;

/** The anchors of the text, in document order. */
export function commentAnchors(root: Element, id?: string): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(`span.${ANCHOR_CLASS}`),
  ).filter(
    (span) =>
      !span.closest(`.${COMMENTS_CLASS}`) &&
      (id === undefined || span.dataset.comment === id),
  );
}

function threadEl(root: Element, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    `.${COMMENTS_CLASS} > .${THREAD_CLASS}[data-comment="${id}"]`,
  );
}

function box(root: Element): HTMLElement {
  let el = root.querySelector<HTMLElement>(`:scope > .${COMMENTS_CLASS}`);
  if (!el) {
    el = root.ownerDocument.createElement("div");
    el.className = COMMENTS_CLASS;
    el.setAttribute("contenteditable", "false");
    root.appendChild(el);
  }
  return el;
}

/**
 * Wrap the text of a range in anchors for comment `id`. Text in footnotes
 * and tables of contents is left out. Returns whether anything was wrapped.
 */
export function anchorRange(root: Element, range: Range, id: string): boolean {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* SHOW_TEXT */);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n as Text;
    if (!text.data || !range.intersectsNode(text)) continue;
    if (text.parentElement?.closest(OFF_LIMITS)) continue;
    texts.push(text);
  }
  return wrapTexts(
    texts.map((text) => ({
      text,
      start: text === range.startContainer ? range.startOffset : 0,
      end: text === range.endContainer ? range.endOffset : text.length,
    })),
    id,
  );
}

/** Wrap slices of text nodes in anchors for comment `id`. */
function wrapTexts(
  pieces: { text: Text; start: number; end: number }[],
  id: string,
): boolean {
  let wrapped = false;
  for (const piece of pieces) {
    let { text } = piece;
    const { start, end } = piece;
    if (start >= end || !text.data.slice(start, end).trim()) continue;
    if (end < text.length) text.splitText(end);
    if (start > 0) text = text.splitText(start);
    const span = text.ownerDocument.createElement("span");
    span.className = ANCHOR_CLASS;
    span.dataset.comment = id;
    text.replaceWith(span);
    span.appendChild(text);
    wrapped = true;
  }
  return wrapped;
}

/** Start a comment on the anchored text: an empty first entry to fill in. */
export function addThread(
  root: Element,
  id: string,
  author: string,
  date: string,
): void {
  const doc = root.ownerDocument;
  const thread = doc.createElement("div");
  thread.className = THREAD_CLASS;
  thread.dataset.comment = id;
  thread.appendChild(entryEl(doc, { author, date, text: "" }));
  box(root).appendChild(thread);
}

function entryEl(doc: Document, entry: CommentEntry): HTMLElement {
  const p = doc.createElement("p");
  p.dataset.author = entry.author;
  p.dataset.date = entry.date;
  p.textContent = entry.text;
  return p;
}

/** Every comment, in the order of its text in the document. */
export function readThreads(root: Element): CommentThread[] {
  const threads: CommentThread[] = [];
  const seen = new Map<string, CommentThread>();
  for (const span of commentAnchors(root)) {
    const id = span.dataset.comment ?? "";
    const known = seen.get(id);
    if (known) {
      known.quote += span.textContent ?? "";
      continue;
    }
    const el = threadEl(root, id);
    if (!el) continue;
    const thread: CommentThread = {
      id,
      resolved: el.dataset.resolved === "true",
      quote: span.textContent ?? "",
      entries: Array.from(el.querySelectorAll<HTMLElement>(":scope > p")).map(
        (p) => ({
          author: p.dataset.author ?? "",
          date: p.dataset.date ?? "",
          text: p.textContent ?? "",
        }),
      ),
    };
    seen.set(id, thread);
    threads.push(thread);
  }
  for (const t of threads) t.quote = t.quote.replace(/\s+/g, " ").trim();
  return threads;
}

/** Change the text of a comment's entry (0 is the comment itself). */
export function setEntryText(
  root: Element,
  id: string,
  index: number,
  text: string,
): void {
  const p = threadEl(root, id)?.querySelectorAll(":scope > p")[index];
  if (p) p.textContent = text;
}

export function addReply(root: Element, id: string, entry: CommentEntry): void {
  threadEl(root, id)?.appendChild(entryEl(root.ownerDocument, entry));
}

/** Resolve a comment (it stays, greyed out) or reopen it. */
export function setResolved(root: Element, id: string, resolved: boolean) {
  const el = threadEl(root, id);
  if (!el) return;
  if (resolved) el.dataset.resolved = "true";
  else delete el.dataset.resolved;
}

/** Delete a comment and its replies; the text it was on stays. */
export function deleteThread(root: Element, id: string): void {
  for (const span of commentAnchors(root, id)) unwrap(span);
  const thread = threadEl(root, id);
  const list = thread?.parentElement;
  thread?.remove();
  if (list && !list.children.length) list.remove();
}

function unwrap(span: HTMLElement): void {
  const parent = span.parentNode;
  if (!parent) return;
  while (span.firstChild) parent.insertBefore(span.firstChild, span);
  span.remove();
  parent.normalize();
}

/**
 * Keep comments and their text in step: a comment whose text was deleted
 * goes, an anchor without a comment is unwrapped, and the (hidden) list
 * stays at the end of the document, before the footnotes. Only changes what
 * differs. Returns whether anything changed.
 */
export function refreshComments(root: Element): boolean {
  let changed = false;
  const anchors = commentAnchors(root);
  for (const span of anchors) {
    if (!span.textContent) {
      span.remove();
      changed = true;
    }
  }
  const boxes = Array.from(
    root.querySelectorAll<HTMLElement>(`.${COMMENTS_CLASS}`),
  );
  if (!boxes.length) {
    for (const span of commentAnchors(root)) {
      unwrap(span);
      changed = true;
    }
    return changed;
  }
  // One list, straight under the document
  const main = boxes.find((b) => b.parentElement === root) ?? boxes[0];
  for (const other of boxes) {
    if (other === main) continue;
    while (other.firstChild) main.appendChild(other.firstChild);
    other.remove();
    changed = true;
  }
  const ids = new Set(
    commentAnchors(root)
      .map((s) => s.dataset.comment ?? "")
      .filter((id) => ID.test(id)),
  );
  const threads = new Set<string>();
  for (const child of Array.from(main.children) as HTMLElement[]) {
    const id = child.dataset.comment ?? "";
    if (
      !child.classList.contains(THREAD_CLASS) ||
      !ids.has(id) ||
      threads.has(id)
    ) {
      child.remove();
      changed = true;
      continue;
    }
    threads.add(id);
  }
  for (const span of commentAnchors(root)) {
    if (!threads.has(span.dataset.comment ?? "")) {
      unwrap(span);
      changed = true;
    }
  }
  if (!main.children.length) {
    main.remove();
    return true;
  }
  if (main.getAttribute("contenteditable") !== "false") {
    main.setAttribute("contenteditable", "false");
    changed = true;
  }
  const footnotes = root.querySelector(":scope > .doc-footnotes");
  const wantedNext = footnotes && footnotes !== main ? footnotes : null;
  if (main.parentElement !== root || main.nextElementSibling !== wantedNext) {
    root.insertBefore(main, wantedNext);
    changed = true;
  }
  return changed;
}

/** "15 Nov, 09:30" (today: "09:30"). */
export function formatCommentDate(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (date.toDateString() === now.toDateString()) return time;
  const day = date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  return `${day}, ${time}`;
}

/** What a Word file says about a comment that mammoth leaves out. */
export interface WordCommentInfo {
  author: string;
  date: string;
  /** The commented text */
  quote: string;
}

const decode = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const xmlAttr = (attrs: string, name: string) =>
  decode(new RegExp(`\\bw:${name}="([^"]*)"`).exec(attrs)?.[1] ?? "");

/** Authors and dates (comments.xml) and commented text (document.xml), by id. */
export function readWordComments(
  commentsXml: string,
  documentXml: string,
): Map<string, WordCommentInfo> {
  const info = new Map<string, WordCommentInfo>();
  for (const m of commentsXml.matchAll(/<w:comment\b([^>]*)>/g)) {
    const id = xmlAttr(m[1]!, "id");
    const start = documentXml.indexOf(`<w:commentRangeStart w:id="${id}"/>`);
    const end = documentXml.indexOf(`<w:commentRangeEnd w:id="${id}"/>`);
    const quote =
      start >= 0 && end > start
        ? Array.from(
            documentXml
              .slice(start, end)
              .matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g),
            (t) => decode(t[1]!),
          ).join("")
        : "";
    info.set(id, {
      author: xmlAttr(m[1]!, "author"),
      date: xmlAttr(m[1]!, "date"),
      quote,
    });
  }
  return info;
}

/** Wrap the `length` characters of text before `mark` (in its paragraph). */
function anchorBefore(mark: Node, length: number, id: string): void {
  const doc = mark.ownerDocument!;
  let block: Node | null = mark.parentNode;
  while (
    block &&
    !/^(P|LI|H[1-6]|TD|TH|BLOCKQUOTE|PRE|DIV|BODY)$/.test(block.nodeName)
  )
    block = block.parentNode;
  if (!block) return;
  const walker = doc.createTreeWalker(block, 4 /* SHOW_TEXT */);
  const before: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (mark.compareDocumentPosition(n) & 2 /* PRECEDING */) {
      before.push(n as Text);
    }
  }
  const pieces: { text: Text; start: number; end: number }[] = [];
  let left = length;
  for (let i = before.length - 1; i >= 0 && left > 0; i--) {
    const text = before[i]!;
    if (text.parentElement?.closest(OFF_LIMITS)) continue;
    const take = Math.min(left, text.length);
    pieces.unshift({ text, start: text.length - take, end: text.length });
    left -= take;
  }
  wrapTexts(pieces, id);
}

/**
 * Word comments as mammoth reads them (a mark after the commented text
 * linking to "#comment-N", and a list of the comments at the end) into
 * Letter's comments. `info` (from readWordComments) gives each comment's
 * author, date and text; without it a comment goes on the word before its
 * mark. Replies Letter wrote ("Name: text" paragraphs) become replies again.
 * Runs before sanitizing.
 */
export function importMammothComments(
  root: Element,
  info = new Map<string, WordCommentInfo>(),
): void {
  const doc = root.ownerDocument;
  const marks = Array.from(
    root.querySelectorAll<HTMLAnchorElement>('a[id^="comment-ref-"]'),
  );
  if (!marks.length) return;
  const threads: HTMLElement[] = [];
  for (const a of marks) {
    const wordId = (a.getAttribute("href") ?? "").replace(/^#comment-/, "");
    const dd = root.querySelector(`dt[id="comment-${wordId}"] + dd`);
    const mark = a.closest("sup") ?? a;
    if (!dd) {
      mark.remove();
      continue;
    }
    for (const back of Array.from(
      dd.querySelectorAll('a[href^="#comment-ref-"]'),
    ))
      back.remove();
    const meta = info.get(wordId);
    const id = `w${wordId.replace(/[^\w-]/g, "")}`;
    const before = (mark.previousSibling?.textContent ?? "").match(/\S+\s*$/);
    const length = meta?.quote.length || before?.[0].trimEnd().length || 0;
    const author = meta?.author || "Word";
    const date = meta?.date || new Date().toISOString();
    if (length) anchorBefore(mark, length, id);
    mark.remove();
    if (!root.querySelector(`span.${ANCHOR_CLASS}[data-comment="${id}"]`))
      continue;
    const thread = doc.createElement("div");
    thread.className = THREAD_CLASS;
    thread.dataset.comment = id;
    const paras = Array.from(dd.querySelectorAll(":scope > p"));
    const entries: CommentEntry[] = [];
    for (const p of paras.length ? paras : [dd]) {
      const strong = p.firstElementChild;
      const reply =
        entries.length &&
        strong?.tagName === "STRONG" &&
        p.firstChild === strong &&
        /:\s*$/.test(strong.textContent ?? "");
      if (reply) {
        const name = (strong!.textContent ?? "").replace(/:\s*$/, "").trim();
        strong!.remove();
        entries.push({
          author: name,
          date,
          text: (p.textContent ?? "").trim(),
        });
      } else if (entries.length) {
        entries[entries.length - 1]!.text +=
          `\n${(p.textContent ?? "").trim()}`;
      } else {
        entries.push({ author, date, text: (p.textContent ?? "").trim() });
      }
    }
    for (const entry of entries) thread.appendChild(entryEl(doc, entry));
    threads.push(thread);
  }
  for (const dl of Array.from(root.querySelectorAll("dl"))) {
    if (dl.querySelector('dt[id^="comment-"]')) dl.remove();
  }
  if (threads.length) {
    const list = box(root);
    for (const t of threads) list.appendChild(t);
  }
}
