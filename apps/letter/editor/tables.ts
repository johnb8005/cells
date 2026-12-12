// Tables in Letter documents: create, add and remove rows and columns, and
// move between cells with Tab. Rows are <tr>, a cell's column is its index
// in the row (tables from Word with merged cells still work, roughly).

export function tableHtml(rows: number, cols: number): string {
  const r = Math.max(1, Math.min(50, rows));
  const c = Math.max(1, Math.min(20, cols));
  const row = `<tr>${"<td><br></td>".repeat(c)}</tr>`;
  // a paragraph after the table so there's somewhere to keep typing
  return `<table><tbody>${row.repeat(r)}</tbody></table><p><br></p>`;
}

export function cellOf(
  node: Node | null,
  root?: Node,
): HTMLTableCellElement | null {
  let n: Node | null = node;
  while (n && n !== root) {
    if (n.nodeName === "TD" || n.nodeName === "TH")
      return n as HTMLTableCellElement;
    n = n.parentNode;
  }
  return null;
}

function rowsOf(table: HTMLTableElement): HTMLTableRowElement[] {
  return Array.from(table.querySelectorAll("tr")).filter(
    (tr) => tr.closest("table") === table,
  );
}

function cellsOf(row: HTMLTableRowElement): HTMLTableCellElement[] {
  return Array.from(row.children).filter(
    (c): c is HTMLTableCellElement => c.tagName === "TD" || c.tagName === "TH",
  );
}

export function position(cell: HTMLTableCellElement) {
  const row = cell.parentElement as HTMLTableRowElement;
  const table = row.closest("table") as HTMLTableElement;
  const rows = rowsOf(table);
  return {
    table,
    row,
    rows,
    rowIndex: rows.indexOf(row),
    colIndex: cellsOf(row).indexOf(cell),
  };
}

function emptyCell(
  doc: Document,
  tag: "TD" | "TH" = "TD",
): HTMLTableCellElement {
  const cell = doc.createElement(tag) as HTMLTableCellElement;
  cell.appendChild(doc.createElement("br"));
  return cell;
}

/** Insert a row above or below the cell's row; returns its cell in the same column. */
export function insertRow(
  cell: HTMLTableCellElement,
  below: boolean,
): HTMLTableCellElement {
  const { row, colIndex } = position(cell);
  const doc = cell.ownerDocument;
  const newRow = doc.createElement("tr");
  const count = Math.max(
    1,
    cellsOf(row).reduce(
      (n, c) => n + (Number(c.getAttribute("colspan")) || 1),
      0,
    ),
  );
  for (let i = 0; i < count; i++) newRow.appendChild(emptyCell(doc));
  const inHead = row.parentElement?.tagName === "THEAD";
  if (below && inHead) {
    // below a header row: first row of the body
    const table = row.closest("table")!;
    let body = table.querySelector(":scope > tbody");
    if (!body) {
      body = doc.createElement("tbody");
      table.appendChild(body);
    }
    body.insertBefore(newRow, body.firstChild);
  } else if (below) row.after(newRow);
  else row.before(newRow);
  return cellsOf(newRow)[Math.min(colIndex, count - 1)]!;
}

/**
 * Forget a table's column widths (an imported Word form's <colgroup>) once
 * its columns change: the cells' own widths still hold.
 */
function dropColumnWidths(cell: HTMLTableCellElement) {
  const table = cell.closest("table");
  for (const group of Array.from(table?.children ?? []))
    if (group.tagName === "COLGROUP") group.remove();
}

/** Insert a column left or right of the cell; returns the new cell in this row. */
export function insertColumn(
  cell: HTMLTableCellElement,
  right: boolean,
): HTMLTableCellElement {
  const { rows, row, colIndex } = position(cell);
  dropColumnWidths(cell);
  const doc = cell.ownerDocument;
  let created: HTMLTableCellElement | null = null;
  for (const tr of rows) {
    const cells = cellsOf(tr);
    const ref = cells[Math.min(colIndex, cells.length - 1)];
    const added = emptyCell(doc, ref?.tagName === "TH" ? "TH" : "TD");
    if (!ref) tr.appendChild(added);
    else if (right || colIndex >= cells.length) ref.after(added);
    else ref.before(added);
    if (tr === row) created = added;
  }
  return created!;
}

/** Remove the cell's row; returns a cell to put the caret in, or null if the table went. */
export function deleteRow(
  cell: HTMLTableCellElement,
): HTMLTableCellElement | null {
  const { rows, rowIndex, colIndex } = position(cell);
  if (rows.length <= 1) {
    deleteTable(cell);
    return null;
  }
  rows[rowIndex]!.remove();
  const next = rows[rowIndex + 1] ?? rows[rowIndex - 1]!;
  const cells = cellsOf(next);
  return cells[Math.min(colIndex, cells.length - 1)] ?? null;
}

/** Remove the cell's column; returns a cell to put the caret in, or null if the table went. */
export function deleteColumn(
  cell: HTMLTableCellElement,
): HTMLTableCellElement | null {
  const { rows, row, colIndex } = position(cell);
  if (cellsOf(row).length <= 1) {
    deleteTable(cell);
    return null;
  }
  dropColumnWidths(cell);
  for (const tr of rows) {
    const cells = cellsOf(tr);
    const target = cells[Math.min(colIndex, cells.length - 1)];
    if (target && cells.length > 1) target.remove();
    else if (target) tr.remove();
  }
  const cells = cellsOf(row);
  return cells[Math.min(colIndex, cells.length - 1)] ?? null;
}

/** Remove the whole table; returns the paragraph that takes its place. */
export function deleteTable(cell: HTMLTableCellElement): HTMLElement {
  const table = cell.closest("table")!;
  const doc = table.ownerDocument;
  const next = table.nextElementSibling as HTMLElement | null;
  if (next && next.tagName === "P") {
    table.remove();
    return next;
  }
  const p = doc.createElement("p");
  p.appendChild(doc.createElement("br"));
  table.replaceWith(p);
  return p;
}

/** The next (or previous) cell in reading order, or null at the end. */
export function adjacentCell(
  cell: HTMLTableCellElement,
  forward: boolean,
): HTMLTableCellElement | null {
  const { rows, rowIndex, colIndex } = position(cell);
  const cells = cellsOf(rows[rowIndex]!);
  if (forward && colIndex < cells.length - 1) return cells[colIndex + 1]!;
  if (!forward && colIndex > 0) return cells[colIndex - 1]!;
  const other = rows[rowIndex + (forward ? 1 : -1)];
  if (!other) return null;
  const otherCells = cellsOf(other);
  return (forward ? otherCells[0] : otherCells[otherCells.length - 1]) ?? null;
}

/** Turn the table's first row into a header row (bold, repeats on each page in Word). */
export function toggleHeaderRow(cell: HTMLTableCellElement): boolean {
  const { table, rows } = position(cell);
  const first = rows[0];
  if (!first) return false;
  const doc = table.ownerDocument;
  const isHeader = first.parentElement?.tagName === "THEAD";
  const swap = (c: HTMLTableCellElement, tag: "TD" | "TH") => {
    const n = doc.createElement(tag);
    for (const attr of Array.from(c.attributes))
      n.setAttribute(attr.name, attr.value);
    while (c.firstChild) n.appendChild(c.firstChild);
    c.replaceWith(n);
  };
  if (isHeader) {
    const head = first.parentElement!;
    let body = table.querySelector(":scope > tbody");
    if (!body) {
      body = doc.createElement("tbody");
      table.appendChild(body);
    }
    body.insertBefore(first, body.firstChild);
    if (!head.children.length) head.remove();
    cellsOf(first).forEach((c) => swap(c, "TD"));
    return false;
  }
  let head = table.querySelector(":scope > thead");
  if (!head) {
    head = doc.createElement("thead");
    table.insertBefore(head, table.firstChild);
  }
  head.appendChild(first);
  cellsOf(first).forEach((c) => swap(c, "TH"));
  for (const body of Array.from(table.querySelectorAll(":scope > tbody")))
    if (!body.children.length) body.remove();
  return true;
}
