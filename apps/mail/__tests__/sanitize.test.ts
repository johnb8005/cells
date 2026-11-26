import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import { hasRemoteImages, sanitizeHtml } from "../sanitize";

useDom();

describe("sanitizeHtml", () => {
  test("drops scripts, handlers, forms and javascript: links", () => {
    const out = sanitizeHtml(
      `<p onclick="x()">Hi <a href="javascript:alert(1)">a</a> <a href="https://ok.example">b</a></p>
       <script>alert(1)</script><iframe srcdoc="x"></iframe><form><input></form>
       <img src="x" onerror="alert(1)">`,
    );
    expect(out).not.toContain("script");
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("onerror");
    expect(out).not.toContain("javascript:");
    expect(out).not.toContain("iframe");
    expect(out).not.toContain("<form");
    expect(out).toContain('href="https://ok.example"');
  });

  test("points cid: images at the inline parts", () => {
    const out = sanitizeHtml('<img src="cid:logo@x"><img src="cid:missing">', {
      "logo@x": "data:image/png;base64,AAAA",
    });
    expect(out).toContain('src="data:image/png;base64,AAAA"');
    expect(out).not.toContain("cid:");
  });

  test("keeps styles but not @import", () => {
    const out = sanitizeHtml(
      "<html><head><style>@import url(https://x/a.css); p{color:red}</style></head><body><p>x</p></body></html>",
    );
    expect(out).toContain("p{color:red}");
    expect(out).not.toContain("@import");
  });

  test("spots remote images", () => {
    expect(hasRemoteImages('<img src="https://t.example/p.gif">')).toBe(true);
    expect(hasRemoteImages('<img src="data:image/png;base64,AA">')).toBe(false);
  });
});
