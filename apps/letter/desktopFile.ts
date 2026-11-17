// Letter in the desktop app: a document is a file on disk. Open, Save and
// Save As use the system dialogs; Word (.docx) is the usual format, Markdown
// and web pages save too. Each window keeps its own working copy (see
// documentStore.ts), dropped when the window closes.
//
// /docs?file=<path> opens a file; /docs alone is a new, untitled document.
import { documentStore } from "./documentStore";
import type { DocxExtras } from "./editor/docx";
import { UnsupportedFileError } from "./openFromDrawers";
import {
  addRecentFile,
  appUrl,
  extensionOf,
  fileNameOf,
  folderOf,
  openWindow,
  pickFilesToOpen,
  pickSavePath,
  readFileBytes,
  removeRecentFile,
  safeFileName,
  showError,
  stemOf,
  writeFileBytes,
  type FileFilter,
} from "@desk/platform/desktopFiles";

export const OPEN_FILTERS: FileFilter[] = [
  { name: "Documents", extensions: ["docx", "md", "markdown", "txt"] },
  { name: "All files", extensions: ["*"] },
];

export const SAVE_FILTERS: FileFilter[] = [
  { name: "Word Document", extensions: ["docx"] },
  { name: "Markdown", extensions: ["md"] },
  { name: "Web Page", extensions: ["html"] },
];

/** The formats Save writes back to; others need Save As. */
const SAVES_TO = ["docx", "md", "markdown", "html", "htm"];

let path: string | null = null;
// What the file holds: the content as read, and as the editor laid it out
// (the editor tidies the markup once it shows it)
let saved = {
  content: "",
  editorContent: "",
  title: "",
  headerFooter: "",
  pageSetup: "",
};

/** The header and footer as text, to compare with what's in the file. */
const headerFooterKey = () =>
  JSON.stringify(documentStore.getDocument().headerFooter ?? null);
const pageSetupKey = () =>
  JSON.stringify(documentStore.getDocument().pageSetup ?? null);
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function filePath(): string | null {
  return path;
}

/** The name in the window title: the file name, or the document's title. */
export function displayName(): string {
  return path
    ? fileNameOf(path)
    : documentStore.getTitle().trim() || "Untitled Document";
}

export function isDirty(): boolean {
  const content = documentStore.getContent();
  return (
    (content !== saved.content && content !== saved.editorContent) ||
    documentStore.getTitle() !== saved.title ||
    headerFooterKey() !== saved.headerFooter ||
    pageSetupKey() !== saved.pageSetup
  );
}

function markSaved(content = documentStore.getContent()) {
  saved = {
    content,
    editorContent: content,
    title: documentStore.getTitle(),
    headerFooter: headerFooterKey(),
    pageSetup: pageSetupKey(),
  };
  notify();
}

/** Start counting changes from the document as it is now (untitled). */
export function startUntitled(): void {
  path = null;
  markSaved();
}

/** The editor showed the document: its tidied markup counts as saved too. */
export function editorShowed(html: string): void {
  if (!isDirty()) saved = { ...saved, editorContent: html };
  notify();
}

/** An untitled, empty and untouched document: a file can replace it. */
export function isBlank(): boolean {
  return !path && !isDirty() && documentStore.isNewDocument();
}

/**
 * HTML for the editor from a file's bytes, by its extension, and a Word
 * file's header and footer.
 */
export async function fileToDocument(
  name: string,
  bytes: Uint8Array,
): Promise<{ content: string } & DocxExtras> {
  const ext = extensionOf(name);
  if (ext === "docx") {
    const { docxToDocument } = await import("./editor/docx");
    return docxToDocument(bytes.slice().buffer);
  }
  if (["md", "markdown", "txt", ""].includes(ext)) {
    const { markdownToHtml } = await import("./editor/html");
    return { content: markdownToHtml(new TextDecoder().decode(bytes)) };
  }
  throw new UnsupportedFileError(
    `Letter can't open “${name}”. It opens Word (.docx), Markdown and text files.`,
  );
}

/**
 * Read `filePath` into this window's document, before the editor shows it.
 * Returns false, after telling the user, when it can't be read.
 */
export async function loadFile(filePath: string): Promise<boolean> {
  const name = fileNameOf(filePath);
  try {
    const { content, headerFooter, pageSetup } = await fileToDocument(
      name,
      await readFileBytes(filePath),
    );
    documentStore.newDocument();
    documentStore.setContent(content);
    documentStore.setHeaderFooter(headerFooter);
    documentStore.setPageSetup(pageSetup);
    documentStore.setTitle(stemOf(filePath));
  } catch (e) {
    console.error("Failed to open", filePath, e);
    removeRecentFile(filePath);
    await showError(
      e instanceof UnsupportedFileError
        ? e.message
        : `Couldn't open “${name}”. It may have been moved or deleted.`,
    );
    return false;
  }
  path = filePath;
  addRecentFile("letter", filePath);
  markSaved();
  return true;
}

/** The file's bytes for the document, in the format of its extension. */
async function serialize(target: string): Promise<Uint8Array | string> {
  const ext = extensionOf(target);
  if (ext === "md" || ext === "markdown") return documentStore.exportMarkdown();
  if (ext === "html" || ext === "htm") return documentStore.exportHtml();
  const [{ Packer }, { htmlToDocx }] = await Promise.all([
    import("docx"),
    import("./editor/docx"),
  ]);
  const doc = await htmlToDocx(
    documentStore.getContent(),
    documentStore.getTitle(),
    documentStore.getDocument().headerFooter,
    documentStore.getDocument().pageSetup,
  );
  return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer());
}

async function writeTo(target: string): Promise<boolean> {
  const content = documentStore.getContent();
  try {
    await writeFileBytes(target, await serialize(target));
  } catch (e) {
    console.error("Failed to save", target, e);
    await showError(
      `Couldn't save “${fileNameOf(target)}”. Check that the folder exists and you can write to it.`,
    );
    return false;
  }
  addRecentFile("letter", target);
  markSaved(content);
  return true;
}

/** Save to the file, or ask where when there's none yet. */
export async function save(): Promise<boolean> {
  if (!path || !SAVES_TO.includes(extensionOf(path))) return saveAs();
  return writeTo(path);
}

/** Ask where to save, then save there; this window then shows that file. */
export async function saveAs(): Promise<boolean> {
  const stem = path
    ? stemOf(path)
    : safeFileName(documentStore.getTitle().trim() || "Untitled Document");
  const ext =
    path && SAVES_TO.includes(extensionOf(path)) ? extensionOf(path) : "docx";
  const chosen = await pickSavePath(
    `${path ? folderOf(path) : ""}${stem}.${ext}`,
    SAVE_FILTERS,
  );
  if (!chosen) return false;
  const target = SAVES_TO.includes(extensionOf(chosen))
    ? chosen
    : `${chosen}.docx`;
  if (!(await writeTo(target))) return false;
  // An untitled document takes the file's name
  const title = documentStore.getTitle().trim();
  if (
    !title ||
    title === "Untitled Document" ||
    (path && title === stemOf(path))
  ) {
    documentStore.setTitle(stemOf(target));
    saved = { ...saved, title: documentStore.getTitle() };
  }
  path = target;
  const url = new URL(window.location.href);
  url.searchParams.set("file", target);
  window.history.replaceState({}, "", url);
  notify();
  return true;
}

/** A new, untitled document in a new window. */
export function newDocument(): void {
  void openWindow(appUrl("letter"), "Letters");
}

/** Pick documents with the system dialog and open them. */
export async function openFiles(): Promise<void> {
  const paths = await pickFilesToOpen(OPEN_FILTERS, "Open document");
  paths.forEach((p, i) => openPath(p, i === 0));
}

/**
 * Open a document file: in this window when it shows a blank untitled
 * document (and `here` allows it), otherwise in a new window.
 */
export function openPath(filePath: string, here = true): void {
  if (filePath === path) return;
  const url = appUrl("letter", { file: filePath });
  if (here && isBlank()) {
    documentStore.forget();
    window.location.assign(url);
  } else {
    void openWindow(url, "Letters");
  }
}
