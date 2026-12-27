import React, { useEffect, useMemo, useRef, useState } from "react";
import { Printer, X } from "lucide-react";
import {
  DEFAULT_PRINT_OPTIONS,
  type PrintOptions,
  buildPrintHtml,
  sheetPrintOptions,
} from "../engine/print";
import { selection } from "../engine/selection";
import { store } from "../engine/store";
import "./SheetMenus.css";
import "./PrintDialog.css";

const isMac =
  typeof navigator !== "undefined" &&
  navigator.platform.toUpperCase().includes("MAC");
export const PRINT_SHORTCUT = isMac ? "⌘P" : "Ctrl+P";

const OPTIONS_KEY = "cells-print-options";

/** File > Print is open (Ctrl+P, the File menu). */
class PrintDialogState {
  open = false;
  private listeners = new Set<() => void>();
  show() {
    this.open = true;
    this.listeners.forEach((l) => l());
  }
  close() {
    this.open = false;
    this.listeners.forEach((l) => l());
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const printDialog = new PrintDialogState();

function savedOptions(): PrintOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "null");
    // A sheet laid out in Excel prints that way: its paper, orientation,
    // and scale to fit or percentage
    return sheetPrintOptions(store.getActiveSheet().pageSetup, {
      ...DEFAULT_PRINT_OPTIONS,
      ...saved,
      area: "sheet",
    });
  } catch {
    return DEFAULT_PRINT_OPTIONS;
  }
}

/** Print `html` from a hidden frame (the browser's dialog, or Save as PDF). */
function printHtml(html: string): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return;
    const done = () => setTimeout(() => frame.remove(), 500);
    win.addEventListener("afterprint", done);
    win.focus();
    win.print();
    // Browsers whose print() returns right away still get cleaned up
    setTimeout(done, 60_000);
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

/**
 * File > Print, like Excel's: what to print, the paper and orientation,
 * fit to the page width, gridlines and headings, with a preview.
 */
export function PrintDialog({ onClose }: { onClose: () => void }) {
  const [options, setOptions] = useState<PrintOptions>(() => {
    const o = savedOptions();
    // A selected range prints by default, like Excel's "Print selection"
    const r = selection.getEffectiveRange();
    const single = r.start.row === r.end.row && r.start.col === r.end.col;
    return { ...o, area: single ? "sheet" : "selection" };
  });
  const set = <K extends keyof PrintOptions>(key: K, value: PrintOptions[K]) =>
    setOptions((o) => ({ ...o, [key]: value }));
  const html = useMemo(() => buildPrintHtml(options), [options]);
  const printRef = useRef<HTMLButtonElement>(null);
  useEffect(() => printRef.current?.focus(), []);

  const print = () => {
    if (!html) return;
    try {
      const { area: _area, ...keep } = options;
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(keep));
    } catch {
      /* private mode */
    }
    onClose();
    printHtml(html);
  };

  // The preview: one page at a fixed size, its margins as padding
  const landscape = options.orientation === "landscape";
  const paper =
    options.paper === "letter" ? { w: 21.59, h: 27.94 } : { w: 21, h: 29.7 };
  const pageW = ((landscape ? paper.h : paper.w) * 96) / 2.54;
  const pageH = ((landscape ? paper.w : paper.h) * 96) / 2.54;
  const previewScale = Math.min(300 / pageW, 360 / pageH);
  const previewHtml = html?.replace(
    "</style>",
    "body { padding: 1.5cm; box-sizing: border-box; } html { overflow: hidden; }</style>",
  );

  return (
    <div className="sort-dialog-backdrop" onMouseDown={onClose}>
      <div
        className="sort-dialog print-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="sort-dialog-header">
          <h2 id="print-dialog-title">Print · {store.getActiveSheet().name}</h2>
          <button
            className="sort-dialog-close"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="print-body">
          <div className="print-options">
            <label className="validation-field">
              Print
              <select
                value={options.area}
                onChange={(e) =>
                  set("area", e.target.value as PrintOptions["area"])
                }
              >
                <option value="sheet">Current sheet</option>
                <option value="selection">Selected cells</option>
              </select>
            </label>
            <label className="validation-field">
              Paper size
              <select
                value={options.paper}
                onChange={(e) =>
                  set("paper", e.target.value as PrintOptions["paper"])
                }
              >
                <option value="a4">A4</option>
                <option value="letter">Letter</option>
              </select>
            </label>
            <label className="validation-field">
              Orientation
              <select
                value={options.orientation}
                onChange={(e) =>
                  set(
                    "orientation",
                    e.target.value as PrintOptions["orientation"],
                  )
                }
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
            <label className="sort-dialog-check">
              <input
                type="checkbox"
                checked={options.fitWidth}
                onChange={(e) => set("fitWidth", e.target.checked)}
              />
              Fit to page width
            </label>
            <label className="sort-dialog-check">
              <input
                type="checkbox"
                checked={options.gridlines}
                onChange={(e) => set("gridlines", e.target.checked)}
              />
              Gridlines
            </label>
            <label className="sort-dialog-check">
              <input
                type="checkbox"
                checked={options.headings}
                onChange={(e) => set("headings", e.target.checked)}
              />
              Row and column headings
            </label>
          </div>
          <div className="print-preview" aria-label="Preview">
            {previewHtml ? (
              <div
                className="print-preview-page"
                style={{
                  width: pageW * previewScale,
                  height: pageH * previewScale,
                }}
              >
                <iframe
                  title="Print preview"
                  srcDoc={previewHtml}
                  tabIndex={-1}
                  style={{
                    width: pageW,
                    height: pageH,
                    transform: `scale(${previewScale})`,
                  }}
                />
              </div>
            ) : (
              <p className="print-empty">Nothing to print on this sheet.</p>
            )}
          </div>
        </div>
        <div className="sort-dialog-actions">
          <button className="sort-dialog-button" onClick={onClose}>
            Cancel
          </button>
          <button
            ref={printRef}
            className="sort-dialog-button primary"
            onClick={print}
            disabled={!html}
          >
            <Printer size={14} /> Print
          </button>
        </div>
      </div>
    </div>
  );
}
