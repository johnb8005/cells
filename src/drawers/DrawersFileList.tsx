import React, { useState, useEffect } from "react";
import {
  Folder,
  FileText,
  FileSpreadsheet,
  Image,
  File,
  MoreVertical,
  ChevronRight,
} from "lucide-react";
import { drawersStore } from "./drawersStore";
import { DriveFile, ViewMode, BreadcrumbItem } from "./types";
import "./DrawersFileList.css";

function getFileIcon(file: DriveFile) {
  if (file.type === "folder") {
    return <Folder size={24} className="file-icon folder" />;
  }

  const mimeType = file.mimeType || "";

  if (mimeType.startsWith("image/")) {
    return <Image size={24} className="file-icon image" />;
  }
  if (
    mimeType.includes("spreadsheet") ||
    file.name.endsWith(".xlsx") ||
    file.name.endsWith(".csv")
  ) {
    return <FileSpreadsheet size={24} className="file-icon spreadsheet" />;
  }
  if (
    mimeType.includes("text") ||
    mimeType.includes("document") ||
    file.name.endsWith(".md") ||
    file.name.endsWith(".docx")
  ) {
    return <FileText size={24} className="file-icon document" />;
  }

  return <File size={24} className="file-icon" />;
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatSize(bytes?: number): string {
  if (!bytes) return "-";
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

interface FileItemProps {
  file: DriveFile;
  viewMode: ViewMode;
  isSelected: boolean;
  onSelect: (id: string, multi: boolean) => void;
  onOpen: (file: DriveFile) => void;
  onContextMenu: (e: React.MouseEvent, file: DriveFile) => void;
}

function FileItem({
  file,
  viewMode,
  isSelected,
  onSelect,
  onOpen,
  onContextMenu,
}: FileItemProps) {
  const handleClick = (e: React.MouseEvent) => {
    onSelect(file.id, e.metaKey || e.ctrlKey);
  };

  const handleDoubleClick = () => {
    onOpen(file);
  };

  if (viewMode === "grid") {
    return (
      <div
        className={`file-grid-item ${isSelected ? "selected" : ""}`}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => onContextMenu(e, file)}
      >
        <div className="file-grid-icon">
          {file.type === "file" &&
          file.mimeType?.startsWith("image/") &&
          file.content ? (
            <img
              src={file.content}
              alt={file.name}
              className="file-thumbnail"
            />
          ) : (
            getFileIcon(file)
          )}
        </div>
        <div className="file-grid-name" title={file.name}>
          {file.name}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`file-list-item ${isSelected ? "selected" : ""}`}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={(e) => onContextMenu(e, file)}
    >
      <div className="file-list-icon">{getFileIcon(file)}</div>
      <div className="file-list-name">{file.name}</div>
      <div className="file-list-date">{formatDate(file.updatedAt)}</div>
      <div className="file-list-size">
        {file.type === "folder" ? "-" : formatSize(file.size)}
      </div>
      <button
        className="file-list-more"
        onClick={(e) => onContextMenu(e, file)}
      >
        <MoreVertical size={16} />
      </button>
    </div>
  );
}

export function DrawersFileList() {
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([]);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    file: DriveFile;
  } | null>(null);

  useEffect(() => {
    const updateState = () => {
      setFiles(drawersStore.getFilesInCurrentFolder());
      setViewMode(drawersStore.getViewMode());
      setSelectedFiles(new Set(drawersStore.getSelectedFiles()));
      setBreadcrumbs(drawersStore.getBreadcrumbs());
    };

    updateState();
    return drawersStore.subscribe(updateState);
  }, []);

  // Close context menu on click outside
  useEffect(() => {
    const handleClick = () => setContextMenu(null);
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);

  const handleSelect = (id: string, multi: boolean) => {
    if (multi) {
      drawersStore.toggleFileSelection(id);
    } else {
      drawersStore.selectFile(id);
    }
  };

  const handleOpen = (file: DriveFile) => {
    if (file.type === "folder") {
      drawersStore.setCurrentFolder(file.id);
    } else {
      // Open file based on type
      const mimeType = file.mimeType || "";
      if (
        mimeType.includes("spreadsheet") ||
        file.name.endsWith(".xlsx") ||
        file.name.endsWith(".csv")
      ) {
        window.location.href = "/cells";
      } else if (
        mimeType.includes("text") ||
        mimeType.includes("document") ||
        file.name.endsWith(".md") ||
        file.name.endsWith(".docx")
      ) {
        window.location.href = "/docs";
      } else if (mimeType.startsWith("image/") && file.content) {
        // Show image preview
        window.open(file.content, "_blank");
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent, file: DriveFile) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, file });
  };

  const handleBreadcrumbClick = (id: string | null) => {
    drawersStore.setCurrentFolder(id);
  };

  const handleRename = () => {
    if (contextMenu) {
      const newName = prompt("Enter new name:", contextMenu.file.name);
      if (newName) {
        drawersStore.renameFile(contextMenu.file.id, newName);
      }
      setContextMenu(null);
    }
  };

  const handleDelete = () => {
    if (contextMenu) {
      if (confirm(`Delete "${contextMenu.file.name}"?`)) {
        drawersStore.deleteFile(contextMenu.file.id);
      }
      setContextMenu(null);
    }
  };

  const handleDuplicate = () => {
    if (contextMenu) {
      drawersStore.duplicateFile(contextMenu.file.id);
      setContextMenu(null);
    }
  };

  return (
    <div className="drawers-file-list">
      {/* Breadcrumbs */}
      <div className="file-list-breadcrumbs">
        {breadcrumbs.map((item, index) => (
          <React.Fragment key={item.id ?? "root"}>
            {index > 0 && (
              <ChevronRight size={14} className="breadcrumb-separator" />
            )}
            <button
              className={`breadcrumb-item ${index === breadcrumbs.length - 1 ? "active" : ""}`}
              onClick={() => handleBreadcrumbClick(item.id)}
            >
              {item.name}
            </button>
          </React.Fragment>
        ))}
      </div>

      {/* File grid/list */}
      {files.length === 0 ? (
        <div className="file-list-empty">
          <Folder size={48} strokeWidth={1} />
          <p>This folder is empty</p>
          <span>Drop files here or use the Upload button</span>
        </div>
      ) : viewMode === "grid" ? (
        <div className="file-grid">
          {files.map((file) => (
            <FileItem
              key={file.id}
              file={file}
              viewMode={viewMode}
              isSelected={selectedFiles.has(file.id)}
              onSelect={handleSelect}
              onOpen={handleOpen}
              onContextMenu={handleContextMenu}
            />
          ))}
        </div>
      ) : (
        <div className="file-list">
          <div className="file-list-header">
            <div className="file-list-icon" />
            <div className="file-list-name">Name</div>
            <div className="file-list-date">Modified</div>
            <div className="file-list-size">Size</div>
            <div className="file-list-more" />
          </div>
          {files.map((file) => (
            <FileItem
              key={file.id}
              file={file}
              viewMode={viewMode}
              isSelected={selectedFiles.has(file.id)}
              onSelect={handleSelect}
              onOpen={handleOpen}
              onContextMenu={handleContextMenu}
            />
          ))}
        </div>
      )}

      {/* Context menu */}
      {contextMenu && (
        <div
          className="file-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button onClick={handleRename}>Rename</button>
          <button onClick={handleDuplicate}>Duplicate</button>
          <div className="context-menu-divider" />
          <button className="danger" onClick={handleDelete}>
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
