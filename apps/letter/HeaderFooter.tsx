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
  bandHtml,
  bandSlots,
  fillPageFields,
  isEmptyHeaderFooter,
  pageNumberText,
  printCss,
  printedBands,
  printSheets,
  safeLook,
  sectionScreenCss,
  sheetsPageCss,
  withDefaults,
} from "./editor/headerFooter";
import type {
  HeaderFooter,
  PageNumberAlign,
  PageNumberFormat,
  PageNumberPosition,
} from "./types";
import { sanitizeHtml } from "./editor/html";
import { cssFontFamily, pageStyle } from "./editor/pageSetup";
import { usePageSetup } from "./PageSetup";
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
  const label = band === "header" ? "Header" : "Footer";
  // The band at the top is page 1's: its own with "Different first page"
  const rich = bandHtml(hf, band, band === "header");
  if (rich) {
    return (
      <div
        role="button"
        tabIndex={0}
        className={`doc-band doc-band-rich doc-band-${band}`}
        contentEditable={false}
        title={`${label}: click to edit`}
        aria-label={`Edit ${label.toLowerCase()}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onEdit}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onEdit()}
      >
        <div
          className="doc-band-doc"
          dangerouslySetInnerHTML={{
            __html: fillPageFields(sanitizeHtml(rich), 1, "N"),
          }}
        />
      </div>
    );
  }
  if (band === "header" && hf.differentFirstPage) return null;
  const slots = bandSlots(hf, band);
  // A Word file's one-line band in its own font, else Letter's grey line
  const own = band === "header" ? hf.headerLook : hf.footerLook;
  const look = own && safeLook(own);
  const style: React.CSSProperties | undefined = look && {
    fontFamily: look.font
      ? cssFontFamily(look.font)
      : "var(--page-font, Arial, sans-serif)",
    fontSize: `${look.size ?? 11}pt`,
    color: `#${look.color ?? "000000"}`,
    fontWeight: look.bold ? "bold" : undefined,
    fontStyle: look.italic ? "italic" : undefined,
  };
  return (
    <button
      type="button"
      style={style}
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
  const setup = usePageSetup();
  const css =
    printCss(hf, {
      header: setup.headerDistance,
      footer: setup.footerDistance,
      font: setup.font,
    }) +
    sectionScreenCss(hf) +
    sheetsPageCss(setup, printedBands(hf));
  return css ? <style data-letter="header-footer">{css}</style> : null;
}

/**
 * The document as printed sheets, when its header or footer prints as Word
 * laid it out (a logo, several lines, a rule): filled in from the editor
 * just before the browser prints, and emptied after. On screen it is
 * hidden; in print it stands in for the page.
 */
export function PrintSheets({
  editor,
}: {
  editor: React.RefObject<HTMLElement | null>;
}) {
  const hf = useHeaderFooter();
  const setup = usePageSetup();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const before = () => {
      const holder = ref.current;
      const content = editor.current?.innerHTML;
      if (!holder || content === undefined) return;
      const clean = hf && {
        ...hf,
        headerHtml: hf.headerHtml && sanitizeHtml(hf.headerHtml),
        footerHtml: hf.footerHtml && sanitizeHtml(hf.footerHtml),
        sections: hf.sections?.map((s) => ({
          ...s,
          headerHtml: s.headerHtml && sanitizeHtml(s.headerHtml),
          footerHtml: s.footerHtml && sanitizeHtml(s.footerHtml),
        })),
      };
      const sheets = printSheets(content, clean, document);
      if (!sheets) return;
      holder.innerHTML = sheets;
      root.classList.add("letter-print-sheets");
    };
    const after = () => {
      root.classList.remove("letter-print-sheets");
      if (ref.current) ref.current.innerHTML = "";
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
      after();
    };
  }, [hf, editor]);
  return (
    <div
      ref={ref}
      className="print-sheets"
      aria-hidden="true"
      style={pageStyle(setup) as React.CSSProperties}
    />
  );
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
            onChange={(e) =>
              setHf((prev) => ({
                ...prev,
                header: e.target.value,
                headerHtml: undefined,
              }))
            }
            placeholder="e.g. your name or company"
          />
        </label>
        <label>
          Footer
          <input
            value={hf.footer}
            onChange={(e) =>
              setHf((prev) => ({
                ...prev,
                footer: e.target.value,
                footerHtml: undefined,
              }))
            }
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
        {(hf.headerHtml || hf.footerHtml || hf.firstHeaderHtml) && (
          <p className="hf-note">
            Laid out as in Word, with its pictures and lines. Typing a new
            header or footer here replaces that one with plain text.
          </p>
        )}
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
