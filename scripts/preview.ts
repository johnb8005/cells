// Serves dist/ like the static host does, under a sub-path, to try the
// production build and its service worker locally.
//
//   bun run build && bun run preview     -> http://localhost:4173/desk/
import { join, normalize } from "node:path";
import { SECURITY_HEADERS } from "../deploy/desk-worker/csp.js";

const dist = new URL("../dist/", import.meta.url).pathname;
const base = process.env.PREVIEW_BASE ?? "/desk/";
const port = Number(process.env.PORT ?? 4173);

// On localhost the app loads its WASM from the origin root (packages/platform/config.ts)
const wasm: Record<string, string> = {
  "/wasm_bg.wasm": "node_modules/@ironcalc/wasm/wasm_bg.wasm",
  "/sql-wasm.wasm": "node_modules/sql.js/dist/sql-wasm.wasm",
  "/zk_store_crypto_bg.wasm":
    "node_modules/@nexys/zk-store-crypto/pkg/zk_store_crypto_bg.wasm",
};

// With the same security headers as desk.nexys.io (deploy/desk-worker)
function withHeaders(res: Response): Response {
  // A copy: Response.redirect()'s headers can't be changed
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(SECURITY_HEADERS))
    out.headers.set(name, value);
  return out;
}

const server = Bun.serve({
  port,
  fetch: async (req) => withHeaders(await serve(req)),
});

async function serve(req: Request): Promise<Response> {
  const { pathname } = new URL(req.url);
  if (wasm[pathname]) return new Response(Bun.file(wasm[pathname]));
  if (pathname === base.slice(0, -1)) return Response.redirect(base, 302);
  if (!pathname.startsWith(base))
    return new Response("Not found", { status: 404 });

  const rel = normalize(decodeURIComponent(pathname.slice(base.length)));
  if (rel.startsWith("..")) return new Response("Bad path", { status: 400 });
  const file = Bun.file(join(dist, rel || "index.html"));
  if (rel && (await file.exists())) return new Response(file);
  // SPA routes such as /cells get the app shell
  return new Response(Bun.file(join(dist, "index.html")));
}

console.log(`Previewing dist/ at ${server.url.origin}${base}`);
