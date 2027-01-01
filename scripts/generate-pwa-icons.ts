// Generates the PWA icon set for every Desk app into packages/platform/pwa/icons/:
// an SVG favicon plus "any", "maskable" and Apple touch PNGs.
//
//   bun scripts/generate-pwa-icons.ts
//
// PNGs are rasterised with Playwright's Chromium (not a project dependency;
// install it globally or run `bunx playwright install chromium` first). The
// output is committed, so builds never need a browser.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BookOpen,
  BookUser,
  CalendarDays,
  FileText,
  HardDrive,
  Mail,
  MessageCircle,
  PenTool,
  StickyNote,
} from "lucide-react";
import { mkdir } from "node:fs/promises";
import {
  APPLE_TOUCH_SIZE,
  ICON_SIZES,
  PWA_APPS,
  type PwaApp,
  type PwaAppId,
} from "../packages/platform/pwa/apps";
import { deskIconSvg } from "../packages/platform/pwa/deskIcon";

const OUT_DIR = new URL("../packages/platform/pwa/icons/", import.meta.url)
  .pathname;

const LUCIDE: Record<Exclude<PwaAppId, "cells" | "desk">, typeof FileText> = {
  letters: FileText,
  drawers: HardDrive,
  boards: PenTool,
  notes: StickyNote,
  calendar: CalendarDays,
  messages: MessageCircle,
  contacts: BookUser,
  mail: Mail,
  reader: BookOpen,
};

// The Cells grid
const CELLS_GLYPH = `<svg viewBox="6 8 20 14" preserveAspectRatio="xMidYMid meet" GEOMETRY>
  <rect x="6" y="8" width="6" height="4" fill="#fff"/>
  <rect x="13" y="8" width="6" height="4" fill="#fff" opacity="0.7"/>
  <rect x="20" y="8" width="6" height="4" fill="#fff" opacity="0.7"/>
  <rect x="6" y="13" width="6" height="4" fill="#fff" opacity="0.7"/>
  <rect x="13" y="13" width="6" height="4" fill="#fff"/>
  <rect x="20" y="13" width="6" height="4" fill="#fff" opacity="0.7"/>
  <rect x="6" y="18" width="6" height="4" fill="#fff" opacity="0.7"/>
  <rect x="13" y="18" width="6" height="4" fill="#fff" opacity="0.7"/>
  <rect x="20" y="18" width="6" height="4" fill="#fff"/>
</svg>`;

function glyph(id: PwaAppId, box: number): string {
  const offset = (512 - box) / 2;
  const geometry = `x="${offset}" y="${offset}" width="${box}" height="${box}"`;
  if (id === "cells") return CELLS_GLYPH.replace("GEOMETRY", geometry);
  if (id === "desk") throw new Error("Desk uses deskIconSvg");
  const markup = renderToStaticMarkup(
    createElement(LUCIDE[id], {
      color: "#fff",
      strokeWidth: 1.75,
      absoluteStrokeWidth: false,
    }),
  );
  // Swap lucide's 24x24 sizing for our placement inside the 512 canvas
  return markup.replace(/ width="24" height="24"/, ` ${geometry}`);
}

type Kind = "any" | "maskable" | "apple";

export function iconSvg(app: PwaApp, kind: Kind): string {
  // Desk has its own drawing, shared with the Android app
  if (app.id === "desk") return deskIconSvg(kind === "any" ? "any" : "full");
  const [from, to] = app.gradient;
  // "any" icons get rounded corners and a little margin; maskable and Apple
  // icons are full bleed because the platform applies its own mask. Maskable
  // glyphs stay inside the 80% safe zone.
  const background =
    kind === "any"
      ? `<rect x="16" y="16" width="480" height="480" rx="112" fill="url(#bg)"/>`
      : `<rect width="512" height="512" fill="url(#bg)"/>`;
  const box = kind === "any" ? 280 : kind === "maskable" ? 236 : 272;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
${background}
${glyph(app.id, box)}
</svg>
`;
}

async function main() {
  // Not a dependency, so keep it out of type checking and bun install
  const playwright: string = "playwright";
  const { chromium } = (await import(playwright)) as {
    chromium: { launch(): Promise<any> };
  };
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();

  async function rasterise(svg: string, size: number, file: string) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.replace(
        /width="512" height="512"/,
        `width="${size}" height="${size}"`,
      )}</body></html>`,
    );
    await page.screenshot({
      path: `${OUT_DIR}${file}`,
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size },
    });
  }

  for (const app of PWA_APPS) {
    await Bun.write(`${OUT_DIR}${app.id}.svg`, iconSvg(app, "any"));
    for (const size of ICON_SIZES) {
      await rasterise(iconSvg(app, "any"), size, `${app.id}-${size}.png`);
      await rasterise(
        iconSvg(app, "maskable"),
        size,
        `${app.id}-maskable-${size}.png`,
      );
    }
    await rasterise(
      iconSvg(app, "apple"),
      APPLE_TOUCH_SIZE,
      `${app.id}-apple-touch.png`,
    );
    console.log(`Generated icons for ${app.name}`);
  }
  await browser.close();
}

if (import.meta.main) await main();
