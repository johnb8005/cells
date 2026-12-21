// desk.nexys.io's Content-Security-Policy (deploy/desk-worker/csp.js): the
// Worker sends it on every answer, and it never lets inline or injected
// script run, since the vault key lives in this origin's web storage.
import { describe, expect, test } from "bun:test";
import { CSP, CSP_DIRECTIVES } from "../deploy/desk-worker/csp.js";
import worker from "../deploy/desk-worker/worker.js";

function bucket(files: Record<string, string>) {
  return {
    get: async (key: string) =>
      key in files
        ? {
            body: files[key],
            httpEtag: '"e"',
            writeHttpMetadata: () => {},
          }
        : null,
  };
}

const env = { BUCKET: bucket({ "index.html": "<!doctype html>", "a.js": "" }) };

describe("Content-Security-Policy", () => {
  test("scripts only from the site itself, no inline script, no eval", () => {
    const script = CSP_DIRECTIVES["script-src"];
    expect(script).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(CSP).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    expect(CSP_DIRECTIVES["object-src"]).toEqual(["'none'"]);
    expect(CSP_DIRECTIVES["base-uri"]).toEqual(["'self'"]);
    expect(CSP_DIRECTIVES["frame-ancestors"]).toEqual(["'self'"]);
  });

  test("the Worker sends it with pages, files and client routes", async () => {
    for (const path of ["/", "/a.js", "/cells/some-sheet"]) {
      const res = await worker.fetch(
        new Request(`https://desk.nexys.io${path}`),
        env,
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("content-security-policy")).toBe(CSP);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });

  test("the app's HTML has no inline script for the policy to block", async () => {
    const html = await Bun.file(
      new URL("../apps/desk/index.html", import.meta.url),
    ).text();
    for (const tag of html.match(/<script\b[^>]*>/g) ?? [])
      expect(tag).toMatch(/\bsrc=/);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });
});
