export interface Document {
  id: string;
  title: string;
  content: string; // HTML (older documents were Markdown, converted on load)
  createdAt: number;
  updatedAt: number;
  /** Insert > Header & footer: text and page numbers on every printed page */
  headerFooter?: HeaderFooter;
}

/** Where page numbers go, like Word's Insert > Page Number. */
export type PageNumberPosition = "none" | "header" | "footer";
export type PageNumberAlign = "left" | "center" | "right";
/** "3", or "Page 3 of 5" */
export type PageNumberFormat = "number" | "pageOfTotal";

export interface HeaderFooter {
  /** Plain text at the top of each page (left) */
  header: string;
  /** Plain text at the bottom of each page (left) */
  footer: string;
  pageNumbers: PageNumberPosition;
  pageNumberAlign: PageNumberAlign;
  pageNumberFormat: PageNumberFormat;
  /** Word's "Different first page": nothing on page 1 (a letter's first page) */
  differentFirstPage: boolean;
}

export interface DocumentMetadata {
  wordCount: number;
  charCount: number;
  readingTime: number; // minutes
}
