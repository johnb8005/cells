// Cloudflare Worker: serves Desk on https://desk.nexys.io straight from R2.
// The Deploy job in .github/workflows/ci.yml uploads the web build to the
// bucket under PREFIX, then deploys this Worker with wrangler.toml beside it.
//
// Bindings: BUCKET (the R2 bucket). Variables: PREFIX (key prefix of the
// site's files, "" or "some/path/").
const TYPES = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  png: "image/png",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  webmanifest: "application/manifest+json",
  wasm: "application/wasm",
};

export default {
  async fetch(request, env) {
    if (!["GET", "HEAD"].includes(request.method)) {
      return new Response("Method not allowed", { status: 405 });
    }
    const prefix = env.PREFIX || "";
    const url = new URL(request.url);
    let path = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (path === "" || path.endsWith("/")) path += "index.html";
    if (path.split("/").includes("..")) {
      return new Response("Bad path", { status: 400 });
    }

    let obj = await env.BUCKET.get(prefix + path, {
      onlyIf: request.headers,
      range: request.headers,
    });
    // App routes such as /cells or /docs have no file: serve the app shell
    if (!obj && !path.split("/").pop().includes(".")) {
      path = "index.html";
      obj = await env.BUCKET.get(prefix + path);
    }
    if (!obj) return new Response("Not found", { status: 404 });

    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("etag", obj.httpEtag);
    const ext = path.split(".").pop();
    if (!headers.get("content-type") && TYPES[ext]) {
      headers.set("content-type", TYPES[ext]);
    }
    // Hashed chunks never change; the shell and service worker must stay fresh
    headers.set(
      "cache-control",
      /^chunk-/.test(path) ? "public, max-age=31536000, immutable" : "no-cache",
    );

    // A conditional request that matched: the browser's copy is current
    if (!("body" in obj)) return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : obj.body, {
      status: obj.range ? 206 : 200,
      headers,
    });
  },
};
