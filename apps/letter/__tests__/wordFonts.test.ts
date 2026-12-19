// Word's fonts and their free stand-ins (apps/letter/fonts)
import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import { docxToHtml } from "../editor/docx";
import { addWordFonts, WORD_FONTS, wordFontsCss } from "../fonts/wordFonts";

useDom();

const fixture = (name: string) =>
  new URL(`../../../test/fixtures/compat/${name}`, import.meta.url);

describe("Word's fonts", () => {
  test("each face is a WOFF2 file of its stand-in", async () => {
    for (const font of WORD_FONTS) {
      for (const { file } of Object.values(font.faces)) {
        expect(file).toContain(font.standIn);
        const bytes = new Uint8Array(await Bun.file(file).arrayBuffer());
        expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("wOF2");
      }
    }
  });

  test("the machine's own font comes first, the stand-in after it", () => {
    const css = wordFontsCss("https://example.test/desk/chunk.js");
    for (const font of WORD_FONTS) {
      for (const style of ["normal", "italic"])
        for (const weight of [400, 700]) {
          const head = `font-family: "${font.name}"; font-style: ${style}; font-weight: ${weight};`;
          const rules = css.split("\n").filter((r) => r.includes(head));
          // The file, for Latin letters only, then the local font, which
          // the browser tries first as the later rule
          expect(rules).toHaveLength(2);
          expect(rules[0]).toContain('url("');
          expect(rules[0]).toContain("unicode-range: U+0000-00FF");
          expect(rules[1]).toContain(`local("${font.name}`);
        }
    }
    expect(css).toContain('local("Calibri Bold")');
    expect(css).toContain('local("TimesNewRomanPS-BoldMT")');
  });

  test("files next to the chunk resolve against it", () => {
    const css = wordFontsCss("https://example.test/desk/chunk.js");
    expect(css).toMatch(/url\("https:\/\/example\.test\/[^"]*Carlito[^"]*"\)/);
  });

  test("the rules are added to the page once", () => {
    addWordFonts(document);
    addWordFonts(document);
    expect(document.querySelectorAll("style[data-word-fonts]")).toHaveLength(1);
  });

  test("the fonts the fixtures use most have a stand-in", async () => {
    const covered = new Set(WORD_FONTS.map((f) => f.name));
    const seen = new Map<string, number>();
    for (const name of [
      "clinic-report.docx",
      "referral-letter.docx",
      "tax-illustrative-cases.docx",
      "visa-application-form.docx",
      "association-statutes.docx",
      "employment-offer-letter.docx",
      "independent-contractor-agreement.docx",
    ]) {
      const html = await docxToHtml(
        await Bun.file(fixture(name)).arrayBuffer(),
      );
      for (const m of html.matchAll(/font-family: "?([^",;]+)"?,/g))
        seen.set(m[1]!, (seen.get(m[1]!) ?? 0) + 1);
    }
    // Calibri, Word's default since 2007, carries most of their text
    const [top] = [...seen.entries()].sort((a, b) => b[1] - a[1]);
    expect(top![0]).toBe("Calibri");
    expect(covered.has("Calibri")).toBe(true);
    // and Letter's own text is in Arial
    expect(covered.has("Arial")).toBe(true);
  });
});
