// The editing moves the browser has no command for: quotes, code blocks,
// inline code, and taking a line out of a list, quote or code block. They
// work on the note's DOM, the way markdownToHtml draws it: a quote is
// <blockquote> with a <p> per line, a code block <pre> with a <div> per line,
// and inline code <code>.

const LINE = /^(P|DIV|H[1-6]|LI)$/;
const BLOCK = /^(P|DIV|H[1-6]|LI|UL|OL|BLOCKQUOTE|PRE)$/;
/** Keeps the caret outside inline code; domToMarkdown drops it. */
export const CARET = "​";

const isEl = (n: Node | null): n is HTMLElement => n?.nodeType === 1;

function hasBlockChild(el: Element): boolean {
  for (const c of el.children) if (BLOCK.test(c.tagName)) return true;
  return false;
}

/** The line (paragraph, heading, list item, code line) a node is in. */
export function lineOf(
  node: Node | null,
  root: HTMLElement,
): HTMLElement | null {
  for (let n: Node | null = node; n && n !== root; n = n.parentNode)
    if (isEl(n) && LINE.test(n.tagName) && !hasBlockChild(n)) return n;
  return null;
}

/** The lines a selection touches, in order. */
export function linesIn(range: Range, root: HTMLElement): HTMLElement[] {
  const start = lineOf(range.startContainer, root);
  if (range.collapsed) return start ? [start] : [];
  const lines: HTMLElement[] = [];
  root.querySelectorAll("p,div,h1,h2,h3,h4,h5,h6,li").forEach((el) => {
    if (!hasBlockChild(el) && range.intersectsNode(el))
      lines.push(el as HTMLElement);
  });
  // A selection that ends at the very start of a line doesn't take it
  const last = lines[lines.length - 1];
  if (
    lines.length > 1 &&
    last &&
    range.endOffset === 0 &&
    lineOf(range.endContainer, root) === last
  )
    lines.pop();
  return lines.length ? lines : start ? [start] : [];
}

/**
 * Moves `node` up until `root` is its parent, splitting what it was in:
 * a list item out of the middle of a list leaves the list in two.
 */
export function hoist(node: HTMLElement, root: HTMLElement) {
  while (node.parentNode && node.parentNode !== root) {
    const parent = node.parentNode as HTMLElement;
    const rest = parent.cloneNode(false) as HTMLElement;
    while (node.nextSibling) rest.appendChild(node.nextSibling);
    parent.after(node);
    if (rest.firstChild) node.after(rest);
    if (!parent.firstChild) parent.remove();
  }
}

/** The line as another element ("p", "div"), keeping what's in it. */
function retag(line: HTMLElement, tag: string, plain = false): HTMLElement {
  const el = line.ownerDocument.createElement(tag);
  if (plain) {
    const text = (line.textContent ?? "").replace(/​/g, "");
    if (text) el.textContent = text;
  } else while (line.firstChild) el.appendChild(line.firstChild);
  if (!el.firstChild) el.appendChild(line.ownerDocument.createElement("br"));
  line.replaceWith(el);
  return el;
}

/** Takes a line out of its list, quote or code block, as a paragraph. */
export function liftLine(line: HTMLElement, root: HTMLElement): HTMLElement {
  const inCode = !!line.closest("pre");
  hoist(line, root);
  return retag(line, "p", inCode);
}

/** The container ("blockquote", "pre") the line is in, if any. */
export function containerOf(
  line: HTMLElement | null,
  root: HTMLElement,
  tag: "BLOCKQUOTE" | "PRE",
): HTMLElement | null {
  const el = line?.closest(tag.toLowerCase());
  return el && root.contains(el) ? (el as HTMLElement) : null;
}

/**
 * Quote or code-block the lines, or take them back out when they all are
 * already. Returns the lines as they now are, for putting the caret back.
 */
export function toggleContainer(
  lines: HTMLElement[],
  root: HTMLElement,
  tag: "BLOCKQUOTE" | "PRE",
): HTMLElement[] {
  if (!lines.length) return lines;
  if (lines.every((l) => containerOf(l, root, tag)))
    return lines.map((l) => liftLine(l, root));
  const lineTag = tag === "PRE" ? "div" : "p";
  const out = lines.map((l) => {
    hoist(l, root);
    return retag(l, lineTag, tag === "PRE" || !!l.closest("pre"));
  });
  const box = root.ownerDocument.createElement(tag.toLowerCase());
  out[0]!.before(box);
  for (const l of out) box.appendChild(l);
  // Next to one of the same kind: one quote, not two
  const prev = box.previousElementSibling;
  if (tag === "BLOCKQUOTE" && prev?.tagName === tag) {
    while (box.firstChild) prev.appendChild(box.firstChild);
    box.remove();
  }
  return out;
}

/** Puts the caret at the start (or end) of an element. */
export function caretIn(el: Node, atEnd = false) {
  const sel = el.ownerDocument?.getSelection();
  if (!sel) return;
  const range = el.ownerDocument!.createRange();
  range.selectNodeContents(el);
  range.collapse(!atEnd);
  sel.removeAllRanges();
  sel.addRange(range);
}

/** Selects from the start of one line to the end of another. */
export function selectLines(first: HTMLElement, last: HTMLElement) {
  const sel = first.ownerDocument.getSelection();
  if (!sel) return;
  const range = first.ownerDocument.createRange();
  range.setStart(first, 0);
  range.setEnd(last, last.childNodes.length);
  sel.removeAllRanges();
  sel.addRange(range);
}

/** True when the caret is at the very start of the line. */
export function atLineStart(range: Range, line: HTMLElement): boolean {
  if (!range.collapsed) return false;
  const before = line.ownerDocument.createRange();
  before.setStart(line, 0);
  before.setEnd(range.startContainer, range.startOffset);
  return before.toString().replace(/​/g, "") === "";
}

export const isEmptyLine = (line: HTMLElement) =>
  (line.textContent ?? "").replace(/[​\n]/g, "") === "";

/** Inline code the caret or selection is in. */
export function codeOf(
  node: Node | null,
  root: HTMLElement,
): HTMLElement | null {
  for (let n: Node | null = node; n && n !== root; n = n.parentNode)
    if (isEl(n) && n.tagName === "CODE") return n;
  return null;
}

/** Text after inline code, so typing there isn't code. */
function caretAfter(code: HTMLElement) {
  let next = code.nextSibling;
  if (!(next?.nodeType === 3 && next.textContent)) {
    next = code.ownerDocument.createTextNode(CARET);
    code.after(next);
  }
  const sel = code.ownerDocument.getSelection();
  const range = code.ownerDocument.createRange();
  range.setStart(next, next.textContent!.startsWith(CARET) ? 1 : 0);
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/** Takes inline code back to plain text. */
function unwrap(code: HTMLElement) {
  const text = code.ownerDocument.createTextNode(
    (code.textContent ?? "").replace(/​/g, ""),
  );
  code.replaceWith(text);
  return text;
}

/**
 * The Code button: code the selected text, or take code that's selected or
 * that the caret is in back to plain text. With nothing selected it starts
 * code where the caret is, to type into.
 */
export function toggleInlineCode(root: HTMLElement) {
  const doc = root.ownerDocument;
  const sel = doc.getSelection();
  if (!sel?.rangeCount) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;
  if (lineOf(range.startContainer, root)?.closest("pre")) return;

  const codes = [...root.querySelectorAll("code")].filter(
    (c) => !c.closest("pre") && range.intersectsNode(c),
  );
  const inside = codeOf(range.startContainer, root);
  if (inside && !codes.includes(inside)) codes.push(inside);
  if (inside && range.collapsed) {
    const before = doc.createRange();
    before.selectNodeContents(inside);
    before.setEnd(range.startContainer, range.startOffset);
    const offset = before.toString().replace(/\u200b/g, "").length;
    const length = (inside.textContent ?? "").replace(/\u200b/g, "").length;
    // At the end of code: carry on typing after it
    if (offset >= length) return caretAfter(inside);
    const text = unwrap(inside);
    const r = doc.createRange();
    r.setStart(text, offset);
    sel.removeAllRanges();
    sel.addRange(r);
    return;
  }
  if (codes.length) {
    const texts = codes.map(unwrap);
    const r = doc.createRange();
    r.setStart(texts[0]!, 0);
    r.setEnd(texts[texts.length - 1]!, texts[texts.length - 1]!.length);
    sel.removeAllRanges();
    sel.addRange(r);
    return;
  }
  const code = doc.createElement("code");
  if (range.collapsed) {
    code.textContent = CARET;
    range.insertNode(code);
    const r = doc.createRange();
    r.setStart(code.firstChild!, 1);
    sel.removeAllRanges();
    sel.addRange(r);
    return;
  }
  // Only within one line: code is inline
  const line = lineOf(range.startContainer, root);
  if (line && !line.contains(range.endContainer))
    range.setEnd(line, line.childNodes.length);
  code.textContent = range.toString();
  range.deleteContents();
  range.insertNode(code);
  caretAfter(code);
}

/**
 * Typing the closing backtick of `code`: the text between becomes inline
 * code. True when it did.
 */
export function backtickShortcut(root: HTMLElement): boolean {
  const sel = root.ownerDocument.getSelection();
  const node = sel?.anchorNode;
  if (!sel?.isCollapsed || node?.nodeType !== 3) return false;
  if (codeOf(node, root) || lineOf(node, root)?.closest("pre")) return false;
  const text = node.textContent!.slice(0, sel.anchorOffset);
  const m = text.match(/(^|[^`])`([^`]+)`$/);
  if (!m || !m[2]!.replace(/​/g, "").trim()) return false;
  const start = text.length - m[2]!.length - 2;
  const range = root.ownerDocument.createRange();
  range.setStart(node, start);
  range.setEnd(node, sel.anchorOffset);
  range.deleteContents();
  const code = root.ownerDocument.createElement("code");
  code.textContent = m[2]!.replace(/​/g, "");
  range.insertNode(code);
  caretAfter(code);
  // Empty text left where the backticks were
  if (code.previousSibling?.nodeType === 3 && !code.previousSibling.textContent)
    code.previousSibling.remove();
  return true;
}

/**
 * Making a list in a paragraph can leave the list inside the <p>: move it
 * out, keeping the caret where it was.
 */
export function unnestLists(root: HTMLElement) {
  const nested = root.querySelectorAll(
    ":is(p,h1,h2,h3,h4,h5,h6) > ul, :is(p,h1,h2,h3,h4,h5,h6) > ol",
  );
  if (!nested.length) return;
  const sel = root.ownerDocument.getSelection();
  // Where the caret is, as a node and offset: a live range would move
  const r = sel?.rangeCount ? sel.getRangeAt(0) : null;
  const at = r && { node: r.startContainer, offset: r.startOffset };
  nested.forEach((list) => {
    const parent = list.parentElement!;
    hoist(list as HTMLElement, root);
    // A paragraph left with nothing but a <br> or nothing at all
    if (parent.isConnected && !(parent.textContent ?? "").trim())
      parent.remove();
  });
  if (at && sel && root.contains(at.node)) {
    const range = root.ownerDocument.createRange();
    range.setStart(at.node, at.offset);
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

// ---- Tables ----

/** The table cell (<td> or <th>) a node is in, within the editor. */
export function cellOf(
  node: Node | null,
  root: HTMLElement,
): HTMLTableCellElement | null {
  for (let n: Node | null = node; n && n !== root; n = n.parentNode)
    if (n.nodeType === 1 && /^(TD|TH)$/.test((n as Element).tagName))
      return n as HTMLTableCellElement;
  return null;
}

/** A table's rows in order, header first. */
function rowsOf(table: HTMLTableElement): HTMLTableRowElement[] {
  return [...table.querySelectorAll("tr")].filter(
    (tr) => tr.closest("table") === table,
  ) as HTMLTableRowElement[];
}

/** A new empty body row after `row`, as wide as it, aligned as the header. */
export function addRow(row: HTMLTableRowElement): HTMLTableRowElement {
  const doc = row.ownerDocument;
  const table = row.closest("table") as HTMLTableElement;
  const header = rowsOf(table)[0]!;
  const tr = doc.createElement("tr");
  for (let c = 0; c < row.cells.length; c++) {
    const td = doc.createElement("td");
    const align = (header.cells[c] as HTMLElement | undefined)?.style
      ?.textAlign;
    if (align) td.style.textAlign = align;
    td.appendChild(doc.createElement("br"));
    tr.appendChild(td);
  }
  if (row.parentElement?.tagName === "THEAD") {
    // After the header: at the top of the body
    let body = table.tBodies[0];
    if (!body) body = table.appendChild(doc.createElement("tbody"));
    body.insertBefore(tr, body.firstChild);
  } else row.after(tr);
  return tr;
}

/**
 * The cell `step` cells on from `cell`, reading left to right and down; past
 * the last cell a new row is added. Null before the first cell.
 */
export function nextCell(
  cell: HTMLTableCellElement,
  step: 1 | -1,
): HTMLTableCellElement | null {
  const table = cell.closest("table") as HTMLTableElement;
  const cells = rowsOf(table).flatMap((r) => [...r.cells]);
  const at = cells.indexOf(cell) + step;
  if (at < 0) return null;
  if (at < cells.length) return cells[at]!;
  return addRow(cell.parentElement as HTMLTableRowElement).cells[0] ?? null;
}

/**
 * Enter in a cell: to the cell below, adding a row at the end. Enter in an
 * empty last row takes it away and leaves the table for a paragraph after it,
 * as Enter on an empty list item leaves the list. Returns where the caret goes.
 */
export function cellBelow(cell: HTMLTableCellElement): HTMLElement {
  const row = cell.parentElement as HTMLTableRowElement;
  const table = row.closest("table") as HTMLTableElement;
  const rows = rowsOf(table);
  const at = rows.indexOf(row);
  const column = cell.cellIndex;
  if (at < rows.length - 1) {
    const below = rows[at + 1]!;
    return (below.cells[column] ?? below.cells[below.cells.length - 1])!;
  }
  const empty = [...row.cells].every((c) => !(c.textContent ?? "").trim());
  if (empty && at > 1) row.remove();
  if (empty && at > 0) return paragraphAfter(table);
  return addRow(row).cells[column]!;
}

/** The paragraph right after a table, made if there's none. */
export function paragraphAfter(table: HTMLElement): HTMLElement {
  const next = table.nextElementSibling as HTMLElement | null;
  if (next && /^(P|DIV)$/.test(next.tagName) && isEmptyLine(next)) return next;
  const p = table.ownerDocument.createElement("p");
  p.appendChild(table.ownerDocument.createElement("br"));
  table.after(p);
  return p;
}

// ---- Nested lists ----
//
// A nested list sits right after the item it's in, inside the same list:
// <ul><li>a</li><ul><li>b</li></ul></ul>. That's what the browser makes when
// indenting, and it keeps every <li> a line of text. The nested list after
// an item is that item's sub-list; indenting and outdenting take it along.

const isList = (n: Node | null): n is HTMLElement =>
  isEl(n) && (n.tagName === "UL" || n.tagName === "OL");

/** How deep a list item is nested: 0 in a list that isn't in another. */
export function depthOf(li: HTMLElement, root: HTMLElement): number {
  let depth = -1;
  for (let n = li.parentElement; n && n !== root; n = n.parentElement)
    if (isList(n)) depth++;
  return Math.max(0, depth);
}

/** The nested list right after an item: the items in it. */
function subListOf(li: HTMLElement): HTMLElement | null {
  const next = li.nextElementSibling;
  return isList(next) ? next : null;
}

/**
 * Runs `change` and puts the selection back where it was: moving nodes
 * around takes a selection out of them.
 */
function keepingSelection<T>(root: HTMLElement, change: () => T): T {
  const sel = root.ownerDocument.getSelection();
  const r = sel?.rangeCount ? sel.getRangeAt(0) : null;
  const at = r && {
    start: r.startContainer,
    startOffset: r.startOffset,
    end: r.endContainer,
    endOffset: r.endOffset,
  };
  const result = change();
  if (at && sel && root.contains(at.start) && root.contains(at.end)) {
    const range = root.ownerDocument.createRange();
    range.setStart(at.start, at.startOffset);
    range.setEnd(at.end, at.endOffset);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  return result;
}

/**
 * Nests an item in the one before it, with its own sub-list. False for the
 * first item of a list, which has nothing to go in.
 */
export function indentItem(li: HTMLElement): boolean {
  const list = li.parentElement;
  const prev = li.previousElementSibling;
  if (!isList(list) || !prev) return false;
  const sub = subListOf(li);
  let into: HTMLElement;
  if (isList(prev)) into = prev;
  else {
    into = li.ownerDocument.createElement(list.tagName.toLowerCase());
    li.before(into);
  }
  into.appendChild(li);
  if (sub) into.appendChild(sub);
  return true;
}

/**
 * Takes an item one level out, with its sub-list; the items after it in its
 * list stay as deep as they were, so now they're in it. An item at the top
 * leaves the list as a paragraph. Returns the line, as it now is.
 */
export function outdentItem(li: HTMLElement, root: HTMLElement): HTMLElement {
  const list = li.parentElement;
  if (!isList(list) || !isList(list.parentElement)) return liftLine(li, root);
  const sub = subListOf(li);
  const nested = li.ownerDocument.createElement(list.tagName.toLowerCase());
  if (sub) {
    while (sub.firstChild) nested.appendChild(sub.firstChild);
    sub.remove();
  }
  while (li.nextSibling) nested.appendChild(li.nextSibling);
  list.after(li);
  if (nested.firstChild) li.after(nested);
  if (!list.firstChild) list.remove();
  return li;
}

/** The list items a selection touches, without those it nests in them. */
function topItems(lines: HTMLElement[]): HTMLElement[] {
  const items = lines.filter((l) => l.tagName === "LI");
  const subs = items.map(subListOf).filter((s): s is HTMLElement => !!s);
  return items.filter((li) => !subs.some((s) => s.contains(li)));
}

/**
 * Tab and Shift+Tab: the selected items one level in or out. False when
 * the selection isn't in a list.
 */
export function shiftItems(
  range: Range,
  root: HTMLElement,
  out: boolean,
): boolean {
  const start = lineOf(range.startContainer, root);
  if (start?.tagName !== "LI") return false;
  const items = topItems(linesIn(range, root));
  if (!items.length) return false;
  keepingSelection(root, () => {
    for (const li of items) {
      if (out) outdentItem(li, root);
      else indentItem(li);
    }
    tidyLists(root);
  });
  // A line made a paragraph again: the caret may have been in what it was
  const sel = root.ownerDocument.getSelection();
  if (sel && (!sel.rangeCount || !root.contains(sel.anchorNode))) {
    const line = items[0]!.isConnected ? items[0]! : null;
    if (line) caretIn(line);
  }
  return true;
}

/**
 * Lists as the editor keeps them, after the browser or a move changed them:
 * a list inside an <li> goes after it, a nested list with no item before it
 * is no deeper than its neighbours, lists side by side of the same kind are
 * one, and empty ones go.
 */
export function tidyLists(root: HTMLElement) {
  keepingSelection(root, () => {
    for (let changed = true; changed;) {
      changed = false;
      for (const list of [...root.querySelectorAll("ul,ol")] as HTMLElement[]) {
        if (!root.contains(list)) continue;
        const parent = list.parentElement!;
        if (parent.tagName === "LI" && isList(parent.parentElement)) {
          // Pasted <li>a<ul>…</ul></li>: its lists right after the item
          let at: Element = parent;
          for (const inner of [...parent.children].filter(isList)) {
            at.after(inner);
            at = inner;
          }
          if (!parent.firstChild) parent.remove();
          changed = true;
        } else if (!list.firstElementChild) {
          list.remove();
          changed = true;
        } else if (isList(parent) && !list.previousElementSibling) {
          // Nothing to be nested in: its items one level out
          while (list.firstChild) list.before(list.firstChild);
          list.remove();
          changed = true;
        } else if (
          isList(list.nextElementSibling) &&
          list.nextElementSibling.tagName === list.tagName &&
          isList(parent)
        ) {
          const next = list.nextElementSibling;
          while (next.firstChild) list.appendChild(next.firstChild);
          next.remove();
          changed = true;
        }
      }
    }
  });
}
