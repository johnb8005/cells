// The Content-Security-Policy every Desk page is served with (worker.js on
// desk.nexys.io, and scripts/preview.ts locally).
//
// The vault key sits in this origin's web storage, so script injection is
// the one bug that would hand a whole vault to someone else. The policy
// therefore runs only the bundle's own files: no inline <script>, no inline
// event handlers (onerror=, onclick=), no eval, no scripts from elsewhere.
//
// What stays open, and why:
// - style-src 'unsafe-inline': documents, imported .docx/.xlsx, the print
//   preview and pasted HTML carry style="" attributes and <style> blocks.
//   CSS can't run script.
// - connect-src https: wss:: the vault server is a setting (zk.nexys.io by
//   default, or a self-hosted one), WASM comes from cdn.jsdelivr.net, and
//   Boards uses a WebSocket. data: and blob: are read back with fetch().
// - img-src https:: Letter documents and opted-in mail images link pictures.
// - frame-src blob:: Drawers previews PDFs in a frame of a blob: URL.
// - 'wasm-unsafe-eval': IronCalc, sql.js and the vault crypto are WASM. It
//   allows compiling WebAssembly only, not eval() of JavaScript.
export const CSP_DIRECTIVES = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "'wasm-unsafe-eval'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:", "https:"],
  "font-src": ["'self'", "data:"],
  "media-src": ["'self'", "data:", "blob:"],
  "connect-src": ["'self'", "https:", "wss:", "data:", "blob:"],
  "frame-src": ["'self'", "blob:"],
  "worker-src": ["'self'", "blob:"],
  "manifest-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  // The Desk shell shows each app in a frame of its own origin; nobody
  // else may frame Desk (clickjacking)
  "frame-ancestors": ["'self'"],
};

export const CSP = Object.entries(CSP_DIRECTIVES)
  .map(([name, values]) => `${name} ${values.join(" ")}`)
  .join("; ");

/** Headers sent with every page and file. */
export const SECURITY_HEADERS = {
  "content-security-policy": CSP,
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
};
