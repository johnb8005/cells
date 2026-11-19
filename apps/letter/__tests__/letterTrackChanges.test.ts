import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "../../../test/dom";
import {
  acceptAll,
  acceptChange,
  acceptedHtml,
  listChanges,
  rejectAll,
  rejectChange,
  trackedDelete,
  trackedInsert,
} from "../editor/trackChanges";
import { contentToText, sanitizeHtml } from "../editor/html";
import { htmlToDocx } from "../editor/docx";
import { documentStore } from "../documentStore";

useDom();

const ana = { author: "Ana", date: "2026-11-19T09:00:00.000Z" };
const ben = { author: "Ben", date: "2026-11-19T10:00:00.000Z" };

function page(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

/** A range over `text` (its first occurrence). */
function find(root: HTMLElement, text: string): Range {
  const walker = document.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const i = (n as Text).data.indexOf(text);
    if (i >= 0) {
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + text.length);
      return r;
    }
  }
  throw new Error(`no "${text}"`);
}

/** The page's HTML without the change attributes, for readable checks. */
const marks = (root: HTMLElement) =>
  root.innerHTML
    .replace(/<ins class="tc-ins"[^>]*>/g, "[+")
    .replace(/<\/ins>/g, "]")
    .replace(/<del class="tc-del"[^>]*>/g, "[-")
    .replace(/<\/del>/g, "]");

describe("tracked deletions", () => {
  test("deleted text stays, struck through, and is signed", () => {
    const root = page("<p>Pay within 60 days.</p>");
    trackedDelete(root, find(root, " 60"), ana);
    expect(marks(root)).toBe("<p>Pay within[- 60] days.</p>");
    const [change] = listChanges(root);
    expect(change).toMatchObject({
      kind: "deletion",
      author: "Ana",
      date: ana.date,
      text: " 60",
    });
  });

  test("deleting next to one's own deletion grows it", () => {
    const root = page("<p>abcdef</p>");
    trackedDelete(root, find(root, "d"), ana);
    trackedDelete(root, find(root, "c"), ana); // backspace again
    trackedDelete(root, find(root, "e"), ana); // forward delete
    expect(marks(root)).toBe("<p>ab[-cde]f</p>");
    expect(listChanges(root)).toHaveLength(1);
    // Someone else's deletion is their own
    trackedDelete(root, find(root, "b"), ben);
    expect(listChanges(root).map((c) => c.author)).toEqual(["Ben", "Ana"]);
  });

  test("deleting tracked inserted text removes it for good", () => {
    const root = page(
      `<p>Pay <ins class="tc-ins" data-author="Ana">promptly </ins>now.</p>`,
    );
    trackedDelete(root, find(root, "promptly "), ana);
    expect(root.innerHTML).toBe("<p>Pay now.</p>");
  });

  test("across paragraphs and formatting", () => {
    const root = page("<p>One <b>two</b></p><p>three four</p>");
    const r = document.createRange();
    r.setStart(find(root, "two").startContainer, 1);
    r.setEnd(find(root, "three").startContainer, 5);
    trackedDelete(root, r, ana);
    expect(marks(root)).toBe("<p>One <b>t[-wo]</b></p><p>[-three] four</p>");
  });

  test("the caret goes before the deletion, or after it", () => {
    const root = page("<p>abc</p>");
    const back = trackedDelete(root, find(root, "b"), ana, true);
    const del = root.querySelector("del")!;
    expect(back.node).toBe(del.parentNode!);
    expect(back.node.childNodes[back.offset]).toBe(del);
    const root2 = page("<p>abc</p>");
    const fwd = trackedDelete(root2, find(root2, "b"), ana, false);
    const del2 = root2.querySelector("del")!;
    expect(fwd.node.childNodes[fwd.offset - 1]).toBe(del2);
  });
});

describe("tracked insertions", () => {
  test("typing goes in an insertion that grows as you type", () => {
    const root = page("<p>Pay now.</p>");
    const text = root.querySelector("p")!.firstChild!;
    let at = trackedInsert(root, { node: text, offset: 4 }, "p", ana);
    at = trackedInsert(root, at, "romptly ", ana);
    expect(marks(root)).toBe("<p>Pay [+promptly ]now.</p>");
    expect(listChanges(root)).toHaveLength(1);
    // Another author gets an insertion of their own
    trackedInsert(root, at, "and ", ben);
    expect(listChanges(root).map((c) => c.author)).toEqual(["Ana", "Ben"]);
  });

  test("typing never goes inside deleted text", () => {
    const root = page(
      `<p>a<del class="tc-del" data-author="Ana">bc</del>d</p>`,
    );
    const inside = root.querySelector("del")!.firstChild!;
    trackedInsert(root, { node: inside, offset: 1 }, "X", ana);
    expect(marks(root)).toBe("<p>a[-bc][+X]d</p>");
  });

  test("an empty paragraph loses its placeholder", () => {
    const root = page("<p><br></p>");
    trackedInsert(
      root,
      { node: root.querySelector("p")!, offset: 0 },
      "Hi",
      ana,
    );
    expect(marks(root)).toBe("<p>[+Hi]</p>");
  });
});

describe("accepting and rejecting", () => {
  const html = `<p>Within <del class="tc-del" data-author="Ana">60</del><ins class="tc-ins" data-author="Ana">30</ins> days.</p>`;

  test("one at a time", () => {
    const root = page(html);
    const [del, ins] = listChanges(root);
    acceptChange(ins.el);
    expect(marks(root)).toBe("<p>Within [-60]30 days.</p>");
    rejectChange(del.el);
    expect(root.innerHTML).toBe("<p>Within 6030 days.</p>");
  });

  test("all at once", () => {
    const a = page(html);
    expect(acceptAll(a)).toBe(2);
    expect(a.innerHTML).toBe("<p>Within 30 days.</p>");
    const r = page(html);
    expect(rejectAll(r)).toBe(2);
    expect(r.innerHTML).toBe("<p>Within 60 days.</p>");
  });

  test("counts and exports read the accepted text", () => {
    expect(acceptedHtml(html)).toBe("<p>Within 30 days.</p>");
    expect(contentToText(html).trim()).toBe("Within 30 days.");
  });

  test("changes survive sanitizing, plain <del> and <ins> stay formatting", () => {
    const clean = sanitizeHtml(
      `<p><ins class="tc-ins" data-author="Ana" data-date="2026-11-19" onclick="x()">a</ins><del class="tc-del" data-author="Ana">b</del><del>c</del></p>`,
    );
    expect(clean).toBe(
      `<p><ins class="tc-ins" data-author="Ana" data-date="2026-11-19">a</ins><del class="tc-del" data-author="Ana">b</del><del>c</del></p>`,
    );
  });
});

describe("in the document", () => {
  test("Track changes is saved with the document", () => {
    documentStore.newDocument();
    expect(documentStore.getDocument().trackChanges).toBeUndefined();
    documentStore.setTrackChanges(true);
    expect(documentStore.getDocument().trackChanges).toBe(true);
    documentStore.setTrackChanges(false);
    expect(documentStore.getDocument().trackChanges).toBeUndefined();
  });

  test("Word files keep the changes as w:ins and w:del", async () => {
    const doc = await htmlToDocx(
      `<p>Within <del class="tc-del" data-author="Ana" data-date="2026-11-19T09:00:00.000Z">60</del><ins class="tc-ins" data-author="Ben" data-date="2026-11-19T10:00:00.000Z">30</ins> days.</p>`,
      "Test",
    );
    const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toMatch(
      /<w:del [^>]*w:author="Ana"[^>]*>[\s\S]*<w:delText[^>]*>60<\/w:delText>/,
    );
    expect(xml).toMatch(
      /<w:ins [^>]*w:author="Ben"[^>]*>[\s\S]*<w:t[^>]*>30<\/w:t>/,
    );
    // Not shown as formatting too
    expect(xml).not.toContain("<w:strike/>");
  });
});
