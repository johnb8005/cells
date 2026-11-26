// The note's body: formatted text you type into, stored as Markdown. A small
// toolbar (heading, bold, italic, bullets, numbers) and Markdown typed at the
// start of a line ("- ", "1. ", "# ") format it; Ctrl+B and Ctrl+I work too.
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Bold, Heading, Italic, List, ListOrdered } from "lucide-react";
import { domToMarkdown, isBlankBody, markdownToHtml } from "./markdown";

export interface NoteBodyHandle {
  focus(): void;
}

type Format = "heading" | "bold" | "italic" | "ul" | "ol";

interface Active {
  heading: boolean;
  bold: boolean;
  italic: boolean;
  ul: boolean;
  ol: boolean;
}

const NONE: Active = {
  heading: false,
  bold: false,
  italic: false,
  ul: false,
  ol: false,
};

/** "- " at the start of a line makes a bullet, and so on. */
const SHORTCUTS: [RegExp, Format | "h1" | "h3"][] = [
  [/^[-*+][\s ]$/, "ul"],
  [/^1[.)][\s ]$/, "ol"],
  [/^#[\s ]$/, "h1"],
  [/^##[\s ]$/, "heading"],
  [/^###[\s ]$/, "h3"],
];

function run(command: string, value?: string) {
  // execCommand keeps the browser's undo history, which is what people expect
  document.execCommand(command, false, value);
}

function blockOf(node: Node | null, root: HTMLElement): HTMLElement | null {
  let el: Node | null = node;
  while (el && el !== root) {
    if (
      el.nodeType === 1 &&
      /^(P|DIV|H[1-6]|LI)$/.test((el as Element).tagName)
    )
      return el as HTMLElement;
    el = el.parentNode;
  }
  return null;
}

function apply(format: Format | "h1" | "h3", active: Active) {
  switch (format) {
    case "heading":
      run("formatBlock", active.heading ? "<p>" : "<h2>");
      break;
    case "h1":
      run("formatBlock", "<h1>");
      break;
    case "h3":
      run("formatBlock", "<h3>");
      break;
    case "bold":
      run("bold");
      break;
    case "italic":
      run("italic");
      break;
    case "ul":
      run("insertUnorderedList");
      break;
    case "ol":
      run("insertOrderedList");
      break;
  }
}

export const NoteBody = forwardRef<
  NoteBodyHandle,
  { body: string; onChange: (body: string) => void }
>(function NoteBody({ body, onChange }, handle) {
  const ref = useRef<HTMLDivElement>(null);
  /** The Markdown on screen, so our own edits don't redraw it. */
  const shown = useRef<string | null>(null);
  const [active, setActive] = useState<Active>(NONE);
  const [empty, setEmpty] = useState(isBlankBody(body));

  useImperativeHandle(handle, () => ({
    focus() {
      const el = ref.current;
      if (!el) return;
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    },
  }));

  // Draw the note, and again when it changes elsewhere (another device)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || body === shown.current) return;
    el.innerHTML = markdownToHtml(body);
    shown.current = body;
    setEmpty(
      isBlankBody(body) && el.querySelectorAll("li,h1,h2,h3").length === 0,
    );
  }, [body]);

  useEffect(() => {
    run("defaultParagraphSeparator", "p");
    const update = () => {
      const el = ref.current;
      const sel = window.getSelection();
      if (!el || !sel?.anchorNode || !el.contains(sel.anchorNode)) {
        setActive(NONE);
        return;
      }
      const block = blockOf(sel.anchorNode, el);
      const list = block?.closest("ul,ol");
      setActive({
        heading: !!block && /^H[1-6]$/.test(block.tagName),
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        ul: list?.tagName === "UL",
        ol: list?.tagName === "OL",
      });
    };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, []);

  const commit = () => {
    const el = ref.current;
    if (!el) return;
    // The last line deleted: keep a paragraph to type into
    if (!el.firstChild) el.innerHTML = "<p><br></p>";
    const markdown = domToMarkdown(el);
    shown.current = markdown;
    setEmpty(
      isBlankBody(markdown) && el.querySelectorAll("li,h1,h2,h3").length === 0,
    );
    onChange(markdown);
  };

  const onInput = (e: React.FormEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const sel = window.getSelection();
    const native = e.nativeEvent as InputEvent;
    if (
      native.inputType === "insertText" &&
      sel?.isCollapsed &&
      sel.anchorNode
    ) {
      const block = blockOf(sel.anchorNode, el);
      if (!block || block.tagName === "P" || block.tagName === "DIV") {
        const before = document.createRange();
        before.setStart(block ?? el, 0);
        before.setEnd(sel.anchorNode, sel.anchorOffset);
        const typed = before.toString();
        const match = SHORTCUTS.find(([re]) => re.test(typed));
        if (match) {
          sel.removeAllRanges();
          sel.addRange(before);
          run("delete");
          apply(match[1], NONE);
        }
      }
    }
    commit();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod || !e.shiftKey) return;
    // Ctrl+Shift+8 bullets, Ctrl+Shift+7 numbers (as in Docs)
    if (e.code === "Digit8") {
      e.preventDefault();
      apply("ul", active);
    } else if (e.code === "Digit7") {
      e.preventDefault();
      apply("ol", active);
    }
  };

  // Pasted text comes in as text: no fonts or colours from elsewhere
  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    if (text) run("insertText", text);
  };

  const button = (
    format: Format,
    label: string,
    Icon: typeof Bold,
    shortcut?: string,
  ) => (
    <button
      type="button"
      className={`notes-format-btn${active[format] ? " is-on" : ""}`}
      // Keep the caret in the note
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (document.activeElement !== ref.current) ref.current?.focus();
        apply(format, active);
        commit();
      }}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      aria-pressed={active[format]}
    >
      <Icon size={18} />
    </button>
  );

  const mac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform);
  const mod = mac ? "⌘" : "Ctrl+";

  return (
    <>
      <div className="notes-format-bar" role="toolbar" aria-label="Formatting">
        {button("heading", "Heading", Heading)}
        {button("bold", "Bold", Bold, `${mod}B`)}
        {button("italic", "Italic", Italic, `${mod}I`)}
        <span className="notes-format-sep" aria-hidden />
        {button("ul", "Bulleted list", List, `${mod}Shift+8`)}
        {button("ol", "Numbered list", ListOrdered, `${mod}Shift+7`)}
      </div>
      <div
        ref={ref}
        className={`notes-body${empty ? " is-empty" : ""}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline
        aria-label="Note"
        data-placeholder="Note"
        spellCheck
        onInput={onInput}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
    </>
  );
});
