import React, { useEffect, useRef, useState } from "react";
import { Pencil, Tag, Trash2, X } from "lucide-react";
import {
  defineName,
  deleteName,
  getNames,
  goTo,
  parseReference,
  updateName,
} from "../engine/nameOps";
import { rangeAddress, sheetRef } from "../engine/names";
import { selection } from "../engine/selection";
import { store } from "../engine/store";
import "./SheetMenus.css";
import "./NameBox.css";

/** "Sheet1!A1:B3", or "A1:B3" while there is one tab. */
function referenceText(sheetName: string, address: string): string {
  return store.getWorkbook().sheets.length > 1
    ? `${sheetRef(sheetName)}!${address}`
    : address;
}

/**
 * Data > Named ranges, like Excel's Name Manager and Google Sheets' named
 * ranges panel: every name with its range, to add, change, delete or go to.
 */
export function NamedRangesDialog({ onClose }: { onClose: () => void }) {
  const [, forceUpdate] = useState({});
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [rangeText, setRangeText] = useState(() =>
    referenceText(
      store.getActiveSheet().name,
      rangeAddress(selection.getEffectiveRange()),
    ),
  );
  const [error, setError] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);
  useEffect(() => store.subscribe(() => forceUpdate({})), []);

  const names = getNames();

  const reset = () => {
    setEditing(null);
    setName("");
    setRangeText(
      referenceText(
        store.getActiveSheet().name,
        rangeAddress(selection.getEffectiveRange()),
      ),
    );
    setError("");
    nameRef.current?.focus();
  };

  const save = () => {
    const ref = parseReference(rangeText);
    if (!ref) {
      setError("Enter a range, like A2:A20 or Data!B2:B13.");
      return;
    }
    const message = editing
      ? updateName(editing, name, ref.range, ref.sheetId)
      : defineName(name, ref.range, ref.sheetId);
    if (message) {
      setError(message);
      return;
    }
    reset();
  };

  return (
    <div className="sort-dialog-backdrop" onMouseDown={onClose}>
      <div
        className="sort-dialog named-ranges-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="named-ranges-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) save();
        }}
      >
        <div className="sort-dialog-header">
          <h2 id="named-ranges-title">Named ranges</h2>
          <button
            className="sort-dialog-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {names.length ? (
          <ul className="named-ranges-list">
            {names.map((n) => (
              <li
                key={n.name}
                className={editing === n.name ? "is-editing" : undefined}
              >
                <button
                  className="named-ranges-go"
                  title="Go to this range"
                  onClick={() => {
                    goTo(n.sheetId, n.range);
                    onClose();
                  }}
                >
                  <Tag size={14} />
                  <span className="name-box-item-name">{n.name}</span>
                  <span className="name-box-item-range">
                    {referenceText(n.sheetName, rangeAddress(n.range))}
                  </span>
                </button>
                <button
                  className="sort-dialog-remove"
                  aria-label={`Edit ${n.name}`}
                  title="Edit"
                  onClick={() => {
                    setEditing(n.name);
                    setName(n.name);
                    setRangeText(
                      referenceText(n.sheetName, rangeAddress(n.range)),
                    );
                    setError("");
                    nameRef.current?.focus();
                  }}
                >
                  <Pencil size={14} />
                </button>
                <button
                  className="sort-dialog-remove"
                  aria-label={`Delete ${n.name}`}
                  title="Delete"
                  onClick={() => {
                    deleteName(n.name);
                    if (editing === n.name) reset();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="named-ranges-empty">
            Name a range to use it in formulas: =SUM(Sales) instead of
            =SUM(B2:B13).
          </p>
        )}

        <div className="named-ranges-form">
          <label className="validation-field">
            {editing ? `Edit "${editing}"` : "New named range"}
            <input
              ref={nameRef}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
              placeholder="e.g. Sales"
              spellCheck={false}
            />
          </label>
          <label className="validation-field">
            Range
            <input
              value={rangeText}
              onChange={(e) => {
                setRangeText(e.target.value);
                setError("");
              }}
              placeholder="e.g. B2:B13"
              spellCheck={false}
            />
          </label>
        </div>

        {error && (
          <div className="validation-error" role="alert">
            {error}
          </div>
        )}

        <div className="sort-dialog-actions">
          {editing && (
            <button className="sort-dialog-button" onClick={reset}>
              Cancel edit
            </button>
          )}
          <button className="sort-dialog-button" onClick={onClose}>
            Done
          </button>
          <button className="sort-dialog-button primary" onClick={save}>
            {editing ? "Save" : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}
