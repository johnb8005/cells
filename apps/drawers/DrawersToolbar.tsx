import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Cloud,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Menu,
  Moon,
  Plus,
  Search,
  ShieldCheck,
  Lock,
  Sun,
  Upload,
  User,
  X,
} from "lucide-react";
import { drawersStore } from "./drawersStore";
import { useDrawers } from "./useDrawers";
import { useDrawersUi } from "./drawersActions";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { authStore } from "@desk/platform/auth/authStore";
import { ROUTE_BASE as BASE_PATH } from "@desk/platform/config";
import type { SortBy } from "./types";

const SORT_OPTIONS: { id: SortBy; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "date", label: "Last modified" },
  { id: "size", label: "Size" },
  { id: "type", label: "Type" },
];

interface DrawersToolbarProps {
  onToggleSidebar: () => void;
  onToggleCloud: () => void;
  cloudOpen: boolean;
  onShowLogin: () => void;
}

function useClickOutside(
  ref: React.RefObject<HTMLElement | null>,
  open: boolean,
  close: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
}

export function DrawersToolbar({
  onToggleSidebar,
  onToggleCloud,
  cloudOpen,
  onShowLogin,
}: DrawersToolbarProps) {
  useDrawers();
  const ui = useDrawersUi();
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const newMenuRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { resolvedTheme } = useTheme();
  const [isLoggedIn, setIsLoggedIn] = useState(authStore.isLoggedIn());

  useEffect(
    () => authStore.subscribe(() => setIsLoggedIn(authStore.isLoggedIn())),
    [],
  );
  useClickOutside(newMenuRef, newMenuOpen, () => setNewMenuOpen(false));
  useClickOutside(sortMenuRef, sortMenuOpen, () => setSortMenuOpen(false));

  // "/" focuses search, like most file browsers
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        e.key === "/" &&
        !target.closest("input, textarea, [contenteditable]")
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const viewMode = drawersStore.getViewMode();
  const sortBy = drawersStore.getSortBy();
  const sortOrder = drawersStore.getSortOrder();
  const query = drawersStore.getSearchQuery();
  const SortIcon = sortOrder === "asc" ? ArrowUp : ArrowDown;
  const ready = drawersStore.isReady();
  const inVault = drawersStore.getStorageKind() === "zk";

  return (
    <header className="dr-appbar">
      <button
        className="dr-icon-btn dr-only-mobile"
        onClick={onToggleSidebar}
        aria-label="Show folders"
      >
        <Menu size={18} />
      </button>
      <a className="dr-brand" href={`${BASE_PATH}/`} title="Back to Desk home">
        <span className="dr-brand-icon">
          <HardDrive size={16} aria-hidden />
        </span>
        <span className="dr-hide-mobile">Drawers</span>
      </a>

      <div className="dr-menu" ref={newMenuRef}>
        <button
          className="dr-primary-btn"
          onClick={() => setNewMenuOpen(!newMenuOpen)}
          disabled={!ready || drawersStore.isOffline()}
          aria-haspopup="menu"
          aria-expanded={newMenuOpen}
        >
          <Plus size={18} aria-hidden />
          <span className="dr-hide-mobile">New</span>
        </button>
        {newMenuOpen && (
          <div className="dr-dropdown" role="menu">
            <button
              role="menuitem"
              onClick={() => {
                setNewMenuOpen(false);
                drawersStore.createFolder();
              }}
            >
              <FolderPlus size={16} aria-hidden />
              New folder
              <kbd>Shift N</kbd>
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setNewMenuOpen(false);
                ui.pickUpload();
              }}
            >
              <Upload size={16} aria-hidden />
              Upload files
              <kbd>U</kbd>
            </button>
          </div>
        )}
      </div>

      <div className="dr-search">
        <Search size={16} aria-hidden />
        <input
          ref={searchRef}
          type="search"
          placeholder="Search all files"
          aria-label="Search all files"
          value={query}
          onChange={(e) => drawersStore.setSearchQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              drawersStore.setSearchQuery("");
              searchRef.current?.blur();
            }
          }}
        />
        {query ? (
          <button
            className="dr-search-clear"
            onClick={() => drawersStore.setSearchQuery("")}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        ) : (
          <kbd className="dr-hide-mobile">/</kbd>
        )}
      </div>

      <div className="dr-appbar-right">
        <div className="dr-menu" ref={sortMenuRef}>
          <button
            className={`dr-icon-btn dr-sort-btn ${sortMenuOpen ? "active" : ""}`}
            onClick={() => setSortMenuOpen(!sortMenuOpen)}
            aria-haspopup="menu"
            aria-expanded={sortMenuOpen}
            title="Sort"
          >
            <SortIcon size={16} aria-hidden />
            <span className="dr-hide-mobile">
              {SORT_OPTIONS.find((o) => o.id === sortBy)?.label}
            </span>
          </button>
          {sortMenuOpen && (
            <div className="dr-dropdown dr-dropdown-right" role="menu">
              {SORT_OPTIONS.map((option) => (
                <button
                  key={option.id}
                  role="menuitemradio"
                  aria-checked={sortBy === option.id}
                  onClick={() => drawersStore.setSort(option.id)}
                >
                  <span className="dr-check">
                    {sortBy === option.id && <Check size={14} />}
                  </span>
                  {option.label}
                  {sortBy === option.id && (
                    <SortIcon
                      size={14}
                      className="dr-dropdown-trailing"
                      aria-hidden
                    />
                  )}
                </button>
              ))}
              <div className="dr-dropdown-divider" />
              <button
                role="menuitemradio"
                aria-checked={sortOrder === "asc"}
                onClick={() => drawersStore.setSort(sortBy, "asc")}
              >
                <span className="dr-check">
                  {sortOrder === "asc" && <Check size={14} />}
                </span>
                Ascending
              </button>
              <button
                role="menuitemradio"
                aria-checked={sortOrder === "desc"}
                onClick={() => drawersStore.setSort(sortBy, "desc")}
              >
                <span className="dr-check">
                  {sortOrder === "desc" && <Check size={14} />}
                </span>
                Descending
              </button>
            </div>
          )}
        </div>

        <div className="dr-segmented" role="group" aria-label="View">
          <button
            className={viewMode === "grid" ? "active" : ""}
            onClick={() => drawersStore.setViewMode("grid")}
            aria-pressed={viewMode === "grid"}
            title="Grid view"
          >
            <LayoutGrid size={16} />
          </button>
          <button
            className={viewMode === "list" ? "active" : ""}
            onClick={() => drawersStore.setViewMode("list")}
            aria-pressed={viewMode === "list"}
            title="List view"
          >
            <List size={16} />
          </button>
        </div>

        <span className="dr-divider dr-hide-mobile" />

        {inVault && (
          <button
            className={`dr-icon-btn ${ready ? "dr-vault-btn" : ""}`}
            onClick={() => ui.openVault()}
            title={ready ? "Vault unlocked" : "Vault locked"}
            aria-label={ready ? "Vault unlocked" : "Vault locked"}
          >
            {ready ? <ShieldCheck size={18} /> : <Lock size={18} />}
          </button>
        )}

        <button
          className={`dr-icon-btn dr-hide-mobile ${cloudOpen ? "active" : ""}`}
          onClick={onToggleCloud}
          title="Cloud storage"
          aria-label="Cloud storage"
        >
          <Cloud size={18} />
        </button>
        <button
          className="dr-icon-btn dr-hide-mobile dr-user-btn"
          onClick={onShowLogin}
          title={isLoggedIn ? "Account" : "Sign in"}
          aria-label={isLoggedIn ? "Account" : "Sign in"}
        >
          <User size={18} />
          {isLoggedIn && <span className="dr-user-dot" />}
        </button>
        <button
          className="dr-icon-btn"
          onClick={() => themeStore.toggleTheme()}
          title={`Switch to ${resolvedTheme === "light" ? "dark" : "light"} mode`}
          aria-label={`Switch to ${resolvedTheme === "light" ? "dark" : "light"} mode`}
        >
          {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </div>
    </header>
  );
}
