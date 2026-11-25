import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { documentStore } from "./documentStore";
import {
  contentToHtml,
  emptyParagraph,
  htmlToMarkdown,
  markdownToHtml,
  sanitizeHtml,
  textStats,
} from "./editor/html";
import { HeaderFooterBand } from "./HeaderFooter";
import { usePageSetup } from "./PageSetup";
import { useZoom } from "./ZoomControl";
import { zoomIn, zoomOut, zoomStore } from "./editor/zoom";
import { pageStyle } from "./editor/pageSetup";
import { EditHistory } from "./editor/history";
import {
  type BlockStyle,
  blockOf,
  blockStyleOf,
  blocksInRange,
  closestList,
  ensureTaskCheckboxes,
  indentBlocks,
  lineHeightOf,
  setBlockStyle,
  setLineHeight,
} from "./editor/blocks";
import {
  indentItems,
  liftItem,
  outdentItem,
  toggleList,
  type ListKind,
} from "./editor/lists";
import { imageFiles, imageHtml, prepareImageFile } from "./editor/images";
import {
  adjacentCell,
  cellOf,
  deleteColumn,
  deleteRow,
  deleteTable,
  insertColumn,
  insertRow,
  tableHtml,
  toggleHeaderRow,
} from "./editor/tables";
import { refreshTocs, tocHtml } from "./editor/toc";
import {
  FOOTNOTES_CLASS,
  footnoteRefHtml,
  newFootnoteId,
  noteFor,
  refreshFootnotes,
} from "./editor/footnotes";
import {
  ANCHOR_CLASS,
  addThread,
  anchorRange,
  newCommentId,
  readThreads,
  refreshComments,
} from "./editor/comments";
import { CommentsPanel, commentAuthor } from "./CommentsPanel";
import { trackInput, trackedTyping } from "./editor/trackTyping";
import {
  type ListStyle,
  continueNumbering,
  restartNumbering,
  setListStyle as setListStyleOf,
  setNumberingValue,
  shownListStyle,
} from "./editor/listStyles";
import "./DocumentEditor.css";

export type EditorCommand =
  | "bold"
  | "italic"
  | "underline"
  | "strikeThrough"
  | "superscript"
  | "subscript"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignJustify"
  | "bulletList"
  | "numberedList"
  | "taskList"
  | "indent"
  | "outdent"
  | "clearFormatting"
  | "horizontalRule"
  | "pageBreak"
  | "footnote"
  | "comment"
  | "codeBlock"
  | "quote"
  | "selectAll";

export type TableCommand =
  | "rowAbove"
  | "rowBelow"
  | "columnLeft"
  | "columnRight"
  | "deleteRow"
  | "deleteColumn"
  | "deleteTable"
  | "headerRow";

export type Alignment = "left" | "center" | "right" | "justify";

export interface FormatState {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeThrough: boolean;
  superscript: boolean;
  subscript: boolean;
  blockStyle: BlockStyle;
  align: Alignment;
  list: "ul" | "ol" | "task" | null;
  /** The marker style of the list at the caret (Format > Bullets and numbering) */
  listStyle: ListStyle | null;
  fontFamily: string;
  fontSize: number;
  lineHeight: string | null;
  link: string | null;
  canUndo: boolean;
  canRedo: boolean;
  /** Words in the selection, or null when nothing is selected. */
  selectedWords: number | null;
  sourceView: boolean;
  /** The caret is in a table cell. */
  inTable: boolean;
}

export const DEFAULT_FORMAT_STATE: FormatState = {
  bold: false,
  italic: false,
  underline: false,
  strikeThrough: false,
  superscript: false,
  subscript: false,
  blockStyle: "p",
  align: "left",
  list: null,
  listStyle: null,
  fontFamily: "Arial",
  fontSize: 11,
  lineHeight: null,
  link: null,
  canUndo: false,
  canRedo: false,
  selectedWords: null,
  sourceView: false,
  inTable: false,
};

export interface EditorApi {
  exec(command: EditorCommand): void;
  setBlockStyle(style: BlockStyle): void;
  setFontFamily(family: string): void;
  setFontSize(pt: number): void;
  setColor(color: string | null): void;
  setHighlight(color: string | null): void;
  setLineHeight(value: string | null): void;
  /** Make the selection a list of this kind, with this marker style. */
  setListStyle(kind: "ul" | "ol", style: ListStyle): void;
  /** Restart numbering at 1 from the item with the caret. */
  restartNumbering(): void;
  /** Continue numbering from the numbered list before this one. */
  continueNumbering(): boolean;
  /** Start numbering at `value` from the item with the caret. */
  setNumberingValue(value: number): void;
  /** Text and URL of the link at the selection, or the selected text. */
  linkAtSelection(): { text: string; url: string };
  setLink(url: string, text: string): void;
  removeLink(): void;
  insertHtml(html: string): void;
  /** Shrink and insert pictures at the caret (or at a point on the page). */
  insertImageFiles(files: File[], at?: { x: number; y: number }): Promise<void>;
  insertImage(src: string, alt?: string): void;
  insertTable(rows: number, cols: number): void;
  /** Insert > Table of contents, before the paragraph with the caret. */
  insertToc(): void;
  table(command: TableCommand): void;
  undo(): void;
  redo(): void;
  toggleSource(): void;
  focus(): void;
  /** The editable element (for find & replace, tables, images). */
  root(): HTMLElement | null;
  /** Make a change to the document as one undo step. */
  change(fn: (root: HTMLElement) => void): void;
  /**
   * Someone else changed the document (live editing): show it. Undo then
   * starts from here, so it doesn't take back their changes.
   */
  remoteChange(fn: (root: HTMLElement) => void): void;
  /** Put back the selection the editor had when it last had focus. */
  restoreSelection(): void;
  /** Put typing that's waiting to be saved into the document store now. */
  flush(): void;
}

interface DocumentEditorProps {
  onStateChange?: (state: FormatState) => void;
  onReady?: () => void;
  /** Ctrl+K (or the link button): ask the app to show the link dialog. */
  onRequestLink?: () => void;
  onRequestFind?: (replace: boolean) => void;
  /** Click on the header or footer in the page margins */
  onRequestHeaderFooter?: () => void;
}

const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC");

/** Typing-like input types, grouped into one undo step per burst. */
const TYPING =
  /^(insertText|insertReplacementText|insertCompositionText|delete|insertParagraph|insertLineBreak)/;

const SAVE_DELAY_MS = 300;

function firstFamily(value: string): string {
  return (
    value
      .split(",")[0]
      ?.trim()
      .replace(/^["']|["']$/g, "") || "Arial"
  );
}

export const DocumentEditor = forwardRef<EditorApi, DocumentEditorProps>(
  function DocumentEditor(
    {
      onStateChange,
      onReady,
      onRequestLink,
      onRequestFind,
      onRequestHeaderFooter,
    },
    ref,
  ) {
    const editorRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const pageSetup = usePageSetup();
    const zoom = useZoom();
    const scrollRef = useRef<HTMLDivElement>(null);
    const [showSource, setShowSource] = useState(false);
    const [markdown, setMarkdown] = useState("");
    const historyRef = useRef(new EditHistory(() => editorRef.current));
    const savedRangeRef = useRef<Range | null>(null);
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingSizeRef = useRef<number | null>(null);
    const stateFrame = useRef(0);
    const showSourceRef = useRef(false);
    showSourceRef.current = showSource;
    // Review > New comment: the margin follows the document
    const [commentsVersion, setCommentsVersion] = useState(0);
    const [activeComment, setActiveComment] = useState<string | null>(null);
    const [newComment, setNewComment] = useState<string | null>(null);

    const history = historyRef.current;

    // ---------- saving ----------

    const saveNow = useCallback(() => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      const root = editorRef.current;
      if (root) documentStore.setContent(root.innerHTML);
    }, []);

    const scheduleSave = useCallback(() => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(saveNow, SAVE_DELAY_MS);
    }, [saveNow]);

    useEffect(() => {
      const flush = () => {
        if (saveTimer.current) saveNow();
      };
      const onHide = () => document.visibilityState === "hidden" && flush();
      window.addEventListener("beforeunload", flush);
      document.addEventListener("visibilitychange", onHide);
      return () => {
        flush();
        window.removeEventListener("beforeunload", flush);
        document.removeEventListener("visibilitychange", onHide);
      };
    }, [saveNow]);

    // ---------- state for the toolbar ----------

    const computeState = useCallback((): FormatState => {
      const root = editorRef.current;
      const base = {
        ...DEFAULT_FORMAT_STATE,
        canUndo: history.canUndo(),
        canRedo: history.canRedo(),
        sourceView: showSourceRef.current,
      };
      const sel = document.getSelection();
      if (!root || !sel || !sel.anchorNode || !root.contains(sel.anchorNode))
        return base;
      const q = (cmd: string) => {
        try {
          return document.queryCommandState(cmd);
        } catch {
          return false;
        }
      };
      const anchor = sel.anchorNode;
      const el = (
        anchor.nodeType === 1 ? anchor : anchor.parentElement
      ) as HTMLElement;
      const block = blockOf(root, anchor);
      const cs = getComputedStyle(el);
      const blockAlign = getComputedStyle(block ?? root).textAlign;
      const align: Alignment =
        blockAlign === "center"
          ? "center"
          : blockAlign === "right" || blockAlign === "end"
            ? "right"
            : blockAlign === "justify"
              ? "justify"
              : "left";
      const list = closestList(root, anchor);
      const link = el.closest("a");
      return {
        ...base,
        bold: q("bold"),
        italic: q("italic"),
        underline: q("underline"),
        strikeThrough: q("strikeThrough"),
        superscript: q("superscript"),
        subscript: q("subscript"),
        blockStyle: blockStyleOf(block),
        align,
        list: list
          ? list.classList.contains("task-list")
            ? "task"
            : list.tagName === "OL"
              ? "ol"
              : "ul"
          : null,
        listStyle:
          list && !list.classList.contains("task-list")
            ? shownListStyle(list)
            : null,
        fontFamily: firstFamily(cs.fontFamily),
        fontSize: Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2,
        lineHeight: lineHeightOf(block),
        link: link && root.contains(link) ? link.getAttribute("href") : null,
        selectedWords: sel.isCollapsed
          ? null
          : textStats(sel.toString()).wordCount,
      };
    }, [history]);

    const emitState = useCallback(() => {
      cancelAnimationFrame(stateFrame.current);
      stateFrame.current = requestAnimationFrame(() =>
        onStateChange?.(computeState()),
      );
    }, [computeState, onStateChange]);

    // Track the selection: the toolbar follows it, and commands run from
    // menus or inputs (which take focus) put it back first
    useEffect(() => {
      const onSelection = () => {
        const root = editorRef.current;
        const sel = document.getSelection();
        if (root && sel && sel.rangeCount && root.contains(sel.anchorNode)) {
          savedRangeRef.current = sel.getRangeAt(0).cloneRange();
          const at = sel.anchorNode;
          const el = at?.nodeType === 1 ? (at as Element) : at?.parentElement;
          const anchor = el?.closest<HTMLElement>(`span.${ANCHOR_CLASS}`);
          setActiveComment(anchor?.dataset.comment ?? null);
          emitState();
        }
      };
      document.addEventListener("selectionchange", onSelection);
      return () => document.removeEventListener("selectionchange", onSelection);
    }, [emitState]);

    const restoreSelection = useCallback(() => {
      const root = editorRef.current;
      const sel = document.getSelection();
      if (!root || !sel) return;
      const hadFocus =
        document.activeElement === root && root.contains(sel.anchorNode);
      if (hadFocus) return;
      root.focus({ preventScroll: true });
      const range = savedRangeRef.current;
      const r = document.createRange();
      if (
        range &&
        root.contains(range.startContainer) &&
        root.contains(range.endContainer)
      ) {
        r.setStart(range.startContainer, range.startOffset);
        r.setEnd(range.endContainer, range.endOffset);
      } else {
        // no remembered selection: put the caret at the end
        r.selectNodeContents(root.lastElementChild ?? root);
        r.collapse(false);
      }
      sel.removeAllRanges();
      sel.addRange(r);
    }, []);

    // ---------- normalising what the browser produces ----------

    /** <font> from execCommand → styled spans; loose text → paragraph; lists. */
    const tidy = useCallback(() => {
      const root = editorRef.current;
      if (!root) return;
      const sel = document.getSelection();
      const a = sel?.anchorNode ?? null;
      const ao = sel?.anchorOffset ?? 0;
      const f = sel?.focusNode ?? null;
      const fo = sel?.focusOffset ?? 0;
      let moved = false;

      const fonts = Array.from(root.querySelectorAll("font"));
      const newSpans: HTMLElement[] = [];
      for (const font of fonts) {
        const span = document.createElement("span");
        const size = font.getAttribute("size");
        const face = font.getAttribute("face");
        const color = font.getAttribute("color");
        if (face) span.style.fontFamily = face;
        if (color) span.style.color = color;
        if (size === "7" && pendingSizeRef.current) {
          span.style.fontSize = `${pendingSizeRef.current}pt`;
          // the new size replaces sizes set inside the selection
          for (const inner of Array.from(
            font.querySelectorAll<HTMLElement>("[style]"),
          )) {
            inner.style.fontSize = "";
            if (!inner.getAttribute("style")) inner.removeAttribute("style");
          }
        }
        if (face) {
          for (const inner of Array.from(
            font.querySelectorAll<HTMLElement>("[style]"),
          )) {
            inner.style.fontFamily = "";
            if (!inner.getAttribute("style")) inner.removeAttribute("style");
          }
        }
        while (font.firstChild) span.appendChild(font.firstChild);
        font.replaceWith(span);
        newSpans.push(span);
        moved = true;
      }

      // Text typed into an empty editor lands directly in the root
      let para: HTMLElement | null = null;
      for (const child of Array.from(root.childNodes)) {
        const inline =
          child.nodeType === 3
            ? !!(child as Text).data
            : child.nodeType === 1 &&
              /^(SPAN|B|STRONG|I|EM|U|S|A|BR|IMG|CODE|SUB|SUP|DEL|STRIKE|MARK)$/.test(
                child.nodeName,
              );
        if (!inline) {
          para = null;
          continue;
        }
        if (!para) {
          para = document.createElement("p");
          root.insertBefore(para, child);
        }
        para.appendChild(child);
        moved = true;
      }

      // Indent in a list nests <ul> directly in <ul>: move it into the item above
      for (const list of Array.from(
        root.querySelectorAll(":is(ul, ol) > :is(ul, ol)"),
      )) {
        const prev = list.previousElementSibling;
        if (prev?.tagName === "LI") {
          prev.appendChild(list);
          moved = true;
        }
      }

      if (ensureTaskCheckboxes(root)) moved = true;
      for (const pb of Array.from(
        root.querySelectorAll<HTMLElement>(".page-break"),
      ))
        pb.contentEditable = "false";
      // Comments follow their text, footnotes their marks, tables of
      // contents their headings
      refreshComments(root);
      refreshFootnotes(root);
      refreshTocs(root);
      if (!root.firstChild) {
        root.innerHTML = "<p><br></p>";
        moved = true;
      }
      setCommentsVersion((v) => v + 1);

      if (moved && sel && a && f && root.contains(a) && root.contains(f)) {
        try {
          sel.setBaseAndExtent(a, ao, f, fo);
        } catch {
          // offsets no longer valid; leave the selection where it is
        }
      }
      if (newSpans.length && sel && !sel.isCollapsed) {
        // keep the restyled text selected
        const first = newSpans[0]!;
        const last = newSpans[newSpans.length - 1]!;
        if (first.isConnected && last.isConnected) {
          const r = document.createRange();
          r.setStartBefore(first);
          r.setEndAfter(last);
          sel.removeAllRanges();
          sel.addRange(r);
        }
      }
    }, []);

    /** Run a change as one undo step, then tidy, save and refresh the toolbar. */
    const change = useCallback(
      (fn: (root: HTMLElement) => void) => {
        const root = editorRef.current;
        if (!root || showSourceRef.current) return;
        restoreSelection();
        history.record();
        fn(root);
        tidy();
        scheduleSave();
        emitState();
      },
      [history, restoreSelection, tidy, scheduleSave, emitState],
    );

    const native = useCallback((cmd: string, value?: string, css = false) => {
      document.execCommand("styleWithCSS", false, css ? "true" : "false");
      document.execCommand(cmd, false, value);
    }, []);

    /** Keep the selection on the same text across DOM moves inside fn. */
    const keepingSelection = (fn: () => void) => {
      const sel = document.getSelection();
      const a = sel?.anchorNode;
      const ao = sel?.anchorOffset ?? 0;
      const f = sel?.focusNode;
      const fo = sel?.focusOffset ?? 0;
      fn();
      if (sel && a?.isConnected && f?.isConnected) {
        try {
          sel.setBaseAndExtent(a, ao, f, fo);
        } catch {
          /* ignore */
        }
      }
    };

    const selectedBlocks = (root: HTMLElement) => {
      const sel = document.getSelection();
      if (!sel?.rangeCount) return [];
      return blocksInRange(root, sel.getRangeAt(0));
    };

    /** Insert HTML at the selection without the styles insertHTML adds. */
    const insertAtSelection = (html: string) => {
      const sel = document.getSelection();
      if (!sel?.rangeCount) return;
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const tpl = document.createElement("template");
      tpl.innerHTML = html;
      const last = tpl.content.lastChild;
      range.insertNode(tpl.content);
      if (last) {
        range.setStartAfter(last);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    };

    const insertImageFiles = async (
      files: File[],
      at?: { x: number; y: number },
    ) => {
      const prepared: Awaited<ReturnType<typeof prepareImageFile>>[] = [];
      for (const f of files) {
        try {
          prepared.push(await prepareImageFile(f));
        } catch (err) {
          console.error("Couldn't read picture", err);
        }
      }
      if (!prepared.length) return;
      if (at) {
        const r = (document as any).caretRangeFromPoint?.(
          at.x,
          at.y,
        ) as Range | null;
        if (r && editorRef.current?.contains(r.startContainer))
          savedRangeRef.current = r;
      }
      change(() =>
        insertAtSelection(prepared.map((img) => imageHtml(img)).join("")),
      );
    };

    /** Run a structural change and put the caret back on the same text. */
    const restructure = (fn: () => HTMLElement[] | HTMLElement | void) => {
      const sel = document.getSelection();
      const a = sel?.anchorNode;
      const ao = sel?.anchorOffset ?? 0;
      const f = sel?.focusNode;
      const fo = sel?.focusOffset ?? 0;
      const result = fn();
      if (!sel) return;
      if (a?.isConnected && f?.isConnected && editorRef.current?.contains(a)) {
        try {
          sel.setBaseAndExtent(a, ao, f, fo);
          return;
        } catch {
          /* fall through */
        }
      }
      const first = Array.isArray(result) ? result[0] : result;
      if (first?.isConnected) {
        const r = document.createRange();
        r.selectNodeContents(first);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    };

    const list = (root: HTMLElement, kind: ListKind) =>
      restructure(() => toggleList(selectedBlocks(root), kind));

    const indent = (root: HTMLElement, delta: 1 | -1) =>
      restructure(() => {
        const blocks = selectedBlocks(root);
        if (!indentItems(blocks, delta)) indentBlocks(blocks, delta);
      });

    /** The list item with the caret (its own, not a parent item). */
    const itemAtCaret = (root: HTMLElement): HTMLElement | null => {
      const node = document.getSelection()?.anchorNode ?? null;
      const el = node?.nodeType === 1 ? (node as Element) : node?.parentElement;
      const li = el?.closest("li");
      return li && root.contains(li) ? li : null;
    };

    const inList = (root: HTMLElement) =>
      !!closestList(root, document.getSelection()?.anchorNode ?? null);

    /** The list item the caret is at the very start of (or in, when empty). */
    const itemAtCaretStart = (root: HTMLElement): HTMLElement | null => {
      const sel = document.getSelection();
      if (!sel?.isCollapsed || !sel.anchorNode) return null;
      const block = blockOf(root, sel.anchorNode);
      const li =
        block?.tagName === "LI" ? block : block?.parentElement?.closest("li");
      if (!li || !root.contains(li)) return null;
      const r = document.createRange();
      r.setStart(li, 0);
      r.setEnd(sel.anchorNode, sel.anchorOffset);
      const before = r.cloneContents();
      if (before.textContent || before.querySelector("img")) return null;
      return li as HTMLElement;
    };

    /** Put the caret in a cell (its text selected, like Word's Tab). */
    const caretInto = (el: HTMLElement | null, selectAll = false) => {
      const sel = document.getSelection();
      if (!el || !sel) return;
      const r = document.createRange();
      r.selectNodeContents(el);
      if (!selectAll || !el.textContent) r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    };

    const tableCommand = (command: TableCommand) =>
      change((root) => {
        const cell = cellOf(document.getSelection()?.anchorNode ?? null, root);
        if (!cell) return;
        switch (command) {
          case "rowAbove":
            return caretInto(insertRow(cell, false));
          case "rowBelow":
            return caretInto(insertRow(cell, true));
          case "columnLeft":
            return caretInto(insertColumn(cell, false));
          case "columnRight":
            return caretInto(insertColumn(cell, true));
          case "deleteRow":
            return caretInto(deleteRow(cell) ?? null);
          case "deleteColumn":
            return caretInto(deleteColumn(cell) ?? null);
          case "deleteTable":
            return caretInto(deleteTable(cell));
          case "headerRow":
            toggleHeaderRow(cell);
            return caretInto(
              cellOf(document.getSelection()?.anchorNode ?? null, root) ??
                root.querySelector("th"),
            );
        }
      });

    const exec = useCallback(
      (command: EditorCommand) => {
        if (command === "selectAll") {
          restoreSelection();
          native("selectAll");
          return;
        }
        change((root) => {
          switch (command) {
            case "bold":
            case "italic":
            case "underline":
            case "strikeThrough":
            case "superscript":
            case "subscript":
              native(command);
              break;
            case "alignLeft":
            case "alignCenter":
            case "alignRight":
              native(`justify${command.slice(5)}`);
              break;
            case "alignJustify":
              native("justifyFull");
              break;
            case "bulletList":
              list(root, "ul");
              break;
            case "numberedList":
              list(root, "ol");
              break;
            case "taskList":
              list(root, "task");
              break;
            case "indent":
            case "outdent":
              indent(root, command === "indent" ? 1 : -1);
              break;
            case "clearFormatting":
              native("removeFormat");
              native("unlink");
              break;
            case "horizontalRule":
              native("insertHorizontalRule");
              break;
            case "pageBreak":
              native("insertHTML", '<div class="page-break"></div><p><br></p>');
              break;
            case "footnote": {
              // A mark at the caret, then type the note (like Word)
              const at = document.getSelection()?.anchorNode;
              const el =
                at?.nodeType === 1 ? (at as Element) : at?.parentElement;
              if (el?.closest(`.${FOOTNOTES_CLASS}, .doc-toc`)) break;
              const id = newFootnoteId();
              insertAtSelection(footnoteRefHtml(id));
              refreshFootnotes(root);
              const note = noteFor(root, id);
              if (note) {
                note.scrollIntoView({ block: "nearest", behavior: "smooth" });
                caretInto(note);
              }
              break;
            }
            case "comment": {
              // Comment on the selection, or on the word at the caret
              const sel = document.getSelection();
              if (!sel?.rangeCount) break;
              if (sel.isCollapsed) {
                sel.modify?.("move", "backward", "word");
                sel.modify?.("extend", "forward", "word");
              }
              if (!sel.rangeCount || sel.isCollapsed) break;
              const id = newCommentId();
              if (!anchorRange(root, sel.getRangeAt(0), id)) break;
              addThread(root, id, commentAuthor(), new Date().toISOString());
              sel.collapseToEnd();
              setActiveComment(id);
              setNewComment(id);
              break;
            }
            case "codeBlock": {
              const block = blockOf(
                root,
                document.getSelection()?.anchorNode ?? null,
              );
              native("formatBlock", block?.tagName === "PRE" ? "<p>" : "<pre>");
              break;
            }
            case "quote": {
              const block = blockOf(
                root,
                document.getSelection()?.anchorNode ?? null,
              );
              native(
                "formatBlock",
                block?.closest("blockquote") ? "<p>" : "<blockquote>",
              );
              break;
            }
          }
        });
      },
      [change, native, restoreSelection],
    );

    const undo = useCallback(() => {
      if (showSourceRef.current) return;
      if (history.undo()) {
        tidy();
        scheduleSave();
      }
      emitState();
    }, [history, tidy, scheduleSave, emitState]);

    const redo = useCallback(() => {
      if (showSourceRef.current) return;
      if (history.redo()) {
        tidy();
        scheduleSave();
      }
      emitState();
    }, [history, tidy, scheduleSave, emitState]);

    // Ctrl+scroll (and pinching a trackpad) zooms the page, like Word
    useEffect(() => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        if (e.deltaY === 0) return;
        const z = zoomStore.get();
        // A trackpad pinch sends many small steps: follow it smoothly.
        // A mouse wheel's notch steps 10%.
        if (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) {
          zoomStore.set(z * Math.exp(-e.deltaY / 100));
        } else zoomStore.set(e.deltaY < 0 ? zoomIn(z) : zoomOut(z));
      };
      scroller.addEventListener("wheel", onWheel, { passive: false });
      return () => scroller.removeEventListener("wheel", onWheel);
    }, []);

    // ---------- initial content ----------

    useEffect(() => {
      const root = editorRef.current;
      if (!root) return;
      root.innerHTML = contentToHtml(documentStore.getContent());
      tidy();
      document.execCommand("defaultParagraphSeparator", false, "p");
      const t = setTimeout(() => onReady?.(), 0);
      return () => clearTimeout(t);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Native beforeinput: group typing into undo steps, and route the
    // browser's own undo (Edit menu, shake to undo) to ours
    useEffect(() => {
      const root = editorRef.current;
      if (!root) return;
      const onBeforeInput = (e: InputEvent) => {
        if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
          e.preventDefault();
          if (e.inputType === "historyUndo") undo();
          else redo();
          return;
        }
        if (TYPING.test(e.inputType)) history.recordTyping();
        else history.record();
        if (documentStore.getDocument().trackChanges && trackInput(root, e)) {
          e.preventDefault();
          tidy();
          scheduleSave();
          emitState();
        }
      };
      root.addEventListener("beforeinput", onBeforeInput);
      return () => root.removeEventListener("beforeinput", onBeforeInput);
    }, [history, undo, redo, tidy, scheduleSave, emitState]);

    const handleInput = useCallback(() => {
      tidy();
      scheduleSave();
      emitState();
    }, [tidy, scheduleSave, emitState]);

    const handlePaste = useCallback(
      (e: React.ClipboardEvent) => {
        e.preventDefault();
        const html = e.clipboardData.getData("text/html");
        const text = e.clipboardData.getData("text/plain");
        // A copied picture (screenshot, image from a web page). Word also
        // puts a picture of copied text on the clipboard: text wins then
        const files = imageFiles(e.clipboardData);
        if (files.length && !text.trim()) {
          void insertImageFiles(files);
          return;
        }
        change((root) => {
          // Track changes: the pasted text goes in as an insertion
          if (documentStore.getDocument().trackChanges) {
            if (text) trackedTyping(root, text);
            return;
          }
          if (html) native("insertHTML", sanitizeHtml(html));
          else if (text) native("insertText", text);
        });
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [change, native],
    );

    const handleDragOver = useCallback((e: React.DragEvent) => {
      if (Array.from(e.dataTransfer.types).includes("Files"))
        e.preventDefault();
    }, []);

    const handleDrop = useCallback(
      (e: React.DragEvent) => {
        const files = imageFiles(e.dataTransfer);
        if (!files.length) return;
        e.preventDefault();
        void insertImageFiles(files, { x: e.clientX, y: e.clientY });
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [change],
    );

    // Task-list checkboxes toggle on click; Ctrl/Cmd+click opens a link
    const handleMouseDown = useCallback(
      (e: React.MouseEvent) => {
        history.breakTyping();
        const target = e.target as HTMLElement;
        if (target instanceof HTMLInputElement && target.type === "checkbox") {
          e.preventDefault();
          const root = editorRef.current;
          if (!root) return;
          history.record();
          if (target.hasAttribute("checked")) target.removeAttribute("checked");
          else target.setAttribute("checked", "");
          target.checked = target.hasAttribute("checked");
          scheduleSave();
          emitState();
        }
      },
      [history, scheduleSave, emitState],
    );

    const handleClick = useCallback((e: React.MouseEvent) => {
      const link = (e.target as HTMLElement).closest("a");
      // A footnote mark: go to its note
      const mark = (e.target as HTMLElement).closest<HTMLElement>("sup.fn-ref");
      if (mark?.dataset.fn && editorRef.current) {
        const note = noteFor(editorRef.current, mark.dataset.fn);
        if (note) {
          e.preventDefault();
          note.scrollIntoView({ block: "center", behavior: "smooth" });
          caretInto(note);
        }
        return;
      }
      // A table of contents entry: go to its heading
      const href = link?.getAttribute("href");
      if (link && href?.startsWith("#") && link.closest(".doc-toc")) {
        e.preventDefault();
        const heading = editorRef.current?.querySelector(
          `[id="${CSS.escape(href.slice(1))}"]`,
        );
        if (heading) {
          heading.scrollIntoView({ block: "start", behavior: "smooth" });
          caretInto(heading as HTMLElement);
        }
        return;
      }
      if (link && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        window.open(link.href, "_blank", "noopener");
      }
      const box = e.target as HTMLElement;
      if (box instanceof HTMLInputElement && box.type === "checkbox") {
        // keep the DOM property in line with the attribute we toggled
        e.preventDefault();
      }
    }, []);

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        const root = editorRef.current;
        if (!root) return;
        if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End")
          history.breakTyping();
        const mod = isMac ? e.metaKey : e.ctrlKey;

        // In a footnote, Enter starts a new line of the same note, and
        // Backspace at its start does nothing (delete the mark instead)
        const sel = document.getSelection();
        const at = sel?.anchorNode;
        const noteEl = (
          at?.nodeType === 1 ? (at as Element) : at?.parentElement
        )?.closest(`.${FOOTNOTES_CLASS} li`);
        if (noteEl && !mod && !e.altKey && sel) {
          if (e.key === "Enter") {
            e.preventDefault();
            change(() => native("insertLineBreak"));
            return;
          }
          if (e.key === "Backspace" && sel.isCollapsed) {
            const before = document.createRange();
            before.selectNodeContents(noteEl);
            before.setEnd(sel.anchorNode!, sel.anchorOffset);
            if (!before.toString()) {
              e.preventDefault();
              return;
            }
          }
        }

        if (
          (e.key === "Enter" || e.key === "Backspace") &&
          !mod &&
          !e.shiftKey &&
          !e.altKey
        ) {
          const li = itemAtCaretStart(root);
          const empty =
            li &&
            !Array.from(li.childNodes).some(
              (n: ChildNode) =>
                (n.nodeType === 3 && (n as Text).data) ||
                (n.nodeType === 1 && !/^(BR|INPUT|UL|OL)$/.test(n.nodeName)),
            );
          // Enter on an empty item, or Backspace at the start of one, takes
          // the item out of the list (one level at a time)
          if (li && (e.key === "Backspace" || empty)) {
            e.preventDefault();
            change(() =>
              restructure(() =>
                e.key === "Backspace" ? liftItem(li) : outdentItem(li),
              ),
            );
            return;
          }
        }

        if (e.key === "Tab" && !mod && !e.altKey) {
          const sel = document.getSelection();
          const cell = cellOf(sel?.anchorNode ?? null, root);
          if (cell) {
            // Tab: next cell (a new row after the last one); Shift+Tab: back
            e.preventDefault();
            const next = adjacentCell(cell, !e.shiftKey);
            if (next) caretInto(next, true);
            else if (!e.shiftKey)
              change(() => {
                // after the last cell: a new row, caret in its first cell
                const added = insertRow(cell, true);
                caretInto(
                  added.parentElement?.firstElementChild as HTMLElement,
                );
              });
            return;
          }
          e.preventDefault();
          if (inList(root)) exec(e.shiftKey ? "outdent" : "indent");
          else if (!e.shiftKey) change(() => native("insertText", "\t"));
          else exec("outdent");
          return;
        }

        if (!mod) return;
        const key = e.key.toLowerCase();
        const handled = () => {
          e.preventDefault();
          e.stopPropagation();
        };
        if (e.altKey && e.code === "KeyF") {
          // Ctrl+Alt+F: insert a footnote (Word)
          handled();
          return exec("footnote");
        }
        if (e.altKey && e.code === "KeyM") {
          // Ctrl+Alt+M: new comment (Word)
          handled();
          return exec("comment");
        }
        if (e.altKey) {
          // Ctrl+Alt+0..4: paragraph styles (Google Docs)
          const digit = e.code.startsWith("Digit") ? e.code.slice(5) : null;
          if (digit && "01234".includes(digit)) {
            handled();
            change((r) =>
              keepingSelection(() =>
                setBlockStyle(
                  selectedBlocks(r),
                  digit === "0" ? "p" : (`h${digit}` as BlockStyle),
                ),
              ),
            );
          }
          return;
        }
        if (e.shiftKey) {
          switch (e.code) {
            case "Digit7":
              handled();
              return exec("numberedList");
            case "Digit8":
              handled();
              return exec("bulletList");
            case "Digit9":
              handled();
              return exec("taskList");
            case "KeyX":
              handled();
              return exec("strikeThrough");
            case "KeyL":
              handled();
              return exec("alignLeft");
            case "KeyE":
              handled();
              return exec("alignCenter");
            case "KeyR":
              handled();
              return exec("alignRight");
            case "KeyJ":
              handled();
              return exec("alignJustify");
            case "KeyZ":
              handled();
              return redo();
            case "KeyH":
              handled();
              return onRequestFind?.(true);
          }
          return;
        }
        switch (key) {
          case "b":
            handled();
            return exec("bold");
          case "i":
            handled();
            return exec("italic");
          case "u":
            handled();
            return exec("underline");
          case "k":
            handled();
            return onRequestLink?.();
          case "z":
            handled();
            return undo();
          case "y":
            handled();
            return redo();
          case "\\":
            handled();
            return exec("clearFormatting");
          case "f":
            handled();
            return onRequestFind?.(false);
          case "h":
            handled();
            return onRequestFind?.(true);
          case ".":
            handled();
            return exec("superscript");
          case ",":
            handled();
            return exec("subscript");
          case "enter":
            handled();
            return exec("pageBreak");
        }
      },
      [history, exec, change, native, undo, redo, onRequestLink, onRequestFind],
    );

    // ---------- source (Markdown) view ----------

    const toggleSource = useCallback(() => {
      const root = editorRef.current;
      if (!root) return;
      if (showSourceRef.current) {
        const md = textareaRef.current?.value ?? markdown;
        history.record();
        root.innerHTML = markdownToHtml(md);
        tidy();
        saveNow();
        setShowSource(false);
        showSourceRef.current = false;
        root.focus();
      } else {
        saveNow();
        setMarkdown(htmlToMarkdown(root.innerHTML));
        setShowSource(true);
        showSourceRef.current = true;
      }
      emitState();
    }, [markdown, history, tidy, saveNow, emitState]);

    useImperativeHandle(
      ref,
      (): EditorApi => ({
        exec,
        setBlockStyle: (style) =>
          change((root) =>
            keepingSelection(() => setBlockStyle(selectedBlocks(root), style)),
          ),
        setFontFamily: (family) => change(() => native("fontName", family)),
        setFontSize: (pt) =>
          change(() => {
            pendingSizeRef.current = pt;
            native("fontSize", "7");
          }),
        setColor: (color) =>
          change(() => native("foreColor", color ?? "#202124", true)),
        setHighlight: (color) =>
          change(() => native("hiliteColor", color ?? "transparent", true)),
        setLineHeight: (value) =>
          change((root) => setLineHeight(selectedBlocks(root), value)),
        setListStyle: (kind, style) =>
          change((root) => {
            const tag = kind === "ol" ? "OL" : "UL";
            const isKind = (b: HTMLElement) =>
              b.tagName === "LI" &&
              b.parentElement?.tagName === tag &&
              !b.parentElement.classList.contains("task-list");
            if (!selectedBlocks(root).every(isKind)) list(root, kind);
            for (const b of selectedBlocks(root))
              if (isKind(b)) setListStyleOf(b.parentElement!, style);
          }),
        restartNumbering: () =>
          change((root) => {
            const li = itemAtCaret(root);
            if (li?.parentElement?.tagName === "OL")
              restructure(() => void restartNumbering(li));
          }),
        continueNumbering: () => {
          let done = false;
          change((root) => {
            const li = itemAtCaret(root);
            if (li?.parentElement?.tagName === "OL")
              done = continueNumbering(li.parentElement);
          });
          return done;
        },
        setNumberingValue: (value) =>
          change((root) => {
            const li = itemAtCaret(root);
            if (li?.parentElement?.tagName === "OL")
              restructure(() => void setNumberingValue(li, value));
          }),
        linkAtSelection: () => {
          restoreSelection();
          const sel = document.getSelection();
          const el =
            sel?.anchorNode?.nodeType === 1
              ? (sel.anchorNode as HTMLElement)
              : (sel?.anchorNode?.parentElement ?? null);
          const link = el?.closest("a");
          if (link && editorRef.current?.contains(link))
            return {
              text: link.textContent ?? "",
              url: link.getAttribute("href") ?? "",
            };
          return { text: sel?.toString() ?? "", url: "" };
        },
        setLink: (url, text) =>
          change((root) => {
            const sel = document.getSelection();
            const el =
              sel?.anchorNode?.nodeType === 1
                ? (sel.anchorNode as HTMLElement)
                : (sel?.anchorNode?.parentElement ?? null);
            const existing = el?.closest("a");
            if (existing && root.contains(existing)) {
              existing.setAttribute("href", url);
              if (text && text !== existing.textContent)
                existing.textContent = text;
              return;
            }
            if (sel && !sel.isCollapsed) {
              native("createLink", url);
            } else if (sel?.rangeCount) {
              const a = document.createElement("a");
              a.href = url;
              a.textContent = text || url;
              const r = sel.getRangeAt(0);
              r.insertNode(a);
              r.setStartAfter(a);
              r.collapse(true);
              sel.removeAllRanges();
              sel.addRange(r);
            }
            for (const a of Array.from(root.querySelectorAll(`a[href]`))) {
              a.setAttribute("target", "_blank");
              a.setAttribute("rel", "noopener noreferrer");
            }
          }),
        removeLink: () =>
          change((root) => {
            const sel = document.getSelection();
            const el = sel?.anchorNode?.parentElement;
            const link = el?.closest("a");
            if (sel?.isCollapsed && link && root.contains(link)) {
              const r = document.createRange();
              r.selectNodeContents(link);
              sel.removeAllRanges();
              sel.addRange(r);
            }
            native("unlink");
          }),
        insertHtml: (html) => change(() => insertAtSelection(html)),
        insertImageFiles,
        insertTable: (rows, cols) =>
          change((root) => {
            // a table goes between paragraphs, not inside one
            const tpl = document.createElement("template");
            tpl.innerHTML = tableHtml(rows, cols);
            const table = tpl.content.querySelector("table")!;
            const block = blockOf(
              root,
              document.getSelection()?.anchorNode ?? null,
            );
            const top =
              block &&
              /^(P|H[1-6]|DIV|PRE)$/.test(block.tagName) &&
              block.parentElement === root
                ? block
                : null;
            if (top && !top.textContent && !top.querySelector("img"))
              top.replaceWith(tpl.content);
            else if (top) top.after(tpl.content);
            else insertAtSelection(tpl.innerHTML);
            caretInto(table.isConnected ? table.querySelector("td") : null);
          }),
        insertToc: () =>
          change((root) => {
            // A table of contents goes between paragraphs, not inside one
            const block = blockOf(
              root,
              document.getSelection()?.anchorNode ?? null,
            );
            let top: Element | null = block;
            while (top && top.parentElement !== root) top = top.parentElement;
            const tpl = document.createElement("template");
            tpl.innerHTML = tocHtml(root);
            const toc = tpl.content.firstElementChild!;
            if (top && !top.textContent && !top.querySelector("img"))
              top.replaceWith(toc);
            else if (top) top.before(toc);
            else root.prepend(toc);
            // Somewhere to type after it
            if (!toc.nextElementSibling) toc.after(emptyParagraph(document));
            caretInto(toc.nextElementSibling as HTMLElement);
          }),
        table: tableCommand,
        insertImage: (src, alt = "") =>
          change(() => {
            const img = document.createElement("img");
            img.src = src;
            img.alt = alt;
            insertAtSelection(img.outerHTML);
          }),
        undo,
        redo,
        toggleSource,
        focus: () => restoreSelection(),
        root: () => editorRef.current,
        change,
        remoteChange: (fn) => {
          const root = editorRef.current;
          if (!root || showSourceRef.current) return;
          fn(root);
          tidy();
          history.clear();
          scheduleSave();
          emitState();
        },
        restoreSelection,
        flush: () => {
          if (saveTimer.current) saveNow();
        },
      }),
      [
        exec,
        change,
        tidy,
        history,
        scheduleSave,
        emitState,
        native,
        undo,
        redo,
        toggleSource,
        restoreSelection,
        saveNow,
      ],
    );

    // The active comment's text stands out; resolved ones aren't marked
    const commentHighlights = (() => {
      const root = editorRef.current;
      if (!root) return "";
      void commentsVersion;
      const rule = (id: string) =>
        `.wysiwyg-editor span.${ANCHOR_CLASS}[data-comment="${id}"]`;
      return readThreads(root)
        .map((t) =>
          t.resolved
            ? `${rule(t.id)}{background:none;border-bottom:none}`
            : t.id === activeComment
              ? `${rule(t.id)}{background:rgba(251,188,4,.55)}`
              : "",
        )
        .join("");
    })();

    return (
      <div className="document-editor-container">
        {showSource && (
          <div className="editor-source-mode">
            <textarea
              ref={textareaRef}
              className="markdown-textarea"
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
              placeholder="Write in Markdown..."
              spellCheck
            />
          </div>
        )}
        <div
          ref={scrollRef}
          className="doc-scroll"
          style={showSource ? { display: "none" } : undefined}
        >
          <div className="doc-row">
            <style>{commentHighlights}</style>
            <div
              className={`doc-page${zoom !== 100 ? " zoomed" : ""}`}
              style={
                {
                  ...pageStyle(pageSetup),
                  ...(zoom !== 100 ? { zoom: zoom / 100 } : {}),
                } as React.CSSProperties
              }
            >
              <HeaderFooterBand
                band="header"
                onEdit={() => onRequestHeaderFooter?.()}
              />
              <div
                ref={editorRef}
                className="wysiwyg-editor"
                contentEditable
                spellCheck
                role="textbox"
                aria-multiline="true"
                aria-label="Document"
                onInput={handleInput}
                onPaste={handlePaste}
                onDragOver={handleDragOver}
                onDrop={handleDrop}
                onKeyDown={handleKeyDown}
                onMouseDown={handleMouseDown}
                onClick={handleClick}
                onBlur={() => history.breakTyping()}
                suppressContentEditableWarning
                data-placeholder="Start writing your document..."
              />
              <HeaderFooterBand
                band="footer"
                onEdit={() => onRequestHeaderFooter?.()}
              />
            </div>
            <CommentsPanel
              root={editorRef.current}
              version={commentsVersion}
              activeId={activeComment}
              newId={newComment}
              onActivate={setActiveComment}
              change={change}
              onNewDone={() => setNewComment(null)}
            />
          </div>
        </div>
      </div>
    );
  },
);
