import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  EditHistory,
  nodeAtPath,
  nodePath,
  restoreSelection,
  saveSelection,
} from "../editor/history";
import {
  blockOf,
  blockStyleOf,
  blocksInRange,
  indentBlocks,
  setBlockStyle,
  setLineHeight,
} from "../editor/blocks";
import { indentItems, liftItem, toggleList } from "../editor/lists";

useDom();

function editor(html: string): HTMLElement {
  document.body.innerHTML = `<div id="ed" contenteditable="true">${html}</div>`;
  return document.getElementById("ed")!;
}

function select(root: HTMLElement, startText: string, endText = startText) {
  const find = (s: string) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      if ((n as Text).data.includes(s)) return n as Text;
    throw new Error(`no text ${s}`);
  };
  const a = find(startText);
  const b = find(endText);
  const r = document.createRange();
  r.setStart(a, 0);
  r.setEnd(b, b.data.length);
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
  return r;
}

describe("paragraph styles", () => {
  test("headings, title and back to normal keep content and alignment", () => {
    const root = editor(
      '<p style="text-align: center">Hello <b>you</b></p><p>Two</p>',
    );
    const r = select(root, "Hello", "Two");
    setBlockStyle(blocksInRange(root, r), "h2");
    expect(root.innerHTML).toBe(
      '<h2 style="text-align: center">Hello <b>you</b></h2><h2>Two</h2>',
    );
    setBlockStyle(Array.from(root.children) as HTMLElement[], "title");
    expect(root.innerHTML).toBe(
      '<p style="text-align: center" class="doc-title">Hello <b>you</b></p><p class="doc-title">Two</p>',
    );
    expect(blockStyleOf(root.firstElementChild as HTMLElement)).toBe("title");
    setBlockStyle(Array.from(root.children) as HTMLElement[], "p");
    expect(root.innerHTML).toBe(
      '<p style="text-align: center">Hello <b>you</b></p><p>Two</p>',
    );
  });

  test("a heading inside a list item stays in the list", () => {
    const root = editor("<ul><li>Item</li></ul>");
    const r = select(root, "Item");
    setBlockStyle(blocksInRange(root, r), "h3");
    expect(root.innerHTML).toBe("<ul><li><h3>Item</h3></li></ul>");
    expect(
      blockStyleOf(blockOf(root, root.querySelector("h3")!.firstChild)),
    ).toBe("h3");
  });

  test("selecting into the next paragraph's start doesn't include it", () => {
    const root = editor("<p>One</p><p>Two</p>");
    const r = document.createRange();
    r.setStart(root.firstChild!.firstChild!, 0);
    r.setEnd(root.lastChild!.firstChild!, 0);
    expect(blocksInRange(root, r).map((b) => b.textContent)).toEqual(["One"]);
  });
});

describe("indent and line spacing", () => {
  test("paragraphs indent by half an inch and back", () => {
    const root = editor("<p>x</p>");
    const p = root.firstElementChild as HTMLElement;
    indentBlocks([p], 1);
    indentBlocks([p], 1);
    expect(p.style.marginLeft).toBe("96px");
    indentBlocks([p], -1);
    indentBlocks([p], -1);
    indentBlocks([p], -1);
    expect(p.hasAttribute("style")).toBe(false);
  });

  test("line spacing on the selected paragraphs", () => {
    const root = editor("<p>a</p><p>b</p><p>c</p>");
    setLineHeight(blocksInRange(root, select(root, "a", "b")), "2");
    expect(root.innerHTML).toBe(
      '<p style="line-height: 2;">a</p><p style="line-height: 2;">b</p><p>c</p>',
    );
  });

  test("new line spacing replaces Word's from an opened file", () => {
    const root = editor(
      '<p style="line-height: 1.403; --word-line: 276 auto">a</p>',
    );
    setLineHeight(blocksInRange(root, select(root, "a", "a")), "2");
    const p = root.querySelector("p")!;
    expect(p.style.lineHeight).toBe("2");
    expect(p.style.getPropertyValue("--word-line")).toBe("");
  });
});

describe("lists", () => {
  test("paragraphs become one list, and back", () => {
    const root = editor("<p>a</p><p>b</p><p>c</p>");
    toggleList(blocksInRange(root, select(root, "a", "b")), "ol");
    expect(root.innerHTML).toBe("<ol><li>a</li><li>b</li></ol><p>c</p>");
    toggleList(blocksInRange(root, select(root, "c")), "ol");
    expect(root.innerHTML).toBe("<ol><li>a</li><li>b</li><li>c</li></ol>"); // joins the list above
    toggleList(blocksInRange(root, select(root, "b")), "ol");
    expect(root.innerHTML).toBe(
      "<ol><li>a</li></ol><p>b</p><ol><li>c</li></ol>",
    );
  });

  test("switching kind keeps the items; checklists get checkboxes", () => {
    const root = editor("<ul><li>a</li><li>b</li></ul>");
    toggleList(blocksInRange(root, select(root, "a")), "task");
    expect(root.innerHTML).toBe(
      '<ul class="task-list"><li><input type="checkbox">a</li><li><input type="checkbox">b</li></ul>',
    );
    toggleList(blocksInRange(root, select(root, "a")), "ol");
    expect(root.innerHTML).toBe("<ol><li>a</li><li>b</li></ol>");
  });

  test("Tab nests under the item above, Shift+Tab brings it back", () => {
    const root = editor("<ul><li>a</li><li>b</li><li>c</li></ul>");
    indentItems(blocksInRange(root, select(root, "b", "c")), 1);
    expect(root.innerHTML).toBe(
      "<ul><li>a<ul><li>b</li><li>c</li></ul></li></ul>",
    );
    indentItems(blocksInRange(root, select(root, "b")), -1);
    expect(root.innerHTML).toBe(
      "<ul><li>a</li><li>b<ul><li>c</li></ul></li></ul>",
    );
    // selecting the sub-item only moves the sub-item
    indentItems(blocksInRange(root, select(root, "c")), -1);
    expect(root.innerHTML).toBe("<ul><li>a</li><li>b</li><li>c</li></ul>");
    indentItems(blocksInRange(root, select(root, "a")), -1);
    expect(root.innerHTML).toBe("<p>a</p><ul><li>b</li><li>c</li></ul>");
  });

  test("lifting an item keeps its sub-list", () => {
    const root = editor("<ul><li>a<ul><li>a1</li></ul></li><li>b</li></ul>");
    liftItem(root.querySelector("li") as HTMLElement);
    expect(root.innerHTML).toBe(
      "<p>a</p><ul><li>a1</li></ul><ul><li>b</li></ul>",
    );
  });
});

describe("undo history", () => {
  test("paths find the same node again", () => {
    const root = editor("<p>a<b>b</b></p><p>c</p>");
    const b = root.querySelector("b")!.firstChild!;
    expect(nodePath(root, b)).toEqual([0, 1, 0]);
    expect(nodeAtPath(root, [0, 1, 0])).toBe(b);
  });

  test("undo and redo restore content and selection; typing is grouped", () => {
    const root = editor("<p>hello</p>");
    const history = new EditHistory(() => root);
    const text = root.querySelector("p")!.firstChild as Text;
    document.getSelection()!.collapse(text, 5);

    history.recordTyping();
    text.data = "hello w";
    history.recordTyping();
    text.data = "hello world";
    history.record(); // a command
    root.querySelector("p")!.innerHTML = "<b>hello world</b>";

    expect(history.undo()).toBe(true);
    expect(root.innerHTML).toBe("<p>hello world</p>");
    expect(history.undo()).toBe(true);
    expect(root.innerHTML).toBe("<p>hello</p>");
    const sel = saveSelection(root, document.getSelection());
    expect(sel).toEqual({
      anchor: [0, 0],
      anchorOffset: 5,
      focus: [0, 0],
      focusOffset: 5,
    });
    expect(history.undo()).toBe(false);
    expect(history.redo()).toBe(true);
    expect(history.redo()).toBe(true);
    expect(root.innerHTML).toBe("<p><b>hello world</b></p>");
    expect(history.canRedo()).toBe(false);
  });

  test("a change after undo clears redo; restoring clamps offsets", () => {
    const root = editor("<p>abc</p>");
    const history = new EditHistory(() => root);
    history.record();
    root.innerHTML = "<p>x</p>";
    history.undo();
    history.record();
    root.innerHTML = "<p>y</p>";
    expect(history.canRedo()).toBe(false);
    expect(
      restoreSelection(root, {
        anchor: [0, 0],
        anchorOffset: 99,
        focus: [0, 0],
        focusOffset: 99,
      }),
    ).toBe(true);
    expect(document.getSelection()!.anchorOffset).toBe(1);
  });
});

describe("pictures", () => {
  test("fit the page width and keep proportions when resized", async () => {
    const { fitToPage, resizeKeepingRatio, PAGE_CONTENT_WIDTH } =
      await import("../editor/images");
    expect(fitToPage(1200, 700)).toEqual({
      width: PAGE_CONTENT_WIDTH,
      height: 353,
    });
    expect(fitToPage(300, 200)).toEqual({ width: 300, height: 200 });
    expect(resizeKeepingRatio(605, 353, 302.5)).toEqual({
      width: 303,
      height: 177,
    });
    expect(resizeKeepingRatio(100, 50, 2).width).toBe(16); // never vanishes
  });

  test("pasted or imported pictures survive cleaning; scripts in URLs don't", async () => {
    const { sanitizeHtml } = await import("../editor/html");
    expect(
      sanitizeHtml(
        '<p><img src="data:image/png;base64,AAAA" width="10" height="5" onerror="x()"></p>',
      ),
    ).toBe(
      '<p><img src="data:image/png;base64,AAAA" width="10" height="5"></p>',
    );
    expect(sanitizeHtml('<p><img src="javascript:alert(1)"></p>')).toBe(
      "<p></p>",
    );
    expect(sanitizeHtml('<p><a href="javascript:alert(1)">x</a></p>')).toBe(
      "<p><a>x</a></p>",
    );
  });
});
