// Word's fonts on machines without them. Calibri, Cambria, Arial, Times New
// Roman and Courier New are Microsoft's; Macs, Linux machines and phones
// without Office lack some of them (Calibri, Word's default since 2007, most
// of all), and a stand-in with other widths wraps lines in other places, so
// pages run longer or shorter than in Word. Each name here uses the font on
// the machine when it has it, and otherwise a free font made to the same
// widths (Carlito, Caladea, Arimo, Tinos, Cousine; see README.md), Latin
// letters only. Documents keep the Word font's name, so they save back
// unchanged.
//
// The files are imported, not referenced from a stylesheet: the bundler
// would inline them into the one stylesheet every app loads. Imported, each
// is its own file, fetched only when a document uses the font.

import arimoItalic from "./Arimo-Italic.woff2";
import arimoUpright from "./Arimo-Upright.woff2";
import caladeaBold from "./Caladea-Bold.woff2";
import caladeaBoldItalic from "./Caladea-BoldItalic.woff2";
import caladeaItalic from "./Caladea-Italic.woff2";
import caladeaRegular from "./Caladea-Regular.woff2";
import carlitoBold from "./Carlito-Bold.woff2";
import carlitoBoldItalic from "./Carlito-BoldItalic.woff2";
import carlitoItalic from "./Carlito-Italic.woff2";
import carlitoRegular from "./Carlito-Regular.woff2";
import cousineBold from "./Cousine-Bold.woff2";
import cousineBoldItalic from "./Cousine-BoldItalic.woff2";
import cousineItalic from "./Cousine-Italic.woff2";
import cousineRegular from "./Cousine-Regular.woff2";
import tinosBold from "./Tinos-Bold.woff2";
import tinosBoldItalic from "./Tinos-BoldItalic.woff2";
import tinosItalic from "./Tinos-Italic.woff2";
import tinosRegular from "./Tinos-Regular.woff2";

type Face = "regular" | "bold" | "italic" | "boldItalic";

export interface WordFont {
  /** The Word font's name, as documents use it */
  name: string;
  /** The free font with the same widths */
  standIn: string;
  /** Each face's file, and the names the machine's own font goes by */
  faces: Record<Face, { file: string; local: string[] }>;
}

/** Word's own names for a font's faces: "Calibri Bold", and PostScript's. */
function locals(name: string, postscript: string, suffix: string[]) {
  return (face: number) =>
    [
      [name, `${name} Bold`, `${name} Italic`, `${name} Bold Italic`][face]!,
      `${postscript}${suffix[face]}`,
    ].filter((n, i, all) => all.indexOf(n) === i);
}

const MS = ["", "-Bold", "-Italic", "-BoldItalic"];
const MT = ["MT", "-BoldMT", "-ItalicMT", "-BoldItalicMT"];
const PS = ["PSMT", "PS-BoldMT", "PS-ItalicMT", "PS-BoldItalicMT"];

function font(
  name: string,
  standIn: string,
  files: [string, string, string, string],
  local: (face: number) => string[],
): WordFont {
  const faces = {} as WordFont["faces"];
  (["regular", "bold", "italic", "boldItalic"] as const).forEach((face, i) => {
    faces[face] = { file: files[i]!, local: local(i) };
  });
  return { name, standIn, faces };
}

export const WORD_FONTS: WordFont[] = [
  font(
    "Calibri",
    "Carlito",
    [carlitoRegular, carlitoBold, carlitoItalic, carlitoBoldItalic],
    locals("Calibri", "Calibri", MS),
  ),
  font(
    "Cambria",
    "Caladea",
    [caladeaRegular, caladeaBold, caladeaItalic, caladeaBoldItalic],
    locals("Cambria", "Cambria", MS),
  ),
  font(
    "Arial",
    "Arimo",
    [arimoUpright, arimoUpright, arimoItalic, arimoItalic],
    locals("Arial", "Arial", MT),
  ),
  font(
    "Times New Roman",
    "Tinos",
    [tinosRegular, tinosBold, tinosItalic, tinosBoldItalic],
    locals("Times New Roman", "TimesNewRoman", PS),
  ),
  font(
    "Courier New",
    "Cousine",
    [cousineRegular, cousineBold, cousineItalic, cousineBoldItalic],
    locals("Courier New", "CourierNew", PS),
  ),
];

/** The Latin letters the files hold (Google Fonts' "latin" subset). */
const LATIN =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";

const STYLE: Record<Face, [string, number]> = {
  regular: ["normal", 400],
  bold: ["normal", 700],
  italic: ["italic", 400],
  boldItalic: ["italic", 700],
};

/**
 * The @font-face rules: for each face the free font's file, then the
 * machine's own font, which wins when it has it (the later rule is tried
 * first). `base` resolves the files' paths.
 */
export function wordFontsCss(base: string): string {
  const rules: string[] = [];
  for (const font of WORD_FONTS) {
    for (const [face, { file, local }] of Object.entries(font.faces)) {
      const [style, weight] = STYLE[face as Face];
      const head = `font-family: "${font.name}"; font-style: ${style}; font-weight: ${weight};`;
      rules.push(
        `@font-face { ${head} font-display: swap; src: url("${resolve(file, base)}") format("woff2"); unicode-range: ${LATIN}; }`,
        `@font-face { ${head} src: ${local.map((n) => `local("${n}")`).join(", ")}; }`,
      );
    }
  }
  return rules.join("\n");
}

function resolve(file: string, base: string): string {
  try {
    return new URL(file, base).href;
  } catch {
    return file;
  }
}

let added = false;

/** Adds the rules to the page, once. */
export function addWordFonts(doc: Document = document) {
  if (added || !doc?.head) return;
  added = true;
  const style = doc.createElement("style");
  style.dataset.wordFonts = "";
  // A built chunk's files sit next to it ("./Carlito-….woff2"); the dev
  // server gives root paths ("/_bun/asset/…") and a file: module URL
  const here = /^https?:/.test(import.meta.url) ? import.meta.url : doc.baseURI;
  style.textContent = wordFontsCss(here);
  doc.head.appendChild(style);
}
