import { Document, DocumentMetadata } from "./types";

type DocumentListener = () => void;

function generateId(): string {
  return (
    "doc_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9)
  );
}

const DEFAULT_CONTENT = "";

export const WELCOME_CONTENT = `# Welcome to Letters

Start typing to create your document. This editor supports **Markdown** natively.

## Features

- **Bold**, *italic*, and ~~strikethrough~~ text
- [Links](https://example.com)
- Lists (ordered and unordered)
- Code blocks with syntax highlighting
- Tables
- And more!

## Getting Started

Just start typing. Your document is automatically saved locally.

---

*Built with love, cloud-independent.*
`;

class DocumentStore {
  private document: Document;
  private listeners: Set<DocumentListener> = new Set();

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
        return JSON.parse(saved);
      }
    } catch (e) {
      console.error("Failed to load document from storage:", e);
    }
    return null;
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem("letters-document", JSON.stringify(this.document));
    } catch (e) {
      console.error("Failed to save document to storage:", e);
    }
  }

  getDocument(): Document {
    return this.document;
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
    const text = this.document.content.replace(/[#*_~`\[\]()]/g, ""); // Strip markdown
    const words = text
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 0);
    const wordCount = words.length;
    const charCount = text.length;
    const readingTime = Math.max(1, Math.ceil(wordCount / 200)); // ~200 wpm average

    return { wordCount, charCount, readingTime };
  }

  exportMarkdown(): string {
    return this.document.content;
  }

  isNewDocument(): boolean {
    // Check if this is a fresh/empty document (no user content yet)
    const content = this.document.content.trim();
    return content === "" || content === WELCOME_CONTENT.trim();
  }

  exportHtml(): string {
    // Basic markdown to HTML conversion for export
    let html = this.document.content
      .replace(/^### (.*$)/gim, "<h3>$1</h3>")
      .replace(/^## (.*$)/gim, "<h2>$1</h2>")
      .replace(/^# (.*$)/gim, "<h1>$1</h1>")
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.*?)\*/g, "<em>$1</em>")
      .replace(/~~(.*?)~~/g, "<del>$1</del>")
      .replace(/\[(.*?)\]\((.*?)\)/g, '<a href="$2">$1</a>')
      .replace(/^- (.*$)/gim, "<li>$1</li>")
      .replace(/^---$/gim, "<hr>")
      .replace(/\n\n/g, "</p><p>")
      .replace(/\n/g, "<br>");

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>${this.document.title}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 800px; margin: 40px auto; padding: 0 20px; line-height: 1.6; }
    h1, h2, h3 { margin-top: 1.5em; }
    code { background: #f4f4f4; padding: 2px 6px; border-radius: 3px; }
    pre { background: #f4f4f4; padding: 16px; border-radius: 6px; overflow-x: auto; }
    blockquote { border-left: 4px solid #ddd; margin: 0; padding-left: 16px; color: #666; }
  </style>
</head>
<body>
<p>${html}</p>
</body>
</html>`;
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
