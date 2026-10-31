import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronDown, ChevronUp, Replace, X } from "lucide-react";
import type { EditorApi } from "./DocumentEditor";
import {
  type FindOptions,
  type TextMatch,
  buildIndex,
  findInText,
  matchRange,
  replaceAll,
  replaceRange,
  replacementFor,
} from "./editor/find";
import "../components/FindReplace.css";
import "./FindBar.css";

interface FindBarProps {
  editor: EditorApi;
  replace: boolean;
  /** Changes each time Ctrl+F / Ctrl+H is pressed, to refocus the field. */
  focusRequest: number;
  onToggleReplace: () => void;
  onClose: () => void;
}

const supportsHighlights = typeof CSS !== "undefined" && "highlights" in CSS;

function setHighlights(all: Range[], current: Range | null) {
  if (!supportsHighlights) return;
  const H = (window as any).Highlight;
  const registry = (CSS as any).highlights as Map<string, unknown>;
  registry.set("find-match", new H(...all));
  if (current) registry.set("find-current", new H(current));
  else registry.delete("find-current");
}

function clearHighlights() {
  if (!supportsHighlights) return;
  const registry = (CSS as any).highlights as Map<string, unknown>;
  registry.delete("find-match");
  registry.delete("find-current");
}

/**
 * Find (Ctrl+F) and Find and replace (Ctrl+H) for a Letters document: a
 * panel at the top right of the page, matches highlighted, Enter and
 * Shift+Enter step through them, Replace / Replace all are undoable.
 */
export function FindBar({
  editor,
  replace,
  focusRequest,
  onToggleReplace,
  onClose,
}: FindBarProps) {
  const [query, setQuery] = useState(() => {
    // start with the selected word, like Word and Google Docs
    const sel = document.getSelection()?.toString() ?? "";
    return sel.includes("\n") ? "" : sel.slice(0, 200);
  });
  const [replacement, setReplacement] = useState("");
  const [options, setOptions] = useState<FindOptions>({});
  const [current, setCurrent] = useState(0);
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState("");
  const findRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    findRef.current?.focus();
    findRef.current?.select();
  }, [focusRequest]);

  // Re-search when the document changes (typing, undo, replace)
  useEffect(() => {
    const root = editor.root();
    if (!root) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setVersion((v) => v + 1));
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [editor]);

  const { matches, ranges } = useMemo(() => {
    const root = editor.root();
    if (!root || !query)
      return { matches: [] as TextMatch[], ranges: [] as Range[] };
    const index = buildIndex(root);
    const found = findInText(index.text, query, options);
    return {
      matches: found,
      ranges: found
        .map((m) => matchRange(index, m))
        .filter((r): r is Range => !!r),
    };
    // version: recompute when the document changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, query, options, version]);

  const index = matches.length ? Math.min(current, matches.length - 1) : -1;
  const currentRange = index >= 0 ? (ranges[index] ?? null) : null;

  useEffect(() => {
    setHighlights(ranges, currentRange);
  }, [ranges, currentRange]);

  useEffect(() => clearHighlights, []);

  // Bring the current match into view
  useEffect(() => {
    if (!currentRange) return;
    const rect = currentRange.getBoundingClientRect();
    const scroller = editor.root()?.closest(".doc-scroll");
    if (!scroller || !rect.height) return;
    const box = scroller.getBoundingClientRect();
    if (rect.top < box.top + 60 || rect.bottom > box.bottom - 40)
      scroller.scrollTop += rect.top - box.top - box.height / 3;
  }, [currentRange, editor]);

  // A new search starts at the first match after the caret
  useEffect(() => {
    setCurrent(0);
    setMessage("");
  }, [query, options]);

  const step = useCallback(
    (delta: number) => {
      if (!matches.length) return;
      setMessage("");
      setCurrent(
        (c) =>
          (Math.min(c, matches.length - 1) + delta + matches.length) %
          matches.length,
      );
    },
    [matches.length],
  );

  const close = useCallback(() => {
    // leave the current match selected, like Google Docs
    clearHighlights();
    const range = currentRange;
    onClose();
    if (range) {
      editor.focus();
      const sel = document.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    } else editor.focus();
  }, [currentRange, editor, onClose]);

  const replaceOne = () => {
    if (!currentRange || index < 0) return;
    const range = currentRange;
    const matched = range.toString();
    editor.change(() => {
      const node = replaceRange(
        range,
        replacementFor(matched, query, replacement, options),
      );
      node.parentNode?.normalize();
    });
    // the next match now has the same position in the list
    setCurrent(index >= matches.length - 1 ? 0 : index);
    setMessage("");
    findRef.current?.focus();
  };

  const replaceEverything = () => {
    let count = 0;
    editor.change((root) => {
      count = replaceAll(root, query, replacement, options);
    });
    setMessage(count === 1 ? "Replaced 1 match" : `Replaced ${count} matches`);
    findRef.current?.focus();
  };

  const toggle = (key: keyof FindOptions) =>
    setOptions((o) => ({ ...o, [key]: !o[key] }));

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (
      e.key === "Enter" &&
      (e.target as HTMLElement) === findRef.current
    ) {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    }
  };

  const count = !query
    ? ""
    : matches.length
      ? `${index + 1} of ${matches.length}`
      : "0 of 0";

  return (
    <div
      className={`find-panel letters-find${replace ? " expanded" : ""}`}
      role="search"
      onKeyDown={onKeyDown}
    >
      <div className="find-row">
        <button
          className={`find-icon-button${replace ? " on" : ""}`}
          title="Replace"
          aria-label="Show replace"
          aria-pressed={replace}
          onClick={onToggleReplace}
        >
          <Replace size={16} />
        </button>
        <input
          ref={findRef}
          className="find-input"
          placeholder="Find in document"
          aria-label="Find"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="find-count" aria-live="polite">
          {count}
        </span>
        <button
          className="find-icon-button"
          title="Previous (Shift+Enter)"
          aria-label="Previous match"
          disabled={!matches.length}
          onClick={() => step(-1)}
        >
          <ChevronUp size={16} />
        </button>
        <button
          className="find-icon-button"
          title="Next (Enter)"
          aria-label="Next match"
          disabled={!matches.length}
          onClick={() => step(1)}
        >
          <ChevronDown size={16} />
        </button>
        <button
          className="find-icon-button"
          title="Close (Esc)"
          aria-label="Close"
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      {replace && (
        <>
          <div className="find-row">
            <input
              className="find-input"
              placeholder="Replace with"
              aria-label="Replace with"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  replaceOne();
                }
              }}
            />
          </div>
          <div className="find-options letters-find-options">
            <label>
              <input
                type="checkbox"
                checked={!!options.matchCase}
                onChange={() => toggle("matchCase")}
              />
              Match case
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!options.wholeWord}
                onChange={() => toggle("wholeWord")}
              />
              Whole words
            </label>
            <label title="Regular expressions; use $1, $2 in the replacement">
              <input
                type="checkbox"
                checked={!!options.regex}
                onChange={() => toggle("regex")}
              />
              Patterns
            </label>
          </div>
          <div className="find-actions">
            <span className="find-status">{message}</span>
            <button
              className="find-button"
              disabled={!matches.length}
              onClick={replaceOne}
            >
              Replace
            </button>
            <button
              className="find-button primary"
              disabled={!matches.length}
              onClick={replaceEverything}
            >
              Replace all
            </button>
          </div>
        </>
      )}
    </div>
  );
}
