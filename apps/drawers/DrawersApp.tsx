import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Upload } from "lucide-react";
import { DrawersToolbar } from "./DrawersToolbar";
import { DrawersSidebar } from "./DrawersSidebar";
import { DrawersFileList } from "./DrawersFileList";
import { DrawersContextMenu } from "./DrawersContextMenu";
import { ConfirmDeleteDialog, MoveDialog } from "./DrawersDialogs";
import { DrawersPreview } from "./DrawersPreview";
import { DrawersStatusBar, DrawersToasts } from "./DrawersStatusBar";
import { drawersStore } from "./drawersStore";
import {
  DrawersUiContext,
  downloadFiles,
  hasExternalFiles,
  type DrawersUi,
} from "./drawersActions";
import type { DriveFile } from "./types";
import { startDrawersBackend } from "./drawersBackend";
import { ZkVaultDialog, useZkState } from "@desk/zk/ui/ZkVaultDialog";
import { CloudSidebar } from "@desk/shell/cloud/CloudSidebar";
import { LoginModal } from "@desk/shell/auth/LoginModal";
import "./Drawers.css";

export function DrawersApp() {
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    fileId: string | null;
  } | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const vaultError = useZkState().error;

  useEffect(() => startDrawersBackend(), []);
  // A ZK Store sign-in that came back declined or failed: say why
  useEffect(() => {
    if (vaultError) setVaultOpen(true);
  }, [vaultError]);
  const dragDepth = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ui: DrawersUi = useMemo(
    () => ({
      openFile(file: DriveFile) {
        if (file.type === "folder") drawersStore.setCurrentFolder(file.id);
        else setPreviewId(file.id);
      },
      requestDelete: (ids) => ids.length && setDeleteIds(ids),
      requestMove: (ids) => ids.length && setMoveIds(ids),
      openContextMenu(e, fileId) {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, fileId });
      },
      pickUpload: () => drawersStore.isReady() && fileInputRef.current?.click(),
      openVault: () => setVaultOpen(true),
    }),
    [],
  );

  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  const modalOpen = !!(
    previewId ||
    deleteIds ||
    moveIds ||
    showLoginModal ||
    vaultOpen
  );

  // Keyboard shortcuts for the file view
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modalOpen || menu) return;
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      const mod = e.metaKey || e.ctrlKey;
      const selected = drawersStore.getSelectedItems();

      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        drawersStore.selectAll();
      } else if (e.key === "Escape") {
        if (drawersStore.isSearching()) drawersStore.setSearchQuery("");
        else drawersStore.clearSelection();
      } else if (
        (e.key === "Delete" || (e.key === "Backspace" && mod)) &&
        selected.length
      ) {
        e.preventDefault();
        setDeleteIds(selected.map((f) => f.id));
      } else if (e.key === "F2" && selected.length === 1) {
        e.preventDefault();
        drawersStore.startRename(selected[0].id);
      } else if (e.key === "Enter" && selected.length === 1) {
        e.preventDefault();
        ui.openFile(selected[0]);
      } else if (e.key === "Backspace" && !mod) {
        const folder = drawersStore.getCurrentFolder();
        if (folder) drawersStore.setCurrentFolder(folder.parentId);
      } else if (e.key === "N" && e.shiftKey && !mod) {
        e.preventDefault();
        drawersStore.createFolder();
      } else if (e.key.toLowerCase() === "u" && !mod && !e.shiftKey) {
        e.preventDefault();
        ui.pickUpload();
      } else if (mod && e.key.toLowerCase() === "s" && selected.length) {
        e.preventDefault();
        void downloadFiles(selected);
      } else if (
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) &&
        (target === document.body || target.closest(".dr-content"))
      ) {
        moveFocus(e);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen, menu, ui]);

  const handleFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) await drawersStore.uploadFiles(files);
  };

  // Drag files from the OS anywhere onto the window to upload into the current folder.
  // Folder tiles, the sidebar and breadcrumbs handle their own drops first.
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasExternalFiles(e)) return;
      dragDepth.current++;
      setDropActive(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasExternalFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDropActive(false);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasExternalFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDrop: (e: React.DragEvent) => {
      dragDepth.current = 0;
      setDropActive(false);
      if (!hasExternalFiles(e)) return;
      e.preventDefault();
      void drawersStore.uploadFiles(Array.from(e.dataTransfer.files));
    },
  };

  // Folder tiles stop propagation on drop, so also reset the overlay on any drop/dragend
  useEffect(() => {
    const reset = () => {
      dragDepth.current = 0;
      setDropActive(false);
    };
    window.addEventListener("drop", reset, true);
    window.addEventListener("dragend", reset, true);
    return () => {
      window.removeEventListener("drop", reset, true);
      window.removeEventListener("dragend", reset, true);
    };
  }, []);

  const currentFolderName =
    drawersStore.getCurrentFolder()?.name ?? "My Drawers";

  return (
    <DrawersUiContext.Provider value={ui}>
      <div className="drawers-app-container">
        <CloudSidebar
          isOpen={cloudSidebarOpen}
          onClose={() => setCloudSidebarOpen(false)}
          currentWorkbookId="drawers"
          currentWorkbookName="Drawers"
          onOpenFile={() => {}}
          onShowLogin={() => setShowLoginModal(true)}
        />
        <div className="drawers-app" {...dropHandlers}>
          <DrawersToolbar
            onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
            onToggleCloud={() => setCloudSidebarOpen(!cloudSidebarOpen)}
            cloudOpen={cloudSidebarOpen}
            onShowLogin={() => setShowLoginModal(true)}
          />
          <div className="dr-body">
            <DrawersSidebar
              open={sidebarOpen}
              onNavigated={() => setSidebarOpen(false)}
            />
            {sidebarOpen && (
              <div className="dr-scrim" onClick={() => setSidebarOpen(false)} />
            )}
            <DrawersFileList />
          </div>
          <DrawersStatusBar />
          {dropActive && (
            <div className="dr-drop-overlay" aria-hidden>
              <div>
                <Upload size={32} />
                <p>Drop to upload to {currentFolderName}</p>
              </div>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={handleFileInput}
          data-testid="drawers-upload-input"
        />
        {menu && <DrawersContextMenu {...menu} onClose={closeMenu} />}
        {deleteIds && (
          <ConfirmDeleteDialog
            ids={deleteIds}
            onClose={() => setDeleteIds(null)}
          />
        )}
        {moveIds && (
          <MoveDialog ids={moveIds} onClose={() => setMoveIds(null)} />
        )}
        {previewId && (
          <DrawersPreview
            fileId={previewId}
            onNavigate={setPreviewId}
            onClose={() => setPreviewId(null)}
          />
        )}
        <DrawersToasts />
        {vaultOpen && (
          <ZkVaultDialog
            appName="Drawers"
            onClose={() => setVaultOpen(false)}
          />
        )}
        {showLoginModal && (
          <LoginModal onClose={() => setShowLoginModal(false)} />
        )}
      </div>
    </DrawersUiContext.Provider>
  );
}

/** Arrow keys move focus (and selection) between items, grid-aware. */
function moveFocus(e: KeyboardEvent) {
  const items = Array.from(
    document.querySelectorAll<HTMLElement>(".dr-content [data-file-id]"),
  );
  if (items.length === 0) return;
  e.preventDefault();
  const active = document.activeElement as HTMLElement | null;
  let index = items.findIndex((el) => el === active);
  if (index === -1) {
    const selected = Array.from(drawersStore.getSelectedFiles());
    index = items.findIndex(
      (el) => el.dataset.fileId === selected[selected.length - 1],
    );
  }
  let next: number;
  if (index === -1) next = 0;
  else if (e.key === "ArrowLeft") next = index - 1;
  else if (e.key === "ArrowRight") next = index + 1;
  else {
    // Find the nearest item in the row above / below by position
    const rect = items[index].getBoundingClientRect();
    const dir = e.key === "ArrowDown" ? 1 : -1;
    const candidates = items
      .map((el, i) => ({ i, r: el.getBoundingClientRect() }))
      .filter(({ r }) =>
        dir > 0 ? r.top > rect.top + 4 : r.top < rect.top - 4,
      );
    if (candidates.length === 0) return;
    const rowTop =
      dir > 0
        ? Math.min(...candidates.map((c) => c.r.top))
        : Math.max(...candidates.map((c) => c.r.top));
    const row = candidates.filter((c) => Math.abs(c.r.top - rowTop) < 4);
    next = row.reduce((best, c) =>
      Math.abs(c.r.left - rect.left) < Math.abs(best.r.left - rect.left)
        ? c
        : best,
    ).i;
  }
  next = Math.max(0, Math.min(items.length - 1, next));
  const el = items[next];
  el.focus();
  el.scrollIntoView({ block: "nearest" });
  drawersStore.select(el.dataset.fileId!, e.shiftKey ? "range" : "replace");
}
