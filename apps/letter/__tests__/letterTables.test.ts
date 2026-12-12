import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  adjacentCell,
  deleteColumn,
  deleteRow,
  deleteTable,
  insertColumn,
  insertRow,
  tableHtml,
  toggleHeaderRow,
} from "../editor/tables";
import { sanitizeHtml } from "../editor/html";

useDom();

function table(rows: string[][]): HTMLElement {
  document.body.innerHTML = `<div id="ed"><table><tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
    .join("")}</tbody></table><p>after</p></div>`;
  return document.getElementById("ed")!;
}

const cell = (root: HTMLElement, text: string) =>
  Array.from(root.querySelectorAll("td, th")).find(
    (c) => c.textContent === text,
  ) as HTMLTableCellElement;

const grid = (root: HTMLElement) =>
  Array.from(root.querySelectorAll("tr")).map((tr) =>
    Array.from(tr.children).map((c) => c.textContent || "_"),
  );

describe("tables", () => {
  test("new tables have empty cells to type in and a paragraph after", () => {
    expect(tableHtml(2, 3)).toBe(
      "<table><tbody><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>",
    );
    expect(sanitizeHtml(tableHtml(1, 1))).toBe(tableHtml(1, 1));
  });

  test("insert rows and columns around a cell", () => {
    const root = table([
      ["a", "b"],
      ["c", "d"],
    ]);
    const below = insertRow(cell(root, "a"), true);
    expect(grid(root)).toEqual([
      ["a", "b"],
      ["_", "_"],
      ["c", "d"],
    ]);
    expect((below.parentElement as HTMLTableRowElement).rowIndex).toBe(1);
    insertRow(cell(root, "a"), false);
    expect(grid(root)[0]).toEqual(["_", "_"]);
    insertColumn(cell(root, "d"), true);
    insertColumn(cell(root, "c"), false);
    expect(grid(root)[3]).toEqual(["_", "c", "d", "_"]);
    expect(grid(root)[1]).toEqual(["_", "a", "b", "_"]);
  });

  test("a Word form's column widths go once its columns change", () => {
    const root = table([
      ["a", "b"],
      ["c", "d"],
    ]);
    const colgroup = () => root.querySelector("colgroup");
    root
      .querySelector("table")!
      .insertAdjacentHTML(
        "afterbegin",
        '<colgroup><col style="width: 30%"><col style="width: 70%"></colgroup>',
      );
    insertRow(cell(root, "a"), true);
    expect(colgroup()).not.toBeNull();
    insertColumn(cell(root, "a"), true);
    expect(colgroup()).toBeNull();
  });

  test("delete rows, columns, and the table when the last one goes", () => {
    const root = table([
      ["a", "b"],
      ["c", "d"],
    ]);
    const next = deleteRow(cell(root, "a"));
    expect(next?.textContent).toBe("c");
    expect(grid(root)).toEqual([["c", "d"]]);
    expect(deleteColumn(cell(root, "c"))?.textContent).toBe("d");
    expect(grid(root)).toEqual([["d"]]);
    expect(deleteRow(cell(root, "d"))).toBeNull();
    expect(root.innerHTML).toBe("<p>after</p>");
  });

  test("deleting a table leaves a paragraph to type in", () => {
    document.body.innerHTML =
      '<div id="ed"><table><tr><td>x</td></tr></table></div>';
    const root = document.getElementById("ed")!;
    const p = deleteTable(root.querySelector("td")!);
    expect(root.innerHTML).toBe("<p><br></p>");
    expect(p.tagName).toBe("P");
  });

  test("Tab order goes along the row, then down", () => {
    const root = table([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(adjacentCell(cell(root, "b"), true)?.textContent).toBe("c");
    expect(adjacentCell(cell(root, "c"), false)?.textContent).toBe("b");
    expect(adjacentCell(cell(root, "d"), true)).toBeNull();
  });

  test("header row on and off", () => {
    const root = table([
      ["Name", "Qty"],
      ["Milk", "2"],
    ]);
    expect(toggleHeaderRow(cell(root, "Milk"))).toBe(true);
    expect(root.querySelector("table")!.innerHTML).toBe(
      "<thead><tr><th>Name</th><th>Qty</th></tr></thead><tbody><tr><td>Milk</td><td>2</td></tr></tbody>",
    );
    // a row inserted below the header goes into the body
    insertRow(cell(root, "Name"), true);
    expect(root.querySelector("tbody")!.children.length).toBe(2);
    expect(toggleHeaderRow(cell(root, "Name"))).toBe(false);
    expect(root.querySelector("thead")).toBeNull();
    expect(grid(root)[0]).toEqual(["Name", "Qty"]);
  });
});
