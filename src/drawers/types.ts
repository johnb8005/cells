export interface DriveFile {
  id: string;
  name: string;
  type: 'file' | 'folder';
  mimeType?: string;
  size?: number;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
  content?: string; // For text-based files
  thumbnail?: string;
}

export interface DriveFolder extends DriveFile {
  type: 'folder';
}

export type ViewMode = 'grid' | 'list';

export type SortBy = 'name' | 'date' | 'size' | 'type';
export type SortOrder = 'asc' | 'desc';

export interface BreadcrumbItem {
  id: string | null;
  name: string;
}
