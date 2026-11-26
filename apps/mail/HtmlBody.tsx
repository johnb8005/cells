import React, { useEffect, useMemo, useState } from "react";
import { Image as ImageOn, ImageOff } from "lucide-react";
import { hasRemoteImages, sanitizeHtml } from "./sanitize";

/**
 * An HTML body, cleaned (sanitize.ts) and shown in a sandboxed iframe.
 *
 * The empty `sandbox` blocks scripts and navigation, and the CSP blocks
 * every network fetch. "Load images" widens `img-src` only: that's the one
 * thing a reader may want, and what tracking pixels rely on, so it's opt-in
 * per message.
 */
export function HtmlBody({
  html,
  messageId,
  inline,
  dark,
}: {
  html: string;
  messageId: string;
  /** cid → data: URL of the message's inline images */
  inline: Record<string, string>;
  dark: boolean;
}) {
  const [loadImages, setLoadImages] = useState(false);
  const clean = useMemo(() => sanitizeHtml(html, inline), [html, inline]);
  const remote = useMemo(() => hasRemoteImages(clean), [clean]);
  const [height, setHeight] = useState(300);

  useEffect(() => setLoadImages(false), [messageId]);

  const imgSrc = loadImages ? "https: data:" : "data:";
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src ${imgSrc}; font-src data:`;
  const srcDoc = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>
  :root { color-scheme: ${dark ? "dark" : "light"}; }
  body { margin: 0; padding: 4px; font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
         overflow-wrap: anywhere; ${dark ? "background:#1e1e1e;color:#e5e5e5;" : ""} }
  img { max-width: 100%; height: auto; }
  table { max-width: 100% !important; }
  pre { white-space: pre-wrap; }
</style>
<base target="_blank">
${clean}`;

  return (
    <div className="mail-html">
      {remote && (
        <div className="mail-images-bar">
          {loadImages ? <ImageOn size={14} /> : <ImageOff size={14} />}
          <span>
            {loadImages
              ? "Remote images loaded."
              : "Remote images are blocked to protect your privacy."}
          </span>
          <button
            className="mail-btn is-small"
            onClick={() => setLoadImages((v) => !v)}
          >
            {loadImages ? "Hide images" : "Load images"}
          </button>
        </div>
      )}
      <iframe
        key={`${messageId}:${loadImages}:${dark}`}
        title="Message"
        // allow-same-origin only so the frame's height can be read; scripts stay off
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        className="mail-html-frame"
        style={{ height }}
        srcDoc={srcDoc}
        onLoad={(e) => {
          const doc = e.currentTarget.contentDocument;
          if (doc?.documentElement)
            setHeight(Math.max(120, doc.documentElement.scrollHeight + 8));
        }}
      />
    </div>
  );
}
