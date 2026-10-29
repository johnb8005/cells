import {
  DriveFile,
  ViewMode,
  SortBy,
  SortOrder,
  BreadcrumbItem,
} from "./types";

type DrawersListener = () => void;

const STORAGE_KEY = "drawers-files";

function generateId(): string {
  return (
    "file_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 9)
  );
}

// Default folders to show on first run
const DEFAULT_FILES: DriveFile[] = [
  {
    id: "folder_documents",
    name: "Documents",
    type: "folder",
    parentId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: "folder_spreadsheets",
    name: "Spreadsheets",
    type: "folder",
    parentId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
  {
    id: "folder_images",
    name: "Images",
    type: "folder",
    parentId: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  },
];

class DrawersStore {
  private files: DriveFile[] = [];
  private currentFolderId: string | null = null;
  private selectedFiles: Set<string> = new Set();
  private viewMode: ViewMode = "grid";
  private sortBy: SortBy = "name";
  private sortOrder: SortOrder = "asc";
  private searchQuery: string = "";
  private listeners: Set<DrawersListener> = new Set();

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        this.files = JSON.parse(saved);
      } else {
        this.files = [...DEFAULT_FILES];
        this.saveToStorage();
      }
    } catch (e) {
      console.error("Failed to load files from storage:", e);
      this.files = [...DEFAULT_FILES];
    }
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.files));
    } catch (e) {
      console.error("Failed to save files to storage:", e);
    }
  }

  // Getters
  getAllFiles(): DriveFile[] {
    return this.files;
  }

  getCurrentFolderId(): string | null {
    return this.currentFolderId;
  }

  getFilesInCurrentFolder(): DriveFile[] {
    let files = this.files.filter((f) => f.parentId === this.currentFolderId);

    // Apply search filter
    if (this.searchQuery) {
      const query = this.searchQuery.toLowerCase();
      files = files.filter((f) => f.name.toLowerCase().includes(query));
    }

    // Sort files (folders first, then by sortBy)
    files.sort((a, b) => {
      // Folders always come first
      if (a.type === "folder" && b.type !== "folder") return -1;
      if (a.type !== "folder" && b.type === "folder") return 1;

      let comparison = 0;
      switch (this.sortBy) {
        case "name":
          comparison = a.name.localeCompare(b.name);
          break;
        case "date":
          comparison = a.updatedAt - b.updatedAt;
          break;
        case "size":
          comparison = (a.size || 0) - (b.size || 0);
          break;
        case "type":
          comparison = (a.mimeType || "").localeCompare(b.mimeType || "");
          break;
      }

      return this.sortOrder === "asc" ? comparison : -comparison;
    });

    return files;
  }

  getSelectedFiles(): Set<string> {
    return this.selectedFiles;
  }

  getViewMode(): ViewMode {
    return this.viewMode;
  }

  getSortBy(): SortBy {
    return this.sortBy;
  }

  getSortOrder(): SortOrder {
    return this.sortOrder;
  }

  getSearchQuery(): string {
    return this.searchQuery;
  }

  getFile(id: string): DriveFile | undefined {
    return this.files.find((f) => f.id === id);
  }

  getCurrentFolder(): DriveFile | null {
    if (!this.currentFolderId) return null;
    return this.files.find((f) => f.id === this.currentFolderId) || null;
  }

  getBreadcrumbs(): BreadcrumbItem[] {
    const breadcrumbs: BreadcrumbItem[] = [{ id: null, name: "My Drawers" }];

    let currentId = this.currentFolderId;
    const path: BreadcrumbItem[] = [];

    while (currentId) {
      const folder = this.files.find((f) => f.id === currentId);
      if (folder) {
        path.unshift({ id: folder.id, name: folder.name });
        currentId = folder.parentId;
      } else {
        break;
      }
    }

    return [...breadcrumbs, ...path];
  }

  // Setters / Actions
  setCurrentFolder(folderId: string | null): void {
    this.currentFolderId = folderId;
    this.selectedFiles.clear();
    this.notify();
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.notify();
  }

  setSortBy(sortBy: SortBy): void {
    this.sortBy = sortBy;
    this.notify();
  }

  setSortOrder(order: SortOrder): void {
    this.sortOrder = order;
    this.notify();
  }

  setSearchQuery(query: string): void {
    this.searchQuery = query;
    this.notify();
  }

  toggleFileSelection(fileId: string): void {
    if (this.selectedFiles.has(fileId)) {
      this.selectedFiles.delete(fileId);
    } else {
      this.selectedFiles.add(fileId);
    }
    this.notify();
  }

  selectFile(fileId: string): void {
    this.selectedFiles.clear();
    this.selectedFiles.add(fileId);
    this.notify();
  }

  selectAll(): void {
    const files = this.getFilesInCurrentFolder();
    this.selectedFiles = new Set(files.map((f) => f.id));
    this.notify();
  }

  clearSelection(): void {
    this.selectedFiles.clear();
    this.notify();
  }

  // File operations
  createFolder(name: string): DriveFile {
    const folder: DriveFile = {
      id: generateId(),
      name,
      type: "folder",
      parentId: this.currentFolderId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.files.push(folder);
    this.saveToStorage();
    this.notify();
    return folder;
  }

  createFile(
    name: string,
    mimeType: string,
    content?: string,
    size?: number,
  ): DriveFile {
    const file: DriveFile = {
      id: generateId(),
      name,
      type: "file",
      mimeType,
      size,
      content,
      parentId: this.currentFolderId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.files.push(file);
    this.saveToStorage();
    this.notify();
    return file;
  }

  uploadFile(file: File): Promise<DriveFile> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => {
        const driveFile = this.createFile(
          file.name,
          file.type,
          reader.result as string,
          file.size,
        );
        resolve(driveFile);
      };

      reader.onerror = () => reject(reader.error);

      // Read as data URL for images, text for others
      if (file.type.startsWith("image/")) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    });
  }

  renameFile(fileId: string, newName: string): void {
    const file = this.files.find((f) => f.id === fileId);
    if (file) {
      file.name = newName;
      file.updatedAt = Date.now();
      this.saveToStorage();
      this.notify();
    }
  }

  moveFile(fileId: string, newParentId: string | null): void {
    const file = this.files.find((f) => f.id === fileId);
    if (file) {
      file.parentId = newParentId;
      file.updatedAt = Date.now();
      this.saveToStorage();
      this.notify();
    }
  }

  deleteFile(fileId: string): void {
    // If it's a folder, delete all children recursively
    const file = this.files.find((f) => f.id === fileId);
    if (file?.type === "folder") {
      const children = this.files.filter((f) => f.parentId === fileId);
      children.forEach((child) => this.deleteFile(child.id));
    }

    this.files = this.files.filter((f) => f.id !== fileId);
    this.selectedFiles.delete(fileId);
    this.saveToStorage();
    this.notify();
  }

  deleteSelected(): void {
    const toDelete = Array.from(this.selectedFiles);
    toDelete.forEach((id) => this.deleteFile(id));
  }

  duplicateFile(fileId: string): DriveFile | null {
    const file = this.files.find((f) => f.id === fileId);
    if (!file) return null;

    const duplicate: DriveFile = {
      ...file,
      id: generateId(),
      name: `${file.name} (copy)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.files.push(duplicate);
    this.saveToStorage();
    this.notify();
    return duplicate;
  }

  // Get storage stats
  getStorageStats(): { used: number; fileCount: number; folderCount: number } {
    let used = 0;
    let fileCount = 0;
    let folderCount = 0;

    this.files.forEach((f) => {
      if (f.type === "folder") {
        folderCount++;
      } else {
        fileCount++;
        used += f.size || 0;
      }
    });

    return { used, fileCount, folderCount };
  }

  // Subscription
  subscribe(listener: DrawersListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export const drawersStore = new DrawersStore();
