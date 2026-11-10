import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "../../../test/dom";
import {
  collectHeadings,
  ensureHeadingIds,
  refreshTocs,
  tocHtml,
} from "../editor/toc";
import { sanitizeHtml } from "../editor/html";
import { docxToDocument, htmlToDocx } from "../editor/docx";

useDom();

function page(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("table of contents", () => {
  test("headings get unique ids, kept once given", () => {
    const root = page(
      "<h1>Introduction</h1><p>x</p><h2>Café menu</h2><h2>Café menu</h2><h3></h3><h4>Too deep</h4>",
    );
    expect(ensureHeadingIds(root)).toBe(true);
    const ids = Array.from(root.querySelectorAll("h1, h2, h3")).map(
      (h) => h.id,
    );
    expect(ids).toEqual(["introduction", "cafe-menu", "cafe-menu-2", ""]);
    expect(ensureHeadingIds(root)).toBe(false);
    // A heading split in two copies its id: the copy gets a new one
    root.querySelectorAll("h2")[1]!.id = "introduction";
    ensureHeadingIds(root);
    expect(root.querySelectorAll("h2")[1]!.id).toBe("cafe-menu-2");
    expect(collectHeadings(root)).toEqual([
      { id: "introduction", level: 1, text: "Introduction" },
      { id: "cafe-menu", level: 2, text: "Café menu" },
      { id: "cafe-menu-2", level: 2, text: "Café menu" },
    ]);
  });

  test("lists the headings and follows them as they change", () => {
    const root = page("<h1>Plan</h1><h2>Goals &amp; risks</h2>");
    root.insertAdjacentHTML("afterbegin", tocHtml(root));
    const toc = root.querySelector(".doc-toc")!;
    expect(toc.getAttribute("contenteditable")).toBe("false");
    expect(toc.innerHTML).toBe(
      '<p class="doc-toc-title">Contents</p>' +
        '<p class="doc-toc-entry toc-1"><a href="#plan">Plan</a></p>' +
        '<p class="doc-toc-entry toc-2"><a href="#goals-risks">Goals &amp; risks</a></p>',
    );
    expect(refreshTocs(root)).toBe(false);
    root.querySelector("h2")!.textContent = "Budget";
    root.insertAdjacentHTML("beforeend", "<h3>Q1</h3>");
    expect(refreshTocs(root)).toBe(true);
    expect(
      Array.from(toc.querySelectorAll("a")).map((a) => a.textContent),
    ).toEqual(["Plan", "Budget", "Q1"]);
    // Kept ids: the link to Plan is unchanged
    expect(toc.querySelector("a")!.getAttribute("href")).toBe("#plan");
  });

  test("an empty document says what to do", () => {
    const root = page("<p>No headings yet</p>");
    expect(tocHtml(root)).toContain("doc-toc-empty");
  });

  test("survives saving and pasting (sanitize)", () => {
    const root = page("<h1>Plan</h1>");
    const html = tocHtml(root) + root.innerHTML;
    const clean = sanitizeHtml(html);
    expect(clean).toContain('<div class="doc-toc" contenteditable="false">');
    expect(clean).toContain('<a href="#plan">Plan</a>');
    expect(clean).toContain('<h1 id="plan">Plan</h1>');
    expect(clean).not.toContain("target=");
    // Other links still open in a new tab; scripts in ids don't get in
    expect(sanitizeHtml('<p><a href="https://x.org">x</a></p>')).toContain(
      'target="_blank"',
    );
    expect(sanitizeHtml('<h1 id="a b">x</h1><p id="p">y</p>')).toBe(
      "<h1>x</h1><p>y</p>",
    );
  });

  test("Word export links entries to bookmarked headings", async () => {
    const root = page("<h1>Plan</h1><p>Text</p><h2>Budget</h2>");
    const html = tocHtml(root) + root.innerHTML;
    const buffer = await Packer.toBuffer(await htmlToDocx(html, "Test"));
    const data = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
    const xml = await (
      await JSZip.loadAsync(data)
    )
      .file("word/document.xml")!
      .async("string");
    expect(xml).toContain('w:anchor="_h_plan"');
    expect(xml).toContain('<w:bookmarkStart w:name="_h_plan" w:id="1"/>');
    expect(xml).toContain('<w:bookmarkStart w:name="_h_budget" w:id="2"/>');
    expect(xml).toContain('<w:bookmarkEnd w:id="2"/>');
    expect(xml).toContain("Contents");
    // Reading it back: headings keep the bookmark as their id, links work
    const { content } = await docxToDocument(data);
    expect(content).toContain('id="_h_plan"');
    expect(content).toContain('href="#_h_plan"');
  });
});
