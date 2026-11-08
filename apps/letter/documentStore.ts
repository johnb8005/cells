import { Document, DocumentMetadata, HeaderFooter } from "./types";
import { isEmptyHeaderFooter } from "./editor/headerFooter";
import {
  contentToHtml,
  contentToText,
  htmlDocument,
  htmlToMarkdown,
  isHtml,
  textStats,
} from "./editor/html";

type DocumentListener = () => void;

function generateId(): string {
  return (
    "doc_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9)
  );
}

const DEFAULT_CONTENT = "";

class DocumentStore {
  private document: Document;
  private listeners: Set<DocumentListener> = new Set();
  private saveError: string | null = null;

  constructor() {
    this.document = this.loadFromStorage() || this.createNewDocument();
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
      const saved = localStorage.getItem("letters-document");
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
      localStorage.setItem("letters-document", JSON.stringify(this.document));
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
    return htmlDocument(this.document.title, this.document.content);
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
