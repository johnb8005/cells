// The note's body: formatted text you type into, stored as Markdown. A small
// toolbar (heading, bold, italic, code, bullets, numbers, quote, code block)
// and Markdown typed as you go ("- ", "1. ", "# ", "> " and ``` at the start
// of a line, `code` anywhere) format it; Ctrl+B, Ctrl+I and Ctrl+E work too.
// The Markdown button at the end of the toolbar shows the note as its raw
// Markdown instead, to paste in a .md file's contents or edit the source; back
// in the formatted view, that Markdown is drawn formatted. Tables in the
// Markdown show as tables: Tab and Enter move between cells and add rows.
// In a list, Tab nests the item in the one above and Shift+Tab takes it back
// out (the indent buttons do the same, for phones); Enter on an empty nested
// item, or Backspace at its start, takes it one level out.
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Bold,
  Code,
  FileCode,
  Heading,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  SquareCode,
  TextQuote,
} from "lucide-react";
import { domToMarkdown, isBlankBody, markdownToHtml } from "./markdown";
import {
  atLineStart,
  backtickShortcut,
  caretIn,
  cellBelow,
  cellOf,
  codeOf,
  containerOf,
  depthOf,
  isEmptyLine,
  liftLine,
  lineOf,
  linesIn,
  nextCell,
  outdentItem,
  paragraphAfter,
  shiftItems,
  tidyLists,
  unnestLists,
  selectLines,
  toggleContainer,
  toggleInlineCode,
} from "./editing";

export interface NoteBodyHandle {
  focus(): void;
}

type Format =
  | "heading"
  | "bold"
  | "italic"
  | "code"
  | "ul"
  | "ol"
  | "quote"
  | "codeBlock"
  | "table";

type Active = Record<Format, boolean>;

const NONE: Active = {
  heading: false,
  bold: false,
  italic: false,
  code: false,
  ul: false,
  ol: false,
  quote: false,
  codeBlock: false,
  table: false,
};

/** What can't be used in a code block, where everything is plain text. */
const NOT_IN_CODE = new Set<Format>([
  "heading",
  "bold",
  "italic",
  "code",
  "ul",
  "ol",
  "quote",
]);

/** What can't be used in a table cell, which holds one line of text. */
const NOT_IN_TABLE = new Set<Format>([
  "heading",
  "ul",
  "ol",
  "quote",
  "codeBlock",
]);

/** "- " at the start of a line makes a bullet, and so on. */
const SHORTCUTS: [RegExp, Format | "h1" | "h3"][] = [
  [/^[-*+][\s\u00a0]$/, "ul"],
  [/^1[.)][\s\u00a0]$/, "ol"],
  [/^#[\s\u00a0]$/, "h1"],
  [/^##[\s\u00a0]$/, "heading"],
  [/^###[\s\u00a0]$/, "h3"],
  [/^>[\s\u00a0]$/, "quote"],
  [/^```$/, "codeBlock"],
];

/** Whether the note shows its raw Markdown; kept for the next note. */
const RAW_KEY = "desk-notes-markdown-mode";

function loadRaw(): boolean {
  try {
    return localStorage.getItem(RAW_KEY) === "1";
  } catch {
    return false;
  }
}

function saveRaw(raw: boolean) {
  try {
    if (raw) localStorage.setItem(RAW_KEY, "1");
    else localStorage.removeItem(RAW_KEY);
  } catch {
    // Private mode: it lasts until the page closes
  }
}

/** Anything that isn't an empty paragraph, for the "Note" placeholder. */
const STRUCTURE = "li,h1,h2,h3,pre,blockquote,table";

function run(command: string, value?: string) {
  // execCommand keeps the browser's undo history, which is what people expect
  document.execCommand(command, false, value);
}

function blockOf(node: Node | null, root: HTMLElement): HTMLElement | null {
  let el: Node | null = node;
  while (el && el !== root) {
    if (
      el.nodeType === 1 &&
      /^(P|DIV|H[1-6]|LI|TD|TH)$/.test((el as Element).tagName)
    )
      return el as HTMLElement;
    el = el.parentNode;
  }
  return null;
}

/** The quote, code block and list moves, done on the DOM. */
function applyLines(
  root: HTMLElement,
  format: "quote" | "codeBlock" | "ul" | "ol",
  active: Active,
): boolean {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return false;
  const range = sel.getRangeAt(0);
  const lines = linesIn(range, root);
  if (!lines.length) return false;
  let out: HTMLElement[];
  if (format === "ul" || format === "ol") {
    // Turning a list off: each item back to a paragraph
    if (!active[format]) return false;
    const tag = format.toUpperCase();
    const items = lines.filter(
      (l) => l.tagName === "LI" && l.parentElement?.tagName === tag,
    );
    if (items.length !== lines.length) return false;
    out = items.map((l) => liftLine(l, root));
  } else
    out = toggleContainer(
      lines,
      root,
      format === "quote" ? "BLOCKQUOTE" : "PRE",
    );
  if (range.collapsed)
    caretIn(out[0]!, !isEmptyLine(out[0]!) && !atLineStart(range, lines[0]!));
  else selectLines(out[0]!, out[out.length - 1]!);
  return true;
}

function apply(
  format: Format | "h1" | "h3",
  active: Active,
  root: HTMLElement,
) {
  switch (format) {
    case "quote":
    case "codeBlock":
      applyLines(root, format, active);
      break;
    case "code":
      toggleInlineCode(root);
      break;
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
      if (!applyLines(root, "ul", active)) run("insertUnorderedList");
      break;
    case "ol":
      if (!applyLines(root, "ol", active)) run("insertOrderedList");
      break;
  }
}

export const NoteBody = forwardRef<
  NoteBodyHandle,
  { body: string; onChange: (body: string) => void }
>(function NoteBody({ body, onChange }, handle) {
  const ref = useRef<HTMLDivElement>(null);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  const [raw, setRaw] = useState(loadRaw);
  /** The Markdown on screen, so our own edits don't redraw it. */
  const shown = useRef<string | null>(null);
  const [active, setActive] = useState<Active>(NONE);
  const [empty, setEmpty] = useState(isBlankBody(body));

  useImperativeHandle(handle, () => ({
    focus() {
      if (rawRef.current) {
        rawRef.current.focus();
        rawRef.current.setSelectionRange(0, 0);
        return;
      }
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
    setEmpty(isBlankBody(body) && !el.querySelector(STRUCTURE));
  }, [body, raw]);

  // The Markdown box grows with its text, so the page scrolls as one
  useLayoutEffect(() => {
    const box = rawRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [body, raw]);

  const toggleRaw = () => {
    const next = !raw;
    // The formatted view is drawn again from the Markdown when it comes back
    if (!next) shown.current = null;
    setRaw(next);
    saveRaw(next);
    setActive(NONE);
    requestAnimationFrame(() => {
      if (next) rawRef.current?.focus();
      else ref.current?.focus();
    });
  };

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
        code: !!codeOf(sel.anchorNode, el),
        ul: list?.tagName === "UL",
        ol: list?.tagName === "OL",
        quote: !!containerOf(block, el, "BLOCKQUOTE"),
        codeBlock: !!containerOf(block, el, "PRE"),
        table: !!cellOf(sel.anchorNode, el),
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
    setEmpty(isBlankBody(markdown) && !el.querySelector(STRUCTURE));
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
      let done = false;
      // Only plain lines, not ones already in a list, quote or code
      if (
        !block ||
        ((block.tagName === "P" || block.tagName === "DIV") &&
          block.parentNode === el)
      ) {
        const before = document.createRange();
        before.setStart(block ?? el, 0);
        before.setEnd(sel.anchorNode, sel.anchorOffset);
        const typed = before.toString();
        const match = SHORTCUTS.find(([re]) => re.test(typed));
        if (match) {
          sel.removeAllRanges();
          sel.addRange(before);
          run("delete");
          apply(match[1], NONE, el);
          unnestLists(el);
          tidyLists(el);
          done = true;
        }
      }
      if (!done && native.data === "`") backtickShortcut(el);
    }
    commit();
  };

  /** Enter and Backspace that take a line out of a list, quote or code. */
  const lineKeys = (e: React.KeyboardEvent<HTMLDivElement>): boolean => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount || !sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    const line = lineOf(range.startContainer, el);
    if (!line) return false;
    const pre = containerOf(line, el, "PRE");
    const quote = containerOf(line, el, "BLOCKQUOTE");
    const item = line.tagName === "LI";
    if (!pre && !quote && !item) return false;
    let lift = false;
    if (e.key === "Enter" && !e.shiftKey && isEmptyLine(line))
      // In code one empty line is fine; a second one at the end leaves
      lift =
        !pre ||
        (line === pre.lastElementChild &&
          !!line.previousElementSibling &&
          isEmptyLine(line.previousElementSibling as HTMLElement));
    else if (e.key === "Backspace" && atLineStart(range, line))
      // In code, Backspace joins lines; only the first one leaves the block
      lift = !pre || line === pre.firstElementChild;
    else if (e.key === "Tab" && pre && !e.shiftKey) {
      e.preventDefault();
      run("insertText", "  ");
      return true;
    }
    if (!lift) return false;
    e.preventDefault();
    if (item && depthOf(line, el) > 0) {
      // A nested item goes one level out, not out of the list
      const out = outdentItem(line, el);
      tidyLists(el);
      caretIn(out, !isEmptyLine(out) && e.key !== "Backspace");
    } else if (pre && e.key === "Enter") {
      // Drop the empty line, and start a paragraph after the block
      const p = document.createElement("p");
      p.appendChild(document.createElement("br"));
      pre.after(p);
      line.previousElementSibling?.remove();
      line.remove();
      if (!pre.firstChild) pre.remove();
      caretIn(p);
    } else caretIn(liftLine(line, el));
    commit();
    return true;
  };

  /** Tab, Enter and Backspace in and around a table. */
  const tableKeys = (e: React.KeyboardEvent<HTMLDivElement>): boolean => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount) return false;
    const range = sel.getRangeAt(0);
    const cell = cellOf(range.startContainer, el);
    if (!cell) {
      // Backspace at the start of the line after a table: into its last cell
      if (e.key !== "Backspace" || !range.collapsed) return false;
      const line = lineOf(range.startContainer, el);
      const table = line?.previousElementSibling;
      if (!line || table?.tagName !== "TABLE" || line.parentNode !== el)
        return false;
      if (!atLineStart(range, line)) return false;
      e.preventDefault();
      const last = [...table.querySelectorAll("td,th")].pop();
      if (isEmptyLine(line)) line.remove();
      if (last) caretIn(last, true);
      commit();
      return true;
    }
    const table = cell.closest("table")!;
    if (e.key === "Tab") {
      e.preventDefault();
      const to = nextCell(cell, e.shiftKey ? -1 : 1);
      if (to) {
        const select = document.createRange();
        select.selectNodeContents(to);
        sel.removeAllRanges();
        sel.addRange(select);
      }
      commit();
      return true;
    }
    if (e.key === "Enter") {
      // A cell is one line: Enter goes down, as in a spreadsheet
      e.preventDefault();
      if (!e.shiftKey) caretIn(cellBelow(cell), true);
      commit();
      return true;
    }
    if (e.key === "ArrowDown" && !table.nextElementSibling) {
      // Nothing after the table yet: make a line to go on writing
      const row = cell.parentElement as HTMLTableRowElement;
      if (
        row === table.querySelector("tr:last-child") &&
        row.closest("tbody")
      ) {
        e.preventDefault();
        caretIn(paragraphAfter(table));
        commit();
        return true;
      }
    }
    // Backspace and Delete don't join cells
    if (range.collapsed && e.key === "Backspace" && atLineStart(range, cell)) {
      e.preventDefault();
      return true;
    }
    if (range.collapsed && e.key === "Delete") {
      const after = document.createRange();
      after.selectNodeContents(cell);
      after.setStart(range.startContainer, range.startOffset);
      if (!after.toString().replace(/\u200b/g, "")) {
        e.preventDefault();
        return true;
      }
    }
    return false;
  };

  /** Items one level in or out: Tab, Shift+Tab and the indent buttons. */
  const shift = (out: boolean): boolean => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel?.rangeCount) return false;
    if (!shiftItems(sel.getRangeAt(0), el, out)) return false;
    commit();
    return true;
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod && !e.altKey && tableKeys(e)) return;
    if (e.key === "Tab" && !mod && !e.altKey && (active.ul || active.ol)) {
      // In a list Tab nests; elsewhere it leaves the note, as usual
      e.preventDefault();
      shift(e.shiftKey);
      return;
    }
    if (!mod && !e.altKey && lineKeys(e)) return;
    // Ctrl+E inline code (as in Docs and Slack)
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "e") {
      e.preventDefault();
      if (!active.codeBlock) apply("code", active, e.currentTarget);
      commit();
      return;
    }
    if (mod && active.codeBlock && (e.key === "b" || e.key === "i")) {
      e.preventDefault();
      return;
    }
    if (!mod || !e.shiftKey) return;
    // Ctrl+Shift+8 bullets, Ctrl+Shift+7 numbers (as in Docs)
    if (e.code === "Digit8") {
      e.preventDefault();
      if (!active.codeBlock && !active.table)
        apply("ul", active, e.currentTarget);
      tidyLists(e.currentTarget);
      commit();
    } else if (e.code === "Digit7") {
      e.preventDefault();
      if (!active.codeBlock && !active.table)
        apply("ol", active, e.currentTarget);
      tidyLists(e.currentTarget);
      commit();
    } else if (e.code === "Digit9") {
      // Ctrl+Shift+9 quote
      e.preventDefault();
      if (!active.table) apply("quote", active, e.currentTarget);
      commit();
    }
  };

  // Pasted text comes in as text: no fonts or colours from elsewhere
  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    // In a table cell, all on one line
    if (text)
      run("insertText", active.table ? text.replace(/\s*\n\s*/g, " ") : text);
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
      disabled={
        raw ||
        (active.codeBlock && NOT_IN_CODE.has(format)) ||
        (active.table && NOT_IN_TABLE.has(format))
      }
      // Keep the caret in the note
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        const el = ref.current;
        if (!el) return;
        if (document.activeElement !== el) el.focus();
        apply(format, active, el);
        unnestLists(el);
        tidyLists(el);
        commit();
      }}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-label={label}
      aria-pressed={active[format]}
    >
      <Icon size={18} />
    </button>
  );

  const inList = active.ul || active.ol;
  const indentButton = (
    out: boolean,
    label: string,
    Icon: typeof Bold,
    shortcut: string,
  ) => (
    <button
      type="button"
      className="notes-format-btn"
      disabled={raw || !inList}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        const el = ref.current;
        if (!el) return;
        if (document.activeElement !== el) el.focus();
        shift(out);
      }}
      title={`${label} (${shortcut})`}
      aria-label={label}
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
        {button("code", "Code", Code, `${mod}E`)}
        <span className="notes-format-sep" aria-hidden />
        {button("ul", "Bulleted list", List, `${mod}Shift+8`)}
        {button("ol", "Numbered list", ListOrdered, `${mod}Shift+7`)}
        {indentButton(false, "Indent", IndentIncrease, "Tab")}
        {indentButton(true, "Outdent", IndentDecrease, "Shift+Tab")}
        {button("quote", "Quote", TextQuote, `${mod}Shift+9`)}
        {button("codeBlock", "Code block", SquareCode)}
        <button
          type="button"
          className={`notes-format-btn notes-md-toggle${raw ? " is-on" : ""}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleRaw}
          title={raw ? "Show formatted" : "Show as Markdown"}
          aria-label="Markdown"
          aria-pressed={raw}
        >
          <FileCode size={18} />
        </button>
      </div>
      {raw ? (
        <textarea
          ref={rawRef}
          className="notes-raw"
          value={body}
          aria-label="Note as Markdown"
          placeholder={
            "Write or paste Markdown\n\n# Heading\n- bullet\n**bold** *italic* `code`\n\n| Column | Column |\n| ------ | ------ |\n| cell   | cell   |"
          }
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Tab" || e.shiftKey) return;
            // Tab indents, as in a code editor
            e.preventDefault();
            document.execCommand("insertText", false, "  ");
          }}
        />
      ) : (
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
      )}
    </>
  );
});
