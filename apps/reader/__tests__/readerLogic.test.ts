import { describe, expect, test } from "bun:test";
import {
  PAGE_MARGIN,
  PDF_TO_CSS,
  canvasDensity,
  findInText,
  foldText,
  looksLikePdf,
  matchPieces,
  pageAt,
  pageText,
  parsePageNumber,
  rememberPage,
  rememberedPage,
  MAX_POSITIONS,
  rotated,
  titleOf,
  zoomFor,
  zoomIn,
  zoomLabel,
  zoomOut,
} from "../readerLogic";
import { searchFor, sourceFromSearch } from "../openSource";

const A4 = { width: 595, height: 842 };

describe("zoom", () => {
  test("steps up and down through the zoom levels", () => {
    expect(zoomIn(1)).toBe(1.1);
    expect(zoomOut(1)).toBe(0.9);
    // From a level between steps, to the next one either way
    expect(zoomIn(1.3)).toBe(1.5);
    expect(zoomOut(1.3)).toBe(1.25);
    // Stops at the ends
    expect(zoomIn(5)).toBe(5);
    expect(zoomOut(0.25)).toBe(0.25);
  });

  test("fit width fills the window's width, less the margins", () => {
    const view = { width: 1000, height: 700 };
    const z = zoomFor("width", A4, view);
    expect(A4.width * PDF_TO_CSS * z).toBeCloseTo(1000 - 2 * PAGE_MARGIN);
  });

  test("fit page shows the whole page", () => {
    const view = { width: 1000, height: 700 };
    const z = zoomFor("page", A4, view);
    expect(A4.height * PDF_TO_CSS * z).toBeCloseTo(700 - 2 * PAGE_MARGIN);
    expect(A4.width * PDF_TO_CSS * z).toBeLessThan(1000);
  });

  test("a set zoom stays, within the limits", () => {
    expect(zoomFor(1.5, A4, { width: 10, height: 10 })).toBe(1.5);
    expect(zoomFor(40, A4, { width: 10, height: 10 })).toBe(5);
    expect(zoomFor("width", A4, { width: 0, height: 0 })).toBe(1);
  });

  test("labels and turned pages", () => {
    expect(zoomLabel(1.25)).toBe("125%");
    expect(rotated(A4, 90)).toEqual({ width: 842, height: 595 });
    expect(rotated(A4, 180)).toEqual(A4);
  });

  test("big pages are drawn at less than the screen's density", () => {
    expect(canvasDensity(800, 1100, 2)).toBe(2);
    const d = canvasDensity(4000, 5000, 2);
    expect(d).toBeLessThan(2);
    expect(4000 * d * 5000 * d).toBeCloseTo(16_000_000);
  });
});

describe("page on screen", () => {
  const tops = [16, 1116, 2216];

  test("the page filling the upper part of the window", () => {
    expect(pageAt(tops, 0, 900)).toBe(1);
    expect(pageAt(tops, 900, 900)).toBe(2);
    expect(pageAt(tops, 5000, 900)).toBe(3);
  });

  test("page numbers typed in the box", () => {
    expect(parsePageNumber("4", 10)).toBe(4);
    expect(parsePageNumber(" 40 ", 10)).toBe(10);
    expect(parsePageNumber("0", 10)).toBe(1);
    expect(parsePageNumber("two", 10)).toBeNull();
    expect(parsePageNumber("2.5", 10)).toBeNull();
  });
});

describe("search", () => {
  const pieces = [
    { str: "Annual ", hasEOL: false },
    { str: "Report", hasEOL: true },
    { str: "Revenue grew in the", hasEOL: true },
    { str: "second quarter.", hasEOL: false },
  ];

  test("joins the pieces, with a space where a line ends", () => {
    const { text, starts } = pageText(pieces);
    expect(text).toBe("Annual Report Revenue grew in the second quarter.");
    expect(starts).toEqual([0, 7, 14, 34]);
  });

  test("finds words ignoring case, and across lines", () => {
    const { text } = pageText(pieces);
    expect(findInText(text, "report")).toEqual([{ start: 7, end: 13 }]);
    const across = findInText(text, "the second");
    expect(across).toHaveLength(1);
    expect(text.slice(across[0]!.start, across[0]!.end)).toBe("the second");
  });

  test("finds every match, and ignores extra spaces", () => {
    expect(findInText("an ant and an  anteater", "an")).toHaveLength(5);
    expect(findInText("one   two", "one two")).toEqual([{ start: 0, end: 9 }]);
    expect(findInText("anything", "   ")).toEqual([]);
  });

  test("a match across two pieces covers part of each", () => {
    const page = pageText(pieces);
    const [match] = findInText(page.text, "the second");
    expect(matchPieces(page, pieces, match!)).toEqual([
      { piece: 2, from: 16, to: 19 },
      { piece: 3, from: 0, to: 6 },
    ]);
  });

  test("folding keeps one position per character", () => {
    const { folded, at } = foldText("A  B");
    expect(folded).toBe("a b");
    expect(at).toEqual([0, 1, 3]);
  });
});

describe("files", () => {
  test("knows a PDF by its header", () => {
    const enc = new TextEncoder();
    expect(looksLikePdf(enc.encode("%PDF-1.7\n%âãÏÓ"))).toBe(true);
    // Some files have junk before the header
    expect(looksLikePdf(enc.encode("\n\n%PDF-1.4"))).toBe(true);
    expect(looksLikePdf(enc.encode("PK\u0003\u0004"))).toBe(false);
  });

  test("titles", () => {
    expect(titleOf("Report.PDF")).toBe("Report");
    expect(titleOf(".pdf")).toBe("Untitled");
  });
});

describe("addresses", () => {
  test("each source has an address that opens it again", () => {
    for (const source of [
      { kind: "drawers", id: "f_1" },
      { kind: "vault", id: "abc/def" },
      { kind: "file", path: "/home/ann/Lease agreement.pdf" },
      { kind: "app", id: "0123456789abcdef0123456789abcdef", name: "Bill.pdf" },
    ] as const)
      expect(sourceFromSearch(searchFor(source))).toEqual(source);
    expect(sourceFromSearch("")).toBeNull();
    // Only the app server's own ids
    expect(sourceFromSearch("?appFile=../download/x")).toBeNull();
  });
});

describe("remembered page", () => {
  test("remembers the page each document was left on", () => {
    const storage = new Map<string, string>();
    const fake = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
    } as unknown as Storage;
    expect(rememberedPage("a", fake)).toBeNull();
    rememberPage("a", 12, fake);
    rememberPage("b", 3, fake);
    rememberPage("a", 14, fake);
    expect(rememberedPage("a", fake)).toBe(14);
    expect(rememberedPage("b", fake)).toBe(3);
    for (let i = 0; i < MAX_POSITIONS + 5; i++) rememberPage(`d${i}`, 1, fake);
    // The oldest are dropped
    expect(rememberedPage("b", fake)).toBeNull();
  });
});
