import React, { useState, useEffect } from "react";
import {
  HardDrive,
  Folder,
  Clock,
  Star,
  Trash2,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import { drawersStore } from "./drawersStore";
import { DriveFile } from "./types";
import "./DrawersSidebar.css";

interface FolderTreeItemProps {
  folder: DriveFile;
  level: number;
  currentFolderId: string | null;
  onSelect: (folderId: string | null) => void;
}

function FolderTreeItem({
  folder,
  level,
  currentFolderId,
  onSelect,
}: FolderTreeItemProps) {
  const [expanded, setExpanded] = useState(false);
  const [childFolders, setChildFolders] = useState<DriveFile[]>([]);

  useEffect(() => {
    const updateChildren = () => {
      const children = drawersStore
        .getAllFiles()
        .filter((f) => f.type === "folder" && f.parentId === folder.id);
      setChildFolders(children);
    };

    updateChildren();
    return drawersStore.subscribe(updateChildren);
  }, [folder.id]);

  const hasChildren = childFolders.length > 0;
  const isActive = currentFolderId === folder.id;

  return (
    <div className="folder-tree-item">
      <button
        className={`folder-tree-btn ${isActive ? "active" : ""}`}
        style={{ paddingLeft: `${12 + level * 16}px` }}
        onClick={() => onSelect(folder.id)}
      >
        {hasChildren ? (
          <span
            className="folder-expand"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(!expanded);
            }}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        ) : (
          <span className="folder-expand-placeholder" />
        )}
        <Folder size={16} />
        <span className="folder-name">{folder.name}</span>
      </button>
      {expanded && hasChildren && (
        <div className="folder-tree-children">
          {childFolders.map((child) => (
            <FolderTreeItem
              key={child.id}
              folder={child}
              level={level + 1}
              currentFolderId={currentFolderId}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function DrawersSidebar() {
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [rootFolders, setRootFolders] = useState<DriveFile[]>([]);
  const [stats, setStats] = useState({ used: 0, fileCount: 0, folderCount: 0 });

  useEffect(() => {
    const updateState = () => {
      setCurrentFolderId(drawersStore.getCurrentFolderId());
      setRootFolders(
        drawersStore
          .getAllFiles()
          .filter((f) => f.type === "folder" && f.parentId === null),
      );
      setStats(drawersStore.getStorageStats());
    };

    updateState();
    return drawersStore.subscribe(updateState);
  }, []);

  const handleSelect = (folderId: string | null) => {
    drawersStore.setCurrentFolder(folderId);
  };

  const formatSize = (bytes: number): string => {
    if (bytes === 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  };

  return (
    <div className="drawers-sidebar">
      <div className="sidebar-nav">
        <button
          className={`sidebar-nav-btn ${currentFolderId === null ? "active" : ""}`}
          onClick={() => handleSelect(null)}
        >
          <HardDrive size={18} />
          <span>My Drawers</span>
        </button>

        <div className="sidebar-section">
          <div className="sidebar-section-title">Folders</div>
          <div className="folder-tree">
            {rootFolders.map((folder) => (
              <FolderTreeItem
                key={folder.id}
                folder={folder}
                level={0}
                currentFolderId={currentFolderId}
                onSelect={handleSelect}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="sidebar-footer">
        <div className="storage-info">
          <div className="storage-label">Storage</div>
          <div className="storage-stats">{formatSize(stats.used)} used</div>
          <div className="storage-counts">
            {stats.fileCount} files, {stats.folderCount} folders
          </div>
        </div>
      </div>
    </div>
  );
}
