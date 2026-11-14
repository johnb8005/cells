import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Tag } from "lucide-react";
import { selection } from "../engine/selection";
import { store } from "../engine/store";
import { getNames, goTo, nameBoxEnter, nameOfRange } from "../engine/nameOps";
import { rangeAddress } from "../engine/names";
import "./NameBox.css";

const focusGrid = () =>
  document.querySelector<HTMLCanvasElement>("canvas.canvas-grid")?.focus();

/**
 * The Name Box left of the formula bar, like Excel's: shows the selected
 * cell or range (or its name), and takes a name or an address. Enter goes
 * there, or names the selection when the text is a new name. The arrow
 * lists the workbook's named ranges.
 */
export function NameBox({ highlight = "" }: { highlight?: string }) {
  const [, forceUpdate] = useState({});
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => forceUpdate({});
    const unsubSelection = selection.subscribe(update);
    const unsubStore = store.subscribe(update);
    return () => {
      unsubSelection();
      unsubStore();
    };
  }, []);

  useEffect(() => {
    if (!listOpen && !error) return;
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) {
        setListOpen(false);
        setError("");
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [listOpen, error]);

  const range = selection.getEffectiveRange();
  const shown = nameOfRange(range) ?? rangeAddress(range);
  const names = listOpen ? getNames() : [];
  const multipleTabs = store.getWorkbook().sheets.length > 1;

  const startEditing = () => {
    setText(shown);
    setEditing(true);
    setListOpen(false);
  };

  const submit = () => {
    const message = nameBoxEnter(text);
    if (message) {
      setError(message);
      inputRef.current?.select();
      return;
    }
    setError("");
    setEditing(false);
    focusGrid();
  };

  return (
    <div className="name-box" ref={boxRef}>
      <div className={`formula-bar-address name-box-field ${highlight}`}>
        {editing ? (
          <input
            ref={inputRef}
            className="name-box-input"
            aria-label="Name Box"
            value={text}
            spellCheck={false}
            autoFocus
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              setText(e.target.value);
              setError("");
            }}
            onBlur={() => {
              if (!error) setEditing(false);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              } else if (e.key === "Escape") {
                setError("");
                setEditing(false);
                focusGrid();
              }
            }}
          />
        ) : (
          <button
            className="name-box-value"
            title="Name Box: type a cell, a range or a name. A new name names the selected cells."
            onClick={startEditing}
          >
            {shown}
          </button>
        )}
        <button
          className="name-box-arrow"
          aria-label="Named ranges"
          title="Named ranges"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setEditing(false);
            setError("");
            setListOpen(!listOpen);
          }}
        >
          <ChevronDown size={12} />
        </button>
      </div>
      {error && (
        <div className="name-box-popup name-box-error" role="alert">
          {error}
        </div>
      )}
      {listOpen && (
        <div className="name-box-popup name-box-list" role="listbox">
          {names.length ? (
            names.map((n) => (
              <button
                key={n.name}
                role="option"
                aria-selected={false}
                className="name-box-item"
                onClick={() => {
                  goTo(n.sheetId, n.range);
                  setListOpen(false);
                  focusGrid();
                }}
              >
                <Tag size={13} />
                <span className="name-box-item-name">{n.name}</span>
                <span className="name-box-item-range">
                  {multipleTabs ? `${n.sheetName}!` : ""}
                  {rangeAddress(n.range)}
                </span>
              </button>
            ))
          ) : (
            <div className="name-box-empty">
              No named ranges yet. Select cells, type a name here and press
              Enter.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
