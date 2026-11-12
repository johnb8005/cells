import React, { useEffect, useRef, useState } from "react";
import { cellAddressToString } from "../engine/types";
import { getNote, setNote } from "../engine/noteOps";
import "./CellNote.css";

const WIDTH = 220;

/** Keep a note beside its cell but inside the grid. */
function place(x: number, y: number, el: HTMLElement | null) {
  const parent = el?.parentElement;
  const maxX = parent ? parent.clientWidth - WIDTH - 8 : x;
  return { left: Math.max(4, Math.min(x, maxX)), top: Math.max(4, y) };
}

/** The note of the cell under the pointer (read only). */
export function NoteBubble({
  text,
  x,
  y,
}: {
  text: string;
  x: number;
  y: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => setPos(place(x, y, ref.current)), [x, y]);
  return (
    <div
      ref={ref}
      className="cell-note"
      role="tooltip"
      style={{ ...pos, width: WIDTH }}
    >
      {text}
    </div>
  );
}

/**
 * A cell's note open for editing, like Excel's and Google Sheets' notes:
 * it saves when you click away or press Escape; emptying it deletes it.
 */
export function NoteEditorPopup({
  row,
  col,
  x,
  y,
  onClose,
}: {
  row: number;
  col: number;
  x: number;
  y: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(() => getNote(row, col) ?? "");
  const textNow = useRef(text);
  textNow.current = text;
  // The grid redraws often: keep the effect below from re-running on it
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [pos, setPos] = useState({ left: x, top: y });
  useEffect(() => setPos(place(x, y, ref.current)), [x, y]);

  useEffect(() => {
    const area = textRef.current;
    area?.focus();
    area?.setSelectionRange(area.value.length, area.value.length);
    const save = () => {
      setNote(row, col, textNow.current);
      closeRef.current();
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) save();
    };
    // After the click that opened the note has finished
    const timer = setTimeout(() =>
      document.addEventListener("mousedown", handleMouseDown),
    );
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [row, col]);

  return (
    <div
      ref={ref}
      className="cell-note cell-note-editing"
      role="dialog"
      aria-label={`Note on ${cellAddressToString(row, col)}`}
      style={{ ...pos, width: WIDTH }}
      // Keys typed here must not reach the grid's shortcuts
      onKeyDown={(e) => {
        e.stopPropagation();
        if (
          e.key === "Escape" ||
          (e.key === "Enter" && (e.ctrlKey || e.metaKey))
        ) {
          e.preventDefault();
          setNote(row, col, text);
          onClose();
        }
      }}
    >
      <textarea
        ref={textRef}
        value={text}
        rows={4}
        placeholder="Add a note"
        aria-label="Note"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="cell-note-actions">
        <span>{cellAddressToString(row, col)}</span>
        {getNote(row, col) && (
          <button
            onClick={() => {
              setNote(row, col, "");
              onClose();
            }}
          >
            Delete
          </button>
        )}
        <button
          className="primary"
          onClick={() => {
            setNote(row, col, text);
            onClose();
          }}
        >
          Done
        </button>
      </div>
    </div>
  );
}
