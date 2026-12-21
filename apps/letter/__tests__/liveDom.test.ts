// Blocks from other editors go on the page without anything that could run.
import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import { stripActive, writeBlocks } from "../live/dom";

useDom();

describe("HTML from other editors", () => {
  test("loses event handlers, scripts and javascript: links", () => {
    const root = document.createElement("div");
    writeBlocks(root, [
      {
        id: "b1",
        html: '<p data-b="b1">Hi <img src="x" onerror="alert(1)"></p>',
      },
      { id: "b2", html: '<script data-b="b2">alert(2)</script>' },
      {
        id: "b3",
        html: '<p data-b="b3"><a href="java\tscript:alert(3)">x</a><iframe srcdoc="y"></iframe></p>',
      },
    ]);
    const html = root.innerHTML;
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("script:");
    expect(root.children).toHaveLength(3);
    expect(root.children[1]!.tagName).toBe("P");
    expect(root.querySelector("img")!.getAttribute("src")).toBe("x");
  });

  test("keeps the editor's own markup", () => {
    const tpl = document.createElement("template");
    const html =
      '<p data-b="b1" class="doc-title" style="text-align: center"><a href="https://example.com" target="_blank">link</a> <span class="comment-anchor" data-comment="c1">x</span></p>';
    tpl.innerHTML = html;
    stripActive(tpl.content);
    expect(tpl.innerHTML).toBe(html);
  });
});
