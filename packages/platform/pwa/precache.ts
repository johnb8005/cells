// Shared between the service worker and the build that generates its
// precache list.

export interface PrecacheEntry {
  // Relative to the deployment base, e.g. "index-abc123.js"
  url: string;
  // Content hash, so unchanged files are reused across versions
  revision: string;
}

export const PRECACHE_PREFIX = "desk-precache-";
export const CDN_CACHE = "desk-cdn-v1";

export function isPrecacheEntry(value: unknown): value is PrecacheEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as PrecacheEntry).url === "string" &&
    typeof (value as PrecacheEntry).revision === "string"
  );
}

// Only versioned npm files, which are immutable
export function isCacheableCdnUrl(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    url.hostname === "cdn.jsdelivr.net" &&
    /^\/npm\/(@[^/]+\/)?[^/@]+@\d[^/]*\//.test(url.pathname)
  );
}

// Files from the build output that should be precached
export function shouldPrecache(file: string): boolean {
  return !file.endsWith(".map") && file !== "sw.js" && !file.startsWith(".");
}

// File references in a built HTML, JS or CSS file: relative ("./chunk-abc.js",
// the web build) or from the root ("/chunk-abc.js", the desktop build, which
// sets publicPath "/"). A root reference must open a quoted string or url(),
// so the path end of a full URL ("https://host/x.js") isn't taken for one.
export function referencedFiles(source: string): string[] {
  const found = new Set<string>();
  const refs = /(?:\.\/|(?<=["'`(])\/)([\w.-]+\.[a-z0-9]+)\b/g;
  for (const match of source.matchAll(refs)) {
    found.add(match[1]!);
  }
  return [...found];
}

// Every top-level output file the page can load, starting from index.html.
// With code splitting, Bun also emits one stylesheet per lazy chunk that no
// page loads (its rules are already in the entry stylesheet); those are left
// out of this set so they are neither deployed nor precached.
export function reachableFiles(
  entry: string,
  read: (file: string) => string | undefined,
): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    const source = read(file);
    if (source === undefined) continue;
    seen.add(file);
    if (/\.(html|js|css)$/.test(file)) queue.push(...referencedFiles(source));
  }
  return seen;
}
