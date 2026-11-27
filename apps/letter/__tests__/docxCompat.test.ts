// Real Word files that Letter must open like Word does. The fixture is
// Common Paper's Independent Contractor Agreement, a Google Docs export
// (see test/fixtures/compat/README.md).

import { beforeAll, describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import { docxToHtml } from "../editor/docx";
import {
  ListCounter,
  formatNumber,
  readNumbering,
  readStyles,
  tidyDocumentXml,
} from "../editor/docxPackage";

useDom();

const FIXTURE = new URL(
  "../../../test/fixtures/compat/independent-contractor-agreement.docx",
  import.meta.url,
);

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

const STYLES = `<w:styles ${W}>
  <w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b w:val="1"/><w:sz w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:rPr><w:b/></w:rPr></w:style>
</w:styles>`;

const NUMBERING = `<w:numbering ${W}>
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
    <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/><w:rPr><w:b w:val="0"/></w:rPr></w:lvl>
    <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="(%3)"/><w:suff w:val="space"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/></w:lvlOverride></w:num>
</w:numbering>`;

const para = (style: string, ilvl: number | null, run: string) =>
  `<w:p><w:pPr><w:pStyle w:val="${style}"/>${
    ilvl === null
      ? ""
      : `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="1"/></w:numPr>`
  }</w:pPr><w:r>${run}</w:r></w:p>`;

describe("Word numbering", () => {
  test("numbers are formatted like Word's", () => {
    expect(formatNumber(3, "lowerLetter")).toBe("c");
    expect(formatNumber(28, "lowerLetter")).toBe("bb");
    expect(formatNumber(14, "upperRoman")).toBe("XIV");
    expect(formatNumber(7, "decimalZero")).toBe("07");
  });

  test("levels count, restart and continue like Word's", () => {
    const counter = new ListCounter(readNumbering(NUMBERING));
    const n = (id: string, l: number) => counter.next(id, l)?.text;
    expect(n("1", 0)).toBe("1.");
    expect(n("1", 1)).toBe("1.1");
    expect(n("1", 1)).toBe("1.2");
    expect(n("1", 2)).toBe("(a)");
    expect(n("1", 0)).toBe("2.");
    expect(n("1", 2)).toBe("(a)");
    expect(n("1", 1)).toBe("2.1");
    // A list with its own start counts on its own
    expect(n("2", 0)).toBe("5.");
    expect(counter.next("9", 0)).toBeNull();
  });
});

describe("Word's headings", () => {
  const styles = readStyles(STYLES);
  const numbering = readNumbering(NUMBERING);
  const tidy = (body: string) =>
    tidyDocumentXml(`<w:body>${body}</w:body>`, styles, numbering);

  test("numbered headings get their numbers written in", () => {
    const out = tidy(
      para("Heading1", 0, "<w:t>Services</w:t>") +
        para("Heading1", 1, "<w:rPr><w:b/></w:rPr><w:t>Payment</w:t>"),
    );
    expect(out).toContain('<w:t xml:space="preserve">1. </w:t>');
    expect(out).toContain('<w:t xml:space="preserve">1.1 </w:t>');
    expect(out).not.toContain("<w:numPr>");
    // Both stay headings: they look like headings
    expect(out.match(/w:pStyle/g)).toHaveLength(2);
  });

  test("numbering from the heading style counts too", () => {
    const out = tidy(
      para("Heading2", null, "<w:t>A</w:t>") +
        para("Heading2", null, "<w:t>B</w:t>"),
    );
    expect(out).toContain(">1.1 <");
    expect(out).toContain(">1.2 <");
  });

  test("headings formatted as body text become body text", () => {
    const small =
      '<w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:t>The clause text.</w:t>';
    expect(tidy(para("Heading1", null, small))).not.toContain("w:pStyle");
    // All bold, or bigger than body text: still a heading
    const bold = '<w:rPr><w:sz w:val="16"/></w:rPr><w:t>Terms</w:t>';
    expect(tidy(para("Heading1", null, bold))).toContain("w:pStyle");
    const big = '<w:rPr><w:b w:val="0"/></w:rPr><w:t>Terms</w:t>';
    expect(tidy(para("Heading1", null, big))).toContain("w:pStyle");
    // Partly bold: body text, and what was bold through the style stays bold
    const mixed =
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:t>Cap.</w:t></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>No liability.</w:t></w:r></w:p>';
    expect(tidy(mixed)).toBe(
      '<w:body><w:p><w:pPr></w:pPr><w:r><w:rPr><w:b w:val="0"/><w:sz w:val="16"/></w:rPr><w:t>Cap.</w:t></w:r><w:r><w:rPr><w:b/><w:sz w:val="16"/></w:rPr><w:t>No liability.</w:t></w:r></w:p></w:body>',
    );
  });

  test('"not a header" table rows lose the mark', () => {
    expect(
      tidy(
        '<w:tbl><w:tr><w:trPr><w:tblHeader w:val="0"/></w:trPr></w:tr><w:tr><w:trPr><w:tblHeader/></w:trPr></w:tr></w:tbl>',
      ),
    ).toBe(
      "<w:body><w:tbl><w:tr><w:trPr></w:trPr></w:tr><w:tr><w:trPr><w:tblHeader/></w:trPr></w:tr></w:tbl></w:body>",
    );
  });
});

describe("the independent contractor agreement", () => {
  let doc: Document;
  beforeAll(async () => {
    const html = await docxToHtml(await Bun.file(FIXTURE).arrayBuffer());
    doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  });
  const texts = (selector: string) =>
    Array.from(doc.querySelectorAll(selector), (el) =>
      (el.textContent ?? "").replace(/\s+/g, " ").trim(),
    );

  test("sections are numbered headings", () => {
    const headings = texts("h1");
    expect(headings[0]).toBe("1. Services & Restrictions");
    expect(headings).toContain("2. Payment & Taxes");
    expect(headings).toContain("4. Term & Termination");
    expect(headings).toHaveLength(10);
  });

  test("clauses are numbered paragraphs, not headings", () => {
    const paragraphs = texts("p");
    expect(
      paragraphs.some((t) => t.startsWith("1.1 Performing Services.")),
    ).toBe(true);
    expect(paragraphs.some((t) => t.startsWith("4.2 Termination."))).toBe(true);
    expect(paragraphs.some((t) => t.startsWith("a. Either party may"))).toBe(
      true,
    );
    expect(paragraphs.some((t) => t.startsWith("10.1 “Agreement” means"))).toBe(
      true,
    );
    // The liability cap stays in bold, as Word shows it
    const cap = Array.from(doc.querySelectorAll("p")).find((p) =>
      p.textContent?.startsWith("8.1"),
    );
    expect(cap?.querySelector("strong")?.textContent).toContain(
      "Under no circumstances",
    );
  });

  test("table cells are ordinary cells, not all headers", () => {
    expect(doc.querySelectorAll("th")).toHaveLength(0);
    expect(texts("td")).toContain("{services_description}");
  });

  test("fields to fill in keep their yellow highlight", () => {
    const highlighted = Array.from(
      doc.querySelectorAll<HTMLElement>("span[style*='background-color']"),
    );
    expect(highlighted.map((s) => s.textContent)).toContain(
      "{services_description}",
    );
  });
});
