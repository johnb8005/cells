import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft,
  Download,
  List,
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
import { notesStore, type Note } from "./notesStore";
import { continueList, markdownFileName, noteToMarkdown } from "./markdown";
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

function NotesList({ notes }: { notes: Note[] }) {
  const create = () => go(notesStore.create().id);
  return (
    <>
      <header className="notes-header">
        <h1>
          <StickyNote size={20} /> Notes
        </h1>
        <ThemeButton />
      </header>
      <main className="notes-main">
        {notes.length === 0 ? (
          <div className="notes-empty">
            <StickyNote size={40} />
            <p>No notes yet</p>
            <span>Tap + to write one.</span>
          </div>
        ) : (
          <ul className="notes-list">
            {notes.map((note) => (
              <li key={note.id}>
                <button className="notes-item" onClick={() => go(note.id)}>
                  <span
                    className={`notes-item-title${note.title.trim() ? "" : " is-untitled"}`}
                  >
                    {note.title.trim() || "Untitled"}
                  </span>
                  <time
                    className="notes-item-date"
                    dateTime={new Date(note.createdAt).toISOString()}
                  >
                    {formatCreated(note.createdAt)}
                  </time>
                </button>
              </li>
            ))}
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
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);

  // A new note starts in the title
  useEffect(() => {
    if (!note.title && !note.body.replace(/^- ?/, ""))
      titleRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  // Put the caret back after a programmatic edit (a new list item)
  useEffect(() => {
    if (caretRef.current !== null && bodyRef.current) {
      bodyRef.current.setSelectionRange(caretRef.current, caretRef.current);
      caretRef.current = null;
    }
  });

  // Leaving an empty note throws it away, like Android's Notes
  useEffect(() => {
    const id = note.id;
    return () => void notesStore.discardIfBlank(id);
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

  const isList = note.kind === "list";

  const onBodyKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isList || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing)
      return;
    const el = e.currentTarget;
    if (el.selectionStart !== el.selectionEnd) return;
    const next = continueList(note.body, el.selectionStart);
    if (!next) return;
    e.preventDefault();
    caretRef.current = next.caret;
    notesStore.update(note.id, { body: next.body });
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
            className={`notes-icon-btn${isList ? " is-on" : ""}`}
            onClick={() => {
              notesStore.setKind(note.id, isList ? "text" : "list");
              bodyRef.current?.focus();
            }}
            title={isList ? "Make plain text" : "Make bullet list"}
            aria-label="Bullet list"
            aria-pressed={isList}
          >
            <List size={18} />
          </button>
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
        <textarea
          ref={bodyRef}
          className={`notes-body-input${isList ? " is-list" : ""}`}
          value={note.body}
          placeholder={isList ? "- Item" : "Note"}
          aria-label="Note"
          onChange={(e) => notesStore.update(note.id, { body: e.target.value })}
          onKeyDown={onBodyKeyDown}
        />
      </main>
    </>
  );
}

export function NotesApp() {
  const notes = useNotes();
  const openId = useOpenNoteId();
  const open = openId ? notesStore.get(openId) : undefined;

  // An address for a note that no longer exists goes back to the list
  useEffect(() => {
    if (openId && !open) go(null, true);
  }, [openId, open]);

  return (
    <div className="notes-app">
      {open ? (
        <NoteEditor key={open.id} note={open} />
      ) : (
        <NotesList notes={notes} />
      )}
      <footer className="notes-status-bar">
        <span>
          {notes.length} note{notes.length === 1 ? "" : "s"}
        </span>
        <div className="notes-status-right">
          <InstallButton appId="notes" />
          <ProductSwitcher currentProduct="notes" />
        </div>
      </footer>
    </div>
  );
}
