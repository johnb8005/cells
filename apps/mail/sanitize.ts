// HTML mail is untrusted. Postbox cleaned it on the server; here it's
// cleaned in the browser before it reaches the reader, which then shows it
// in a sandboxed iframe with a CSP that blocks every fetch (HtmlBody.tsx).
// Three layers: this, the sandbox (no scripts, no navigation), the CSP.

const DROP = new Set([
  "script",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "link",
  "meta",
  "base",
  "noscript",
  "template",
  "svg",
  "math",
]);

const URL_ATTRS = [
  "href",
  "src",
  "action",
  "formaction",
  "background",
  "poster",
  "xlink:href",
];

function safeUrl(value: string, attr: string): boolean {
  const v = value
    .trim()
    .toLowerCase()
    .replace(/[\s\u0000-\u001f]/g, "");
  if (v.startsWith("javascript:") || v.startsWith("vbscript:")) return false;
  if (v.startsWith("data:"))
    return attr === "src" && /^data:image\/(png|gif|jpe?g|webp);/.test(v);
  return true;
}

/**
 * Remove scripts, handlers, forms and embedded documents; point `cid:`
 * images at the message's own inline parts.
 */
export function sanitizeHtml(
  html: string,
  inline: Record<string, string> = {},
): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    const tag = el.tagName.toLowerCase();
    if (DROP.has(tag)) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc" || name === "formaction") {
        el.removeAttribute(attr.name);
        continue;
      }
      if (
        name === "src" &&
        attr.value.trim().toLowerCase().startsWith("cid:")
      ) {
        const cid = attr.value.trim().slice(4).replace(/^<|>$/g, "");
        if (inline[cid]) el.setAttribute("src", inline[cid]!);
        else el.removeAttribute("src");
        continue;
      }
      if (URL_ATTRS.includes(name) && !safeUrl(attr.value, name))
        el.removeAttribute(attr.name);
      if (
        name === "style" &&
        /expression\s*\(|javascript:|@import/i.test(attr.value)
      )
        el.removeAttribute(attr.name);
    }
  }
  // Styles can still fetch (background-image), which the CSP blocks; @import too
  for (const style of Array.from(doc.querySelectorAll("style")))
    style.textContent = (style.textContent ?? "").replace(
      /@import[^;]*;?/gi,
      "",
    );
  const head = Array.from(doc.head?.querySelectorAll("style") ?? [])
    .map((s) => s.outerHTML)
    .join("");
  return head + (doc.body?.innerHTML ?? "");
}

/** Whether the HTML loads anything from the network (tracking pixels, mostly). */
export function hasRemoteImages(html: string): boolean {
  return (
    /<img[^>]+src\s*=\s*["']?\s*https?:/i.test(html) ||
    /url\(\s*["']?https?:/i.test(html)
  );
}
