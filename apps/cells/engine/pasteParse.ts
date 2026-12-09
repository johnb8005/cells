// Pasting from outside Cells: turns what another app put on the clipboard
// into a grid of text. Browsers, Excel, Google Sheets and Numbers put an
// HTML table next to the plain text; the table keeps the cell boundaries
// (line breaks inside a cell, merged cells) that the plain text loses, so it
// wins when it is there. Otherwise the plain text is read as TSV.

import { parseTSV } from "./formulaUtils";

// Elements that start a new line inside a cell
const BLOCK = new Set([
  "ADDRESS",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HR",
  "LI",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "UL",
]);
// Elements whose text is never part of a cell
const SKIP = new Set(["STYLE", "SCRIPT", "TEMPLATE", "TITLE", "META", "HEAD"]);

/** The text of one table cell: tags stripped, <br> and blocks as line breaks. */
export function cellText(cell: Element): string {
  let out = "";
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      out += (node.textContent ?? "").replace(/[ \t\r\n\f]+/g, " ");
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (SKIP.has(tag)) return;
    if (tag === "BR") {
      out += "\n";
      return;
    }
    const block = BLOCK.has(tag);
    if (block) out += "\n";
    el.childNodes.forEach(walk);
    if (block) out += "\n";
  };
  cell.childNodes.forEach(walk);
  return out
    .replace(/ /g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

const span = (el: Element, name: string) => {
  const n = parseInt(el.getAttribute(name) ?? "1", 10);
  // Browsers cap spans the same way; 0 or junk means 1 here
  return Number.isFinite(n) && n > 0 ? Math.min(n, 1000) : 1;
};

/**
 * The rows of one table as text. A cell spanning rows or columns puts its
 * text in its top-left position and leaves the rest empty, so the columns
 * below and to the right stay aligned. Rows of nested tables are skipped.
 */
export function tableGrid(table: Element): string[][] {
  const rows = Array.from(table.querySelectorAll("tr")).filter(
    (tr) => tr.closest("table") === table,
  );
  const grid: string[][] = [];
  // taken[r] holds columns already covered by a rowspan from above
  const taken: Set<number>[] = [];
  rows.forEach((tr, r) => {
    grid[r] ??= [];
    taken[r] ??= new Set();
    let col = 0;
    for (const cell of Array.from(tr.children)) {
      const tag = cell.tagName.toUpperCase();
      if (tag !== "TD" && tag !== "TH") continue;
      while (taken[r].has(col)) col++;
      const rowSpan = Math.min(span(cell, "rowspan"), rows.length - r);
      const colSpan = span(cell, "colspan");
      grid[r][col] = cellText(cell);
      for (let dr = 0; dr < rowSpan; dr++) {
        grid[r + dr] ??= [];
        taken[r + dr] ??= new Set();
        for (let dc = 0; dc < colSpan; dc++) {
          taken[r + dr].add(col + dc);
          if (dr || dc) grid[r + dr][col + dc] = "";
        }
      }
      col += colSpan;
    }
  });
  // Fill holes (ragged rows, spans) with empty strings
  return grid.map((row) => Array.from(row, (v) => v ?? ""));
}

/**
 * The grid in clipboard HTML, or null when it holds no table or the table
 * comes with other text around it (a paragraph copied along with a table is
 * better pasted as its plain text). Tables one after another are stacked.
 */
export function htmlTableGrid(html: string): string[][] | null {
  if (!/<table[\s>]/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;
  if (!body) return null;
  body
    .querySelectorAll("style, script, template, title, meta")
    .forEach((el) => el.remove());
  const tables = Array.from(body.querySelectorAll("table")).filter(
    (t) => !t.parentElement?.closest("table"),
  );
  if (tables.length === 0) return null;
  const grids = tables.map(tableGrid);
  tables.forEach((t) => t.remove());
  if ((body.textContent ?? "").replace(/[\s ]/g, "") !== "") return null;
  const rows = grids.flat();
  return rows.length ? rows : null;
}

/** What to paste: the HTML table when there is one, else the text as TSV. */
export function clipboardGrid(text: string, html?: string | null): string[][] {
  if (html) {
    try {
      const grid = htmlTableGrid(html);
      if (grid) return grid;
    } catch {
      // Unparseable HTML: the plain text still works
    }
  }
  return text ? parseTSV(text) : [];
}
