import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Replace, X } from "lucide-react";
import { store } from "../engine/store";
import { selection } from "../engine/selection";
import {
  type FindMatch,
  type FindQuery,
  type FindScope,
  findMatches,
  findPanel,
  goToMatch,
  nextMatch,
  replaceAll,
  replaceMatch,
} from "../engine/findOps";
import type { FindOptions } from "../engine/findReplace";
import { normalizeRange } from "../engine/cellOps";
import { cellAddressToString } from "../engine/types";
import "@desk/shell/FindReplace.css";

const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC");
export const FIND_SHORTCUT = isMac ? "⌘F" : "Ctrl+F";
export const REPLACE_SHORTCUT = isMac ? "⌘⇧H" : "Ctrl+H";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Find (Ctrl+F) and Find and replace (Ctrl+H), Google Sheets style: a
 * panel over the top right of the grid. Matches are highlighted, Enter and
 * Shift+Enter step through them, Replace / Replace all are undoable.
 */
export function FindReplace() {
  const [, setPanelVersion] = useState(0);
  const [storeVersion, setStoreVersion] = useState(0);
  const [text, setText] = useState("");
  const [replacement, setReplacement] = useState("");
  const [options, setOptions] = useState<FindOptions>({});
  const [scope, setScope] = useState<FindScope>("all");
  const [range, setRange] = useState<{
    sheetId: string;
    range: FindQuery["range"];
  }>();
  const [status, setStatus] = useState("");
  const findRef = useRef<HTMLInputElement>(null);

  useEffect(() => findPanel.subscribe(() => setPanelVersion((v) => v + 1)), []);
  // Ctrl+F / Ctrl+H (again) puts the cursor in the search field
  const focusRequest = findPanel.focusRequest;
  useEffect(() => {
    if (!findPanel.open) return;
    findRef.current?.focus();
    findRef.current?.select();
  }, [focusRequest]);
  useEffect(() => store.subscribe(() => setStoreVersion((v) => v + 1)), []);
  // Esc closes the panel even when focus has left it (after Replace all)
  useEffect(() => {
    if (!findPanel.open) return;
    const onKey = (e: KeyboardEvent) => {
      const editing =
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLInputElement &&
          !e.target.closest(".find-panel"));
      if (e.key === "Escape" && !editing) findPanel.close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [findPanel.open]);

  const open = findPanel.open;
  const query: FindQuery = useMemo(
    () => ({
      text,
      options,
      scope,
      range: range?.range,
      rangeSheetId: range?.sheetId,
    }),
    [text, options, scope, range],
  );
  const matches = useMemo(
    () => (open ? findMatches(query) : []),
    // Contents change with the store
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, query, storeVersion],
  );

  useEffect(() => {
    if (open) findPanel.setHighlights(matches);
  }, [open, matches]);

  useEffect(() => setStatus(""), [text, options, scope]);

  if (!open) return null;

  const active = selection.getActiveCell();
  const activeSheet = store.getWorkbook().activeSheetId;
  const currentIndex = matches.findIndex(
    (m) =>
      m.sheetId === activeSheet && m.row === active.row && m.col === active.col,
  );
  const current: FindMatch | undefined = matches[currentIndex];

  const step = (forward: boolean) => {
    const match = nextMatch(matches, forward);
    if (match) goToMatch(match);
    else setStatus(text ? "No results" : "");
    setStoreVersion((v) => v + 1);
  };

  const replaceOne = () => {
    // Replace the selected match, then move on (or go to the first one)
    if (!current) return step(true);
    replaceMatch(query, current, replacement);
    const rest = findMatches(query);
    const next = nextMatch(rest, true);
    if (next) goToMatch(next);
  };

  const doReplaceAll = () => {
    const count = replaceAll(query, replacement);
    setStatus(
      count === 0
        ? "Nothing to replace"
        : `Replaced ${plural(count, "cell")} (undo with ${isMac ? "⌘Z" : "Ctrl+Z"})`,
    );
  };

  const setOption = (key: keyof FindOptions, value: boolean) =>
    setOptions((prev) => ({ ...prev, [key]: value }));

  const chooseScope = (value: FindScope) => {
    setScope(value);
    if (value === "range") {
      setRange({
        sheetId: store.getWorkbook().activeSheetId,
        range: selection.getEffectiveRange(),
      });
    }
  };

  const rangeLabel = (() => {
    if (!range?.range) return "Selected range";
    const { minRow, maxRow, minCol, maxCol } = normalizeRange(range.range);
    return `Range ${cellAddressToString(minRow, minCol)}:${cellAddressToString(
      Math.min(maxRow, 9999),
      Math.min(maxCol, 999),
    )}`;
  })();

  const count = text
    ? matches.length === 0
      ? "0 results"
      : currentIndex >= 0
        ? `${currentIndex + 1} of ${matches.length}`
        : plural(matches.length, "result")
    : "";

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      findPanel.close();
    } else if (e.key === "Enter" && e.target === findRef.current) {
      e.preventDefault();
      step(!e.shiftKey);
    }
  };

  return (
    <div
      className={`find-panel${findPanel.showReplace ? " expanded" : ""}`}
      role="dialog"
      aria-label={findPanel.showReplace ? "Find and replace" : "Find"}
      onKeyDown={handleKey}
    >
      <div className="find-row">
        <input
          ref={findRef}
          className="find-input"
          placeholder="Find in sheet"
          aria-label="Find"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        <span className="find-count" aria-live="polite">
          {count}
        </span>
        <button
          className="find-icon-button"
          title="Previous (Shift+Enter)"
          aria-label="Previous match"
          disabled={matches.length === 0}
          onClick={() => step(false)}
        >
          <ChevronUp size={16} />
        </button>
        <button
          className="find-icon-button"
          title="Next (Enter)"
          aria-label="Next match"
          disabled={matches.length === 0}
          onClick={() => step(true)}
        >
          <ChevronDown size={16} />
        </button>
        <button
          className={`find-icon-button${findPanel.showReplace ? " on" : ""}`}
          title={`Find and replace (${REPLACE_SHORTCUT})`}
          aria-label="Show replace"
          aria-pressed={findPanel.showReplace}
          onClick={() => findPanel.toggleReplace()}
        >
          <Replace size={16} />
        </button>
        <button
          className="find-icon-button"
          title="Close (Esc)"
          aria-label="Close"
          onClick={() => findPanel.close()}
        >
          <X size={16} />
        </button>
      </div>

      {findPanel.showReplace && (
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
          <label className="find-field">
            <span>Search</span>
            <select
              value={scope}
              onChange={(e) => chooseScope(e.target.value as FindScope)}
            >
              <option value="all">All sheets</option>
              <option value="sheet">This sheet</option>
              <option value="range">{rangeLabel}</option>
            </select>
          </label>
          <div className="find-options">
            <label>
              <input
                type="checkbox"
                checked={!!options.matchCase}
                onChange={(e) => setOption("matchCase", e.target.checked)}
              />
              Match case
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!options.entireCell}
                onChange={(e) => setOption("entireCell", e.target.checked)}
              />
              Match entire cell contents
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!options.regex}
                onChange={(e) => setOption("regex", e.target.checked)}
              />
              Search using regular expressions
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!options.formulas}
                onChange={(e) => setOption("formulas", e.target.checked)}
              />
              Also search within formulas
            </label>
          </div>
          <div className="find-actions">
            <span className="find-status" aria-live="polite">
              {status}
            </span>
            <button
              className="find-button"
              disabled={matches.length === 0}
              onClick={replaceOne}
            >
              Replace
            </button>
            <button
              className="find-button primary"
              disabled={matches.length === 0}
              onClick={doReplaceAll}
            >
              Replace all
            </button>
          </div>
        </>
      )}
      {!findPanel.showReplace && status && (
        <div className="find-status">{status}</div>
      )}
    </div>
  );
}
