import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { FileText } from "lucide-react";
import { documentStore } from "./documentStore";
import {
  DEFAULT_PAGE_SETUP,
  MARGIN_PRESETS,
  type MarginPreset,
  PAPER,
  marginPreset,
  marginsError,
  pageCss,
  pageSize,
  withPageDefaults,
} from "./editor/pageSetup";
import type { Orientation, PageMargins, PageSetup, PaperSize } from "./types";
import "./PageSetup.css";

/** The open document's page setup (A4, portrait, 2.5 cm when unset). */
export function usePageSetup(): PageSetup {
  const setup = useSyncExternalStore(
    (listener) => documentStore.subscribe(listener),
    () => documentStore.getDocument().pageSetup,
  );
  return setup ?? DEFAULT_PAGE_SETUP;
}

/** The @page rule that prints on the document's paper. */
export function PrintPageSetup() {
  const setup = usePageSetup();
  return <style data-letter="page-setup">{pageCss(setup)}</style>;
}

/** A small drawing of the page and its margins, to scale. */
function PagePreview({ setup }: { setup: PageSetup }) {
  const { width, height } = pageSize(setup);
  const scale = 120 / Math.max(width, height);
  const m = setup.margins;
  return (
    <div className="page-setup-preview" aria-hidden="true">
      <div
        className="page-setup-sheet"
        style={{ width: width * scale, height: height * scale }}
      >
        <div
          className="page-setup-text"
          style={{
            top: m.top * scale,
            bottom: m.bottom * scale,
            left: m.left * scale,
            right: m.right * scale,
          }}
        />
      </div>
    </div>
  );
}

const SIDES: { key: keyof PageMargins; label: string }[] = [
  { key: "top", label: "Top" },
  { key: "bottom", label: "Bottom" },
  { key: "left", label: "Left" },
  { key: "right", label: "Right" },
];

/**
 * File > Page setup, like Word's Layout > Size, Orientation and Margins:
 * the paper the document is shown, printed and saved on.
 */
export function PageSetupDialog({ onClose }: { onClose: () => void }) {
  const [setup, setSetup] = useState(() =>
    withPageDefaults(documentStore.getDocument().pageSetup),
  );
  // What's typed in the margin fields (may be half typed, like "1.")
  const [typed, setTyped] = useState<Record<keyof PageMargins, string>>(() =>
    marginTexts(setup.margins),
  );
  const sizeRef = useRef<HTMLSelectElement>(null);
  useEffect(() => sizeRef.current?.focus(), []);
  const error = marginsError(setup);
  const preset = marginPreset(setup.margins);

  const setMargins = (margins: PageMargins) => {
    setSetup((s) => ({ ...s, margins }));
    setTyped(marginTexts(margins));
  };

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    if (error) return;
    documentStore.setPageSetup(setup);
    onClose();
  };

  return (
    <div className="link-dialog-overlay" onMouseDown={onClose}>
      <form
        className="link-dialog page-setup-dialog"
        role="dialog"
        aria-label="Page setup"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={apply}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="link-dialog-title">
          <FileText size={16} /> Page setup
        </div>
        <div className="page-setup-body">
          <div className="page-setup-fields">
            <label>
              Paper size
              <select
                ref={sizeRef}
                value={setup.size}
                onChange={(e) =>
                  setSetup((s) => ({
                    ...s,
                    size: e.target.value as PaperSize,
                  }))
                }
              >
                {(Object.keys(PAPER) as PaperSize[]).map((p) => (
                  <option key={p} value={p}>
                    {PAPER[p].label}
                  </option>
                ))}
              </select>
            </label>
            <div className="page-setup-label">Orientation</div>
            <div
              className="page-setup-orientation"
              role="radiogroup"
              aria-label="Orientation"
            >
              {(["portrait", "landscape"] as Orientation[]).map((o) => (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={setup.orientation === o}
                  className={setup.orientation === o ? "checked" : undefined}
                  onClick={() => setSetup((s) => ({ ...s, orientation: o }))}
                >
                  <span className={`page-setup-icon ${o}`} />
                  {o === "portrait" ? "Portrait" : "Landscape"}
                </button>
              ))}
            </div>
            <label>
              Margins
              <select
                value={preset}
                onChange={(e) => {
                  const p = e.target.value as MarginPreset | "custom";
                  if (p !== "custom") setMargins(MARGIN_PRESETS[p].margins);
                }}
              >
                {(Object.keys(MARGIN_PRESETS) as MarginPreset[]).map((p) => (
                  <option key={p} value={p}>
                    {MARGIN_PRESETS[p].label} ({describe(MARGIN_PRESETS[p])})
                  </option>
                ))}
                <option value="custom" disabled={preset !== "custom"}>
                  Custom
                </option>
              </select>
            </label>
            <div className="page-setup-margins">
              {SIDES.map(({ key, label }) => (
                <label key={key}>
                  {label} (cm)
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={typed[key]}
                    onChange={(e) => {
                      const text = e.target.value;
                      setTyped((t) => ({ ...t, [key]: text }));
                      const value = text.trim() === "" ? NaN : Number(text);
                      setSetup((s) => ({
                        ...s,
                        margins: { ...s.margins, [key]: value },
                      }));
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
          <PagePreview setup={error ? withPageDefaults(undefined) : setup} />
        </div>
        {error && (
          <p className="page-setup-error" role="alert">
            {error}
          </p>
        )}
        <p className="page-setup-note">
          Used on screen, when you print or save as PDF, and in Word files.
        </p>
        <div className="link-dialog-actions">
          <button
            type="button"
            className="link-remove"
            onClick={() => {
              setSetup(DEFAULT_PAGE_SETUP);
              setTyped(marginTexts(DEFAULT_PAGE_SETUP.margins));
            }}
          >
            Reset to A4
          </button>
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!!error}>
            Apply
          </button>
        </div>
      </form>
    </div>
  );
}

function marginTexts(m: PageMargins): Record<keyof PageMargins, string> {
  return {
    top: String(m.top),
    bottom: String(m.bottom),
    left: String(m.left),
    right: String(m.right),
  };
}

/** "2.5 cm" or "2.54 / 1.91 cm" (top and bottom / sides). */
function describe({ margins: m }: { margins: PageMargins }): string {
  return m.top === m.left ? `${m.top} cm` : `${m.top} / ${m.left} cm`;
}
