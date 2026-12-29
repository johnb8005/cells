// A note is Markdown, and only a small part of it: one line per block, where a
// block is a paragraph, a heading ("# ", "## "), a bullet ("- "), a numbered
// item ("1. ") or a quote ("> "), plus code blocks fenced by ``` lines and
// tables (GitHub's pipe tables: a header row, a "| --- |" line, rows). A
// bullet or numbered item indented under another one is nested in it, as
// deep as you like ("- a" then "  - b"); text
// in a line can be **bold**, *italic* or `code`. The editor shows it
// formatted (markdownToHtml) and writes what's on screen back as Markdown
// (domToMarkdown), so what's stored, synced and exported is plain Markdown.

export type BlockType =
  "p" | "h1" | "h2" | "h3" | "ul" | "ol" | "quote" | "code" | "table";

export type Align = "left" | "center" | "right" | null;

export interface Block {
  type: BlockType;
  /**
   * The block's text, still in Markdown (bold and italic markers); for a code
   * block its lines as they are, joined by "\n".
   */
  text: string;
  /** A code block's language, from its opening fence ("```js"). */
  lang?: string;
  /** A table's cells, header row first, each still in Markdown. */
  rows?: string[][];
  /** A table's column alignments, from its "| :-- | --: |" line. */
  align?: Align[];
  /** A list item's nesting: 0 at the top, 1 inside an item, and so on. */
  depth?: number;
}

export interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
  code?: boolean;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d{1,9}[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const FENCE = /^\s*(`{3,})\s*([^`\s]*)[^`]*$/;
/** What would make a paragraph line read as another kind of block. */
const BLOCK_START = /^(\s*)([-*+]\s|#{1,6}\s|\d{1,9}[.)]\s|>)/;
const PUNCT = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;

// ---- Reading Markdown ----

/** Leading whitespace, a tab counting as four spaces. */
function indentOf(line: string): number {
  let width = 0;
  for (const c of line) {
    if (c === " ") width++;
    else if (c === "\t") width += 4 - (width % 4);
    else break;
  }
  return width;
}

export function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  /** The indents of the list items that the next one can be nested in. */
  let parents: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    // Anything but a list item ends the list
    if (!BULLET.test(lines[i]!) && !NUMBERED.test(lines[i]!)) parents = [];
    const fence = lines[i]!.match(FENCE);
    if (fence) {
      // Up to a closing fence at least as long, or the end of the note
      const close = new RegExp(`^\\s*\`{${fence[1]!.length},}\\s*$`);
      const code: string[] = [];
      for (i++; i < lines.length && !close.test(lines[i]!); i++)
        code.push(lines[i]!);
      blocks.push({
        type: "code",
        text: code.join("\n"),
        ...(fence[2] ? { lang: fence[2] } : {}),
      });
      continue;
    }
    const table = parseTable(lines, i);
    if (table) {
      blocks.push(table.block);
      i = table.end - 1;
      continue;
    }
    const block = parseLine(lines[i]!);
    if (block.type === "ul" || block.type === "ol") {
      // Two spaces past an item's own indent nest in it; less is a sibling
      const indent = indentOf(lines[i]!);
      while (parents.length && indent < parents[parents.length - 1]! + 2)
        parents.pop();
      if (parents.length) block.depth = parents.length;
      parents.push(indent);
    }
    blocks.push(block);
  }
  return blocks;
}

// ---- Tables ----

const DELIMITER_CELL = /^:?-+:?$/;

/** A table row's cells: split at pipes that aren't escaped ("\|"). */
export function splitRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let k = 0; k < row.length; k++) {
    const c = row[k]!;
    if (c === "\\" && row[k + 1] === "|") {
      // An escaped pipe is a pipe in the cell, even inside `code`
      cell += "|";
      k++;
    } else if (c === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

/** A table starting at line `start`: a header row, then "| --- |". */
function parseTable(
  lines: string[],
  start: number,
): { block: Block; end: number } | null {
  const head = lines[start]!;
  const delim = lines[start + 1];
  if (!head.includes("|") || !delim?.includes("|")) return null;
  const marks = splitRow(delim);
  if (!marks.every((m) => DELIMITER_CELL.test(m))) return null;
  const header = splitRow(head);
  if (header.length !== marks.length) return null;
  const align: Align[] = marks.map((m) =>
    m.startsWith(":") && m.endsWith(":")
      ? "center"
      : m.endsWith(":")
        ? "right"
        : m.startsWith(":")
          ? "left"
          : null,
  );
  const rows = [header];
  let end = start + 2;
  // Rows go on to a blank line, or a line without a pipe
  for (; end < lines.length; end++) {
    const line = lines[end]!;
    if (!line.trim() || !line.includes("|")) break;
    const cells = splitRow(line).slice(0, header.length);
    while (cells.length < header.length) cells.push("");
    rows.push(cells);
  }
  return { block: { type: "table", text: "", rows, align }, end };
}

/** A table as Markdown, its columns padded to line up. */
export function tableToMarkdown(rows: string[][], align: Align[]): string[] {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const cell = (row: string[], c: number) =>
    (row[c] ?? "").replace(/\|/g, "\\|");
  const width = Array.from({ length: cols }, (_, c) =>
    Math.max(3, ...rows.map((r) => cell(r, c).length)),
  );
  const pad = (text: string, c: number) => {
    const gap = width[c]! - text.length;
    if (align[c] === "right") return " ".repeat(gap) + text;
    if (align[c] === "center") {
      const left = Math.floor(gap / 2);
      return " ".repeat(left) + text + " ".repeat(gap - left);
    }
    return text + " ".repeat(gap);
  };
  const line = (row: string[]) =>
    `| ${Array.from({ length: cols }, (_, c) => pad(cell(row, c), c)).join(" | ")} |`;
  const marks = width.map((w, c) => {
    const a = align[c];
    if (a === "center") return `:${"-".repeat(w - 2)}:`;
    if (a === "right") return `${"-".repeat(w - 1)}:`;
    if (a === "left") return `:${"-".repeat(w - 1)}`;
    return "-".repeat(w);
  });
  return [
    line(rows[0] ?? []),
    `| ${marks.join(" | ")} |`,
    ...rows.slice(1).map(line),
  ];
}

function parseLine(line: string): Block {
  let m = line.match(HEADING);
  if (m)
    return { type: `h${Math.min(m[1]!.length, 3)}` as BlockType, text: m[2]! };
  m = line.match(BULLET);
  if (m) return { type: "ul", text: m[1]! };
  m = line.match(NUMBERED);
  if (m) return { type: "ol", text: m[1]! };
  m = line.match(QUOTE);
  if (m) return { type: "quote", text: m[1]! };
  return { type: "p", text: line };
}

/**
 * Bold, italic and code in a line of Markdown. A run of backticks opens code
 * that the next run of as many backticks closes; inside it nothing is
 * formatting. `**` toggles bold, `*` italic and
 * `***` both (`_` and `__` too, at word edges); a marker that is never
 * closed, or that doesn't touch text, is just a character.
 */
export function parseInline(src: string): Run[] {
  const literal = new Set<number>();
  for (;;) {
    const runs: Run[] = [];
    let bold = false;
    let italic = false;
    let boldAt = -1;
    let italicAt = -1;
    let buf = "";
    const push = () => {
      if (buf) runs.push({ text: buf, bold, italic });
      buf = "";
    };
    for (let k = 0; k < src.length;) {
      const c = src[k]!;
      if (c === "\\" && k + 1 < src.length && PUNCT.test(src[k + 1]!)) {
        buf += src[k + 1];
        k += 2;
        continue;
      }
      if (c === "`") {
        let n = 1;
        while (src[k + n] === "`") n++;
        const end = codeSpanEnd(src, k + n, n);
        if (end < 0) {
          buf += src.slice(k, k + n);
          k += n;
          continue;
        }
        let code = src.slice(k + n, end);
        // One space each side is padding: "`` `x` ``"
        if (/^ .* $/s.test(code) && code.trim()) code = code.slice(1, -1);
        push();
        if (code) runs.push({ text: code, bold, italic, code: true });
        k = end + n;
        continue;
      }
      if (c !== "*" && c !== "_") {
        buf += c;
        k++;
        continue;
      }
      let n = 1;
      while (src[k + n] === c) n++;
      const toggles: ("b" | "i")[] =
        n === 3 ? ["b", "i"] : n === 2 ? ["b"] : n === 1 ? ["i"] : [];
      const prev = src[k - 1] ?? "";
      const next = src[k + n] ?? "";
      let ok = toggles.length > 0 && !literal.has(k);
      for (const t of toggles) {
        const on = t === "b" ? bold : italic;
        if (on) {
          // Closing: right after text, and for _ not inside a word
          if (!prev || SPACE.test(prev)) ok = false;
          if (c === "_" && WORD.test(next)) ok = false;
        } else {
          if (!next || SPACE.test(next)) ok = false;
          if (c === "_" && WORD.test(prev)) ok = false;
        }
      }
      if (ok) {
        push();
        for (const t of toggles) {
          if (t === "b") {
            if (!bold) boldAt = k;
            bold = !bold;
          } else {
            if (!italic) italicAt = k;
            italic = !italic;
          }
        }
      } else buf += src.slice(k, k + n);
      k += n;
    }
    push();
    if (!bold && !italic) return mergeRuns(runs);
    // Left open: that marker is plain text after all
    if (bold) literal.add(boldAt);
    if (italic) literal.add(italicAt);
  }
}

/** Where a code span opened by `n` backticks closes, or -1. */
function codeSpanEnd(src: string, from: number, n: number): number {
  for (let k = from; k < src.length;) {
    if (src[k] !== "`") {
      k++;
      continue;
    }
    let m = 1;
    while (src[k + m] === "`") m++;
    if (m === n) return k;
    k += m;
  }
  return -1;
}

function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const last = out[out.length - 1];
    if (
      last &&
      last.bold === run.bold &&
      last.italic === run.italic &&
      !!last.code === !!run.code
    )
      last.text += run.text;
    else if (run.text)
      out.push(
        run.code
          ? { text: run.text, bold: run.bold, italic: run.italic, code: true }
          : { text: run.text, bold: run.bold, italic: run.italic },
      );
  }
  return out;
}

// Quotes too: a code block's language goes into an attribute (data-lang)
const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function inlineHtml(text: string): string {
  return parseInline(text)
    .map((r) => {
      let html = escapeHtml(r.text);
      if (r.code) html = `<code>${html}</code>`;
      if (r.italic) html = `<em>${html}</em>`;
      if (r.bold) html = `<strong>${html}</strong>`;
      return html;
    })
    .join("");
}

/** The editor's HTML for a note's Markdown. */
export function markdownToHtml(markdown: string): string {
  const blocks = parseBlocks(markdown);
  let html = "";
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const content = inlineHtml(block.text) || "<br>";
    if (block.type === "table") {
      const rows = block.rows ?? [];
      const style = (c: number) => {
        const a = block.align?.[c];
        return a ? ` style="text-align: ${a}"` : "";
      };
      const row = (cells: string[], tag: "th" | "td") =>
        "<tr>" +
        cells
          .map(
            (c, k) => `<${tag}${style(k)}>${inlineHtml(c) || "<br>"}</${tag}>`,
          )
          .join("") +
        "</tr>";
      html += "<table><thead>" + row(rows[0] ?? [], "th") + "</thead><tbody>";
      for (const cells of rows.slice(1)) html += row(cells, "td");
      html += "</tbody></table>";
    } else if (block.type === "code") {
      // One <div> per line, so Enter and Backspace work as in paragraphs
      const lang = block.lang ? ` data-lang="${escapeHtml(block.lang)}"` : "";
      html += `<pre${lang}>`;
      for (const line of block.text.split("\n"))
        html += `<div>${escapeHtml(line) || "<br>"}</div>`;
      html += "</pre>";
    } else if (block.type === "quote") {
      html += "<blockquote>";
      for (; i < blocks.length && blocks[i]!.type === "quote"; i++)
        html += `<p>${inlineHtml(blocks[i]!.text) || "<br>"}</p>`;
      i--;
      html += "</blockquote>";
    } else if (block.type === "ul" || block.type === "ol") {
      const items: Block[] = [];
      for (; i < blocks.length && isListItem(blocks[i]!); i++) {
        // Nested in the item before, so at most one deeper than it
        const item = blocks[i]!;
        const depth = items.length
          ? Math.min(item.depth ?? 0, (items[items.length - 1]!.depth ?? 0) + 1)
          : 0;
        if (depth === 0 && items.length && item.type !== items[0]!.type) break;
        items.push({ ...item, depth });
      }
      i--;
      html += listHtml(items);
    } else html += `<${block.type}>${content}</${block.type}>`;
  }
  return html || "<p><br></p>";
}

const isListItem = (b: Block) => b.type === "ul" || b.type === "ol";

/**
 * List items as the editor draws them: a nested list goes right after the
 * item it's in ("<ul><li>a</li><ul><li>b</li></ul></ul>"), as the browser
 * makes it when indenting, so that every <li> is one line of text.
 */
function listHtml(items: Block[]): string {
  let html = "";
  const open: string[] = [];
  for (const item of items) {
    const depth = item.depth ?? 0;
    while (open.length > depth + 1) html += `</${open.pop()}>`;
    // "1." under "-": a numbered list in the bulleted one
    if (open.length === depth + 1 && open[depth] !== item.type)
      html += `</${open.pop()}>`;
    while (open.length < depth + 1) {
      html += `<${item.type}>`;
      open.push(item.type);
    }
    html += `<li>${inlineHtml(item.text) || "<br>"}</li>`;
  }
  while (open.length) html += `</${open.pop()}>`;
  return html;
}

const plainInline = (text: string) =>
  parseInline(text)
    .map((r) => r.text)
    .join("")
    .trim();

/** The note's text without Markdown, for the list ("milk, eggs"). */
export function markdownToPlain(markdown: string): string {
  return parseBlocks(markdown)
    .map((b) =>
      b.type === "code"
        ? b.text.trim()
        : b.type === "table"
          ? (b.rows ?? [])
              .map((row) => row.map(plainInline).filter(Boolean).join("  "))
              .join("\n")
          : plainInline(b.text),
    )
    .filter(Boolean)
    .join("\n");
}

// ---- Writing Markdown ----

function escapeText(text: string): string {
  let out = "";
  for (let k = 0; k < text.length; k++) {
    const c = text[k]!;
    const next = text[k + 1] ?? "";
    // Also at the end, where a closing marker may follow
    if (c === "\\" && (!next || PUNCT.test(next))) out += "\\\\";
    else if (c === "*" || c === "`") out += `\\${c}`;
    else if (c === "_" && !(WORD.test(text[k - 1] ?? "") && WORD.test(next)))
      out += "\\_";
    else out += c;
  }
  return out;
}

/** Code as a Markdown span, fenced by more backticks than it holds. */
function codeSpan(text: string): string {
  const longest = Math.max(
    0,
    ...(text.match(/`+/g) ?? []).map((m) => m.length),
  );
  const ticks = "`".repeat(longest + 1);
  const pad =
    text.startsWith("`") ||
    text.endsWith("`") ||
    (/^ .* $/s.test(text) && text.trim() !== "")
      ? " "
      : "";
  return ticks + pad + text + pad + ticks;
}

/** Runs back to Markdown, with markers that parseInline reads back the same. */
export function runsToMarkdown(input: Run[]): string {
  const runs = mergeRuns(input);
  let out = "";
  let bold = false;
  let italic = false;
  let pendingSpace = "";
  const close = (b: boolean, i: boolean) => {
    // Markers close right after text, before any space
    if (italic && !i) out += "*";
    if (bold && !b) out += "**";
    bold = bold && b;
    italic = italic && i;
  };
  for (const run of runs) {
    if (run.code) {
      close(run.bold, run.italic);
      out += pendingSpace;
      pendingSpace = "";
      if (run.bold && !bold) out += "**";
      if (run.italic && !italic) out += "*";
      bold = run.bold;
      italic = run.italic;
      out += codeSpan(run.text);
      continue;
    }
    // Split into spaces and the text between them: markers hug the text
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue;
      if (SPACE.test(part)) {
        pendingSpace += part;
        continue;
      }
      close(run.bold, run.italic);
      out += pendingSpace;
      pendingSpace = "";
      if (run.bold && !bold) out += "**";
      if (run.italic && !italic) out += "*";
      bold = run.bold;
      italic = run.italic;
      out += escapeText(part);
    }
  }
  close(false, false);
  return out + pendingSpace;
}

function blockLine(type: BlockType, inline: string, index: number): string {
  switch (type) {
    case "h1":
      return `# ${inline}`;
    case "h2":
      return `## ${inline}`;
    case "h3":
      return `### ${inline}`;
    case "ul":
      return `- ${inline}`;
    case "ol":
      return `${index}. ${inline}`;
    case "quote":
      return inline ? `> ${inline}` : ">";
    default: {
      // "- not a bullet" typed in a paragraph stays a paragraph
      const m = inline.match(BLOCK_START);
      if (!m) return inline;
      const marker = m[2]!;
      const escaped = /^\d/.test(marker)
        ? marker.replace(/([.)])/, "\\$1")
        : `\\${marker}`;
      return m[1] + escaped + inline.slice(m[0].length);
    }
  }
}

const BLOCK_TAGS = new Set([
  "P",
  "DIV",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "UL",
  "OL",
  "LI",
  "BLOCKQUOTE",
  "PRE",
  "TABLE",
]);

function isBlock(node: Node): node is HTMLElement {
  return node.nodeType === 1 && BLOCK_TAGS.has((node as Element).tagName);
}

/** Text as typed: no-break spaces are spaces, caret placeholders go. */
const clean = (text: string) =>
  text.replace(/\u00a0/g, " ").replace(/\u200b/g, "");

/** A code block's lines: one per <div>/<p> or <br>, or per "\n". */
function codeLines(pre: Node): string[] {
  const lines: string[] = [""];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      const parts = clean(node.textContent ?? "").split("\n");
      lines[lines.length - 1] += parts[0];
      for (const part of parts.slice(1)) lines.push(part);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.tagName === "BR") {
      lines.push("");
      return;
    }
    const block = BLOCK_TAGS.has(el.tagName);
    // A line of its own: start one unless we're at the start of one
    if (block && lines[lines.length - 1] !== "") lines.push("");
    const before = lines.length;
    el.childNodes.forEach(walk);
    // "<div>a<br></div>": the <br> only keeps the line open
    if (block && lines.length > before && lines[lines.length - 1] === "")
      lines.pop();
    if (block) lines.push("");
  };
  pre.childNodes.forEach(walk);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** A code block as Markdown, fenced by more backticks than it holds. */
function fencedCode(lines: string[], lang: string): string[] {
  let longest = 2;
  for (const line of lines) {
    const m = line.match(/^\s*(`+)/);
    if (m) longest = Math.max(longest, m[1]!.length);
  }
  const fence = "`".repeat(longest + 1);
  return [fence + lang, ...lines, fence];
}

/** Inline content split at <br> into lines of runs. */
function inlineLines(nodes: Node[]): Run[][] {
  const lines: Run[][] = [[]];
  const walk = (node: Node, bold: boolean, italic: boolean, code: boolean) => {
    if (node.nodeType === 3) {
      const text = clean(node.textContent ?? "");
      if (text)
        lines[lines.length - 1]!.push(
          code ? { text, bold, italic, code } : { text, bold, italic },
        );
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === "BR") {
      lines.push([]);
      return;
    }
    let b = bold || tag === "B" || tag === "STRONG";
    let i = italic || tag === "I" || tag === "EM";
    const weight = el.style?.fontWeight;
    if (weight === "bold" || Number(weight) >= 600) b = true;
    else if (weight === "normal" || weight === "400") b = false;
    if (el.style?.fontStyle === "italic") i = true;
    else if (el.style?.fontStyle === "normal") i = false;
    const c = code || tag === "CODE" || tag === "KBD" || tag === "SAMP";
    el.childNodes.forEach((child) => walk(child, b, i, c));
  };
  nodes.forEach((n) => walk(n, false, false, false));
  // A <br> that ends a block only keeps it open
  if (lines.length > 1 && lines[lines.length - 1]!.length === 0) lines.pop();
  return lines;
}

/** A cell's Markdown: its lines joined, as a table row is one line. */
function cellMarkdown(cell: Element): string {
  const parts: string[] = [];
  const walk = (parent: Node) => {
    let inline: Node[] = [];
    const flush = () => {
      for (const runs of inlineLines(inline)) parts.push(runsToMarkdown(runs));
      inline = [];
    };
    parent.childNodes.forEach((child) => {
      if (isBlock(child)) {
        flush();
        walk(child);
      } else inline.push(child);
    });
    flush();
  };
  walk(cell);
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(" ");
}

/** A <table> in the editor as Markdown lines. */
function tableLines(table: HTMLElement): string[] {
  const rows: string[][] = [];
  let align: Align[] = [];
  table.querySelectorAll("tr").forEach((tr) => {
    // Only this table's rows, not those of a table pasted into a cell
    if (tr.closest("table") !== table) return;
    const cells = [...tr.children].filter(
      (c) => c.tagName === "TD" || c.tagName === "TH",
    ) as HTMLElement[];
    if (!rows.length)
      align = cells.map((c) => {
        const a = c.style?.textAlign || c.getAttribute("align") || "";
        return a === "left" || a === "center" || a === "right" ? a : null;
      });
    rows.push(cells.map(cellMarkdown));
  });
  if (!rows.length) return [];
  const cols = Math.max(...rows.map((r) => r.length));
  for (const row of rows) while (row.length < cols) row.push("");
  return tableToMarkdown(rows, align);
}

/** What the editor shows, as the note's Markdown. */
export function domToMarkdown(root: Node): string {
  const lines: string[] = [];
  const emit = (type: BlockType, nodes: Node[], counter = { n: 0 }) => {
    for (const runs of inlineLines(nodes)) {
      const inline = runsToMarkdown(runs);
      lines.push(blockLine(type, inline, ++counter.n));
    }
  };
  /**
   * A list, its items indented by `indent`. A list nested in it, right after
   * an item or inside one, is indented to that item's text.
   */
  const walkList = (list: HTMLElement, indent: string) => {
    const type: BlockType = list.tagName === "UL" ? "ul" : "ol";
    const counter = { n: 0 };
    // Before any item, a nested list has nothing to be in: same level
    let inner = indent;
    const item = (nodes: Node[]) => {
      for (const runs of inlineLines(nodes)) {
        lines.push(indent + blockLine(type, runsToMarkdown(runs), ++counter.n));
        const marker = type === "ul" ? 2 : `${counter.n}. `.length;
        inner = indent + " ".repeat(marker);
      }
    };
    const isList = (n: Node): n is HTMLElement =>
      isBlock(n) && (n.tagName === "UL" || n.tagName === "OL");
    /** An item's lines and the lists in it, as pasted HTML has them. */
    const content = (parent: Node) => {
      const nodes = [...parent.childNodes];
      if (!nodes.some(isBlock)) return item(nodes);
      let inline: Node[] = [];
      const flush = () => {
        const blank = inline.every(
          (n) => n.nodeType === 3 && !(n.textContent ?? "").trim(),
        );
        if (!blank) item(inline);
        inline = [];
      };
      for (const n of nodes) {
        if (!isBlock(n)) {
          inline.push(n);
          continue;
        }
        flush();
        if (isList(n)) walkList(n, inner);
        else content(n);
      }
      flush();
    };
    list.childNodes.forEach((li) => {
      if (isList(li)) walkList(li, inner);
      else if (isBlock(li)) content(li);
      else if ((li.textContent ?? "").trim()) item([li]);
    });
  };
  const walkBlocks = (parent: Node, type: BlockType | null) => {
    let inline: Node[] = [];
    const counter = { n: 0 };
    const flush = () => {
      if (inline.length) emit(type ?? "p", inline, counter);
      inline = [];
    };
    parent.childNodes.forEach((child) => {
      if (!isBlock(child)) {
        inline.push(child);
        return;
      }
      flush();
      const tag = child.tagName;
      if (tag === "TABLE") {
        lines.push(...tableLines(child));
      } else if (tag === "PRE") {
        const lang = (child.dataset?.lang ?? "").replace(/[`\s]/g, "");
        lines.push(...fencedCode(codeLines(child), lang));
      } else if (tag === "BLOCKQUOTE") {
        walkBlocks(child, "quote");
      } else if (type === "quote" && (tag === "UL" || tag === "OL")) {
        // Lists inside a quote stay quote lines
        walkBlocks(child, "quote");
      } else if (tag === "UL" || tag === "OL") {
        walkList(child, "");
      } else if (/^H[1-6]$/.test(tag) && type !== "quote") {
        const level = Math.min(Number(tag[1]), 3);
        emit(`h${level}` as BlockType, [...child.childNodes]);
      } else if ([...child.childNodes].some(isBlock)) {
        walkBlocks(child, type);
      } else {
        emit(type ?? "p", [...child.childNodes]);
      }
    });
    flush();
  };
  walkBlocks(root, null);
  return lines.join("\n");
}

// ---- Files ----

/** True when a note body has no words, only list or heading markers. */
export function isBlankBody(body: string): boolean {
  return markdownToPlain(body).trim() === "";
}

/** The .md file for a note: the title as a heading, then the body. */
export function noteToMarkdown(title: string, body: string): string {
  const parts = [];
  if (title.trim()) parts.push(`# ${title.trim()}`);
  if (!isBlankBody(body)) parts.push(body.replace(/\s+$/, ""));
  return parts.join("\n\n") + "\n";
}

/** A .md file back to a note: a first "# " line is the title. */
export function markdownToNote(file: string): { title: string; body: string } {
  const lines = file.replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim() !== "");
  const m = first >= 0 ? lines[first]!.match(/^#\s+(.*)$/) : null;
  if (!m) return { title: "", body: file.replace(/\r\n?/g, "\n").trimEnd() };
  const rest = lines.slice(first + 1);
  while (rest.length && rest[0]!.trim() === "") rest.shift();
  return { title: m[1]!.trim(), body: rest.join("\n").trimEnd() };
}

/** The files Notes opens: Markdown, and plain text (which is Markdown too). */
export const MARKDOWN_EXTENSIONS = ["md", "markdown", "txt"];

/** True for a file Notes can open, by its name or type. */
export function isMarkdownFile(name: string, type = ""): boolean {
  return (
    /\.(md|markdown|mdown|mkd|txt)$/i.test(name) ||
    type === "text/markdown" ||
    type === "text/x-markdown" ||
    type === "text/plain"
  );
}

/**
 * An opened .md file as a note: a first "# " line is the title, and without
 * one the file's name is ("Shopping list.md" is "Shopping list").
 */
export function markdownFileToNote(
  fileName: string,
  text: string,
): { title: string; body: string } {
  const note = markdownToNote(text.replace(/^\uFEFF/, ""));
  if (note.title) return note;
  const stem = (fileName.split(/[\\/]/).pop() ?? "").replace(/\.[^.]*$/, "");
  return { title: stem.trim(), body: note.body };
}

/** A file name for the exported note ("Shopping list.md"). */
export function markdownFileName(title: string): string {
  const name = title
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${name || "Note"}.md`;
}
