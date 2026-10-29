import React, { useEffect } from "react";
import { templates, Template } from "../templates";
import { store } from "../engine/store";
import { formulaEngine } from "../engine/formulas";

interface WelcomeModalProps {
  onClose: () => void;
  onDontShowAgain: () => void;
}

export function WelcomeModal({ onClose, onDontShowAgain }: WelcomeModalProps) {
  const handleSelectTemplate = (template: Template) => {
    store.loadTemplate(template);
    // Recalculate all formulas
    const cells = store.getAllCells();
    cells.forEach((cell, key) => {
      const [row, col] = key.split(",").map(Number);
      if (cell.formula) {
        formulaEngine.setCellValue(row, col, cell.formula);
        const computed = formulaEngine.getComputedValue(row, col);
        store.setCellWithComputed(row, col, cell.value, cell.formula, computed);
      } else if (cell.value !== null) {
        formulaEngine.setCellValue(row, col, cell.value);
      }
    });
    onClose();
  };

  const handleStartBlank = () => {
    onClose();
  };

  // Escape dismisses the dialog like any other modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDontShowAgain = () => {
    onDontShowAgain();
    onClose();
  };

  return (
    <div className="welcome-modal-overlay" onClick={onClose}>
      <div
        className="welcome-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="welcome-modal-header">
          <div className="welcome-logo">
            <svg width="48" height="48" viewBox="0 0 512 512">
              <rect width="512" height="512" rx="64" fill="#217346" />
              <rect x="96" y="128" width="96" height="64" fill="#fff" />
              <rect
                x="208"
                y="128"
                width="96"
                height="64"
                fill="#fff"
                opacity="0.7"
              />
              <rect
                x="320"
                y="128"
                width="96"
                height="64"
                fill="#fff"
                opacity="0.7"
              />
              <rect
                x="96"
                y="208"
                width="96"
                height="64"
                fill="#fff"
                opacity="0.7"
              />
              <rect x="208" y="208" width="96" height="64" fill="#fff" />
              <rect
                x="320"
                y="208"
                width="96"
                height="64"
                fill="#fff"
                opacity="0.7"
              />
              <rect
                x="96"
                y="288"
                width="96"
                height="64"
                fill="#fff"
                opacity="0.7"
              />
              <rect
                x="208"
                y="288"
                width="96"
                height="64"
                fill="#fff"
                opacity="0.7"
              />
              <rect x="320" y="288" width="96" height="64" fill="#fff" />
            </svg>
          </div>
          <h1 id="welcome-title">Welcome to Cells</h1>
          <p className="welcome-subtitle">
            Saved in this browser. No account needed.
          </p>
        </div>

        <div className="welcome-modal-body">
          <h2>Start a new spreadsheet</h2>
          <div className="template-grid">
            <button
              className="template-card template-card-blank"
              onClick={handleStartBlank}
              autoFocus
            >
              <span className="template-icon template-icon-blank">
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </span>
              <span className="template-name">Blank spreadsheet</span>
              <span className="template-description">Start from scratch</span>
            </button>
            {templates.map((template) => (
              <button
                key={template.id}
                className="template-card"
                onClick={() => handleSelectTemplate(template)}
              >
                <span className="template-icon">{template.icon}</span>
                <span className="template-name">{template.name}</span>
                <span className="template-description">
                  {template.description}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="welcome-modal-footer">
          <button className="dont-show-button" onClick={handleDontShowAgain}>
            Don't show this again
          </button>
        </div>

        <button
          className="welcome-close-button"
          onClick={onClose}
          aria-label="Close"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  );
}
