import { CloudFile, CloudProvider } from "./types";

type CloudListener = () => void;

class CloudStore {
  private files: CloudFile[] = [];
  private selectedProvider: CloudProvider = "infomaniak";
  private listeners: Set<CloudListener> = new Set();

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    const saved = localStorage.getItem("eurosheets-cloud-files");
    if (saved) {
      try {
        this.files = JSON.parse(saved);
      } catch {
        this.files = [];
      }
    }

    const provider = localStorage.getItem("eurosheets-cloud-provider");
    if (provider) {
      this.selectedProvider = provider as CloudProvider;
    }
  }

  private saveToStorage(): void {
    localStorage.setItem("eurosheets-cloud-files", JSON.stringify(this.files));
    localStorage.setItem("eurosheets-cloud-provider", this.selectedProvider);
  }

  getFiles(): CloudFile[] {
    return [...this.files];
  }

  getFile(id: string): CloudFile | undefined {
    return this.files.find((f) => f.id === id);
  }

  getProvider(): CloudProvider {
    return this.selectedProvider;
  }

  setProvider(provider: CloudProvider): void {
    this.selectedProvider = provider;
    this.saveToStorage();
    this.notifyListeners();
  }

  // Save a workbook to cloud (mocked - just stores metadata)
  saveFile(workbookId: string, name: string): CloudFile {
    const existing = this.files.find((f) => f.id === workbookId);

    if (existing) {
      existing.name = name;
      existing.updatedAt = new Date().toISOString();
    } else {
      const file: CloudFile = {
        id: workbookId,
        name,
        updatedAt: new Date().toISOString(),
        isPublic: false,
        shareToken: null,
        provider: this.selectedProvider,
      };
      this.files.unshift(file);
    }

    this.saveToStorage();
    this.notifyListeners();
    return this.files.find((f) => f.id === workbookId)!;
  }

  deleteFile(id: string): void {
    this.files = this.files.filter((f) => f.id !== id);
    this.saveToStorage();
    this.notifyListeners();
  }

  renameFile(id: string, name: string): void {
    const file = this.files.find((f) => f.id === id);
    if (file) {
      file.name = name;
      file.updatedAt = new Date().toISOString();
      this.saveToStorage();
      this.notifyListeners();
    }
  }

  toggleShare(id: string): CloudFile | undefined {
    const file = this.files.find((f) => f.id === id);
    if (file) {
      if (file.isPublic) {
        // Turn off sharing
        file.isPublic = false;
        file.shareToken = null;
      } else {
        // Turn on sharing - generate token
        file.isPublic = true;
        file.shareToken = this.generateShareToken();
      }
      this.saveToStorage();
      this.notifyListeners();
      return file;
    }
    return undefined;
  }

  getShareUrl(file: CloudFile): string | null {
    if (!file.isPublic || !file.shareToken) return null;
    const base = window.location.origin + window.location.pathname;
    return `${base}?share=${file.shareToken}`;
  }

  getFileByShareToken(token: string): CloudFile | undefined {
    return this.files.find((f) => f.shareToken === token && f.isPublic);
  }

  private generateShareToken(): string {
    return crypto.randomUUID().replace(/-/g, "").substring(0, 16);
  }

  subscribe(listener: CloudListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(): void {
    this.listeners.forEach((listener) => listener());
  }

  // Clear all files (for logout)
  clear(): void {
    this.files = [];
    this.saveToStorage();
    this.notifyListeners();
  }
}

export const cloudStore = new CloudStore();
