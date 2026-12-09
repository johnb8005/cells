import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "../../../test/dom";
import {
  continueNumbering,
  isListStyle,
  listStart,
  listStyleOf,
  numberMarker,
  restartNumbering,
  setListStyle,
  setNumberingValue,
  shownListStyle,
} from "../editor/listStyles";
import { setListKind } from "../editor/lists";
import { htmlDocument, sanitizeHtml } from "../editor/html";
import { htmlToDocx } from "../editor/docx";

useDom();

function page(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

const texts = (list: Element) =>
  Array.from(list.children).map((li) => li.textContent);

describe("list styles", () => {
  test("a numbered list takes number styles, a bulleted one bullets", () => {
    const root = page("<ol><li>a</li></ol><ul><li>b</li></ul>");
    const [ol, ul] = [root.querySelector("ol")!, root.querySelector("ul")!];
    setListStyle(ol, "upper-roman");
    setListStyle(ul, "check");
    expect(listStyleOf(ol)).toBe("upper-roman");
    expect(listStyleOf(ul)).toBe("check");
    // A bullet style means nothing to a numbered list
    setListStyle(ol, "dash");
    expect(ol.hasAttribute("data-style")).toBe(false);
    expect(isListStyle("UL", "lower-alpha")).toBe(false);
  });

  test("lists show 1. a. i. and • ○ ■ by level until styled", () => {
    const root = page(
      "<ol><li>one<ol><li>two<ol><li>three</li></ol></li></ol></li></ol><ul><li>x<ul><li>y</li></ul></li></ul>",
    );
    const ols = root.querySelectorAll("ol");
    expect(Array.from(ols, shownListStyle)).toEqual([
      "decimal",
      "lower-alpha",
      "lower-roman",
    ]);
    expect(Array.from(root.querySelectorAll("ul"), shownListStyle)).toEqual([
      "disc",
      "circle",
    ]);
    setListStyle(ols[1]!, "upper-alpha");
    expect(shownListStyle(ols[1]!)).toBe("upper-alpha");
  });

  test("markers count in each style", () => {
    expect(numberMarker("decimal", 3)).toBe("3.");
    expect(numberMarker("decimal-paren", 12)).toBe("12)");
    expect(numberMarker("lower-alpha", 28)).toBe("ab.");
    expect(numberMarker("upper-roman", 14)).toBe("XIV.");
    expect(numberMarker("lower-roman", 1999)).toBe("mcmxcix.");
    expect(numberMarker("outline", 12, [1])).toBe("1.12");
    expect(numberMarker("lower-alpha-parens", 2)).toBe("(b)");
    expect(numberMarker("lower-roman-parens", 4)).toBe("(iv)");
  });

  test("switching between bullets and numbers drops the old style", () => {
    const root = page('<ul data-style="dash"><li>a</li></ul>');
    const ol = setListKind(root.querySelector("ul")!, "ol");
    expect(ol.tagName).toBe("OL");
    expect(ol.hasAttribute("data-style")).toBe(false);
  });
});

describe("numbering", () => {
  test("restart at 1 splits the list at the item", () => {
    const root = page(
      '<ol data-style="lower-alpha"><li>a</li><li>b</li><li>c</li></ol>',
    );
    const items = root.querySelectorAll("li");
    const rest = restartNumbering(items[1]!);
    const lists = root.querySelectorAll("ol");
    expect(lists.length).toBe(2);
    expect(texts(lists[0]!)).toEqual(["a"]);
    expect(texts(rest)).toEqual(["b", "c"]);
    expect(listStyleOf(rest)).toBe("lower-alpha");
    expect(listStart(rest)).toBe(1);
  });

  test("restart on a first item keeps the list and resets its start", () => {
    const root = page('<ol start="5"><li>a</li><li>b</li></ol>');
    restartNumbering(root.querySelector("li")!);
    expect(root.querySelectorAll("ol").length).toBe(1);
    expect(root.querySelector("ol")!.hasAttribute("start")).toBe(false);
  });

  test("continue numbering picks up after the list before", () => {
    const root = page(
      '<ol start="3"><li>a</li><li>b</li></ol><p>Between</p><ol><li>c</li></ol>',
    );
    const second = root.querySelectorAll("ol")[1]!;
    expect(continueNumbering(second)).toBe(true);
    expect(listStart(second)).toBe(5);
    expect(continueNumbering(root.querySelector("ol")!)).toBe(false);
  });

  test("set numbering value from any item", () => {
    const root = page("<ol><li>a</li><li>b</li></ol>");
    const list = setNumberingValue(root.querySelectorAll("li")[1]!, 10);
    expect(list.getAttribute("start")).toBe("10");
    expect(texts(list)).toEqual(["b"]);
  });
});

describe("saving and export", () => {
  test("styles and starts survive cleaning; unknown styles don't", () => {
    const html = sanitizeHtml(
      '<ol data-style="upper-roman" start="4"><li>a</li></ol><ul data-style="evil"><li>b</li></ul><p data-style="dash">c</p>',
    );
    expect(html).toContain('<ol data-style="upper-roman" start="4">');
    expect(html).toContain("<ul><li>b</li></ul>");
    expect(html).toContain("<p>c</p>");
  });

  test("the web page export draws the styles", () => {
    const html = htmlDocument(
      "T",
      "<ol data-style='upper-alpha'><li>a</li></ol>",
    );
    expect(html).toContain(
      'ol[data-style="upper-alpha"] > li { list-style-type: upper-alpha; }',
    );
    expect(html).toContain('ul[data-style="check"] > li');
  });

  test("Word files get the marker styles and starts", async () => {
    const doc = await htmlToDocx(
      '<ol data-style="upper-roman" start="3"><li>Three</li></ol><ul data-style="check"><li>Done</li></ul><ol><li>Plain</li></ol>',
      "Lists",
    );
    const buffer = await Packer.toBuffer(doc);
    const zip = await JSZip.loadAsync(buffer);
    const numbering = await zip.file("word/numbering.xml")!.async("string");
    expect(numbering).toContain('w:val="upperRoman"');
    expect(numbering).toMatch(/<w:start w:val="3"\/>/);
    expect(numbering).toContain('w:val="✓"');
    const body = await zip.file("word/document.xml")!.async("string");
    expect(body).toContain("Three");
    expect(body).toContain("Plain");
  });
});
