// The desktop app serves the bundle from its root, and a tab can load on a
// nested route (/notes/<id> after a reload, or restored when Desk starts).
// With relative URLs ("./chunk-….js") the page asked for /notes/chunk-….js
// there and came up blank, so the desktop bundle must use absolute ones.
import { afterAll, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../../../", import.meta.url).pathname;
let outdir = "";

afterAll(async () => {
  if (outdir) await rm(outdir, { recursive: true, force: true });
});

test("the desktop bundle loads its scripts from the root", async () => {
  outdir = await mkdtemp(join(tmpdir(), "desk-desktop-build-"));
  const build = Bun.spawnSync(
    ["bun", join(root, "scripts/build.ts"), "--desktop", `--outdir=${outdir}`],
    { cwd: root, stderr: "pipe" },
  );
  expect(build.stderr.toString()).toBe("");
  expect(build.exitCode).toBe(0);

  const html = await Bun.file(join(outdir, "index.html")).text();
  const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(
    (m) => m[1]!,
  );
  expect(assets.length).toBeGreaterThan(0);
  for (const url of assets) expect(url).toStartWith("/");
  // ...and every one of them is in the bundle: 0.14.22 shipped an index.html
  // whose stylesheet the build had deleted, and the app came up unstyled
  const files = new Set(await readdir(outdir));
  expect(assets.some((url) => url.endsWith(".css"))).toBe(true);
  for (const url of assets) expect(files.has(url.slice(1))).toBe(true);

  // Chunks that import other chunks do it by absolute URL too
  for (const file of await readdir(outdir)) {
    if (!file.endsWith(".js")) continue;
    const code = await Bun.file(join(outdir, file)).text();
    expect(code).not.toMatch(/["']\.\/chunk-[\w]+\.js["']/);
  }
}, 60_000);
