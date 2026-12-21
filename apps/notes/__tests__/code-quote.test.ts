import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  domToMarkdown,
  markdownToHtml,
  markdownToPlain,
  parseInline,
  runsToMarkdown,
  type Run,
} from "../markdown";
import {
  backtickShortcut,
  liftLine,
  toggleContainer,
  toggleInlineCode,
} from "../editing";

useDom();

function roundTrip(markdown: string): string {
  const div = document.createElement("div");
  div.innerHTML = markdownToHtml(markdown);
  return domToMarkdown(div);
}

const fromHtml = (html: string) => {
  const div = document.createElement("div");
  div.innerHTML = html;
  return domToMarkdown(div);
};

function editor(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

function caret(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  const sel = document.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
}

describe("code and quotes in Markdown", () => {
  test("reads inline code, with nothing formatted inside it", () => {
    expect(parseInline("run `npm *i*` now")).toEqual([
      { text: "run ", bold: false, italic: false },
      { text: "npm *i*", bold: false, italic: false, code: true },
      { text: " now", bold: false, italic: false },
    ]);
    expect(parseInline("``a`b``")).toEqual([
      { text: "a`b", bold: false, italic: false, code: true },
    ]);
    // Never closed: just a backtick
    expect(parseInline("it`s")).toEqual([
      { text: "it`s", bold: false, italic: false },
    ]);
  });

  test("writes code that reads back the same", () => {
    const cases: Run[][] = [
      [{ text: "a`b", bold: false, italic: false, code: true }],
      [
        { text: "x ", bold: false, italic: false },
        { text: "`tick", bold: true, italic: false, code: true },
      ],
      [{ text: "price `5`", bold: false, italic: false }],
    ];
    for (const runs of cases)
      expect(parseInline(runsToMarkdown(runs))).toEqual(runs);
  });

  test("quotes, code blocks and inline code survive the editor", () => {
    for (const md of [
      "a `b` c and **`d`**",
      "> one\n> two\n>\nafter",
      "```js\nconst a = 1;\n\n  if (x) **y** `z`\n```\nafter",
      "````\n``` inside\n````",
      "\\> not a quote",
      "- a\n> q\n1. n",
    ])
      expect(roundTrip(md)).toBe(md);
  });

  test("an unclosed code block runs to the end", () => {
    expect(roundTrip("```\ncode")).toBe("```\ncode\n```");
  });

  test("draws them as code, pre and blockquote", () => {
    expect(markdownToHtml("> *q*\n```py\nx < 1\n```\n`c`")).toBe(
      '<blockquote><p><em>q</em></p></blockquote><pre data-lang="py"><div>x &lt; 1</div></pre><p><code>c</code></p>',
    );
  });

  test("reads code blocks however the browser wrote them", () => {
    expect(fromHtml("<pre>a\nb</pre>")).toBe("```\na\nb\n```");
    expect(fromHtml("<pre>a<br>b</pre>")).toBe("```\na\nb\n```");
    expect(fromHtml("<pre><div>a</div><div><br></div><div>b</div></pre>")).toBe(
      "```\na\n\nb\n```",
    );
    // Caret placeholders and no-break spaces are not text
    expect(fromHtml("<p><code>​x</code>​ y</p>")).toBe("`x` y");
  });

  test("the list shows code and quotes as text", () => {
    expect(markdownToPlain("```\nnpm i\n```\n> said `so`")).toBe(
      "npm i\nsaid so",
    );
  });
});

describe("editing code and quotes", () => {
  test("quotes lines and takes them back out", () => {
    const root = editor("<p>a</p><p>b</p><p>c</p>");
    const [a, b] = [...root.children] as HTMLElement[];
    const lines = toggleContainer([a!, b!], root, "BLOCKQUOTE");
    expect(root.innerHTML).toBe(
      "<blockquote><p>a</p><p>b</p></blockquote><p>c</p>",
    );
    toggleContainer([lines[1]!], root, "BLOCKQUOTE");
    expect(root.innerHTML).toBe(
      "<blockquote><p>a</p></blockquote><p>b</p><p>c</p>",
    );
    root.remove();
  });

  test("a code block holds plain text", () => {
    const root = editor("<p><b>x</b> = 1</p><h2>y</h2>");
    toggleContainer([...root.children] as HTMLElement[], root, "PRE");
    expect(root.innerHTML).toBe("<pre><div>x = 1</div><div>y</div></pre>");
    expect(domToMarkdown(root)).toBe("```\nx = 1\ny\n```");
    root.remove();
  });

  test("a bullet out of the middle of a list splits it", () => {
    const root = editor("<ul><li>a</li><li>b</li><li>c</li></ul>");
    liftLine(root.querySelectorAll("li")[1] as HTMLElement, root);
    expect(root.innerHTML).toBe(
      "<ul><li>a</li></ul><p>b</p><ul><li>c</li></ul>",
    );
    expect(domToMarkdown(root)).toBe("- a\nb\n- c");
    root.remove();
  });

  test("typing the closing backtick makes code", () => {
    const root = editor("<p>run `npm i`</p>");
    const text = root.querySelector("p")!.firstChild!;
    caret(text, text.textContent!.length);
    expect(backtickShortcut(root)).toBe(true);
    expect(domToMarkdown(root)).toBe("run `npm i`");
    expect(root.querySelector("code")?.textContent).toBe("npm i");
    root.remove();
  });

  test("the Code button codes a selection and uncodes it", () => {
    const root = editor("<p>say hello</p>");
    const text = root.querySelector("p")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 4);
    range.setEnd(text, 9);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    toggleInlineCode(root);
    expect(domToMarkdown(root)).toBe("say `hello`");
    const code = root.querySelector("code")!;
    const again = document.createRange();
    again.selectNodeContents(code);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(again);
    toggleInlineCode(root);
    expect(domToMarkdown(root)).toBe("say hello");
    root.remove();
  });
});

describe("a code block's language", () => {
  test("can't break out of its attribute", () => {
    const html = markdownToHtml('```x"onmouseover="alert(1)\ncode\n```');
    expect(html).toContain('data-lang="x&quot;onmouseover=&quot;alert(1)"');
    const box = document.createElement("div");
    box.innerHTML = html;
    expect(box.querySelector("pre")!.getAttribute("onmouseover")).toBeNull();
    expect(box.querySelector("pre")!.dataset.lang).toBe(
      'x"onmouseover="alert(1)',
    );
  });
});
