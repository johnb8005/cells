export interface DriveFile {
  id: string;
  name: string;
  type: "file" | "folder";
  mimeType?: string;
  size?: number;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
  /** When it went to the Trash. Only the item deleted is marked; what's inside goes with it. */
  trashedAt?: number;
  /** Shared with this vault by someone else: their name (Shared with me). */
  sharedBy?: string;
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
  /** A button on the toast, e.g. Undo. */
  action?: { label: string; run: () => void };
}

/** What the main view lists: a folder (or search results), the Trash, or files other vaults shared with this one. */
export type DrawersView = "files" | "trash" | "shared";
