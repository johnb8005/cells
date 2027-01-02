import React, { useCallback, useEffect, useRef, useState } from "react";
import { letterLive } from "./live";
import { LiveCarets } from "./live/LiveCarets";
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
import { HeaderFooterDialog, PrintHeaderFooter } from "./HeaderFooter";
import { PageSetupDialog, PrintPageSetup } from "./PageSetup";
import { FindBar } from "./FindBar";
import { ImageTools } from "./ImageTools";
import { TableContextMenu } from "./TableControls";
import { VaultSidebar } from "@desk/zk/ui/VaultSidebar";
import { ShareLinkDialog } from "@desk/zk/ui/ShareDialog";
import { zkSession } from "@desk/zk/zkSession";
import type { VaultDoc } from "@desk/zk/zkLibrary";
import { FileText } from "lucide-react";
import { documentStore } from "./documentStore";
import { LETTER_LIBRARY, letterSync, openVaultDocument } from "./vault";
import {
  openDrawersFile,
  openFileAsDocument,
  UnsupportedFileError,
} from "./openFromDrawers";
import {
  OpenedFileGoneError,
  openedFileFromSearch,
  readOpenedFile,
} from "@desk/platform/openedFiles";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { useDesktopFile } from "@desk/platform/useDesktopFile";
import * as desktopFile from "./desktopFile";
import "./DocsApp.css";

// Desktop app: the file to open from disk (/docs?file=<path>)
const DISK_FILE = IS_DESKTOP
  ? new URLSearchParams(window.location.search).get("file")
  : null;

const STORAGE_KEY = "letters-hide-welcome";

/**
 * This page without a file to open. The desktop app keeps the window's
 * document id (?doc=), where its working copy is kept.
 */
function documentUrl(): string {
  const doc = new URLSearchParams(location.search).get("doc");
  return IS_DESKTOP && doc
    ? `${location.pathname}?doc=${encodeURIComponent(doc)}`
    : location.pathname;
}

export function DocsApp() {
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [title, setTitle] = useState(documentStore.getTitle());
  const [editor, setEditor] = useState<EditorApi | null>(null);
  const [headerFooterOpen, setHeaderFooterOpen] = useState(false);
  const [pageSetupOpen, setPageSetupOpen] = useState(false);
  const [format, setFormat] = useState<FormatState>(DEFAULT_FORMAT_STATE);
  const [link, setLink] = useState<{ text: string; url: string } | null>(null);
  const [tableMenu, setTableMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [find, setFind] = useState<{ replace: boolean; focus: number } | null>(
    null,
  );
  const editorRef = useRef<EditorApi>(null);

  // Desktop app: the document is a file on disk (see desktopFile.ts). A file
  // is read before the editor shows the document.
  const [loading, setLoading] = useState(!!DISK_FILE);
  const [dirty, setDirty] = useState(false);
  const [, setFileVersion] = useState(0);
  useEffect(() => {
    if (!IS_DESKTOP) return;
    const update = () => setDirty(desktopFile.isDirty());
    const stopStore = documentStore.subscribe(update);
    const stopFile = desktopFile.subscribe(() => {
      update();
      setFileVersion((v) => v + 1);
    });
    if (DISK_FILE) {
      void desktopFile.loadFile(DISK_FILE).then((opened) => {
        if (!opened) {
          desktopFile.startUntitled();
          const url = new URL(window.location.href);
          url.searchParams.delete("file");
          window.history.replaceState({}, "", url);
        }
        setTitle(documentStore.getTitle());
        setLoading(false);
      });
    } else {
      desktopFile.startUntitled();
    }
    return () => {
      stopStore();
      stopFile();
    };
  }, []);
  const saveFile = useCallback((as: boolean) => {
    editorRef.current?.flush();
    return as ? desktopFile.saveAs() : desktopFile.save();
  }, []);
  useDesktopFile({
    appName: "Letters",
    name: desktopFile.filePath() ? desktopFile.displayName() : title,
    dirty,
    onNew: desktopFile.newDocument,
    onOpen: () => void desktopFile.openFiles(),
    onSave: () => saveFile(false),
    onSaveAs: () => saveFile(true),
    onClose: () => documentStore.forget(),
  });

  useEffect(() => {
    let hideWelcome = false;
    try {
      hideWelcome = !!localStorage.getItem(STORAGE_KEY);
    } catch {
      // storage unavailable: show the welcome screen
    }
    // A share link opens its own dialog instead
    if (location.hash.startsWith("#share:")) hideWelcome = true;
    if (!hideWelcome && !DISK_FILE && documentStore.isNewDocument())
      setShowWelcomeModal(true);
  }, []);

  useEffect(
    () =>
      documentStore.subscribe(() => {
        setTitle(documentStore.getTitle());
        // The vault copy follows when this document is kept there
        letterSync.changed(documentStore.getDocument().updatedAt);
      }),
    [],
  );

  // Reconnect the vault: a key kept in this tab or device, or back from
  // signing in on zk.nexys.io (then show the vault sidebar)
  useEffect(() => {
    const signingIn = zkSession.hasSignInAnswer();
    if (signingIn) setCloudSidebarOpen(true);
    letterSync.refresh();
    if (signingIn || zkSession.hasStoredKey())
      // Then send changes waiting since last time (closed offline or locked)
      void zkSession.restore().then(() => letterSync.resume());
  }, []);

  useEffect(() => {
    // The desktop app sets its window title from the file (useDesktopFile)
    if (IS_DESKTOP) return;
    document.title = `${title.trim() || "Untitled Document"} - Letters`;
  }, [title]);

  const handleTitleChange = useCallback((newTitle: string) => {
    setTitle(newTitle);
    documentStore.setTitle(newTitle);
  }, []);

  /** Open a vault file here, then reload the editor on it. */
  const openFromVault = useCallback(async (fileId: string, name?: string) => {
    // Only one document is kept in this browser: don't lose one that isn't
    // in the vault
    if (
      !letterSync.isLinked() &&
      !documentStore.isNewDocument() &&
      !confirm(
        `Open ${name ? `“${name}”` : "this vault document"}? The document open now is only in this browser and will be replaced. Save it to your vault first to keep it.`,
      )
    )
      return false;
    try {
      if (await openVaultDocument(fileId)) {
        window.location.replace(documentUrl());
        return true;
      }
    } catch (e) {
      if (!(e instanceof UnsupportedFileError)) throw e;
      alert(e.message);
      return false;
    }
    alert(
      `Couldn't open ${name ? `“${name}”` : "this vault document"}. Check your connection and try again.`,
    );
    return false;
  }, []);

  const handleOpenVaultDocument = useCallback(
    (doc: VaultDoc) => void openFromVault(doc.id, doc.name),
    [openFromVault],
  );

  // /docs?vaultFile=<id>: open a vault file (sidebar, or "Open with Letter"
  // in Drawers). Locked: show the sign-in and open it once unlocked.
  useEffect(() => {
    const fileId = new URLSearchParams(location.search).get("vaultFile");
    if (!fileId) return;
    setShowWelcomeModal(false);
    let done = false;
    const tryOpen = async () => {
      if (done || !(await zkSession.restore())) return;
      done = true;
      if (!(await openFromVault(fileId)))
        window.history.replaceState({}, "", documentUrl());
    };
    const stop = zkSession.subscribe(() => {
      if (zkSession.getState().status === "unlocked") void tryOpen();
    });
    void tryOpen().then(() => {
      if (!done) setCloudSidebarOpen(true);
    });
    return stop;
  }, [openFromVault]);

  // /docs?drawersFile=<id>: "Open with Letter" on a file Drawers keeps in
  // this browser. It opens as a new document; the Drawers file stays as is.
  const drawersHandled = useRef(false);
  useEffect(() => {
    const fileId = new URLSearchParams(location.search).get("drawersFile");
    if (!fileId || drawersHandled.current) return;
    drawersHandled.current = true;
    setShowWelcomeModal(false);
    const clearUrl = () => window.history.replaceState({}, "", documentUrl());
    if (
      !letterSync.isLinked() &&
      !documentStore.isNewDocument() &&
      !confirm(
        "Open this file from Drawers? The document open now is only in this browser and will be replaced. Save it to your vault first to keep it.",
      )
    ) {
      clearUrl();
      return;
    }
    openDrawersFile(fileId).then(
      () => window.location.replace(documentUrl()),
      (e) => {
        clearUrl();
        alert(
          e instanceof UnsupportedFileError
            ? e.message
            : "Couldn't open this file from Drawers.",
        );
      },
    );
  }, []);

  // /docs?appFile=<id>&name=: a Word document another app opened with Desk
  // on Android ("Open with", Share). It opens as a new document, like one
  // from Drawers.
  const appFileHandled = useRef(false);
  useEffect(() => {
    const opened = openedFileFromSearch(location.search, "Document.docx");
    if (!opened || appFileHandled.current) return;
    appFileHandled.current = true;
    setShowWelcomeModal(false);
    const clearUrl = () => window.history.replaceState({}, "", documentUrl());
    if (
      !letterSync.isLinked() &&
      !documentStore.isNewDocument() &&
      !confirm(
        `Open “${opened.name}”? The document open now is only on this device and will be replaced. Save it to your vault first to keep it.`,
      )
    ) {
      clearUrl();
      return;
    }
    readOpenedFile(opened)
      .then(openFileAsDocument)
      .then(
        () => window.location.replace(documentUrl()),
        (e) => {
          clearUrl();
          alert(
            e instanceof UnsupportedFileError ||
              e instanceof OpenedFileGoneError
              ? e.message
              : `Couldn't open “${opened.name}”.`,
          );
        },
      );
  }, []);

  const handleEditorReady = useCallback(() => {
    if (!editorRef.current) return;
    setEditor(editorRef.current);
    letterLive.start(editorRef.current);
    if (IS_DESKTOP)
      desktopFile.editorShowed(editorRef.current.root()?.innerHTML ?? "");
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
      <VaultSidebar
        isOpen={cloudSidebarOpen}
        onClose={() => setCloudSidebarOpen(false)}
        appName="Letters"
        noun="document"
        library={LETTER_LIBRARY}
        sync={letterSync}
        name={title}
        onOpen={handleOpenVaultDocument}
        icon={<FileText size={20} />}
      />
      <ShareLinkDialog
        appName="Letters"
        noun="document"
        onOpen={(id) => void openFromVault(id)}
      />
      <div className="docs-app">
        <DocsToolbar
          editor={editor}
          state={format}
          title={title}
          onTitleChange={handleTitleChange}
          onToggleCloud={() => setCloudSidebarOpen(!cloudSidebarOpen)}
          cloudOpen={cloudSidebarOpen}
          onRequestLink={requestLink}
          onRequestFind={requestFind}
          onRequestHeaderFooter={() => setHeaderFooterOpen(true)}
          onRequestPageSetup={() => setPageSetupOpen(true)}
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
          {loading ? (
            <div className="docs-loading">Opening…</div>
          ) : (
            <DocumentEditor
              ref={editorRef}
              onReady={handleEditorReady}
              onStateChange={setFormat}
              onRequestLink={requestLink}
              onRequestFind={requestFind}
              onRequestHeaderFooter={() => setHeaderFooterOpen(true)}
            />
          )}
          {editor && <ImageTools editor={editor} />}
          {editor && <LiveCarets editor={editor} />}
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
        <DocsStatusBar
          selectedWords={format.selectedWords}
          file={
            IS_DESKTOP ? { path: desktopFile.filePath(), dirty } : undefined
          }
        />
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
      {headerFooterOpen && (
        <HeaderFooterDialog onClose={() => setHeaderFooterOpen(false)} />
      )}
      {pageSetupOpen && (
        <PageSetupDialog onClose={() => setPageSetupOpen(false)} />
      )}
      <PrintPageSetup />
      <PrintHeaderFooter />
      {showWelcomeModal && (
        <DocsWelcomeModal
          onClose={handleCloseWelcome}
          onDontShowAgain={handleDontShowAgain}
        />
      )}
    </div>
  );
}
