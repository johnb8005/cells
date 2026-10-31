import React from "react";
import { FileText, X } from "lucide-react";
import { documentTemplates, DocumentTemplate } from "./documentTemplates";
import { documentStore } from "./documentStore";
import { markdownToHtml } from "./editor/html";
import "./DocsWelcomeModal.css";

interface DocsWelcomeModalProps {
  onClose: (shouldReload?: boolean) => void;
  onDontShowAgain: () => void;
}

export function DocsWelcomeModal({
  onClose,
  onDontShowAgain,
}: DocsWelcomeModalProps) {
  const handleSelectTemplate = (template: DocumentTemplate) => {
    documentStore.setContent(markdownToHtml(template.content));
    if (template.id !== "blank") {
      documentStore.setTitle(template.name);
    }
    onClose(true); // Reload to apply template
  };

  const handleStartBlank = () => {
    // the document is already empty: just start typing
    onClose(false);
  };

  const handleDontShowAgain = () => {
    onDontShowAgain();
    onClose(false); // Don't reload, just close
  };

  const handleClose = () => {
    onClose(false); // Don't reload, just close
  };

  // Separate blank from other templates
  const templates = documentTemplates.filter((t) => t.id !== "blank");

  return (
    <div className="docs-welcome-overlay" onClick={handleClose}>
      <div className="docs-welcome-modal" onClick={(e) => e.stopPropagation()}>
        <div className="docs-welcome-header">
          <div className="docs-welcome-logo">
            <FileText size={40} strokeWidth={1.5} />
          </div>
          <h1>Welcome to Letters</h1>
          <p className="docs-welcome-subtitle">
            Privacy-first documents, cloud-independent
          </p>
        </div>

        <div className="docs-welcome-body">
          <h2>Start with a template</h2>
          <div className="docs-template-grid">
            {templates.map((template) => (
              <button
                key={template.id}
                className="docs-template-card"
                onClick={() => handleSelectTemplate(template)}
              >
                <span className="docs-template-icon">{template.icon}</span>
                <span className="docs-template-name">{template.name}</span>
                <span className="docs-template-description">
                  {template.description}
                </span>
              </button>
            ))}
          </div>

          <div className="docs-welcome-divider">
            <span>or</span>
          </div>

          <button className="docs-blank-button" onClick={handleStartBlank}>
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
            Start with a blank document
          </button>
        </div>

        <div className="docs-welcome-footer">
          <button
            className="docs-dont-show-button"
            onClick={handleDontShowAgain}
          >
            Don't show this again
          </button>
        </div>

        <button
          className="docs-welcome-close"
          onClick={handleClose}
          aria-label="Close"
        >
          <X size={20} />
        </button>
      </div>
    </div>
  );
}
