import { Document, DocumentMetadata, HeaderFooter, PageSetup } from "./types";
import { isEmptyHeaderFooter } from "./editor/headerFooter";
import { isDefaultPageSetup } from "./editor/pageSetup";
import { IS_DESKTOP } from "@desk/platform/desktop";
import {
  contentToHtml,
  contentToText,
  htmlDocument,
  htmlToMarkdown,
  isHtml,
  stripComments,
  textStats,
} from "./editor/html";

type DocumentListener = () => void;

function generateId(): string {
  return (
    "doc_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9)
  );
}

const DEFAULT_CONTENT = "";

const STORAGE_KEY = "letters-document";

/**
 * Where the document is kept in localStorage. The browser keeps one document;
 * the desktop app has one per window (/docs?doc=<id>), whose file on disk is
 * the real copy (see desktopFile.ts). A desktop window opened without an id
 * gets a new one (added to `url`): a new, untitled document.
 */
export function storageKeyFor(desktop: boolean, url?: URL): string {
  if (!desktop || !url) return STORAGE_KEY;
  let id = url.searchParams.get("doc");
  if (!id || !/^[\w-]+$/.test(id)) {
    id = generateId();
    url.searchParams.set("doc", id);
  }
  return `${STORAGE_KEY}:${id}`;
}

class DocumentStore {
  private document: Document;
  private listeners: Set<DocumentListener> = new Set();
  private saveError: string | null = null;
  private readonly storageKey = (() => {
    if (typeof window === "undefined") return STORAGE_KEY;
    const url = new URL(window.location.href);
    const key = storageKeyFor(IS_DESKTOP, url);
    if (url.href !== window.location.href)
      window.history.replaceState(window.history.state, "", url);
    return key;
  })();

  constructor() {
    this.document = this.loadFromStorage() || this.createNewDocument();
  }

  /** Stop keeping this document in localStorage (its window is closing). */
  forget(): void {
    if (this.storageKey === STORAGE_KEY) return;
    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      // unavailable: nothing was kept
    }
  }

  private createNewDocument(id?: string): Document {
    return {
      id: id || generateId(),
      title: "Untitled Document",
      content: DEFAULT_CONTENT,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  private loadFromStorage(): Document | null {
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) {
        const doc: Document = JSON.parse(saved);
        // Documents used to be stored as Markdown; the editor works in HTML
        if (doc.content && !isHtml(doc.content))
          doc.content = contentToHtml(doc.content);
        return doc;
      }
    } catch (e) {
      console.error("Failed to load document from storage:", e);
    }
    return null;
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.document));
      this.saveError = null;
    } catch (e) {
      console.error("Failed to save document to storage:", e);
      this.saveError = e instanceof Error ? e.message : String(e);
    }
  }

  getDocument(): Document {
    return this.document;
  }

  /** Why the last save failed (usually: storage full), or null. */
  getSaveError(): string | null {
    return this.saveError;
  }

  getContent(): string {
    return this.document.content;
  }

  getTitle(): string {
    return this.document.title;
  }

  setContent(content: string): void {
    this.document.content = content;
    this.document.updatedAt = Date.now();
    this.saveToStorage();
    this.notify();
  }

  setTitle(title: string): void {
    this.document.title = title;
    this.document.updatedAt = Date.now();
    this.saveToStorage();
    this.notify();
  }

  /** Insert > Header & footer (undefined or an empty one removes it). */
  setHeaderFooter(headerFooter: HeaderFooter | undefined): void {
    this.document.headerFooter = isEmptyHeaderFooter(headerFooter)
      ? undefined
      : headerFooter;
    this.document.updatedAt = Date.now();
    this.saveToStorage();
    this.notify();
  }

  /** File > Page setup (undefined or the default one removes it). */
  setPageSetup(pageSetup: PageSetup | undefined): void {
    this.document.pageSetup = isDefaultPageSetup(pageSetup)
      ? undefined
      : pageSetup;
    this.document.updatedAt = Date.now();
    this.saveToStorage();
    this.notify();
  }

  /** Review > Track changes, on or off (saved with the document, like Word). */
  setTrackChanges(on: boolean): void {
    if (!!this.document.trackChanges === on) return;
    if (on) this.document.trackChanges = true;
    else delete this.document.trackChanges;
    this.document.updatedAt = Date.now();
    this.saveToStorage();
    this.notify();
  }

  newDocument(): void {
    this.document = this.createNewDocument();
    this.saveToStorage();
    this.notify();
  }

  loadDocument(doc: Document): void {
    this.document = doc;
    this.saveToStorage();
    this.notify();
  }

  getMetadata(): DocumentMetadata {
    const { wordCount, charCount } = textStats(
      contentToText(this.document.content),
    );
    const readingTime = Math.max(1, Math.ceil(wordCount / 200)); // ~200 wpm average
    return { wordCount, charCount, readingTime };
  }

  exportMarkdown(): string {
    return htmlToMarkdown(this.document.content) + "\n";
  }

  isNewDocument(): boolean {
    // A fresh/empty document (no text and no pictures or tables yet)
    const content = this.document.content;
    return (
      !contentToText(content).trim() && !/<(img|table|hr)\b/i.test(content)
    );
  }

  exportHtml(): string {
    return htmlDocument(
      this.document.title,
      // Without the paragraph names live editing uses (live/dom.ts)
      stripComments(this.document.content).replace(/ data-b="[^"]*"/g, ""),
      this.document.pageSetup,
    );
  }

  subscribe(listener: DocumentListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export const documentStore = new DocumentStore();
