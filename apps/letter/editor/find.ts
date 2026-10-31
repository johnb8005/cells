// Find and replace in a Letter document.
//
// The document's text is read into one string (blocks separated by "\n",
// so a match never spans two paragraphs), searched, and each match mapped
// back to a DOM Range over the original text nodes.

import { BLOCK_TAGS } from "./html";

export interface FindOptions {
  matchCase?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
}

export interface TextMatch {
  start: number;
  end: number;
}

interface Segment {
  node: Text;
  start: number; // offset of node's first character in the text
}

export interface TextIndex {
  text: string;
  segments: Segment[];
}

/** The document's text with block boundaries as "\n". */
export function buildIndex(root: HTMLElement): TextIndex {
  let text = "";
  const segments: Segment[] = [];
  const breakLine = () => {
    if (text && !text.endsWith("\n")) text += "\n";
  };
  const walk = (node: Node) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        const t = child as Text;
        if (!t.data) continue;
        segments.push({ node: t, start: text.length });
        text += t.data;
      } else if (child.nodeType === 1) {
        const el = child as Element;
        if (el.nodeName === "BR" || el.nodeName === "IMG") {
          breakLine();
          continue;
        }
        const block = BLOCK_TAGS.has(el.nodeName);
        if (block) breakLine();
        walk(el);
        if (block) breakLine();
      }
    }
  };
  walk(root);
  return { text, segments };
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A RegExp for the query, or null when it's empty or an invalid pattern. */
export function queryRegex(
  query: string,
  options: FindOptions = {},
): RegExp | null {
  if (!query) return null;
  let source = options.regex ? query : escapeRegex(query);
  if (options.wholeWord)
    source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  try {
    return new RegExp(source, `gu${options.matchCase ? "" : "i"}`);
  } catch {
    return null;
  }
}

export function findInText(
  text: string,
  query: string,
  options: FindOptions = {},
): TextMatch[] {
  const re = queryRegex(query, options);
  if (!re) return [];
  const out: TextMatch[] = [];
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue; // empty matches (e.g. /x*/) would never end
    if (m[0].includes("\n")) continue; // never across paragraphs
    out.push({ start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

/** Node and offset for a position in the index text. A match's end
 *  belongs to the text node it ends in, its start to the one it starts in. */
function locate(
  index: TextIndex,
  pos: number,
  isEnd: boolean,
): [Text, number] | null {
  const segs = index.segments;
  let lo = 0;
  let hi = segs.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const st = segs[mid]!.start;
    if (isEnd ? st < pos : st <= pos) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (found < 0) return null;
  const s = segs[found]!;
  const offset = pos - s.start;
  return offset <= s.node.data.length ? [s.node, offset] : null;
}

export function matchRange(index: TextIndex, m: TextMatch): Range | null {
  const start = locate(index, m.start, false);
  const end = locate(index, m.end, true);
  if (!start || !end) return null;
  const r = start[0].ownerDocument.createRange();
  r.setStart(start[0], start[1]);
  r.setEnd(end[0], end[1]);
  return r;
}

/** The replacement text for a match ($1, $& … when searching by pattern). */
export function replacementFor(
  matched: string,
  query: string,
  replacement: string,
  options: FindOptions,
): string {
  if (!options.regex) return replacement;
  const re = queryRegex(query, options);
  if (!re) return replacement;
  re.lastIndex = 0;
  return matched.replace(
    new RegExp(re.source, re.flags.replace("g", "")),
    replacement,
  );
}

/** Replace one range with text; returns the new text node. */
export function replaceRange(range: Range, text: string): Text {
  const node = range.startContainer.ownerDocument!.createTextNode(text);
  range.deleteContents();
  range.insertNode(node);
  return node;
}

/** Replace every match; returns how many were replaced. */
export function replaceAll(
  root: HTMLElement,
  query: string,
  replacement: string,
  options: FindOptions = {},
): number {
  const index = buildIndex(root);
  const matches = findInText(index.text, query, options);
  const ranges = matches.map((m) => matchRange(index, m));
  // last to first, so earlier ranges stay valid
  for (let i = matches.length - 1; i >= 0; i--) {
    const range = ranges[i];
    const m = matches[i]!;
    if (!range) continue;
    replaceRange(
      range,
      replacementFor(
        index.text.slice(m.start, m.end),
        query,
        replacement,
        options,
      ),
    );
  }
  root.normalize();
  return matches.length;
}
