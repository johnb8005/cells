import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import { domToMarkdown, markdownToHtml, parseBlocks } from "../markdown";
import { depthOf, outdentItem, shiftItems, tidyLists } from "../editing";

useDom();

function roundTrip(markdown: string): string {
  const div = document.createElement("div");
  div.innerHTML = markdownToHtml(markdown);
  return domToMarkdown(div);
}

function editor(markdown: string) {
  const root = document.createElement("div");
  root.innerHTML = markdownToHtml(markdown);
  document.body.appendChild(root);
  return root;
}

/** The <li> whose text is `text`. */
const item = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll("li")].find((li) => li.textContent === text)!;

/** Selects from the start of one item to the end of another. */
function select(from: HTMLElement, to = from) {
  const range = document.createRange();
  range.setStart(from.firstChild!, 0);
  range.setEnd(to.firstChild!, to.textContent!.length);
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  return range;
}

describe("nested lists in Markdown", () => {
  test("reads indented items as nested", () => {
    const blocks = parseBlocks("- a\n  - b\n    - c\n- d");
    expect(blocks.map((b) => [b.text, b.depth ?? 0])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 2],
      ["d", 0],
    ]);
  });

  test("one space is not enough to nest, and a tab is", () => {
    expect(parseBlocks("- a\n - b").map((b) => b.depth ?? 0)).toEqual([0, 0]);
    expect(parseBlocks("- a\n\t- b").map((b) => b.depth ?? 0)).toEqual([0, 1]);
  });

  test("draws a nested list right after its item", () => {
    expect(markdownToHtml("- a\n  - b\n- c")).toBe(
      "<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>",
    );
    // Numbers in bullets, and back out two levels at once
    expect(markdownToHtml("- a\n  1. b\n     - c\n- d")).toBe(
      "<ul><li>a</li><ol><li>b</li><ul><li>c</li></ul></ol><li>d</li></ul>",
    );
  });

  test("round-trips, indenting under the item's text", () => {
    expect(roundTrip("- a\n  - b\n    - c\n- d")).toBe(
      "- a\n  - b\n    - c\n- d",
    );
    expect(roundTrip("1. a\n   1. b\n   2. c\n2. d")).toBe(
      "1. a\n   1. b\n   2. c\n2. d",
    );
    expect(roundTrip("- a\n  1. b\n     - c")).toBe("- a\n  1. b\n     - c");
    // Four-space Markdown comes back with the editor's indents
    expect(roundTrip("- a\n    - b")).toBe("- a\n  - b");
  });

  test("an item indented too far is nested one level only", () => {
    expect(roundTrip("- a\n      - b")).toBe("- a\n  - b");
  });

  test("a list after a paragraph starts at the top again", () => {
    expect(roundTrip("- a\n  - b\n\ntext\n  - c")).toBe(
      "- a\n  - b\n\ntext\n- c",
    );
  });
});

describe("indenting and outdenting", () => {
  test("Tab nests an item in the one above", () => {
    const root = editor("- a\n- b\n- c");
    shiftItems(select(item(root, "b")), root, false);
    expect(domToMarkdown(root)).toBe("- a\n  - b\n- c");
    expect(depthOf(item(root, "b"), root)).toBe(1);
    // Again, under b's neighbour: c joins b
    shiftItems(select(item(root, "c")), root, false);
    expect(domToMarkdown(root)).toBe("- a\n  - b\n  - c");
  });

  test("the first item has nothing to nest in", () => {
    const root = editor("- a\n- b");
    shiftItems(select(item(root, "a")), root, false);
    expect(domToMarkdown(root)).toBe("- a\n- b");
  });

  test("an item takes its own nested items along", () => {
    const root = editor("- a\n- b\n  - c");
    shiftItems(select(item(root, "b")), root, false);
    expect(domToMarkdown(root)).toBe("- a\n  - b\n    - c");
    shiftItems(select(item(root, "b")), root, true);
    expect(domToMarkdown(root)).toBe("- a\n- b\n  - c");
  });

  test("Shift+Tab: the items after stay as deep, so now in it", () => {
    const root = editor("- a\n  - b\n  - c\n  - d");
    shiftItems(select(item(root, "c")), root, true);
    expect(domToMarkdown(root)).toBe("- a\n  - b\n- c\n  - d");
  });

  test("Shift+Tab at the top makes it a paragraph", () => {
    const root = editor("- a\n- b\n  - c\n- d");
    shiftItems(select(item(root, "b")), root, true);
    expect(domToMarkdown(root)).toBe("- a\nb\n- c\n- d");
  });

  test("a selection of items moves one level, nested ones with them", () => {
    const root = editor("- a\n- b\n  - c\n- d");
    shiftItems(select(item(root, "b"), item(root, "d")), root, false);
    expect(domToMarkdown(root)).toBe("- a\n  - b\n    - c\n  - d");
    shiftItems(select(item(root, "b"), item(root, "d")), root, true);
    expect(domToMarkdown(root)).toBe("- a\n- b\n  - c\n- d");
  });

  test("keeps the caret in the item", () => {
    const root = editor("- a\n- bee");
    const range = document.createRange();
    range.setStart(item(root, "bee").firstChild!, 2);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    shiftItems(range, root, false);
    const sel = document.getSelection()!;
    expect(sel.anchorNode).toBe(item(root, "bee").firstChild);
    expect(sel.anchorOffset).toBe(2);
  });

  test("numbered lists nest and number each level", () => {
    const root = editor("1. a\n2. b\n3. c");
    shiftItems(select(item(root, "b"), item(root, "c")), root, false);
    expect(domToMarkdown(root)).toBe("1. a\n   1. b\n   2. c");
  });

  test("outdenting an empty nested item (Enter on it)", () => {
    const root = editor("- a\n  - b\n  - \n  - c");
    const empty = [...root.querySelectorAll("li")][2]!;
    outdentItem(empty, root);
    tidyLists(root);
    expect(domToMarkdown(root)).toBe("- a\n  - b\n- \n  - c");
  });
});

describe("lists the browser or a paste made", () => {
  test("a list inside an <li> goes after it", () => {
    const root = document.createElement("div");
    root.innerHTML = "<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>";
    tidyLists(root);
    expect(root.innerHTML).toBe(
      "<ul><li>a</li><ul><li>b</li></ul><li>c</li></ul>",
    );
  });

  test("a nested list with no item before it comes out a level", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>a</p><ul><ul><li>b</li></ul><li>c</li></ul>";
    tidyLists(root);
    expect(root.innerHTML).toBe("<p>a</p><ul><li>b</li><li>c</li></ul>");
  });

  test("nested lists side by side are one", () => {
    const root = document.createElement("div");
    root.innerHTML =
      "<ul><li>a</li><ul><li>b</li></ul><ul><li>c</li></ul></ul>";
    tidyLists(root);
    expect(root.innerHTML).toBe(
      "<ul><li>a</li><ul><li>b</li><li>c</li></ul></ul>",
    );
  });
});
