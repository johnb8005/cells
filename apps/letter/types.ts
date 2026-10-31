export interface Document {
  id: string;
  title: string;
  content: string; // HTML (older documents were Markdown, converted on load)
  createdAt: number;
  updatedAt: number;
}

export interface DocumentMetadata {
  wordCount: number;
  charCount: number;
  readingTime: number; // minutes
}
