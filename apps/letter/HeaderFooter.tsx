import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { PanelTop } from "lucide-react";
import { documentStore } from "./documentStore";
import {
  type Band,
  bandSlots,
  isEmptyHeaderFooter,
  pageNumberText,
  printCss,
  withDefaults,
} from "./editor/headerFooter";
import type {
  HeaderFooter,
  PageNumberAlign,
  PageNumberFormat,
  PageNumberPosition,
} from "./types";
import "./HeaderFooter.css";

function useHeaderFooter(): HeaderFooter | undefined {
  return useSyncExternalStore(
    (listener) => documentStore.subscribe(listener),
    () => documentStore.getDocument().headerFooter,
  );
}

/**
 * The header or footer drawn in the page's top or bottom margin, like
 * Word's page view. Click it to edit. Printing uses the page margins
 * instead (see PrintHeaderFooter), so this one is screen only.
 */
export function HeaderFooterBand({
  band,
  onEdit,
}: {
  band: Band;
  onEdit: () => void;
}) {
  const hf = useHeaderFooter();
  if (!hf || isEmptyHeaderFooter(hf)) return null;
  // The band at the top is page 1's, which has none with "Different first page"
  if (band === "header" && hf.differentFirstPage) return null;
  const slots = bandSlots(hf, band);
  const label = band === "header" ? "Header" : "Footer";
  return (
    <button
      type="button"
      className={`doc-band doc-band-${band}`}
      contentEditable={false}
      title={`${label}: click to edit`}
      aria-label={`Edit ${label.toLowerCase()}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onEdit}
    >
      {(["left", "center", "right"] as const).map((align) => (
        <span key={align} className={`doc-band-slot ${align}`}>
          {slots[align]?.map((part, i) =>
            "pageNumber" in part ? (
              <span key={i} className="doc-band-field" title="Page number">
                {pageNumberText(hf, 1, "N")}
              </span>
            ) : (
              <span key={i}>{part.text}</span>
            ),
          )}
        </span>
      ))}
    </button>
  );
}

/** The @page rules that print the header, footer and page numbers. */
export function PrintHeaderFooter() {
  const hf = useHeaderFooter();
  const css = printCss(hf);
  return css ? <style data-letter="header-footer">{css}</style> : null;
}

/** Insert > Header & footer / Page numbers: like Word's header and page number options. */
export function HeaderFooterDialog({ onClose }: { onClose: () => void }) {
  const [hf, setHf] = useState(() =>
    withDefaults(documentStore.getDocument().headerFooter),
  );
  const headerRef = useRef<HTMLInputElement>(null);
  useEffect(() => headerRef.current?.focus(), []);
  const set = <K extends keyof HeaderFooter>(key: K, value: HeaderFooter[K]) =>
    setHf((prev) => ({ ...prev, [key]: value }));
  const had = !!documentStore.getDocument().headerFooter;

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    documentStore.setHeaderFooter(hf);
    onClose();
  };

  return (
    <div className="link-dialog-overlay" onMouseDown={onClose}>
      <form
        className="link-dialog hf-dialog"
        role="dialog"
        aria-label="Header and footer"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={apply}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="link-dialog-title">
          <PanelTop size={16} /> Header &amp; footer
        </div>
        <label>
          Header
          <input
            ref={headerRef}
            value={hf.header}
            onChange={(e) => set("header", e.target.value)}
            placeholder="e.g. your name or company"
          />
        </label>
        <label>
          Footer
          <input
            value={hf.footer}
            onChange={(e) => set("footer", e.target.value)}
            placeholder="e.g. Confidential"
          />
        </label>
        <div className="hf-row">
          <label>
            Page numbers
            <select
              value={hf.pageNumbers}
              onChange={(e) =>
                set("pageNumbers", e.target.value as PageNumberPosition)
              }
            >
              <option value="none">None</option>
              <option value="header">Header</option>
              <option value="footer">Footer</option>
            </select>
          </label>
          <label>
            Position
            <select
              value={hf.pageNumberAlign}
              disabled={hf.pageNumbers === "none"}
              onChange={(e) =>
                set("pageNumberAlign", e.target.value as PageNumberAlign)
              }
            >
              <option value="left">Left</option>
              <option value="center">Centre</option>
              <option value="right">Right</option>
            </select>
          </label>
          <label>
            Format
            <select
              value={hf.pageNumberFormat}
              disabled={hf.pageNumbers === "none"}
              onChange={(e) =>
                set("pageNumberFormat", e.target.value as PageNumberFormat)
              }
            >
              <option value="number">1, 2, 3</option>
              <option value="pageOfTotal">Page 1 of 3</option>
            </select>
          </label>
        </div>
        <label className="hf-check">
          <input
            type="checkbox"
            checked={hf.differentFirstPage}
            onChange={(e) => set("differentFirstPage", e.target.checked)}
          />
          Different first page (nothing on page 1)
        </label>
        <p className="hf-note">
          Shown on every page when you print, save as PDF or download as Word.
        </p>
        <div className="link-dialog-actions">
          {had && (
            <button
              type="button"
              className="link-remove"
              onClick={() => {
                documentStore.setHeaderFooter(undefined);
                onClose();
              }}
            >
              Remove
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Apply
          </button>
        </div>
      </form>
    </div>
  );
}
