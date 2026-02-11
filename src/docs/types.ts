export interface Document {
  id: string;
  title: string;
  content: string; // Markdown content
  createdAt: number;
  updatedAt: number;
}

export interface DocumentMetadata {
  wordCount: number;
  charCount: number;
  readingTime: number; // minutes
}
