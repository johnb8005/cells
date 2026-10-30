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
