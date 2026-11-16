import React, { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Link2, Pencil, Unlink, X } from "lucide-react";
import {
  cellText,
  linkAt,
  openLink,
  parseLinkInput,
  removeLinks,
  setLink,
} from "../engine/linkOps";
import { isInternalLink, linkLabel } from "../engine/links";
import { cellAddressToString } from "../engine/types";
import "./SheetMenus.css";
import "./CellLink.css";

const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC");
export const LINK_SHORTCUT = isMac ? "⌘K" : "Ctrl+K";

/** Which cell's link dialog is open (Ctrl+K, right-click, the toolbar). */
class LinkDialogState {
  cell: { row: number; col: number } | null = null;
  private listeners = new Set<() => void>();
  open(row: number, col: number) {
    this.cell = { row, col };
    this.listeners.forEach((l) => l());
  }
  close() {
    this.cell = null;
    this.listeners.forEach((l) => l());
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const linkDialog = new LinkDialogState();

/** Shown in the dialog's address field: "#Data!B2" as "Data!B2". */
const editable = (link: string) =>
  isInternalLink(link) ? link.slice(1) : link.replace(/^mailto:/i, "");

/**
 * Insert > Link, like Excel's and Google Sheets': the text the cell shows
 * and where it goes (a web page, an email address, a cell or a named range).
 */
export function LinkDialog({
  row,
  col,
  onClose,
}: {
  row: number;
  col: number;
  onClose: () => void;
}) {
  const existing = linkAt(row, col);
  const [text, setText] = useState(() => cellText(row, col));
  const [address, setAddress] = useState(() =>
    existing ? editable(existing) : "",
  );
  const [error, setError] = useState("");
  const addressRef = useRef<HTMLInputElement>(null);
  useEffect(() => addressRef.current?.focus(), []);

  const save = () => {
    const link = parseLinkInput(address);
    if (typeof link !== "string") {
      setError(link.error);
      return;
    }
    setLink(row, col, link, text);
    onClose();
  };

  return (
    <div className="sort-dialog-backdrop" onMouseDown={onClose}>
      <div
        className="sort-dialog link-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
          if (e.key === "Enter") save();
        }}
      >
        <div className="sort-dialog-header">
          <h2 id="link-dialog-title">
            {existing ? "Edit link" : "Insert link"} ·{" "}
            {cellAddressToString(row, col)}
          </h2>
          <button
            className="sort-dialog-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <label className="validation-field">
          Text
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="The address, if left empty"
          />
        </label>
        <label className="validation-field">
          Link
          <input
            ref={addressRef}
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setError("");
            }}
            placeholder="example.com, name@example.com, Sheet2!A1 or a named range"
            spellCheck={false}
          />
        </label>
        {error && (
          <div className="validation-error" role="alert">
            {error}
          </div>
        )}
        <div className="sort-dialog-actions">
          {existing && (
            <button
              className="sort-dialog-button validation-remove"
              onClick={() => {
                removeLinks({ start: { row, col }, end: { row, col } });
                onClose();
              }}
            >
              Remove link
            </button>
          )}
          <button className="sort-dialog-button" onClick={onClose}>
            Cancel
          </button>
          <button className="sort-dialog-button primary" onClick={save}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The link of the selected cell, like Google Sheets' link preview: open it,
 * copy it, edit it or remove it.
 */
export function LinkChip({
  row,
  col,
  link,
  x,
  y,
}: {
  row: number;
  col: number;
  link: string;
  x: number;
  y: number;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div
      className="cell-link-chip"
      style={{ left: Math.max(4, x), top: y }}
      // Keep the grid focused (the chip shows while it is)
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Link2 size={14} />
      <button
        className="cell-link-target"
        title={isInternalLink(link) ? "Go to" : "Open in a new tab"}
        onClick={() => openLink(link)}
      >
        {isInternalLink(link) ? link.slice(1) : linkLabel(link)}
        {!isInternalLink(link) && <ExternalLink size={12} />}
      </button>
      <button
        className="cell-link-icon"
        aria-label="Copy link"
        title={copied ? "Copied" : "Copy link"}
        onClick={() => {
          navigator.clipboard?.writeText(link).then(
            () => setCopied(true),
            () => {},
          );
        }}
      >
        <Copy size={14} />
      </button>
      <button
        className="cell-link-icon"
        aria-label="Edit link"
        title={`Edit link (${LINK_SHORTCUT})`}
        onClick={() => linkDialog.open(row, col)}
      >
        <Pencil size={14} />
      </button>
      <button
        className="cell-link-icon"
        aria-label="Remove link"
        title="Remove link"
        onClick={() => removeLinks({ start: { row, col }, end: { row, col } })}
      >
        <Unlink size={14} />
      </button>
    </div>
  );
}
