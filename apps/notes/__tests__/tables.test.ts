import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  domToMarkdown,
  markdownToHtml,
  markdownToPlain,
  parseBlocks,
  splitRow,
} from "../markdown";
import { cellBelow, nextCell } from "../editing";

useDom();

function editor(markdown: string) {
  const div = document.createElement("div");
  div.innerHTML = markdownToHtml(markdown);
  return div;
}

const roundTrip = (markdown: string) => domToMarkdown(editor(markdown));

const budget = [
  "| Item     |  Owner  |  Cost |",
  "| :------- | :-----: | ----: |",
  "| Venue    | **Sam** | 1,200 |",
  "| Catering |   Ana   |   640 |",
].join("\n");

describe("markdown tables", () => {
  test("a pipe table is a table, with its alignments", () => {
    const [block] = parseBlocks(budget);
    expect(block!.type).toBe("table");
    expect(block!.rows).toEqual([
      ["Item", "Owner", "Cost"],
      ["Venue", "**Sam**", "1,200"],
      ["Catering", "Ana", "640"],
    ]);
    expect(block!.align).toEqual(["left", "center", "right"]);
  });

  test("shows as an HTML table, formatting in its cells", () => {
    const div = editor(budget);
    const table = div.querySelector("table")!;
    expect(table.querySelectorAll("th")).toHaveLength(3);
    expect(table.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(table.querySelector("td strong")!.textContent).toBe("Sam");
    expect(
      (table.querySelectorAll("td")[2] as HTMLElement).style.textAlign,
    ).toBe("right");
  });

  test("survives the editor, between other lines", () => {
    const md = ["Before", "", budget, "", "After"].join("\n");
    expect(roundTrip(md)).toBe(md);
  });

  test("tables written loosely come back lined up", () => {
    const loose = "a|b\n-|-\n1|22\n333";
    // "333" has no pipe: the table ends before it
    expect(roundTrip(loose)).toBe(
      ["| a   | b   |", "| --- | --- |", "| 1   | 22  |", "333"].join("\n"),
    );
  });

  test("short rows are filled, long rows cut to the header", () => {
    const [block] = parseBlocks("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |");
    expect(block!.rows).toEqual([
      ["a", "b"],
      ["1", ""],
      ["1", "2"],
    ]);
  });

  test("escaped pipes stay in their cell", () => {
    expect(splitRow("| a \\| b | `x\\|y` |")).toEqual(["a | b", "`x|y`"]);
    const md =
      "| Expr     | Note |\n| -------- | ---- |\n| `a \\| b` | or   |";
    const div = editor(md);
    expect(div.querySelector("td code")!.textContent).toBe("a | b");
    expect(roundTrip(md)).toBe(md);
  });

  test("not a table without its --- line", () => {
    expect(parseBlocks("a | b\nc | d").map((b) => b.type)).toEqual(["p", "p"]);
    expect(parseBlocks("| a | b |\n| --- |").map((b) => b.type)).toEqual([
      "p",
      "p",
    ]);
  });

  test("the list preview reads the cells", () => {
    expect(markdownToPlain(budget)).toBe(
      "Item  Owner  Cost\nVenue  Sam  1,200\nCatering  Ana  640",
    );
  });

  test("text typed into cells, with lines and formatting, is written back", () => {
    const div = editor("| a | b |\n|---|---|\n| 1 | 2 |");
    const cells = div.querySelectorAll("td");
    cells[0]!.innerHTML = "<b>bold</b><br>next";
    cells[1]!.innerHTML = "<p>x | y</p>";
    expect(domToMarkdown(div)).toBe(
      [
        "| a             | b      |",
        "| ------------- | ------ |",
        "| **bold** next | x \\| y |",
      ].join("\n"),
    );
  });
});

describe("editing tables", () => {
  test("Tab goes cell to cell, and adds a row after the last", () => {
    const div = editor("| a | b |\n|---|---|\n| 1 | 2 |");
    const cells = [...div.querySelectorAll("th,td")] as HTMLTableCellElement[];
    expect(nextCell(cells[1]!, 1)).toBe(cells[2]!);
    expect(nextCell(cells[2]!, -1)).toBe(cells[1]!);
    expect(nextCell(cells[0]!, -1)).toBeNull();
    const added = nextCell(cells[3]!, 1)!;
    expect(added.tagName).toBe("TD");
    expect(div.querySelectorAll("tbody tr")).toHaveLength(2);
    expect(domToMarkdown(div)).toBe(
      "| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |",
    );
  });

  test("Enter goes down; on an empty last row it leaves the table", () => {
    const div = editor("| a | b |\n|:-|-:|\n| 1 | 2 |\nafter");
    const b = div.querySelectorAll("th")[1]!;
    const two = cellBelow(b);
    expect(two.textContent).toBe("2");
    const added = cellBelow(two as HTMLTableCellElement);
    expect(added.tagName).toBe("TD");
    expect((added as HTMLElement).style.textAlign).toBe("right");
    // Enter again on that empty row: it goes, and the caret goes below
    const out = cellBelow(added as HTMLTableCellElement);
    expect(out.tagName).toBe("P");
    expect(div.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(domToMarkdown(div)).toBe(
      "| a   |   b |\n| :-- | --: |\n| 1   |   2 |\n\nafter",
    );
  });
});
