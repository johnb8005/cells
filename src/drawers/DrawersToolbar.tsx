import React, { useState, useRef, useEffect } from "react";
import {
  HardDrive,
  Upload,
  FolderPlus,
  Grid,
  List,
  Search,
  Trash2,
  Download,
  Moon,
  Sun,
  ChevronDown,
  ArrowUpDown,
  Cloud,
  User,
} from "lucide-react";
import { drawersStore } from "./drawersStore";
import { themeStore } from "../theme/themeStore";
import { useTheme } from "../theme/useTheme";
import { authStore } from "../auth/authStore";
import { ViewMode, SortBy } from "./types";
import "./DrawersToolbar.css";

interface DrawersToolbarProps {
  onToggleCloud?: () => void;
  cloudOpen?: boolean;
  onShowLogin?: () => void;
}

export function DrawersToolbar({
  onToggleCloud,
  cloudOpen,
  onShowLogin,
}: DrawersToolbarProps) {
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { resolvedTheme } = useTheme();
  const [isLoggedIn, setIsLoggedIn] = useState(authStore.isLoggedIn());
  const [viewMode, setViewMode] = useState<ViewMode>(
    drawersStore.getViewMode(),
  );
  const [selectedCount, setSelectedCount] = useState(0);

  useEffect(() => {
    return authStore.subscribe(() => {
      setIsLoggedIn(authStore.isLoggedIn());
    });
  }, []);

  useEffect(() => {
    return drawersStore.subscribe(() => {
      setViewMode(drawersStore.getViewMode());
      setSelectedCount(drawersStore.getSelectedFiles().size);
    });
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        sortMenuRef.current &&
        !sortMenuRef.current.contains(e.target as Node)
      ) {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleUpload = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files) {
      for (let i = 0; i < files.length; i++) {
        await drawersStore.uploadFile(files[i]);
      }
    }
    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleNewFolder = () => {
    const name = prompt("Enter folder name:");
    if (name) {
      drawersStore.createFolder(name);
    }
  };

  const handleDelete = () => {
    if (selectedCount > 0) {
      if (confirm(`Delete ${selectedCount} item(s)?`)) {
        drawersStore.deleteSelected();
      }
    }
  };

  const handleViewModeChange = (mode: ViewMode) => {
    drawersStore.setViewMode(mode);
  };

  const handleSortChange = (sortBy: SortBy) => {
    const currentSortBy = drawersStore.getSortBy();
    if (currentSortBy === sortBy) {
      // Toggle order
      drawersStore.setSortOrder(
        drawersStore.getSortOrder() === "asc" ? "desc" : "asc",
      );
    } else {
      drawersStore.setSortBy(sortBy);
      drawersStore.setSortOrder("asc");
    }
    setSortMenuOpen(false);
  };

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    drawersStore.setSearchQuery(e.target.value);
  };

  const toggleTheme = () => {
    themeStore.toggleTheme();
  };

  return (
    <div className="drawers-toolbar">
      <div className="toolbar-left">
        <div className="toolbar-logo">
          <HardDrive size={20} />
          <span>Drawers</span>
        </div>

        <button
          className="toolbar-action-btn"
          onClick={handleUpload}
          title="Upload files"
        >
          <Upload size={18} />
          <span>Upload</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={handleFileChange}
        />

        <button
          className="toolbar-action-btn"
          onClick={handleNewFolder}
          title="New folder"
        >
          <FolderPlus size={18} />
          <span>New Folder</span>
        </button>

        {selectedCount > 0 && (
          <button
            className="toolbar-action-btn danger"
            onClick={handleDelete}
            title="Delete selected"
          >
            <Trash2 size={18} />
            <span>Delete ({selectedCount})</span>
          </button>
        )}
      </div>

      <div className="toolbar-center">
        <div className="toolbar-search">
          <Search size={18} />
          <input
            type="text"
            placeholder="Search files..."
            value={searchQuery}
            onChange={handleSearch}
          />
        </div>
      </div>

      <div className="toolbar-right">
        {/* Sort menu */}
        <div className="toolbar-menu" ref={sortMenuRef}>
          <button
            className={`toolbar-btn ${sortMenuOpen ? "active" : ""}`}
            onClick={() => setSortMenuOpen(!sortMenuOpen)}
            title="Sort"
          >
            <ArrowUpDown size={18} />
          </button>
          {sortMenuOpen && (
            <div className="toolbar-dropdown">
              <button onClick={() => handleSortChange("name")}>Name</button>
              <button onClick={() => handleSortChange("date")}>
                Date modified
              </button>
              <button onClick={() => handleSortChange("size")}>Size</button>
              <button onClick={() => handleSortChange("type")}>Type</button>
            </div>
          )}
        </div>

        {/* View mode toggle */}
        <div className="toolbar-group">
          <button
            className={`toolbar-btn ${viewMode === "grid" ? "active" : ""}`}
            onClick={() => handleViewModeChange("grid")}
            title="Grid view"
          >
            <Grid size={18} />
          </button>
          <button
            className={`toolbar-btn ${viewMode === "list" ? "active" : ""}`}
            onClick={() => handleViewModeChange("list")}
            title="List view"
          >
            <List size={18} />
          </button>
        </div>

        <div className="toolbar-separator" />

        <button
          className={`toolbar-btn cloud-btn ${cloudOpen ? "active" : ""}`}
          onClick={onToggleCloud}
          title="Cloud Storage"
        >
          <Cloud size={18} />
        </button>

        <button
          className="toolbar-btn user-btn"
          onClick={onShowLogin}
          title={isLoggedIn ? "Account" : "Sign In"}
        >
          <User size={18} />
          {isLoggedIn && <span className="user-indicator" />}
        </button>

        <button
          className="toolbar-btn theme-btn"
          onClick={toggleTheme}
          title={`Switch to ${resolvedTheme === "light" ? "dark" : "light"} mode`}
        >
          {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </div>
    </div>
  );
}
