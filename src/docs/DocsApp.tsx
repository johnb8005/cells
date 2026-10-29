import React, { useState, useCallback, useEffect, useRef } from "react";
import { DocsToolbar } from "./DocsToolbar";
import { DocumentEditor, EditorCommands } from "./DocumentEditor";
import { DocsStatusBar } from "./DocsStatusBar";
import { DocsWelcomeModal } from "./DocsWelcomeModal";
import { CloudSidebar } from "../components/cloud/CloudSidebar";
import { LoginModal } from "../components/auth/LoginModal";
import { documentStore } from "./documentStore";
import "./DocsApp.css";

const STORAGE_KEY = "letters-hide-welcome";

export function DocsApp() {
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [title, setTitle] = useState(documentStore.getTitle());
  const [editorCommands, setEditorCommands] = useState<EditorCommands | null>(
    null,
  );
  const editorRef = useRef<EditorCommands>(null);

  // Check if we should show welcome modal on mount
  useEffect(() => {
    const hideWelcome = localStorage.getItem(STORAGE_KEY);

    // Show welcome modal if:
    // 1. User hasn't opted out
    // 2. Document is new/empty
    if (!hideWelcome && documentStore.isNewDocument()) {
      setShowWelcomeModal(true);
    }
  }, []);

  useEffect(() => {
    return documentStore.subscribe(() => {
      setTitle(documentStore.getTitle());
    });
  }, []);

  const handleTitleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newTitle = e.target.value;
      setTitle(newTitle);
      documentStore.setTitle(newTitle);
    },
    [],
  );

  const handleOpenCloudFile = useCallback((file: any) => {
    // For now, just reload - in production would load from cloud
    const newUrl = `${window.location.pathname}?id=${file.id}`;
    window.location.href = newUrl;
  }, []);

  const handleEditorReady = useCallback(() => {
    if (editorRef.current) {
      setEditorCommands(editorRef.current);
    }
  }, []);

  const handleCloseWelcome = useCallback((shouldReload = false) => {
    setShowWelcomeModal(false);
    // Only reload if template was selected (to apply content)
    if (shouldReload) {
      window.location.reload();
    }
  }, []);

  const handleDontShowAgain = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, "true");
  }, []);

  return (
    <div className="docs-app-container">
      <CloudSidebar
        isOpen={cloudSidebarOpen}
        onClose={() => setCloudSidebarOpen(false)}
        currentWorkbookId={documentStore.getDocument().id}
        currentWorkbookName={title}
        onOpenFile={handleOpenCloudFile}
        onShowLogin={() => setShowLoginModal(true)}
      />
      <div className="docs-app">
        <DocsToolbar
          editorCommands={editorCommands}
          onToggleCloud={() => setCloudSidebarOpen(!cloudSidebarOpen)}
          cloudOpen={cloudSidebarOpen}
          onShowLogin={() => setShowLoginModal(true)}
        />
        <div className="docs-title-bar">
          <input
            type="text"
            value={title}
            onChange={handleTitleChange}
            placeholder="Untitled Document"
            className="docs-title-input"
          />
        </div>
        <DocumentEditor ref={editorRef} onReady={handleEditorReady} />
        <DocsStatusBar />
      </div>
      {showLoginModal && (
        <LoginModal onClose={() => setShowLoginModal(false)} />
      )}
      {showWelcomeModal && (
        <DocsWelcomeModal
          onClose={handleCloseWelcome}
          onDontShowAgain={handleDontShowAgain}
        />
      )}
    </div>
  );
}
