import React, { useCallback, useEffect, useRef, useState } from "react";
import { DocsToolbar } from "./DocsToolbar";
import {
  DEFAULT_FORMAT_STATE,
  DocumentEditor,
  type EditorApi,
  type FormatState,
} from "./DocumentEditor";
import { DocsStatusBar } from "./DocsStatusBar";
import { DocsWelcomeModal } from "./DocsWelcomeModal";
import { LinkDialog } from "./LinkDialog";
import { FindBar } from "./FindBar";
import { ImageTools } from "./ImageTools";
import { TableContextMenu } from "./TableControls";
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
  const [editor, setEditor] = useState<EditorApi | null>(null);
  const [format, setFormat] = useState<FormatState>(DEFAULT_FORMAT_STATE);
  const [link, setLink] = useState<{ text: string; url: string } | null>(null);
  const [tableMenu, setTableMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [find, setFind] = useState<{ replace: boolean; focus: number } | null>(
    null,
  );
  const editorRef = useRef<EditorApi>(null);

  useEffect(() => {
    let hideWelcome = false;
    try {
      hideWelcome = !!localStorage.getItem(STORAGE_KEY);
    } catch {
      // storage unavailable: show the welcome screen
    }
    if (!hideWelcome && documentStore.isNewDocument())
      setShowWelcomeModal(true);
  }, []);

  useEffect(
    () => documentStore.subscribe(() => setTitle(documentStore.getTitle())),
    [],
  );

  useEffect(() => {
    document.title = `${title.trim() || "Untitled Document"} - Letters`;
  }, [title]);

  const handleTitleChange = useCallback((newTitle: string) => {
    setTitle(newTitle);
    documentStore.setTitle(newTitle);
  }, []);

  const handleOpenCloudFile = useCallback((file: any) => {
    window.location.href = `${window.location.pathname}?id=${file.id}`;
  }, []);

  const handleEditorReady = useCallback(() => {
    if (editorRef.current) setEditor(editorRef.current);
  }, []);

  const handleCloseWelcome = useCallback((shouldReload = false) => {
    setShowWelcomeModal(false);
    if (shouldReload) window.location.reload();
    else editorRef.current?.focus();
  }, []);

  const handleDontShowAgain = useCallback(() => {
    try {
      localStorage.setItem(STORAGE_KEY, "true");
    } catch {
      /* ignore */
    }
  }, []);

  const requestLink = useCallback(() => {
    const api = editorRef.current;
    if (api) setLink(api.linkAtSelection());
  }, []);

  const requestFind = useCallback((replace: boolean) => {
    setFind((f) => ({
      replace: replace || !!f?.replace,
      focus: (f?.focus ?? 0) + 1,
    }));
  }, []);

  // Ctrl+F / Ctrl+H also work when the focus is outside the page
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "f" && !e.shiftKey) {
        e.preventDefault();
        requestFind(false);
      } else if (key === "h") {
        e.preventDefault();
        requestFind(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestFind]);

  const closeLink = useCallback(() => {
    setLink(null);
    editorRef.current?.focus();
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
          editor={editor}
          state={format}
          title={title}
          onTitleChange={handleTitleChange}
          onToggleCloud={() => setCloudSidebarOpen(!cloudSidebarOpen)}
          cloudOpen={cloudSidebarOpen}
          onShowLogin={() => setShowLoginModal(true)}
          onRequestLink={requestLink}
          onRequestFind={requestFind}
        />
        <div
          className="docs-editor-area"
          onContextMenu={(e) => {
            const cell = (e.target as HTMLElement).closest?.("td, th");
            if (!cell || !editor?.root()?.contains(cell)) return;
            e.preventDefault();
            setTableMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          <DocumentEditor
            ref={editorRef}
            onReady={handleEditorReady}
            onStateChange={setFormat}
            onRequestLink={requestLink}
            onRequestFind={requestFind}
          />
          {editor && <ImageTools editor={editor} />}
          {find && editor && (
            <FindBar
              editor={editor}
              replace={find.replace}
              focusRequest={find.focus}
              onToggleReplace={() =>
                setFind((f) => f && { ...f, replace: !f.replace })
              }
              onClose={() => setFind(null)}
            />
          )}
        </div>
        <DocsStatusBar selectedWords={format.selectedWords} />
      </div>
      {tableMenu && editor && (
        <TableContextMenu
          x={tableMenu.x}
          y={tableMenu.y}
          onClose={() => setTableMenu(null)}
          onCommand={(command) => editor.table(command)}
        />
      )}
      {link && (
        <LinkDialog
          initialText={link.text}
          initialUrl={link.url}
          onClose={closeLink}
          onApply={(url, text) => {
            setLink(null);
            editorRef.current?.setLink(url, text);
          }}
          onRemove={() => {
            setLink(null);
            editorRef.current?.removeLink();
          }}
        />
      )}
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
