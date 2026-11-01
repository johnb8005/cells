import { createContext, useContext } from "react";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { drawersStore } from "./drawersStore";
import { openWithApp, type OpenWithApp } from "./drawersUtils";
import type { DriveFile } from "./types";

/** UI-level actions shared by the file list, sidebar, context menu and preview. */
export interface DrawersUi {
  openFile(file: DriveFile): void;
  requestDelete(ids: string[]): void;
  requestMove(ids: string[]): void;
  openContextMenu(
    e: React.MouseEvent | MouseEvent,
    fileId: string | null,
  ): void;
  pickUpload(): void;
  /** Open the vault dialog (unlock, create, lock). */
  openVault(): void;
}

export const DrawersUiContext = createContext<DrawersUi | null>(null);

export function useDrawersUi(): DrawersUi {
  const ui = useContext(DrawersUiContext);
  if (!ui) throw new Error("useDrawersUi must be used inside DrawersApp");
  return ui;
}

export const DRAG_MIME = "application/x-drawers-ids";

export function hasExternalFiles(e: React.DragEvent | DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return (
    !!types &&
    Array.from(types).includes("Files") &&
    !Array.from(types).includes(DRAG_MIME)
  );
}

export function readDraggedIds(e: React.DragEvent): string[] {
  try {
    return JSON.parse(e.dataTransfer.getData(DRAG_MIME) || "[]");
  } catch {
    return [];
  }
}

export async function downloadFiles(files: DriveFile[]): Promise<void> {
  const downloadable = files.filter((f) => f.type === "file");
  if (downloadable.length < files.length) {
    drawersStore.showNotice(
      "error",
      "Folders can't be downloaded yet; select the files inside instead",
    );
  }
  for (const file of downloadable) {
    const blob = await drawersStore.getBlob(file.id);
    if (!blob) {
      drawersStore.showNotice(
        "error",
        drawersStore.isOffline()
          ? `"${file.name}" isn't available offline yet`
          : `"${file.name}" has no stored content`,
      );
      continue;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

/**
 * Open a file in the app that edits it: spreadsheets in Cells, documents in
 * Letter. The app reads the file itself on load. From the vault, the app
 * opens the vault entry and saves back to it; from this browser, it imports
 * a copy.
 */
export function openWith(file: DriveFile): void {
  const app = openWithApp(file);
  if (!app) return;
  window.location.href = openWithUrl(file, app, drawersStore.getStorageKind());
}

export function openWithUrl(
  file: DriveFile,
  app: OpenWithApp,
  storage: "local" | "zk",
): string {
  const path = `${BASE_PATH}/${app === "cells" ? "cells" : "docs"}`;
  if (storage === "zk")
    return `${path}?${new URLSearchParams({ vaultFile: file.id })}`;
  const params = new URLSearchParams({ drawersFile: file.id });
  // Cells imports into a new workbook with this id
  if (app === "cells")
    params.set(
      "id",
      "wb_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    );
  return `${path}?${params}`;
}
