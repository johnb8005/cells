import { describe, expect, test } from "bun:test";
import { Packer } from "docx";
import JSZip from "jszip";
import { useDom } from "../../../test/dom";
import {
  DEFAULT_PAGE_SETUP,
  MARGIN_PRESETS,
  isDefaultPageSetup,
  marginPreset,
  marginsError,
  pageCss,
  pageSetupFromTwips,
  pageSize,
  pageStyle,
  textWidth,
  withPageDefaults,
} from "../editor/pageSetup";
import { docxToDocument, htmlToDocx } from "../editor/docx";
import { htmlDocument } from "../editor/html";
import { documentStore } from "../documentStore";
import { EMPTY_HEADER_FOOTER } from "../editor/headerFooter";
import type { PageSetup } from "../types";

useDom();

const setup = (over: Partial<PageSetup>): PageSetup => ({
  ...DEFAULT_PAGE_SETUP,
  ...over,
});

async function toDocx(page?: PageSetup): Promise<ArrayBuffer> {
  const buffer = await Packer.toBuffer(
    await htmlToDocx(
      "<p>Hello</p>",
      "Test",
      { ...EMPTY_HEADER_FOOTER, footer: "Acme" },
      page,
    ),
  );
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
}

describe("page setup helpers", () => {
  test("A4 portrait with 2.5 cm margins is the default", () => {
    expect(isDefaultPageSetup(undefined)).toBe(true);
    expect(isDefaultPageSetup(withPageDefaults({}))).toBe(true);
    expect(isDefaultPageSetup(setup({ size: "letter" }))).toBe(false);
    expect(isDefaultPageSetup(setup({ orientation: "landscape" }))).toBe(false);
    // Older documents and partial imports get the missing fields
    expect(
      withPageDefaults({ margins: { top: 1 } as PageSetup["margins"] }).margins,
    ).toEqual({ top: 1, bottom: 2.5, left: 2.5, right: 2.5 });
  });

  test("landscape turns the paper", () => {
    expect(pageSize(setup({ size: "letter" }))).toEqual({
      width: 21.59,
      height: 27.94,
    });
    expect(pageSize(setup({ size: "a4", orientation: "landscape" }))).toEqual({
      width: 29.7,
      height: 21,
    });
    expect(textWidth(setup({ orientation: "landscape" }))).toBeCloseTo(24.7);
  });

  test("margin presets are recognised", () => {
    expect(marginPreset(MARGIN_PRESETS.narrow.margins)).toBe("narrow");
    expect(marginPreset(MARGIN_PRESETS.wide.margins)).toBe("wide");
    expect(marginPreset({ top: 1, bottom: 2, left: 3, right: 4 })).toBe(
      "custom",
    );
  });

  test("margins must leave room for text", () => {
    expect(marginsError(DEFAULT_PAGE_SETUP)).toBeNull();
    expect(
      marginsError(
        setup({ margins: { top: 2, bottom: 2, left: 10, right: 10 } }),
      ),
    ).toMatch(/left and right/);
    expect(
      marginsError(
        setup({
          size: "a5",
          orientation: "landscape",
          margins: { top: 7, bottom: 7, left: 2, right: 2 },
        }),
      ),
    ).toMatch(/top and bottom/);
    expect(
      marginsError(
        setup({ margins: { top: NaN, bottom: 2, left: 2, right: 2 } }),
      ),
    ).toMatch(/numbers/);
    expect(
      marginsError(
        setup({ margins: { top: -1, bottom: 2, left: 2, right: 2 } }),
      ),
    ).toMatch(/numbers/);
  });

  test("the page view and printing use the paper and margins", () => {
    const page = setup({
      size: "letter",
      orientation: "landscape",
      margins: MARGIN_PRESETS.narrow.margins,
    });
    expect(pageStyle(page)).toEqual({
      "--page-width": "1056px",
      "--page-height": "816px",
      "--page-margin-top": "48px",
      "--page-margin-bottom": "48px",
      "--page-margin-left": "48px",
      "--page-margin-right": "48px",
    });
    expect(pageCss(page)).toBe(
      "@page { size: 27.94cm 21.59cm; margin: 1.27cm 1.27cm 1.27cm 1.27cm; }",
    );
    expect(pageCss(DEFAULT_PAGE_SETUP)).toBe(
      "@page { size: 21cm 29.7cm; margin: 2.5cm 2.5cm 2.5cm 2.5cm; }",
    );
  });

  test("the HTML export prints on the document's paper", () => {
    const html = htmlDocument(
      "Doc",
      "<p>Hi</p>",
      setup({ size: "legal", orientation: "landscape" }),
    );
    expect(html).toContain("@page { size: 35.56cm 21.59cm;");
    expect(html).toContain("max-width: 30.56cm");
    expect(htmlDocument("Doc", "<p>Hi</p>")).toContain(
      "@page { size: 21cm 29.7cm;",
    );
  });

  test("Word's page sizes map to the nearest paper", () => {
    // US Letter, landscape, 1 inch margins
    expect(
      pageSetupFromTwips(
        { w: 15840, h: 12240, orient: "landscape" },
        { top: 1440, bottom: 1440, left: 1440, right: 1440 },
      ),
    ).toEqual({
      size: "letter",
      orientation: "landscape",
      margins: { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 },
    });
    // No pgMar: Letter's default margins
    expect(pageSetupFromTwips({ w: 8391, h: 11906 }, {}).size).toBe("a5");
  });
});

describe("page setup in the document", () => {
  test("the default isn't saved; anything else is", () => {
    documentStore.newDocument();
    documentStore.setPageSetup(setup({ size: "letter" }));
    expect(documentStore.getDocument().pageSetup?.size).toBe("letter");
    documentStore.setPageSetup(DEFAULT_PAGE_SETUP);
    expect(documentStore.getDocument().pageSetup).toBeUndefined();
  });

  test("Word files keep the paper, orientation and margins", async () => {
    const page = setup({
      size: "letter",
      orientation: "landscape",
      margins: MARGIN_PRESETS.moderate.margins,
    });
    const data = await toDocx(page);
    const zip = await JSZip.loadAsync(data);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toMatch(/<w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/);
    expect(xml).toContain('w:left="1083"');
    // The footer's right tab stop sits at the right margin
    const footer = Object.keys(zip.files).find((f) =>
      /word\/footer\d*\.xml$/.test(f),
    )!;
    const footerXml = await zip.file(footer)!.async("string");
    expect(footerXml).toContain(`w:pos="${15840 - 2 * 1083}"`);

    const back = await docxToDocument(data);
    expect(back.pageSetup).toEqual(page);
    expect(back.headerFooter?.footer).toBe("Acme");
  });

  test("an A4 Word file opens without a page setup", async () => {
    const back = await docxToDocument(await toDocx());
    expect(back.pageSetup).toBeUndefined();
  });
});
