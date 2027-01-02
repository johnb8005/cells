import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  FolderOpen,
  Moon,
  Save,
  Plus,
  StickyNote,
  Sun,
  Trash2,
} from "lucide-react";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { VaultButton, openVault, useZkState } from "@desk/zk/ui/VaultConnect";
import { zkSession } from "@desk/zk/zkSession";
import { notesStore, type Note } from "./notesStore";
import { isMarkdownFile, markdownToPlain } from "./markdown";
import { NoteBody, type NoteBodyHandle } from "./NoteBody";
import {
  fileOf,
  linkFile,
  needsFileInput,
  onFilesChange,
  pickMarkdownFiles,
  saveNote,
  type OpenedFile,
} from "./noteFiles";
import { notesSync, reconnect, type NotesSyncState } from "./vault";
import {
  OpenFileError,
  openDrawersFile,
  openVaultFile,
} from "./openFromDrawers";
import { backToList, go, noteIdFromPath } from "./notesNav";
import {
  OpenedFileGoneError,
  clearOpenedFileFromAddress,
  openedFileFromSearch,
  readOpenedFile,
} from "@desk/platform/openedFiles";
import "./NotesApp.css";

function useNotes(): Note[] {
  const [, force] = useState(0);
  useEffect(() => notesStore.subscribe(() => force((n) => n + 1)), []);
  return notesStore.list();
}

function useOpenNoteId(): string | null {
  return useSyncExternalStore((onChange) => {
    window.addEventListener("popstate", onChange);
    return () => window.removeEventListener("popstate", onChange);
  }, noteIdFromPath);
}

export function formatCreated(at: number, now = Date.now()): string {
  const date = new Date(at);
  const today = new Date(now);
  const time = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`;
  const sameYear = date.getFullYear() === today.getFullYear();
  const day = date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  });
  return `${day}, ${time}`;
}

function ThemeButton() {
  const { resolvedTheme } = useTheme();
  return (
    <button
      className="notes-icon-btn"
      onClick={() => themeStore.toggleTheme()}
      title="Toggle theme"
      aria-label="Toggle theme"
    >
      {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

function useSync(): NotesSyncState {
  return useSyncExternalStore(
    (cb) => notesSync.subscribe(cb),
    () => notesSync.getState(),
  );
}

export function syncText(sync: NotesSyncState, unlocked: boolean): string {
  if (!unlocked) return sync.message ?? "On this device";
  switch (sync.status) {
    case "syncing":
      return "Syncing with your vault…";
    case "synced":
      return "Synced with your vault";
    case "pending":
    case "error":
      return sync.message ?? "Waiting to sync with your vault";
    default:
      return "Connecting to your vault…";
  }
}

/** The shared vault button, with how syncing is going in its tooltip. */
function NotesVaultButton() {
  const zk = useZkState();
  const sync = useSync();
  return (
    <VaultButton
      appName="Notes"
      iconOnly
      title={
        zk.status === "unlocked"
          ? `Vault connected. ${syncText(sync, true)}`
          : "Connect your vault to sync notes across devices"
      }
    />
  );
}

function NotesList({
  notes,
  onOpenFiles,
}: {
  notes: Note[];
  onOpenFiles: () => void;
}) {
  const create = () => go(notesStore.create().id);
  return (
    <>
      <header className="notes-header">
        <h1>
          <StickyNote size={20} /> Notes
        </h1>
        <div className="notes-editor-actions">
          <button
            className="notes-icon-btn"
            onClick={onOpenFiles}
            title="Open .md file"
            aria-label="Open .md file"
          >
            <FolderOpen size={18} />
          </button>
          <NotesVaultButton />
          <ThemeButton />
        </div>
      </header>
      <main className="notes-main">
        {notes.length === 0 ? (
          <div className="notes-empty">
            <StickyNote size={40} />
            <p>No notes yet</p>
            <span>Tap + to write one, or open a Markdown file.</span>
            <button className="notes-empty-btn" onClick={onOpenFiles}>
              <FolderOpen size={16} /> Open .md file
            </button>
          </div>
        ) : (
          <ul className="notes-list">
            {notes.map((note) => {
              const text = markdownToPlain(note.body);
              const title = note.title.trim();
              const preview = (
                title ? text : text.split("\n").slice(1).join("\n")
              )
                .split("\n")
                .slice(0, 2)
                .join(" · ");
              const heading = title || text.split("\n")[0] || "";
              return (
                <li key={note.id}>
                  <button className="notes-item" onClick={() => go(note.id)}>
                    <span
                      className={`notes-item-title${heading ? "" : " is-untitled"}`}
                    >
                      {heading || "Untitled"}
                    </span>
                    {preview && (
                      <span className="notes-item-preview">{preview}</span>
                    )}
                    <time
                      className="notes-item-date"
                      dateTime={new Date(note.createdAt).toISOString()}
                    >
                      {formatCreated(note.createdAt)}
                    </time>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </main>
      <button
        className="notes-fab"
        onClick={create}
        title="New note"
        aria-label="New note"
      >
        <Plus size={26} />
      </button>
    </>
  );
}

function useLinkedFile(noteId: string): string | undefined {
  const [, force] = useState(0);
  useEffect(() => onFilesChange(() => force((n) => n + 1)), []);
  return fileOf(noteId)?.name;
}

function NoteEditor({
  note,
  onOpenFiles,
  onSave,
}: {
  note: Note;
  onOpenFiles: () => void;
  onSave: (note: Note, saveAs: boolean) => void;
}) {
  const bodyRef = useRef<NoteBodyHandle>(null);
  const fileName = useLinkedFile(note.id);

  // Ctrl+S saves, Ctrl+Shift+S saves as, Ctrl+O opens
  const latest = useRef(note);
  latest.current = note;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        onSave(latest.current, e.shiftKey);
      } else if (key === "o" && !e.shiftKey) {
        e.preventDefault();
        onOpenFiles();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSave, onOpenFiles]);
  const titleRef = useRef<HTMLInputElement>(null);

  // A new note starts in the title
  useEffect(() => {
    if (!note.title && !markdownToPlain(note.body)) titleRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  // Leaving an empty note throws it away, like Android's Notes
  useEffect(() => {
    const id = note.id;
    return () => {
      // After the move, and not when the editor only remounts (StrictMode)
      setTimeout(() => {
        if (noteIdFromPath() !== id) notesStore.discardIfBlank(id);
      });
    };
  }, [note.id]);

  const remove = () => {
    notesStore.delete(note.id);
    go(null, true);
  };

  return (
    <>
      <header className="notes-header notes-editor-header">
        <button
          className="notes-icon-btn"
          onClick={() => backToList()}
          title="Back to notes"
          aria-label="Back to notes"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="notes-editor-actions">
          <button
            className="notes-icon-btn"
            onClick={onOpenFiles}
            title="Open .md file"
            aria-label="Open .md file"
          >
            <FolderOpen size={18} />
          </button>
          <button
            className="notes-icon-btn"
            onClick={(e) => onSave(note, e.shiftKey)}
            title={
              fileName
                ? `Save to ${fileName} (Shift-click to save as)`
                : "Save as .md file"
            }
            aria-label="Save as .md file"
          >
            <Save size={18} />
          </button>
          <button
            className="notes-icon-btn"
            onClick={remove}
            title="Delete note"
            aria-label="Delete note"
          >
            <Trash2 size={18} />
          </button>
        </div>
      </header>
      <main className="notes-main notes-editor">
        <input
          ref={titleRef}
          className="notes-title-input"
          value={note.title}
          placeholder="Title"
          aria-label="Title"
          onChange={(e) =>
            notesStore.update(note.id, { title: e.target.value })
          }
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              bodyRef.current?.focus();
            }
          }}
        />
        <time
          className="notes-editor-date"
          dateTime={new Date(note.createdAt).toISOString()}
        >
          Created {formatCreated(note.createdAt)}
          {fileName && <span className="notes-file-name"> · {fileName}</span>}
        </time>
        <NoteBody
          ref={bodyRef}
          body={note.body}
          onChange={(body) => notesStore.update(note.id, { body })}
        />
      </main>
    </>
  );
}

export function NotesApp() {
  const notes = useNotes();
  const openId = useOpenNoteId();
  const open = openId ? notesStore.get(openId) : undefined;
  const zk = useZkState();
  const sync = useSync();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const openFiles = (files: OpenedFile[]) => {
    const opened = notesStore.addFiles(files);
    opened.forEach((note, i) => {
      const { path, handle } = files[i]!;
      if (path || handle) linkFile(note.id, { path, handle });
    });
    if (opened.length === 1) go(opened[0]!.id);
    else if (opened.length) setToast(`Opened ${opened.length} files as notes`);
  };

  const readPicked = async (list: FileList | File[]) => {
    const files = [...list].filter((f) => isMarkdownFile(f.name, f.type));
    if (!files.length) {
      setToast("Choose a Markdown (.md) file.");
      return;
    }
    try {
      openFiles(
        await Promise.all(
          files.map(async (f) => ({ name: f.name, text: await f.text() })),
        ),
      );
    } catch (e) {
      console.error("Couldn't read the file:", e);
      setToast("Couldn't read that file.");
    }
  };

  // Desktop: a .md double-clicked in the file manager arrives as ?file=.
  // It opens as a note linked to the file, so saving writes back to it.
  const openFilesRef = useRef(openFiles);
  openFilesRef.current = openFiles;
  useEffect(() => {
    if (!IS_DESKTOP) return;
    const path = new URLSearchParams(window.location.search).get("file");
    import("@desk/platform/desktopFiles")
      .then(({ takeFileFromAddress }) => takeFileFromAddress())
      .then(
        async (file) =>
          file &&
          path &&
          openFilesRef.current([
            { name: file.name, text: await file.text(), path },
          ]),
      )
      .catch((e) => {
        console.error("Couldn't open the Markdown file:", e);
        setToast("Couldn't open that file.");
      });
  }, []);

  // Android app: a Markdown file another app opened with Desk ("Open with",
  // Share) arrives as ?appFile=. It opens as a new note, a copy.
  useEffect(() => {
    const opened = openedFileFromSearch(window.location.search, "Note.md");
    if (!opened) return;
    clearOpenedFileFromAddress();
    readOpenedFile(opened, "text/markdown")
      .then(async (file) =>
        openFilesRef.current([{ name: file.name, text: await file.text() }]),
      )
      .catch((e) => {
        if (!(e instanceof OpenedFileGoneError))
          console.error("Couldn't open the Markdown file:", e);
        setToast(
          e instanceof OpenedFileGoneError
            ? e.message
            : "Couldn't open that file.",
        );
      });
  }, []);

  const pickFiles = useCallback(async () => {
    if (needsFileInput()) {
      fileRef.current?.click();
      return;
    }
    try {
      openFiles(await pickMarkdownFiles());
    } catch (e) {
      console.error("Couldn't open the file:", e);
      setToast("Couldn't open that file.");
    }
  }, []);

  const save = useCallback(async (note: Note, saveAs: boolean) => {
    try {
      const name = await saveNote(note, saveAs);
      if (name) setToast(`Saved to ${name}`);
    } catch (e) {
      console.error("Couldn't save the note:", e);
      setToast("Couldn't save the file.");
    }
  }, []);
  const openPicked = useCallback(() => void pickFiles(), [pickFiles]);
  const savePicked = useCallback(
    (note: Note, saveAs: boolean) => void save(note, saveAs),
    [save],
  );

  // A vault unlocked earlier on this device (or a sign-in coming back)
  useEffect(() => {
    void reconnect();
  }, []);

  // "Open with Notes" in Drawers: /notes?drawersFile=<id> for a file kept in
  // this browser, /notes?vaultFile=<id> for one in the vault. Locked: ask to
  // unlock, and open it once the vault is.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const drawersFile = params.get("drawersFile");
    const vaultFile = params.get("vaultFile");
    if (drawersFile) {
      openDrawersFile(drawersFile).then(
        (id) => go(id, true),
        (e) => {
          console.error("Couldn't open the file from Drawers:", e);
          go(null, true);
          setToast(
            e instanceof OpenFileError
              ? e.message
              : "Couldn't open this file from Drawers.",
          );
        },
      );
      return;
    }
    if (!vaultFile) return;
    let done = false;
    const tryOpen = async () => {
      if (done || !(await zkSession.restore())) return false;
      done = true;
      const id = await openVaultFile(vaultFile).catch((e) => {
        console.error("Couldn't open the vault file:", e);
        return null;
      });
      if (id) go(id, true);
      else {
        go(null, true);
        setToast(
          "Couldn't open this file. Check your connection and try again.",
        );
      }
      return true;
    };
    const stop = zkSession.subscribe(() => {
      if (zkSession.getState().status === "unlocked") void tryOpen();
    });
    void tryOpen().then((opened) => {
      if (!opened && !done) openVault("Notes");
    });
    return stop;
  }, []);

  // An address for a note that no longer exists goes back to the list
  useEffect(() => {
    if (openId && !open) go(null, true);
  }, [openId, open]);

  return (
    <div
      className={`notes-app${dragging ? " is-dragging" : ""}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        void readPicked(e.dataTransfer.files);
      }}
    >
      {open ? (
        <NoteEditor
          key={open.id}
          note={open}
          onOpenFiles={openPicked}
          onSave={savePicked}
        />
      ) : (
        <NotesList notes={notes} onOpenFiles={openPicked} />
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files) void readPicked(e.target.files);
          e.target.value = "";
        }}
      />
      {toast && (
        <div className="notes-toast" role="status">
          {toast}
        </div>
      )}
      <footer className="notes-status-bar">
        <span
          className={`notes-sync is-${zk.status === "unlocked" ? sync.status : "local"}`}
        >
          {notes.length} note{notes.length === 1 ? "" : "s"} ·{" "}
          {syncText(sync, zk.status === "unlocked")}
        </span>
        <div className="notes-status-right">
          <InstallButton appId="notes" />
          <ProductSwitcher currentProduct="notes" />
        </div>
      </footer>
    </div>
  );
}
