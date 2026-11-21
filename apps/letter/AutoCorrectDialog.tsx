import React, { useState } from "react";
import { SpellCheck } from "lucide-react";
import {
  AUTOCORRECT_LABELS,
  type AutoCorrectOptions,
  DEFAULT_AUTOCORRECT,
  loadAutoCorrect,
  saveAutoCorrect,
} from "./editor/autoCorrect";
import "./AutoCorrectDialog.css";

/** Tools > AutoCorrect options, like Word's "AutoFormat As You Type" tab. */
export function AutoCorrectDialog({ onClose }: { onClose: () => void }) {
  const [options, setOptions] = useState<AutoCorrectOptions>(loadAutoCorrect);
  const keys = Object.keys(AUTOCORRECT_LABELS) as (keyof AutoCorrectOptions)[];
  return (
    <div className="link-dialog-overlay" onMouseDown={onClose}>
      <form
        className="link-dialog autocorrect-dialog"
        role="dialog"
        aria-label="AutoCorrect"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          saveAutoCorrect(options);
          onClose();
        }}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="link-dialog-title">
          <SpellCheck size={16} /> AutoCorrect
        </div>
        <p className="autocorrect-intro">As you type, replace:</p>
        {keys.map((key, i) => (
          <label key={key} className="autocorrect-option">
            <input
              type="checkbox"
              autoFocus={i === 0}
              checked={options[key]}
              onChange={(e) =>
                setOptions((o) => ({ ...o, [key]: e.target.checked }))
              }
            />
            {AUTOCORRECT_LABELS[key]}
          </label>
        ))}
        <p className="autocorrect-hint">
          Press Ctrl+Z right after a correction to keep what you typed.
        </p>
        <div className="link-dialog-actions">
          <button
            type="button"
            className="link-remove"
            onClick={() => setOptions(DEFAULT_AUTOCORRECT)}
          >
            Turn all on
          </button>
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary">
            OK
          </button>
        </div>
      </form>
    </div>
  );
}
