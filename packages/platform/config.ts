// Base path detection for static deployments
// The app may be deployed at a subdirectory (e.g., /desk/ or Bramble/deploy-static /p/<id>/<secret>/)
import { version as ironcalcVersion } from "@ironcalc/wasm/package.json";
import { version as sqlJsVersion } from "sql.js/package.json";
import { version as zkCryptoVersion } from "@nexys/zk-store-crypto/package.json";
import { IS_DESKTOP } from "./desktop";

// Bramble (and deploy-static) serve each site under /p/<id>/<secret>/
const DEPLOY_STATIC_PREFIX = /^\/p\/[^/]+\/[^/]+(?=\/|$)/;

// Returns the base path without a trailing slash ("" at the root)
export function detectBase(pathname: string): string {
  const deployStatic = pathname.match(DEPLOY_STATIC_PREFIX);
  if (deployStatic) return deployStatic[0];
  if (pathname.startsWith("/desk/") || pathname === "/desk") return "/desk";
  return "";
}

function detectBasePath(): string {
  // Check if we're in a browser environment
  if (typeof window === "undefined") {
    return "/";
  }
  return `${detectBase(window.location.pathname)}/`;
}

export const BASE_PATH = detectBasePath();

// The same base without the trailing slash, for app routes like /cells
export const ROUTE_BASE = BASE_PATH.replace(/\/$/, "");

// The static host only takes web file types (no .wasm), so outside local dev the
// WASM binaries come from jsDelivr, pinned to the installed package versions.
export const WASM_CDN: Record<string, string> = {
  "wasm_bg.wasm": `https://cdn.jsdelivr.net/npm/@ironcalc/wasm@${ironcalcVersion}/wasm_bg.wasm`,
  "sql-wasm.wasm": `https://cdn.jsdelivr.net/npm/sql.js@${sqlJsVersion}/dist/sql-wasm.wasm`,
  "zk_store_crypto_bg.wasm": `https://cdn.jsdelivr.net/npm/@nexys/zk-store-crypto@${zkCryptoVersion}/pkg/zk_store_crypto_bg.wasm`,
};

function isLocalDev(): boolean {
  if (typeof window === "undefined") return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

// Helper to get asset URLs with the correct base path
export function assetPath(path: string): string {
  // Remove leading slash from path if present
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;

  // WASM files are served from root by the dev server and bundled in the
  // desktop build (so it works offline from the first launch), and come from
  // the CDN otherwise
  if (cleanPath.endsWith(".wasm")) {
    const cdn = WASM_CDN[cleanPath];
    return cdn && !isLocalDev() && !IS_DESKTOP ? cdn : `/${cleanPath}`;
  }

  return `${BASE_PATH}${cleanPath}`;
}
