import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "../../../test/dom";
import {
  EMPTY_HEADER_FOOTER,
  bandSlots,
  isEmptyHeaderFooter,
  pageNumberText,
  printCss,
} from "../editor/headerFooter";
import { docxToDocument, htmlToDocx, readBand } from "../editor/docx";
import type { HeaderFooter } from "../types";

useDom();

const hf = (over: Partial<HeaderFooter>): HeaderFooter => ({
  ...EMPTY_HEADER_FOOTER,
  ...over,
});

async function toDocx(header?: HeaderFooter): Promise<ArrayBuffer> {
  const buffer = await Packer.toBuffer(
    await htmlToDocx("<p>Hello</p>", "Test", header),
  );
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
}

describe("header and footer helpers", () => {
  test("empty means no text and no page numbers", () => {
    expect(isEmptyHeaderFooter(undefined)).toBe(true);
    expect(isEmptyHeaderFooter(hf({ header: "  " }))).toBe(true);
    expect(isEmptyHeaderFooter(hf({ footer: "Draft" }))).toBe(false);
    expect(isEmptyHeaderFooter(hf({ pageNumbers: "footer" }))).toBe(false);
  });

  test("text goes left, the page number where asked", () => {
    const h = hf({
      header: "Acme Ltd",
      pageNumbers: "header",
      pageNumberAlign: "right",
    });
    expect(bandSlots(h, "header")).toEqual({
      left: [{ text: "Acme Ltd" }],
      right: [{ pageNumber: true }],
    });
    expect(bandSlots(h, "footer")).toEqual({});
    // Both on the left: the number follows the text
    expect(bandSlots({ ...h, pageNumberAlign: "left" }, "header").left).toEqual(
      [{ text: "Acme Ltd" }, { text: "  " }, { pageNumber: true }],
    );
  });

  test("page number formats", () => {
    expect(pageNumberText(hf({}), 3, 5)).toBe("3");
    expect(pageNumberText(hf({ pageNumberFormat: "pageOfTotal" }), 3, 5)).toBe(
      "Page 3 of 5",
    );
  });

  test("print CSS puts them in the page margins", () => {
    expect(printCss(undefined)).toBe("");
    const css = printCss(
      hf({
        header: 'Say "hi"',
        pageNumbers: "footer",
        pageNumberAlign: "center",
        pageNumberFormat: "pageOfTotal",
        differentFirstPage: true,
      }),
    );
    expect(css).toContain('@top-left { content: "Say \\"hi\\""');
    expect(css).toContain(
      '@bottom-center { content: "Page " counter(page) " of " counter(pages)',
    );
    expect(css).toContain(
      "@page :first {\n  @top-left { content: none; }\n  @bottom-center { content: none; }",
    );
  });
});

describe("Word export and import", () => {
  test("a document without one has no header or footer", async () => {
    const zip = await JSZip.loadAsync(await toDocx());
    expect(Object.keys(zip.files).some((f) => /header|footer/.test(f))).toBe(
      false,
    );
    expect((await docxToDocument(await toDocx())).headerFooter).toBeUndefined();
  });

  test("writes PAGE fields and reads everything back", async () => {
    const cases: HeaderFooter[] = [
      hf({
        header: "Acme Ltd",
        footer: "Confidential",
        pageNumbers: "footer",
        pageNumberAlign: "right",
      }),
      hf({
        header: "Report",
        pageNumbers: "header",
        pageNumberAlign: "center",
        pageNumberFormat: "pageOfTotal",
        differentFirstPage: true,
      }),
      hf({ pageNumbers: "footer", pageNumberAlign: "left" }),
    ];
    for (const original of cases) {
      const data = await toDocx(original);
      const zip = await JSZip.loadAsync(data);
      const parts = Object.keys(zip.files).filter((f) =>
        /word\/(header|footer)\d*\.xml$/.test(f),
      );
      const xml = (
        await Promise.all(parts.map((f) => zip.file(f)!.async("string")))
      ).join("");
      expect(xml).toContain("PAGE");
      const { content, headerFooter } = await docxToDocument(data);
      expect(content).toContain("Hello");
      expect(headerFooter).toEqual(original);
    }
  });

  test("reads Word's own centred PAGE field", () => {
    const W =
      'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    expect(
      readBand(
        `<w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr=" PAGE   \\* MERGEFORMAT "><w:r><w:t>4</w:t></w:r></w:fldSimple></w:p></w:ftr>`,
      ),
    ).toEqual({
      text: "",
      textAlign: "left",
      pageNumber: { align: "center", ofTotal: false },
    });
    expect(
      readBand(
        `<w:hdr ${W}><w:p><w:r><w:t xml:space="preserve">Jane Doe </w:t></w:r><w:r><w:t>– CV</w:t></w:r></w:p></w:hdr>`,
      ),
    ).toEqual({
      text: "Jane Doe – CV",
      textAlign: "left",
      pageNumber: undefined,
    });
  });
});
