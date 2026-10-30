import React, { useState, useEffect } from "react";
import { documentStore } from "./documentStore";
import { APP_VERSION } from "../version";
import { ProductSwitcher } from "../components/ProductSwitcher";
import { InstallButton } from "../pwa/PwaControls";
import "./DocsStatusBar.css";

export function DocsStatusBar() {
  const [metadata, setMetadata] = useState(documentStore.getMetadata());

  useEffect(() => {
    return documentStore.subscribe(() => {
      setMetadata(documentStore.getMetadata());
    });
  }, []);

  return (
    <div className="docs-status-bar">
      <span className="status-item">
        {metadata.wordCount.toLocaleString()} words
      </span>
      <span className="status-separator">|</span>
      <span className="status-item">
        {metadata.charCount.toLocaleString()} characters
      </span>
      <span className="status-separator">|</span>
      <span className="status-item">~{metadata.readingTime} min read</span>
      <span className="status-separator">|</span>
      <span className="status-item">v{APP_VERSION}</span>
      <span className="status-separator">|</span>
      <InstallButton appId="letters" />
      <ProductSwitcher currentProduct="letters" />
    </div>
  );
}
