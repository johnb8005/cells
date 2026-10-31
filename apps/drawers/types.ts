export interface DriveFile {
  id: string;
  name: string;
  type: "file" | "folder";
  mimeType?: string;
  size?: number;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
  /** Legacy inline content from before file bodies moved to IndexedDB. */
  content?: string;
}

export type ViewMode = "grid" | "list";

export type SortBy = "name" | "date" | "size" | "type";
export type SortOrder = "asc" | "desc";

export interface BreadcrumbItem {
  id: string | null;
  name: string;
}

export type FileKind =
  | "folder"
  | "image"
  | "spreadsheet"
  | "document"
  | "text"
  | "pdf"
  | "audio"
  | "video"
  | "archive"
  | "other";

export interface DrawersNotice {
  id: string;
  type: "success" | "error";
  message: string;
}
