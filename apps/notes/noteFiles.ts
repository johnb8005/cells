// Notes as .md files: Open reads files into notes, and Save writes a note
// back to the file it came from (or asks where, the first time). The desktop
// app uses the system Open and Save dialogs; browsers that can (Chrome, Edge)
// use their file pickers, so Save writes to the same file again; others get
// a file input to open and a download to save.
//
// Which file a note belongs to is kept on this device only: a path in the
// desktop app, a file handle in the browser (kept in IndexedDB, so Save still
// writes to the same file after a reload; the browser may ask once to allow
// it). The note itself still syncs through the vault as usual.
import { IS_DESKTOP } from "@desk/platform/desktop";
import {
  MARKDOWN_EXTENSIONS,
  markdownFileName,
  noteToMarkdown,
} from "./markdown";
import type { MarkdownFile, Note } from "./notesStore";

/** A file read from disk, and where to save it back to. */
export interface OpenedFile extends MarkdownFile {
  path?: string;
  handle?: FileSystemFileHandle;
}

interface FileLink {
  name: string;
  path?: string;
  handle?: FileSystemFileHandle;
}

const PATHS_KEY = "desk-notes-files";
const links = new Map<string, FileLink>();
const listeners = new Set<() => void>();

function storedPaths(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PATHS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function storePaths(paths: Record<string, string>) {
  try {
    localStorage.setItem(PATHS_KEY, JSON.stringify(paths));
  } catch {
    // Not remembered after a restart; Save asks again
  }
}

/** "trip.md" for "/home/ann/trip.md" (or a Windows path). */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The file a note is saved to, if any. */
export function fileOf(noteId: string): FileLink | undefined {
  const link = links.get(noteId);
  if (link) return link;
  const path = storedPaths()[noteId];
  return path ? { name: baseName(path), path } : undefined;
}

export function linkFile(noteId: string, file: Omit<FileLink, "name">) {
  const name = file.handle?.name ?? (file.path ? baseName(file.path) : "");
  links.set(noteId, { ...file, name });
  const paths = storedPaths();
  if (file.path) paths[noteId] = file.path;
  else delete paths[noteId];
  storePaths(paths);
  if (file.handle) void putHandle(noteId, file.handle);
  listeners.forEach((l) => l());
}

// ---- Browser file handles, kept across reloads ----

const DB_NAME = "desk-notes-files";
const DB_STORE = "handles";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function putHandle(noteId: string, handle: FileSystemFileHandle) {
  try {
    const db = await openDb();
    db?.transaction(DB_STORE, "readwrite")
      .objectStore(DB_STORE)
      .put(handle, noteId);
  } catch (e) {
    console.warn("Couldn't remember the note's file:", e);
  }
}

/** Handles saved by an earlier visit; done before Save looks for one. */
const loaded: Promise<void> = (async () => {
  try {
    const db = await openDb();
    if (!db) return;
    const store = db.transaction(DB_STORE).objectStore(DB_STORE);
    await new Promise<void>((resolve) => {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return resolve();
        const id = String(cursor.key);
        const handle = cursor.value as FileSystemFileHandle;
        if (!links.has(id)) links.set(id, { name: handle.name, handle });
        cursor.continue();
      };
      req.onerror = () => resolve();
    });
    listeners.forEach((l) => l());
  } catch {
    // Save asks where again
  }
})();

type Permissions = {
  queryPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
};

/** After a reload the browser asks before writing to the file again. */
async function canWrite(handle: FileSystemFileHandle): Promise<boolean> {
  const h = handle as FileSystemFileHandle & Permissions;
  if (!h.queryPermission || !h.requestPermission) return true;
  if ((await h.queryPermission({ mode: "readwrite" })) === "granted")
    return true;
  return (await h.requestPermission({ mode: "readwrite" })) === "granted";
}

export function onFilesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---- The browser's file pickers, where there are some ----

type PickerType = { description: string; accept: Record<string, string[]> };
type Pickers = {
  showOpenFilePicker?: (o: {
    multiple?: boolean;
    types?: PickerType[];
  }) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (o: {
    suggestedName?: string;
    types?: PickerType[];
  }) => Promise<FileSystemFileHandle>;
};

const MD_TYPES: PickerType[] = [
  {
    description: "Markdown",
    accept: { "text/markdown": MARKDOWN_EXTENSIONS.map((e) => `.${e}`) },
  },
];

const pickers = (): Pickers =>
  typeof window === "undefined" ? {} : (window as unknown as Pickers);

/** True when Open needs the page's own file input (no picker to ask). */
export function needsFileInput(): boolean {
  return !IS_DESKTOP && !pickers().showOpenFilePicker;
}

function cancelled(e: unknown): boolean {
  return e instanceof DOMException && e.name === "AbortError";
}

// ---- Open ----

/** Asks for .md files; none when cancelled. */
export async function pickMarkdownFiles(): Promise<OpenedFile[]> {
  if (IS_DESKTOP) {
    const { pickFilesToOpen, readFileBytes } =
      await import("@desk/platform/desktopFiles");
    const paths = await pickFilesToOpen(
      [{ name: "Markdown", extensions: MARKDOWN_EXTENSIONS }],
      "Open Markdown",
    );
    const decoder = new TextDecoder();
    return Promise.all(
      paths.map(async (path) => ({
        name: baseName(path),
        text: decoder.decode(await readFileBytes(path)),
        path,
      })),
    );
  }
  const open = pickers().showOpenFilePicker;
  if (!open) return [];
  try {
    const handles = await open({ multiple: true, types: MD_TYPES });
    return Promise.all(
      handles.map(async (handle) => {
        const file = await handle.getFile();
        return { name: file.name, text: await file.text(), handle };
      }),
    );
  } catch (e) {
    if (cancelled(e)) return [];
    throw e;
  }
}

// ---- Save ----

async function write(link: FileLink, text: string) {
  if (link.path) {
    const { writeFileBytes } = await import("@desk/platform/desktopFiles");
    await writeFileBytes(link.path, text);
  } else if (link.handle) {
    const out = await link.handle.createWritable();
    await out.write(text);
    await out.close();
  }
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Saves the note as Markdown: to its file, or (the first time, or with
 * `saveAs`) where the person picks. The file's name, or null when cancelled.
 */
export async function saveNote(
  note: Pick<Note, "id" | "title" | "body">,
  saveAs = false,
): Promise<string | null> {
  const text = noteToMarkdown(note.title, note.body);
  await loaded;
  const linked = fileOf(note.id);
  if (
    linked &&
    !saveAs &&
    (linked.path || (linked.handle && (await canWrite(linked.handle))))
  ) {
    await write(linked, text);
    return linked.name;
  }
  const suggested = linked?.name ?? markdownFileName(note.title);
  if (IS_DESKTOP) {
    const { pickSavePath } = await import("@desk/platform/desktopFiles");
    const path = await pickSavePath(
      suggested,
      [{ name: "Markdown", extensions: ["md"] }],
      "Save note",
    );
    if (!path) return null;
    linkFile(note.id, { path });
    await write({ name: baseName(path), path }, text);
    return baseName(path);
  }
  const save = pickers().showSaveFilePicker;
  if (!save) {
    // No way to write a file: it goes to Downloads
    download(suggested, text);
    return suggested;
  }
  try {
    const handle = await save({ suggestedName: suggested, types: MD_TYPES });
    linkFile(note.id, { handle });
    await write({ name: handle.name, handle }, text);
    return handle.name;
  } catch (e) {
    if (cancelled(e)) return null;
    throw e;
  }
}
