import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "./helpers/dom";
import {
  contentToHtml,
  contentToText,
  htmlToMarkdown,
  markdownToHtml,
  sanitizeHtml,
  textStats,
} from "../docs/editor/html";
import {
  cssColorToHex,
  cssSizeToPt,
  docxToHtml,
  htmlToDocx,
  imageSize,
} from "../docs/editor/docx";
import { documentTemplates } from "../docs/documentTemplates";

useDom();

async function docxXml(html: string): Promise<string> {
  const buffer = await Packer.toBuffer(await htmlToDocx(html, "Test"));
  const zip = await JSZip.loadAsync(buffer);
  return zip.file("word/document.xml")!.async("string");
}

async function roundTrip(html: string): Promise<string> {
  const buffer = await Packer.toBuffer(await htmlToDocx(html, "Test"));
  const ab = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  );
  return docxToHtml(ab as ArrayBuffer);
}

// 1x1 transparent PNG
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("markdown", () => {
  test("numbered lists number 1, 2, 3 in one list", () => {
    const html = markdownToHtml("1. One\n2. Two\n3. Three");
    expect(html).toBe("<ol><li>One</li><li>Two</li><li>Three</li></ol>");
  });

  test("single newlines are line breaks, blank lines paragraphs", () => {
    expect(markdownToHtml("**Your Name**\nStreet 1\n\nDear Sir,")).toBe(
      "<p><strong>Your Name</strong><br>Street 1</p><p>Dear Sir,</p>",
    );
  });

  test("task lists, tables, strikethrough", () => {
    const html = markdownToHtml(
      "- [ ] todo\n- [x] done\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n~~gone~~",
    );
    expect(html).toContain('<ul class="task-list">');
    expect(html).toContain('<input type="checkbox">');
    expect(html).toContain('checked=""');
    expect(html).toContain("<table>");
    expect(html).toContain("<del>gone</del>");
  });

  test("every template renders without stray gaps", () => {
    for (const t of documentTemplates) {
      const html = contentToHtml(t.content);
      expect(html).not.toContain("<p></p>");
      expect(html).not.toMatch(/>\s+</); // no whitespace text between blocks
    }
  });

  test("HTML back to Markdown", () => {
    const md = htmlToMarkdown(
      '<h1>Title</h1><p><strong>Bold</strong> and <em>it</em> and <s>x</s> and <u>u</u></p><ol><li>a</li><li>b</li></ol><ul class="task-list"><li><input type="checkbox" checked> done</li></ul>',
    );
    expect(md).toContain("# Title");
    expect(md).toContain("**Bold** and *it* and ~~x~~ and <u>u</u>");
    expect(md).toContain("1.  a");
    expect(md).toMatch(/\[x\]\s+done/);
  });
});

describe("sanitize", () => {
  test("drops scripts, handlers and unknown styles; keeps formatting", () => {
    const html = sanitizeHtml(
      '<p onclick="x()" style="color: red; position: absolute">Hi<script>alert(1)</script></p><style>p{}</style>',
    );
    expect(html).toBe('<p style="color: red">Hi</p>');
  });

  test("<font> from the browser becomes styled spans", () => {
    expect(
      sanitizeHtml(
        '<p><font face="Georgia" size="5" color="#ff0000">x</font></p>',
      ),
    ).toBe(
      '<p><span style="color: #ff0000; font-family: Georgia; font-size: 18pt">x</span></p>',
    );
  });

  test("Google Docs wrapper is removed, loose inline text goes into a paragraph", () => {
    expect(
      sanitizeHtml(
        '<b id="docs-internal-guid-1" style="font-weight:normal">plain</b>',
      ),
    ).toBe("<p>plain</p>");
  });

  test("empty content gives a paragraph to type in", () => {
    expect(contentToHtml("")).toBe("<p><br></p>");
  });
});

describe("word count", () => {
  test("counts words in HTML, not tags", () => {
    const text = contentToText(
      '<h1>Meeting Notes</h1><p><strong>Date:</strong> 31&nbsp;October</p><ul class="task-list"><li><input type="checkbox"> Buy milk</li></ul>',
    );
    expect(textStats(text).wordCount).toBe(7);
  });

  test("blocks don't run words together", () => {
    expect(textStats(contentToText("<p>one</p><p>two</p>")).wordCount).toBe(2);
  });

  test("empty document", () => {
    expect(textStats(contentToText("<p><br></p>"))).toEqual({
      wordCount: 0,
      charCount: 0,
    });
  });
});

describe("docx export", () => {
  test("headings, inline formatting and colours", async () => {
    const xml = await docxXml(
      '<p class="doc-title">Report</p><h2>Intro</h2><p><b>bold</b> <i>it</i> <u>u</u> <s>s</s> <span style="color: rgb(255, 0, 0); background-color: #ffff00; font-size: 18pt; font-family: Georgia">c</span></p>',
    );
    expect(xml).toContain('w:val="Title"');
    expect(xml).toContain('w:val="Heading2"');
    expect(xml).toContain("<w:b/>");
    expect(xml).toContain("<w:i/>");
    expect(xml).toContain('<w:u w:val="single"/>');
    expect(xml).toContain("<w:strike/>");
    expect(xml).toContain('w:color w:val="FF0000"');
    expect(xml).toContain('w:fill="FFFF00"');
    expect(xml).toContain('<w:sz w:val="36"/>');
    expect(xml).toContain('w:ascii="Georgia"');
    expect(xml).not.toContain("&lt;");
  });

  test("alignment, indentation and line spacing", async () => {
    const xml = await docxXml(
      '<p style="text-align: center">c</p><p style="margin-left: 48px; line-height: 2">x</p>',
    );
    expect(xml).toContain('<w:jc w:val="center"/>');
    expect(xml).toContain('w:left="720"');
    expect(xml).toContain('w:line="480"');
  });

  test("nested lists, numbered lists restart, task lists", async () => {
    const xml = await docxXml(
      '<ol><li>a<ol><li>a1</li></ol></li><li>b</li></ol><ol><li>c</li></ol><ul><li>dot</li></ul><ul class="task-list"><li><input type="checkbox" checked> done</li></ul>',
    );
    // three numbered paragraphs in the first list share an instance, the
    // second list gets its own
    const numIds = Array.from(xml.matchAll(/<w:numId w:val="(\d+)"\/>/g)).map(
      (m) => m[1],
    );
    expect(numIds.length).toBe(5); // a, a1, b, c, dot
    expect(numIds[0]).toBe(numIds[2]!);
    expect(numIds[3]).not.toBe(numIds[0]!);
    expect(xml).toContain('<w:ilvl w:val="1"/>');
    expect(xml).toContain("☑ ");
  });

  test("links, tables, images and page breaks", async () => {
    const xml = await docxXml(
      `<p><a href="https://example.com">site</a></p><table><thead><tr><th>H</th><th>I</th></tr></thead><tbody><tr><td>1</td><td colspan="1">2</td></tr></tbody></table><p><img src="${PNG}" width="100" height="50"></p><div class="page-break"></div><p>next</p>`,
    );
    expect(xml).toContain("<w:hyperlink");
    expect(xml).toContain("<w:tbl>");
    expect(xml).toContain("<w:tblHeader/>");
    expect(xml).toContain("<w:drawing>");
    expect(xml).toContain('cx="952500"'); // 100px in EMU
    expect(xml).toContain('<w:br w:type="page"/>');
  });

  test("round trip through Word keeps structure", async () => {
    const html = await roundTrip(
      "<h1>Notes</h1><p><strong>Date:</strong> today</p><ol><li>One</li><li>Two</li></ol><table><tr><td>a</td><td>b</td></tr></table>",
    );
    expect(html).toContain("<h1>Notes</h1>");
    expect(html).toContain("<strong>Date:</strong>");
    expect(html).toContain("<li>One</li><li>Two</li>");
    expect(html).toContain("<table>");
  });

  test("the meeting notes template exports as real content", async () => {
    const t = documentTemplates.find((x) => x.id === "meeting-notes")!;
    const html = await roundTrip(contentToHtml(t.content));
    expect(html).toContain("<h1>Meeting Notes</h1>");
    expect(html).not.toContain("&lt;");
  });
});

describe("helpers", () => {
  test("colours", () => {
    expect(cssColorToHex("#abc")).toBe("AABBCC");
    expect(cssColorToHex("rgb(26, 115, 232)")).toBe("1A73E8");
    expect(cssColorToHex("rgba(0, 0, 0, 0)")).toBeUndefined();
    expect(cssColorToHex("red")).toBe("FF0000");
  });

  test("sizes", () => {
    expect(cssSizeToPt("14pt")).toBe(14);
    expect(cssSizeToPt("16px")).toBe(12);
    expect(cssSizeToPt("x-large")).toBe(18);
    expect(cssSizeToPt("1.2em")).toBeUndefined();
  });

  test("image dimensions from PNG bytes", () => {
    const b64 = PNG.split(",")[1]!;
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    expect(imageSize(bytes)).toEqual({ width: 1, height: 1 });
  });
});
