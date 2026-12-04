import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  Download,
  FileUp,
  Moon,
  Plus,
  StickyNote,
  Sun,
  Trash2,
} from "lucide-react";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import { IS_DESKTOP } from "@desk/platform/desktop";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { ProductSwitcher } from "@desk/shell/ProductSwitcher";
import { VaultButton, useZkState } from "@desk/zk/ui/VaultConnect";
import { notesStore, type MarkdownFile, type Note } from "./notesStore";
import {
  MARKDOWN_EXTENSIONS,
  isMarkdownFile,
  markdownFileName,
  markdownToPlain,
  noteToMarkdown,
} from "./markdown";
import { NoteBody, type NoteBodyHandle } from "./NoteBody";
import { notesSync, reconnect, type NotesSyncState } from "./vault";
import "./NotesApp.css";

// The note open in the editor comes from the address: /notes/<id>
function noteIdFromPath(): string | null {
  const path = window.location.pathname.slice(BASE_PATH.length);
  const match = path.match(/^\/notes\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]!) : null;
}

function go(id: string | null, replace = false) {
  const url = `${BASE_PATH}/notes${id ? `/${encodeURIComponent(id)}` : ""}`;
  if (replace) window.history.replaceState({}, "", url);
  else window.history.pushState({}, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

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

async function exportNote(note: Note) {
  const text = noteToMarkdown(note.title, note.body);
  const name = markdownFileName(note.title);
  if (IS_DESKTOP) {
    const { pickSavePath, writeFileBytes } =
      await import("@desk/platform/desktopFiles");
    const path = await pickSavePath(
      name,
      [{ name: "Markdown", extensions: ["md"] }],
      "Export note",
    );
    if (path) await writeFileBytes(path, text);
    return;
  }
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The desktop app's own Open dialog; null when cancelled. */
async function pickDesktopFiles(): Promise<MarkdownFile[]> {
  const { pickFilesToOpen, readFileBytes, fileNameOf } =
    await import("@desk/platform/desktopFiles");
  const paths = await pickFilesToOpen(
    [{ name: "Markdown", extensions: MARKDOWN_EXTENSIONS }],
    "Open Markdown",
  );
  const decoder = new TextDecoder();
  return Promise.all(
    paths.map(async (path) => ({
      name: fileNameOf(path),
      text: decoder.decode(await readFileBytes(path)),
    })),
  );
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
            title="Open a Markdown file (.md)"
            aria-label="Open a Markdown file"
          >
            <FileUp size={18} />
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
              <FileUp size={16} /> Open .md file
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

function NoteEditor({ note }: { note: Note }) {
  const bodyRef = useRef<NoteBodyHandle>(null);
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

  const back = () => {
    if (window.history.length > 1 && window.history.state)
      window.history.back();
    else go(null, true);
  };

  const remove = () => {
    notesStore.delete(note.id);
    go(null, true);
  };

  return (
    <>
      <header className="notes-header notes-editor-header">
        <button
          className="notes-icon-btn"
          onClick={back}
          title="Back to notes"
          aria-label="Back to notes"
        >
          <ArrowLeft size={20} />
        </button>
        <div className="notes-editor-actions">
          <button
            className="notes-icon-btn"
            onClick={() => void exportNote(note)}
            title="Export as Markdown (.md)"
            aria-label="Export as Markdown"
          >
            <Download size={18} />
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

  const openFiles = (files: MarkdownFile[]) => {
    const opened = notesStore.addFiles(files);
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

  const pickFiles = async () => {
    if (!IS_DESKTOP) {
      fileRef.current?.click();
      return;
    }
    try {
      openFiles(await pickDesktopFiles());
    } catch (e) {
      console.error("Couldn't open the file:", e);
      setToast("Couldn't open that file.");
    }
  };

  // A vault unlocked earlier on this device (or a sign-in coming back)
  useEffect(() => {
    void reconnect();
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
        <NoteEditor key={open.id} note={open} />
      ) : (
        <NotesList notes={notes} onOpenFiles={() => void pickFiles()} />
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
