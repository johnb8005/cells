// Production build: bundles the app, adds one web manifest and icon set per
// app, and generates the service worker with the precache list of the output.
//
//   bun run build               (add -- --sourcemap for linked source maps)
//   bun run build:desktop       (the same bundle for the Tauri app, in
//                                dist-desktop/: WASM included, no service worker)
import { rm, mkdir, readdir, copyFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PWA_APPS,
  buildManifest,
  manifestFile,
  ICON_DIR,
} from "../packages/platform/pwa/apps";
import {
  reachableFiles,
  shouldPrecache,
  type PrecacheEntry,
} from "../packages/platform/pwa/precache";
import { WASM_CDN } from "../packages/platform/config";

// fileURLToPath, not .pathname: on Windows that gives "/D:/a/…", not a path
const root = fileURLToPath(new URL("..", import.meta.url));
const desktop = process.argv.includes("--desktop");
// --outdir=<dir> builds elsewhere (the tests build into a temporary folder)
const outArg = process.argv.find((a) => a.startsWith("--outdir="));
const outdir = outArg
  ? outArg.slice("--outdir=".length)
  : join(root, desktop ? "dist-desktop" : "dist");

// The WASM binaries the app loads through assetPath(); the web build fetches
// them from the CDN, the desktop build ships them next to index.html
const WASM_FILES: Record<string, string> = {
  "wasm_bg.wasm": "node_modules/@ironcalc/wasm/wasm_bg.wasm",
  "sql-wasm.wasm": "node_modules/sql.js/dist/sql-wasm.wasm",
  "zk_store_crypto_bg.wasm":
    "node_modules/@nexys/zk-store-crypto/pkg/zk_store_crypto_bg.wasm",
};

function report(result: Awaited<ReturnType<typeof Bun.build>>, label: string) {
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error(`${label} build failed`);
  }
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)))
    .sort();
}

await rm(outdir, { recursive: true, force: true });

const app = await Bun.build({
  entrypoints: [join(root, "apps/desk/index.html")],
  outdir,
  target: "browser",
  // Each app (and heavy libraries such as docx or mammoth) becomes its own
  // chunk, loaded by the router's dynamic import() when the app opens
  splitting: true,
  minify: true,
  // The desktop app always serves the bundle from its root, and a tab can
  // load on a nested route (/notes/<id> after a reload, or restored at
  // start): absolute URLs, or "./chunk-….js" resolves to /notes/chunk-….js
  // and the page stays blank. The web build keeps relative URLs, since its
  // base varies (/desk/, /p/<id>/<secret>/).
  ...(desktop ? { publicPath: "/" } : {}),
  // Off by default: the static host only takes web file types
  sourcemap: process.argv.includes("--sourcemap") ? "linked" : "none",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  env: "BUN_PUBLIC_*",
});
report(app, "App");

// Drop the stylesheets Bun emits for lazy chunks: nothing loads them, and
// their rules are already in the entry stylesheet
const sources = new Map<string, string>();
for (const file of await readdir(outdir)) {
  if (/\.(html|js|css)$/.test(file)) {
    sources.set(file, await Bun.file(join(outdir, file)).text());
  }
}
const reachable = reachableFiles("index.html", (file) => sources.get(file));
for (const file of sources.keys()) {
  if (file.endsWith(".css") && !reachable.has(file)) {
    await rm(join(outdir, file));
  }
}

// Icons and manifests keep stable names: manifests reference them, and
// browsers key installed apps on the manifest URL.
const iconSrc = join(root, "packages/platform/pwa/icons");
await mkdir(join(outdir, ICON_DIR), { recursive: true });
for (const file of await readdir(iconSrc)) {
  await copyFile(join(iconSrc, file), join(outdir, ICON_DIR, file));
}
for (const pwa of PWA_APPS) {
  await Bun.write(
    join(outdir, manifestFile(pwa)),
    JSON.stringify(buildManifest(pwa), null, 2) + "\n",
  );
}

if (desktop) {
  for (const [name, source] of Object.entries(WASM_FILES)) {
    await copyFile(join(root, source), join(outdir, name));
  }
  console.log(`Built the desktop bundle in ${relative(root, outdir)}/`);
  process.exit(0);
}

const precache: PrecacheEntry[] = [];
for (const file of await listFiles(outdir)) {
  if (!shouldPrecache(file)) continue;
  const bytes = await Bun.file(join(outdir, file)).arrayBuffer();
  precache.push({
    url: file.split("\\").join("/"),
    revision: Bun.hash(bytes).toString(36),
  });
}
if (!precache.some((entry) => entry.url === "index.html")) {
  throw new Error("index.html is missing from the build output");
}
const version = Bun.hash(JSON.stringify(precache)).toString(36);

const sw = await Bun.build({
  entrypoints: [join(root, "packages/platform/pwa/sw.ts")],
  outdir,
  naming: "sw.js",
  target: "browser",
  minify: true,
  define: {
    __PRECACHE__: JSON.stringify(precache),
    __CDN_PRECACHE__: JSON.stringify(Object.values(WASM_CDN)),
    __VERSION__: JSON.stringify(version),
  },
});
report(sw, "Service worker");

const bytes = precache.length
  ? (
      await Promise.all(
        precache.map((entry) => Bun.file(join(outdir, entry.url)).size),
      )
    ).reduce((a, b) => a + b, 0)
  : 0;
console.log(
  `Built ${precache.length} precached files (${(bytes / 1024 / 1024).toFixed(2)} MB), service worker version ${version}`,
);
