import React, { useEffect, useState } from "react";
import { documentStore } from "./documentStore";
import { APP_RELEASE, APP_VERSION } from "@desk/platform/version";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { ZoomControl } from "./ZoomControl";
import "./DocsStatusBar.css";

interface DocsStatusBarProps {
  /** Words in the selection, or null when nothing is selected. */
  selectedWords?: number | null;
  /** Desktop app: the document's file on disk, instead of this browser's copy */
  file?: { path: string | null; dirty: boolean };
}

export function DocsStatusBar({
  selectedWords = null,
  file,
}: DocsStatusBarProps) {
  const [metadata, setMetadata] = useState(documentStore.getMetadata());
  const [saveError, setSaveError] = useState(documentStore.getSaveError());

  useEffect(
    () =>
      documentStore.subscribe(() => {
        setMetadata(documentStore.getMetadata());
        setSaveError(documentStore.getSaveError());
      }),
    [],
  );

  const words = metadata.wordCount.toLocaleString();
  return (
    <div className="docs-status-bar">
      {file ? (
        <span
          className="status-item save-status"
          title={file.dirty ? "Save with Ctrl+S" : (file.path ?? undefined)}
        >
          {file.dirty
            ? "Unsaved changes"
            : file.path
              ? "Saved"
              : "New document"}
        </span>
      ) : (
        <span
          className={`status-item save-status${saveError ? " error" : ""}`}
          title={saveError ?? "Saved in this browser"}
        >
          {saveError
            ? "Not saved: document too large for browser storage"
            : "Saved"}
        </span>
      )}
      <span className="status-separator">|</span>
      <span className="status-item">
        {selectedWords !== null
          ? `${selectedWords.toLocaleString()} of ${words} words`
          : `${words} words`}
      </span>
      <span className="status-separator wide-only">|</span>
      <span className="status-item wide-only">
        {metadata.charCount.toLocaleString()} characters
      </span>
      <span className="status-separator wide-only">|</span>
      <span className="status-item wide-only">
        ~{metadata.readingTime} min read
      </span>
      {APP_RELEASE !== "dev" && (
        <>
          <span className="status-separator wide-only">|</span>
          <span
            className="status-item wide-only"
            title={`Build ${APP_VERSION}`}
          >
            {APP_RELEASE}
          </span>
        </>
      )}
      <span className="status-separator">|</span>
      <ZoomControl />
      <span className="status-separator">|</span>
      <InstallButton appId="letters" />
      <ProductSwitcher currentProduct="letters" />
    </div>
  );
}
