// The desktop app's file behaviour, shared by Cells and Letter: the window
// title follows the file name and its unsaved changes, Ctrl+N/O/S/Shift+S/W
// work like in any desktop app, and closing a window with unsaved changes
// asks to save them first. Does nothing in the browser.
import { useEffect, useRef } from "react";
import { IS_DESKTOP } from "./desktop";
import {
  askToSaveChanges,
  closeWindow,
  onWindowClose,
  setWindowTitle,
  windowTitle,
} from "./desktopFiles";

export interface DesktopFileHandlers {
  /** "Cells" or "Letters", the end of the window title */
  appName: string;
  /** The file name (or "Untitled spreadsheet"), for the title and the question */
  name: string;
  /** There are changes that aren't in the file yet */
  dirty: boolean;
  onNew(): void;
  onOpen(): void;
  /** Resolves false when nothing was saved (cancelled, or it failed) */
  onSave(): Promise<boolean>;
  onSaveAs(): Promise<boolean>;
  /** The window is closing (saved, or the changes were let go) */
  onClose?(): Promise<void> | void;
}

/** True for the platform's command key: Ctrl, or ⌘ on a Mac. */
function commandKey(e: KeyboardEvent): boolean {
  const mac = /mac/i.test(navigator.platform);
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/**
 * Which file command a key press is: "new", "open", "save", "saveAs",
 * "close", or null for other keys.
 */
export function fileShortcut(
  e: Pick<KeyboardEvent, "key" | "shiftKey" | "altKey">,
  command: boolean,
): "new" | "open" | "save" | "saveAs" | "close" | null {
  if (!command || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "s") return e.shiftKey ? "saveAs" : "save";
  if (e.shiftKey) return null;
  if (key === "n") return "new";
  if (key === "o") return "open";
  if (key === "w") return "close";
  return null;
}

export function useDesktopFile(handlers: DesktopFileHandlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  const { name, dirty, appName } = handlers;
  useEffect(() => {
    if (!IS_DESKTOP) return;
    void setWindowTitle(windowTitle(name, dirty, appName)).catch((e) =>
      console.error("Couldn't set the window title:", e),
    );
  }, [name, dirty, appName]);

  useEffect(() => {
    if (!IS_DESKTOP) return;
    const onKey = (e: KeyboardEvent) => {
      const command = fileShortcut(e, commandKey(e));
      if (!command) return;
      e.preventDefault();
      e.stopPropagation();
      const h = latest.current;
      if (command === "new") h.onNew();
      else if (command === "open") h.onOpen();
      else if (command === "save") void h.onSave();
      else if (command === "saveAs") void h.onSaveAs();
      else void closeWindow();
    };
    // Capture: before the grid or the editor see the key
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (!IS_DESKTOP) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    onWindowClose(async () => {
      const h = latest.current;
      if (h.dirty) {
        const answer = await askToSaveChanges(h.name);
        if (answer === "cancel") return false;
        if (answer === "save" && !(await h.onSave())) return false;
      }
      await h.onClose?.();
      return true;
    }).then(
      (unlisten) => (cancelled ? unlisten() : (stop = unlisten)),
      (e) => console.error("Couldn't watch the window closing:", e),
    );
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);
}
