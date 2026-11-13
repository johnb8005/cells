import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "../../../test/dom";
import {
  footnoteRefHtml,
  importMammothFootnotes,
  refreshFootnotes,
} from "../editor/footnotes";
import { sanitizeHtml } from "../editor/html";
import { docxToDocument, htmlToDocx } from "../editor/docx";

useDom();

function page(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

const notes = (root: Element) =>
  Array.from(root.querySelectorAll(".doc-footnotes li")).map((li) => [
    li.getAttribute("data-fn"),
    li.textContent,
  ]);
const marks = (root: Element) =>
  Array.from(root.querySelectorAll("sup.fn-ref")).map((s) => [
    s.getAttribute("data-fn"),
    s.textContent,
  ]);

describe("footnotes", () => {
  test("marks are numbered in order, each with a note at the end", () => {
    const root = page(
      `<p>First${footnoteRefHtml("a")} and second${footnoteRefHtml("b")}.</p><p>More</p>`,
    );
    expect(refreshFootnotes(root)).toBe(true);
    expect(marks(root)).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);
    expect(notes(root)).toEqual([
      ["a", ""],
      ["b", ""],
    ]);
    expect(root.lastElementChild!.className).toBe("doc-footnotes");
    expect(refreshFootnotes(root)).toBe(false);
  });

  test("the notes follow the marks: moved, deleted, Enter in a note", () => {
    const root = page(
      `<p>A${footnoteRefHtml("a")} B${footnoteRefHtml("b")}</p>` +
        `<div class="doc-footnotes"><ol><li data-fn="a">Note A</li><li data-fn="b">Note B</li></ol></div>`,
    );
    refreshFootnotes(root);
    // Move mark b before a
    const p = root.querySelector("p")!;
    p.insertBefore(root.querySelector('sup[data-fn="b"]')!, p.firstChild);
    refreshFootnotes(root);
    expect(marks(root)).toEqual([
      ["b", "1"],
      ["a", "2"],
    ]);
    expect(notes(root)).toEqual([
      ["b", "Note B"],
      ["a", "Note A"],
    ]);
    // A note line without an id joins the note above
    root
      .querySelector(".doc-footnotes ol")!
      .insertAdjacentHTML("beforeend", "<li>second line</li>");
    refreshFootnotes(root);
    expect(notes(root)).toEqual([
      ["b", "Note B"],
      ["a", "Note Asecond line"],
    ]);
    // Deleting a mark deletes its note; the last one removes the list
    root.querySelector('sup[data-fn="b"]')!.remove();
    refreshFootnotes(root);
    expect(marks(root)).toEqual([["a", "1"]]);
    expect(notes(root)).toEqual([["a", "Note Asecond line"]]);
    root.querySelector("sup")!.remove();
    refreshFootnotes(root);
    expect(root.querySelector(".doc-footnotes")).toBeNull();
  });

  test("a pasted copy of a mark gets its own note", () => {
    const root = page(
      `<p>A${footnoteRefHtml("a")} again${footnoteRefHtml("a")}</p>`,
    );
    refreshFootnotes(root);
    const ids = marks(root).map(([id]) => id);
    expect(ids[0]).toBe("a");
    expect(ids[1]).not.toBe("a");
    expect(notes(root)).toHaveLength(2);
  });

  test("survive saving (sanitize)", () => {
    const root = page(`<p>A${footnoteRefHtml("a")}</p>`);
    refreshFootnotes(root);
    const clean = sanitizeHtml(root.innerHTML);
    expect(clean).toContain(
      '<sup class="fn-ref" data-fn="a" contenteditable="false">1</sup>',
    );
    expect(clean).toContain('<div class="doc-footnotes"><ol><li data-fn="a">');
    expect(sanitizeHtml('<p data-fn="x">y</p>')).toBe("<p>y</p>");
  });

  test("Word's footnotes as mammoth reads them", () => {
    const root = page(
      '<p>Claim<sup><a href="#footnote-1" id="footnote-ref-1">[1]</a></sup></p>' +
        '<ol><li id="footnote-1"><p>Source: 2025 report <a href="#footnote-ref-1">↑</a></p></li></ol>',
    );
    importMammothFootnotes(root);
    refreshFootnotes(root);
    expect(marks(root)).toEqual([["footnote-1", "1"]]);
    expect(notes(root)).toEqual([["footnote-1", "Source: 2025 report "]]);
    expect(root.querySelectorAll("ol")).toHaveLength(1);
  });

  test("export to Word footnotes and read them back", async () => {
    const root = page(
      `<p>Sales grew${footnoteRefHtml("a")} and costs fell${footnoteRefHtml("b")}.</p>`,
    );
    refreshFootnotes(root);
    root.querySelector('li[data-fn="a"]')!.textContent = "Q3 figures";
    root.querySelector('li[data-fn="b"]')!.textContent = "After the move";
    const buffer = await Packer.toBuffer(
      await htmlToDocx(root.innerHTML, "Test"),
    );
    const data = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
    const zip = await JSZip.loadAsync(data);
    const body = await zip.file("word/document.xml")!.async("string");
    expect(body).toContain('<w:footnoteReference w:id="1"/>');
    expect(body).toContain('<w:footnoteReference w:id="2"/>');
    expect(body).not.toContain("Q3 figures");
    const footnotes = await zip.file("word/footnotes.xml")!.async("string");
    expect(footnotes).toContain("Q3 figures");
    expect(footnotes).toContain("After the move");

    const { content } = await docxToDocument(data);
    const back = page(content);
    refreshFootnotes(back);
    expect(marks(back).map(([, n]) => n)).toEqual(["1", "2"]);
    expect(notes(back).map(([, text]) => text?.trim())).toEqual([
      "Q3 figures",
      "After the move",
    ]);
  });
});
