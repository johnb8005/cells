// Draws the Android app icons in mobile/assets/ from the shared Desk icon
// (packages/platform/pwa/deskIcon.ts), so the app and the web match.
//
//   bun mobile/scripts/generate-icons.ts
//
// Like scripts/generate-pwa-icons.ts, it rasterises with Playwright's Chromium,
// which is not a dependency. The PNGs are committed.
import {
  deskIconSvg,
  type DeskIconKind,
} from "../../packages/platform/pwa/deskIcon";

const OUT_DIR = new URL("../assets/", import.meta.url).pathname;

const ICONS: { file: string; kind: DeskIconKind; size: number }[] = [
  { file: "icon.png", kind: "full", size: 1024 },
  { file: "android-icon-foreground.png", kind: "foreground", size: 512 },
  { file: "android-icon-background.png", kind: "background", size: 512 },
  { file: "android-icon-monochrome.png", kind: "monochrome", size: 432 },
];

// Not a dependency, so keep it out of type checking and bun install
const playwright: string = "playwright";
const { chromium } = (await import(playwright)) as {
  chromium: { launch(): Promise<any> };
};
const browser = await chromium.launch();
const page = await browser.newPage();
for (const { file, kind, size } of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${deskIconSvg(kind, size)}</body></html>`,
  );
  await page.screenshot({
    path: `${OUT_DIR}${file}`,
    omitBackground: true,
    clip: { x: 0, y: 0, width: size, height: size },
  });
  console.log(`Generated ${file}`);
}
await browser.close();
