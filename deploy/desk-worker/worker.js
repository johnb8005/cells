// Serves the static Desk site from the R2 bucket bound as BUCKET.
// PREFIX (optional) is prepended to every key. Unknown extensionless paths
// fall back to index.html so client-side routes work. Every answer carries
// the security headers in csp.js.
import { SECURITY_HEADERS } from "./csp.js";

const TYPES = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  webmanifest: "application/manifest+json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  xml: "application/xml",
  wasm: "application/wasm",
  map: "application/json",
  pdf: "application/pdf",
};

function contentType(key) {
  const ext = key.split(".").pop().toLowerCase();
  return TYPES[ext] || "application/octet-stream";
}

export default {
  async fetch(request, env) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { allow: "GET, HEAD" },
      });
    }
    const prefix = env.PREFIX
      ? env.PREFIX.replace(/^\/+/, "").replace(/\/?$/, "/")
      : "";
    let path = decodeURIComponent(new URL(request.url).pathname).replace(
      /^\/+/,
      "",
    );
    if (path === "" || path.endsWith("/")) path += "index.html";

    const candidates = [path];
    const hasExt = /\.[^/]+$/.test(path);
    if (!hasExt)
      candidates.push(`${path}/index.html`, `${path}.html`, "index.html");

    for (const key of candidates) {
      const obj = await env.BUCKET.get(prefix + key, {
        onlyIf: request.headers,
        range: request.headers,
      });
      if (!obj) continue;
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("etag", obj.httpEtag);
      for (const [name, value] of Object.entries(SECURITY_HEADERS))
        headers.set(name, value);
      if (!headers.has("content-type"))
        headers.set("content-type", contentType(key));
      if (!headers.has("cache-control")) {
        headers.set(
          "cache-control",
          key.endsWith(".html") || key.endsWith("sw.js")
            ? "no-cache"
            : "public, max-age=3600",
        );
      }
      if (!("body" in obj)) return new Response(null, { status: 304, headers });
      const status = obj.range && request.headers.has("range") ? 206 : 200;
      return new Response(request.method === "HEAD" ? null : obj.body, {
        status,
        headers,
      });
    }
    return new Response("Not found", {
      status: 404,
      headers: { "content-type": "text/plain" },
    });
  },
};
