// Keeps the workspace layout honest: apps don't reach into each other,
// shared packages never import an app, and every @desk import is declared.
import { test, expect, describe } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const IMPORT =
  /(?:from|import)\s*\(?\s*["']([^"']+)["']|@import\s+["']([^"']+)["']/g;

interface Workspace {
  dir: string;
  name: string;
  deps: string[];
}

function workspaces(): Workspace[] {
  return ["apps", "packages"].flatMap((group) =>
    readdirSync(join(ROOT, group)).map((entry) => {
      const dir = join(group, entry);
      const pkg = JSON.parse(
        readFileSync(join(ROOT, dir, "package.json"), "utf8"),
      );
      return { dir, name: pkg.name, deps: Object.keys(pkg.dependencies ?? {}) };
    }),
  );
}

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(tsx?|css)$/.test(file))
    .filter((file) => !file.split("/").includes("node_modules"))
    .map((file) => join(dir, file));
}

function imports(file: string): string[] {
  const text = readFileSync(join(ROOT, file), "utf8");
  return [...text.matchAll(IMPORT)].map((m) => (m[1] ?? m[2])!);
}

const all = workspaces();
const byName = new Map(all.map((ws) => [ws.name, ws]));

// Which workspaces each one may import. The Desk shell bundles every app.
function allowed(ws: Workspace): (target: Workspace) => boolean {
  if (ws.dir === "apps/desk") return () => true;
  if (ws.dir.startsWith("apps/")) {
    return (target) => target.dir.startsWith("packages/");
  }
  return (target) =>
    target.dir.startsWith("packages/") && target.dir !== ws.dir;
}

describe("workspace boundaries", () => {
  for (const ws of all) {
    test(`${ws.name} imports only what it may`, () => {
      const problems: string[] = [];
      const ok = allowed(ws);
      for (const file of sources(ws.dir)) {
        for (const spec of imports(file)) {
          if (spec.startsWith(".")) {
            const target = relative(ROOT, resolve(ROOT, dirname(file), spec));
            const inside = target.startsWith(ws.dir + "/");
            const testHelper =
              file.includes("/__tests__/") && target.startsWith("test/");
            // Built-file fixtures in tests are strings, not imports
            const fixture = /^\.\/[\w-]+\.js$/.test(spec);
            if (!inside && !testHelper && !fixture) {
              problems.push(
                `${file}: relative import leaves ${ws.dir}: ${spec}`,
              );
            }
            continue;
          }
          const match = spec.match(/^(@desk\/[^/]+)/);
          if (!match) continue;
          const target = byName.get(match[1]!);
          if (!target) {
            problems.push(`${file}: unknown workspace ${spec}`);
          } else if (target !== ws && !ok(target)) {
            problems.push(`${file}: ${ws.name} must not import ${spec}`);
          } else if (target !== ws && !ws.deps.includes(target.name)) {
            problems.push(`${file}: ${target.name} missing from package.json`);
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }
});
