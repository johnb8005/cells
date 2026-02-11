import React, { useState, useCallback, useEffect } from 'react';
import { DocsToolbar } from './DocsToolbar';
import { DocumentEditor } from './DocumentEditor';
import { DocsStatusBar } from './DocsStatusBar';
import { CloudSidebar } from '../components/cloud/CloudSidebar';
import { LoginModal } from '../components/auth/LoginModal';
import { documentStore } from './documentStore';
import './DocsApp.css';

export function DocsApp() {
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [title, setTitle] = useState(documentStore.getTitle());

  useEffect(() => {
    return documentStore.subscribe(() => {
      setTitle(documentStore.getTitle());
    });
  }, []);

  const handleTitleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    setTitle(newTitle);
    documentStore.setTitle(newTitle);
  }, []);

  const handleOpenCloudFile = useCallback((file: any) => {
    // For now, just reload - in production would load from cloud
    const newUrl = `${window.location.pathname}?id=${file.id}`;
    window.location.href = newUrl;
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
        <DocumentEditor />
        <DocsStatusBar />
      </div>
      {showLoginModal && (
        <LoginModal onClose={() => setShowLoginModal(false)} />
      )}
    </div>
  );
}
