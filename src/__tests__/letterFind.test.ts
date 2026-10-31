import { describe, expect, test } from "bun:test";
import { useDom } from "./helpers/dom";
import {
  buildIndex,
  findInText,
  matchRange,
  replaceAll,
  replacementFor,
} from "../docs/editor/find";

useDom();

function editor(html: string): HTMLElement {
  document.body.innerHTML = `<div id="ed">${html}</div>`;
  return document.getElementById("ed")!;
}

describe("find", () => {
  test("case, whole words and patterns", () => {
    const text = "Cat cat category CAT";
    expect(findInText(text, "cat").length).toBe(4);
    expect(findInText(text, "cat", { matchCase: true })).toEqual([
      { start: 4, end: 7 },
      { start: 8, end: 11 },
    ]);
    expect(findInText(text, "cat", { wholeWord: true }).length).toBe(3);
    expect(findInText(text, "c.t", { regex: true }).length).toBe(4);
    expect(findInText(text, "c.t")).toEqual([]); // dot is literal without regex
    expect(findInText(text, "(", { regex: true })).toEqual([]); // invalid pattern
    expect(findInText(text, "x*", { regex: true })).toEqual([]); // empty matches
  });

  test("whole words work with accents", () => {
    expect(findInText("café cafés", "café", { wholeWord: true })).toEqual([
      { start: 0, end: 4 },
    ]);
  });

  test("matches span formatting but never paragraphs", () => {
    const root = editor(
      "<p>hel<b>lo</b> world</p><p>world</p><ul><li>hello</li></ul>",
    );
    const index = buildIndex(root);
    expect(index.text).toBe("hello world\nworld\nhello\n");
    const matches = findInText(index.text, "hello");
    expect(matches.length).toBe(2);
    const r = matchRange(index, matches[0]!)!;
    expect(r.toString()).toBe("hello");
    expect(r.startContainer.textContent).toBe("hel");
    expect(r.endContainer.textContent).toBe("lo");
    expect(findInText(index.text, "world world")).toEqual([]);
  });

  test("line breaks separate text", () => {
    const index = buildIndex(editor("<p>a<br>b</p>"));
    expect(index.text).toBe("a\nb\n");
  });
});

describe("replace", () => {
  test("replace all keeps the formatting around the matches", () => {
    const root = editor("<p>Dear <b>Anna</b>, Anna said</p><p>anna</p>");
    expect(replaceAll(root, "anna", "Maria")).toBe(3);
    expect(root.innerHTML).toBe(
      "<p>Dear <b>Maria</b>, Maria said</p><p>Maria</p>",
    );
  });

  test("a match across formatting is replaced as one", () => {
    const root = editor("<p>hel<b>lo</b> there</p>");
    replaceAll(root, "hello", "bye");
    expect(root.textContent).toBe("bye there");
  });

  test("patterns can use groups", () => {
    expect(
      replacementFor("2026-10-31", "(\\d+)-(\\d+)-(\\d+)", "$3/$2/$1", {
        regex: true,
      }),
    ).toBe("31/10/2026");
    const root = editor("<p>on 2026-10-31 and 2027-01-02</p>");
    replaceAll(root, "(\\d+)-(\\d+)-(\\d+)", "$3.$2.$1", { regex: true });
    expect(root.textContent).toBe("on 31.10.2026 and 02.01.2027");
  });

  test("whole word replace leaves longer words alone", () => {
    const root = editor("<p>the theme of the day</p>");
    replaceAll(root, "the", "a", { wholeWord: true });
    expect(root.textContent).toBe("a theme of a day");
  });
});
