import React from "react";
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

  const handleDontShowAgain = () => {
    onDontShowAgain();
    onClose();
  };

  return (
    <div className="welcome-modal-overlay" onClick={onClose}>
      <div className="welcome-modal" onClick={(e) => e.stopPropagation()}>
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
          <h1>Welcome to Cells</h1>
          <p className="welcome-subtitle">
            Privacy-first spreadsheets, cloud-independent
          </p>
        </div>

        <div className="welcome-modal-body">
          <h2>Start with a template</h2>
          <div className="template-grid">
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

          <div className="welcome-divider">
            <span>or</span>
          </div>

          <button className="blank-button" onClick={handleStartBlank}>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="12" y1="8" x2="12" y2="16" />
              <line x1="8" y1="12" x2="16" y2="12" />
            </svg>
            Start with a blank spreadsheet
          </button>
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
