import { describe, expect, test } from "bun:test";
import { useDom } from "../../../test/dom";
import {
  DEFAULT_AUTOCORRECT,
  applyAutoCorrect,
  autoCorrect,
} from "../editor/autoCorrect";

useDom();

/** Type `text` one character at a time, correcting as Word does. */
function typeOut(text: string, options = DEFAULT_AUTOCORRECT): string {
  let out = "";
  for (const ch of text) {
    out += ch;
    const fix = autoCorrect(out, ch, options);
    if (fix) out = out.slice(0, out.length - fix.remove) + fix.insert;
  }
  return out;
}

describe("autocorrect rules", () => {
  test("smart quotes open and close", () => {
    expect(typeOut("He said \"hello\" (and 'bye').")).toBe(
      "He said “hello” (and ‘bye’).",
    );
    expect(typeOut("Don't stop")).toBe("Don’t stop");
    expect(typeOut('"Quoted"')).toBe("“Quoted”");
  });

  test("dashes", () => {
    expect(typeOut("It was--maybe ")).toBe("It was—maybe ");
    expect(typeOut("Pages 1 - 5")).toBe("Pages 1 – 5");
    expect(typeOut("Yes -- no")).toBe("Yes – no");
    // A hyphenated word and a list marker stay as they are
    expect(typeOut("A well-known fact")).toBe("A well-known fact");
    expect(typeOut("- item")).toBe("- item");
  });

  test("symbols", () => {
    expect(typeOut("Acme (c) 2026 (tm) (R)")).toBe("Acme © 2026 ™ ®");
    expect(typeOut("Wait...")).toBe("Wait…");
    expect(typeOut("A -> B <- C => D")).toBe("A → B ← C ⇒ D");
  });

  test("fractions, only on their own", () => {
    expect(typeOut("Add 1/2 cup and 3/4.")).toBe("Add ½ cup and ¾.");
    expect(typeOut("Due 11/2 or 1/25 ")).toBe("Due 11/2 or 1/25 ");
  });

  test("sentences start with a capital", () => {
    expect(typeOut("hello world. this is it! and so? yes.")).toBe(
      "Hello world. This is it! And so? Yes.",
    );
    expect(typeOut('He said "stop." then left')).toBe(
      "He said “stop.” Then left",
    );
    expect(typeOut("i think i'm right")).toBe("I think I’m right");
  });

  test("abbreviations, initials, numbers and addresses don't start sentences", () => {
    expect(typeOut("Fruit, e.g. apples and so on")).toBe(
      "Fruit, e.g. apples and so on",
    );
    expect(typeOut("Ask Dr. smith or J. doe ")).toBe(
      "Ask Dr. smith or J. doe ",
    );
    expect(typeOut("see example.com now")).toBe("See example.com now");
    expect(typeOut("3rd place")).toBe("3rd place");
  });

  test("each rule can be turned off", () => {
    const off = {
      quotes: false,
      dashes: false,
      symbols: false,
      fractions: false,
      capitalize: false,
    };
    const text = 'it\'s "1/2" -- (c)... ok--fine ';
    expect(typeOut(text, off)).toBe(text);
    expect(typeOut(text, { ...off, symbols: true })).toBe(
      'it\'s "1/2" -- ©… ok--fine ',
    );
  });
});

describe("autocorrect in the editor", () => {
  function caretAtEnd(root: HTMLElement, text: Text) {
    document.body.appendChild(root);
    document.getSelection()!.collapse(text, text.length);
  }

  test("replaces the text before the caret and keeps the caret after it", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Copyright <b>Acme (c)</b> rest</p>";
    const text = root.querySelector("b")!.firstChild as Text;
    caretAtEnd(root, text);
    let saved = false;
    expect(
      applyAutoCorrect(root, ")", DEFAULT_AUTOCORRECT, () => (saved = true)),
    ).toBe(true);
    expect(saved).toBe(true);
    expect(root.innerHTML).toBe("<p>Copyright <b>Acme ©</b> rest</p>");
    const sel = document.getSelection()!;
    expect(sel.anchorNode).toBe(text);
    expect(sel.anchorOffset).toBe("Acme ©".length);
    root.remove();
  });

  test("the start of the paragraph counts across formatting", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p><i>Done.</i> next </p>";
    const text = root.querySelector("p")!.lastChild as Text;
    document.body.appendChild(root);
    document.getSelection()!.collapse(text, " next ".length);
    expect(applyAutoCorrect(root, " ", DEFAULT_AUTOCORRECT)).toBe(true);
    expect(root.textContent).toBe("Done. Next ");
    root.remove();
  });

  test("code is left alone", () => {
    const root = document.createElement("div");
    root.innerHTML = "<pre><code>a -> b</code></pre>";
    const text = root.querySelector("code")!.firstChild as Text;
    caretAtEnd(root, text);
    root.querySelector("code")!.textContent = "a ->";
    document
      .getSelection()!
      .collapse(root.querySelector("code")!.firstChild!, 4);
    expect(applyAutoCorrect(root, ">", DEFAULT_AUTOCORRECT)).toBe(false);
    expect(root.textContent).toBe("a ->");
    root.remove();
  });
});
