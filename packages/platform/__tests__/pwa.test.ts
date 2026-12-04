import { test, expect, describe } from "bun:test";
import {
  PWA_APPS,
  buildManifest,
  manifestFile,
  pwaAppForRoute,
} from "../pwa/apps";
import {
  isCacheableCdnUrl,
  reachableFiles,
  referencedFiles,
  shouldPrecache,
} from "../pwa/precache";
import { WASM_CDN } from "../config";

const ICON_DIR = new URL("../pwa/icons/", import.meta.url).pathname;

// Width and height from a PNG's IHDR chunk
async function pngSize(path: string): Promise<[number, number]> {
  const view = new DataView(await Bun.file(path).arrayBuffer());
  return [view.getUint32(16), view.getUint32(20)];
}

describe("pwaAppForRoute", () => {
  test("maps each route to its app", () => {
    expect(pwaAppForRoute("/cells").id).toBe("cells");
    expect(pwaAppForRoute("/cells/sheet-1").id).toBe("cells");
    expect(pwaAppForRoute("/docs").id).toBe("letters");
    expect(pwaAppForRoute("/boards").id).toBe("boards");
    expect(pwaAppForRoute("/drawers").id).toBe("drawers");
    expect(pwaAppForRoute("/notes/abc").id).toBe("notes");
    expect(pwaAppForRoute("/calendar").id).toBe("calendar");
    expect(pwaAppForRoute("/messages/abc").id).toBe("messages");
    expect(pwaAppForRoute("/contacts").id).toBe("contacts");
    expect(pwaAppForRoute("/mail").id).toBe("mail");
  });

  test("falls back to the Desk home", () => {
    expect(pwaAppForRoute("").id).toBe("desk");
    expect(pwaAppForRoute("/").id).toBe("desk");
    expect(pwaAppForRoute("/terms").id).toBe("desk");
    expect(pwaAppForRoute("/cellsfoo").id).toBe("desk");
  });
});

describe("manifests", () => {
  // Manifests are relative, so check them as deployed under a Bramble prefix
  const base = "https://bramble.example/p/site-id/s3cr3t/";

  for (const app of PWA_APPS) {
    test(`${app.name} manifest is installable and starts on its app`, async () => {
      const manifestUrl = new URL(manifestFile(app), base);
      const manifest = buildManifest(app);
      const resolve = (url: string) => new URL(url, manifestUrl).href;

      const startUrl = resolve(manifest.start_url);
      const scope = resolve(manifest.scope);
      expect(startUrl).toBe(new URL(app.path.slice(1), base).href);
      expect(startUrl.startsWith(scope)).toBe(true);
      expect(manifest.display).toBe("standalone");
      expect(manifest.name).toBeTruthy();
      expect(manifest.short_name.length).toBeLessThanOrEqual(12);
      expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/);

      for (const purpose of ["any", "maskable"]) {
        for (const size of [192, 512]) {
          const icon = manifest.icons.find(
            (i) => i.purpose === purpose && i.sizes === `${size}x${size}`,
          );
          expect(icon).toBeDefined();
          const iconUrl = resolve(icon!.src);
          expect(iconUrl.startsWith(base)).toBe(true);
          const file = ICON_DIR + iconUrl.slice(base.length + "pwa/".length);
          expect(await pngSize(file)).toEqual([size, size]);
        }
      }
    });
  }

  test("each app installs separately", () => {
    const ids = PWA_APPS.map((app) => {
      const manifest = buildManifest(app);
      const startUrl = new URL(
        manifest.start_url,
        new URL(manifestFile(app), base),
      );
      return new URL(manifest.id, startUrl).href;
    });
    expect(new Set(ids).size).toBe(PWA_APPS.length);
  });

  test("app scopes sit inside the Desk scope", () => {
    const desk = buildManifest(PWA_APPS.find((a) => a.id === "desk")!);
    expect(new URL(desk.scope, new URL("pwa/x", base)).href).toBe(base);
  });
});

describe("service worker caching rules", () => {
  test("caches the pinned WASM from jsDelivr", () => {
    for (const url of Object.values(WASM_CDN)) {
      expect(isCacheableCdnUrl(new URL(url))).toBe(true);
    }
  });

  test("leaves unpinned and other origins alone", () => {
    expect(
      isCacheableCdnUrl(new URL("https://cdn.jsdelivr.net/npm/sql.js/dist/x")),
    ).toBe(false);
    expect(
      isCacheableCdnUrl(new URL("https://example.com/npm/sql.js@1.0.0/x")),
    ).toBe(false);
  });

  test("precaches the build output but not source maps or itself", () => {
    expect(shouldPrecache("index.html")).toBe(true);
    expect(shouldPrecache("chunk-abc.js")).toBe(true);
    expect(shouldPrecache("pwa/cells-192.png")).toBe(true);
    expect(shouldPrecache("chunk-abc.js.map")).toBe(false);
    expect(shouldPrecache("sw.js")).toBe(false);
  });

  test("finds the chunks a built file references", () => {
    expect(
      referencedFiles(
        'import{a}from"./chunk-a1.js";const b=()=>import("./chunk-b2.js")',
      ),
    ).toEqual(["chunk-a1.js", "chunk-b2.js"]);
    expect(
      referencedFiles('<link href="./chunk-c.css"><script src="./chunk-e.js">'),
    ).toEqual(["chunk-c.css", "chunk-e.js"]);
  });

  test("finds references from the root (the desktop build)", () => {
    expect(
      referencedFiles(
        '<link rel="stylesheet" crossorigin href="/chunk-c.css"><script type="module" src="/chunk-e.js">',
      ).sort(),
    ).toEqual(["chunk-c.css", "chunk-e.js"]);
    expect(
      referencedFiles('import("/chunk-f.js");url(/font.woff2)').sort(),
    ).toEqual(["chunk-f.js", "font.woff2"]);
    // The end of a full URL isn't a file of the build
    expect(referencedFiles('"https://cdn.example.com/npm/x/lib.js"')).toEqual(
      [],
    );
  });

  test("keeps the entry stylesheet of a desktop build", () => {
    const files: Record<string, string> = {
      "index.html": '<link href="/main.css"><script src="/entry.js">',
      "main.css": "body{}",
      "entry.js": 'import("/cells.js")',
      "cells.js": "",
      "lazy-orphan.css": "body{}",
    };
    const reachable = reachableFiles("index.html", (f) => files[f]);
    expect([...reachable].sort()).toEqual([
      "cells.js",
      "entry.js",
      "index.html",
      "main.css",
    ]);
  });

  test("walks from index.html to every loadable chunk", () => {
    const files: Record<string, string> = {
      "index.html": '<link href="./main.css"><script src="./entry.js">',
      "main.css": "body{}",
      "entry.js": 'import("./cells.js");import("./letter.js")',
      "cells.js": 'import{x}from"./shared.js"',
      "letter.js": 'import{x}from"./shared.js";import("./docx.js")',
      "shared.js": "",
      "docx.js": "",
      "lazy-orphan.css": "body{}",
    };
    const reachable = reachableFiles("index.html", (f) => files[f]);
    expect([...reachable].sort()).toEqual([
      "cells.js",
      "docx.js",
      "entry.js",
      "index.html",
      "letter.js",
      "main.css",
      "shared.js",
    ]);
  });
});
