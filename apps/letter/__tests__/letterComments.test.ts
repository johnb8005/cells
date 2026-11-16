import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "../../../test/dom";
import {
  addReply,
  addThread,
  anchorRange,
  deleteThread,
  readThreads,
  refreshComments,
  setEntryText,
  setResolved,
} from "../editor/comments";
import { contentToText, sanitizeHtml, stripComments } from "../editor/html";
import { refreshFootnotes, footnoteRefHtml } from "../editor/footnotes";
import { docxToDocument, htmlToDocx } from "../editor/docx";

useDom();

function page(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

/** Comment on `text` (its first occurrence) in the page. */
function comment(root: HTMLElement, text: string, id: string, by = "Ana") {
  const walker = document.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const at = (n as Text).data.indexOf(text);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(n, at);
    range.setEnd(n, at + text.length);
    expect(anchorRange(root, range, id)).toBe(true);
    addThread(root, id, by, "2026-11-15T09:30:00.000Z");
    setEntryText(root, id, 0, `About ${text}`);
    return;
  }
  throw new Error(`no "${text}"`);
}

describe("comments", () => {
  test("a comment marks its text and lists it, in document order", () => {
    const root = page("<p>The budget is final.</p><p>Send it on Friday.</p>");
    comment(root, "Friday", "b");
    comment(root, "budget", "a");
    expect(root.querySelector("p")!.innerHTML).toBe(
      'The <span class="comment-anchor" data-comment="a">budget</span> is final.',
    );
    refreshComments(root);
    expect(readThreads(root)).toEqual([
      {
        id: "a",
        resolved: false,
        quote: "budget",
        entries: [
          {
            author: "Ana",
            date: "2026-11-15T09:30:00.000Z",
            text: "About budget",
          },
        ],
      },
      expect.objectContaining({ id: "b", quote: "Friday" }),
    ]);
    // Nothing more to do
    expect(refreshComments(root)).toBe(false);
  });

  test("text across paragraphs, replies, resolve and delete", () => {
    const root = page("<p>One two</p><p>three four</p>");
    const [p1, p2] = Array.from(root.querySelectorAll("p"));
    const range = document.createRange();
    range.setStart(p1!.firstChild!, 4);
    range.setEnd(p2!.firstChild!, 5);
    anchorRange(root, range, "x");
    addThread(root, "x", "Ana", "2026-11-15T09:30:00.000Z");
    setEntryText(root, "x", 0, "Reword?");
    addReply(root, "x", {
      author: "Ben",
      date: "2026-11-15T10:00:00.000Z",
      text: "Done",
    });
    expect(root.querySelectorAll("span.comment-anchor")).toHaveLength(2);
    const [thread] = readThreads(root);
    expect(thread!.quote).toBe("twothree");
    expect(thread!.entries.map((e) => [e.author, e.text])).toEqual([
      ["Ana", "Reword?"],
      ["Ben", "Done"],
    ]);
    setResolved(root, "x", true);
    expect(readThreads(root)[0]!.resolved).toBe(true);
    deleteThread(root, "x");
    expect(root.innerHTML).toBe("<p>One two</p><p>three four</p>");
  });

  test("deleting the commented text deletes the comment; the list stays before footnotes", () => {
    const root = page(`<p>Keep this${footnoteRefHtml("f")} and that.</p>`);
    comment(root, "this", "a");
    comment(root, "that", "b");
    refreshFootnotes(root);
    refreshComments(root);
    expect(
      Array.from(root.children).map((c) => c.className || c.tagName),
    ).toEqual(["P", "doc-comments", "doc-footnotes"]);
    root.querySelector('[data-comment="b"]')!.textContent = "";
    expect(refreshComments(root)).toBe(true);
    expect(readThreads(root).map((t) => t.id)).toEqual(["a"]);
    expect(refreshFootnotes(root)).toBe(false);
    // A comment without its list entry: the text is unmarked
    root.querySelector(".doc-comments")!.remove();
    refreshComments(root);
    expect(root.querySelector("span.comment-anchor")).toBeNull();
  });

  test("don't count as words or go into text exports", () => {
    const root = page("<p>The budget is final.</p>");
    comment(root, "budget", "a");
    expect(stripComments(root.innerHTML)).toBe("<p>The budget is final.</p>");
    expect(contentToText(root.innerHTML).trim()).toBe("The budget is final.");
  });

  test("survive the sanitizer", () => {
    const root = page("<p>The budget is final.</p>");
    comment(root, "budget", "a");
    setResolved(root, "a", true);
    const clean = page(sanitizeHtml(root.innerHTML));
    expect(readThreads(clean)).toEqual(readThreads(root));
    expect(sanitizeHtml('<span data-comment="x y">t</span>')).not.toContain(
      "data-comment",
    );
  });

  test("Word export and import keep comments, authors, replies and their text", async () => {
    const root = page("<p>The budget is final. Send it on Friday.</p>");
    comment(root, "budget is", "a", "Ana Lopez");
    addReply(root, "a", {
      author: "Ben",
      date: "2026-11-15T10:00:00.000Z",
      text: "Agreed",
    });
    comment(root, "Friday", "b", "Ben");
    refreshComments(root);

    const doc = await htmlToDocx(root.innerHTML, "Plan");
    const buffer = await Packer.toBuffer(doc);
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain('<w:commentRangeStart w:id="0"/>');
    expect(xml).toContain('<w:commentReference w:id="1"/>');
    const comments = await zip.file("word/comments.xml")!.async("string");
    expect(comments).toContain('w:author="Ana Lopez"');

    const { content } = await docxToDocument(
      buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.byteLength,
      ) as ArrayBuffer,
    );
    const back = page(content);
    expect(
      readThreads(back).map((t) => [
        t.quote,
        t.entries.map((e) => [e.author, e.date, e.text]),
      ]),
    ).toEqual([
      [
        "budget is",
        [
          ["Ana Lopez", "2026-11-15T09:30:00.000Z", "About budget is"],
          ["Ben", "2026-11-15T09:30:00.000Z", "Agreed"],
        ],
      ],
      ["Friday", [["Ben", "2026-11-15T09:30:00.000Z", "About Friday"]]],
    ]);
    expect(back.querySelector("p")!.textContent).toBe(
      "The budget is final. Send it on Friday.",
    );
    expect(back.querySelector("dl, sup")).toBeNull();
  });
});
