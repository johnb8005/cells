import React, { useState } from "react";
import {
  Home,
  Plus,
  Trash2,
  Edit2,
  ChevronLeft,
  Layout,
  FolderKanban,
} from "lucide-react";
import { boardsStore } from "./boardsStore";

interface BoardsSidebarProps {
  isOpen: boolean;
  currentBoardId: string;
  onSelectBoard: (id: string) => void;
  onClose: () => void;
  onNavigate?: (path: string) => void;
}

const styles = {
  sidebar: {
    width: "256px",
    height: "100%",
    background: "var(--surface-primary)",
    borderRight: "1px solid var(--border-primary)",
    display: "flex",
    flexDirection: "column",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    flexShrink: 0,
  } as React.CSSProperties,
  header: {
    padding: "16px",
    borderBottom: "1px solid var(--border-primary)",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  } as React.CSSProperties,
  headerLeft: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  } as React.CSSProperties,
  logo: {
    width: "32px",
    height: "32px",
    background: "linear-gradient(135deg, #6b7280, #374151)",
    borderRadius: "8px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "white",
  } as React.CSSProperties,
  title: {
    fontWeight: 600,
    fontSize: "14px",
    color: "var(--text-primary)",
  } as React.CSSProperties,
  closeBtn: {
    padding: "6px",
    background: "transparent",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
    color: "var(--text-secondary)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  } as React.CSSProperties,
  homeBtn: {
    margin: "8px 12px",
    padding: "10px 12px",
    display: "flex",
    alignItems: "center",
    gap: "10px",
    color: "var(--text-secondary)",
    background: "transparent",
    border: "none",
    borderRadius: "8px",
    cursor: "pointer",
    fontSize: "13px",
    width: "calc(100% - 24px)",
    textAlign: "left" as const,
  } as React.CSSProperties,
  newBtn: {
    margin: "0 12px 12px",
    padding: "10px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    background: "var(--bg-tertiary)",
    border: "none",
    borderRadius: "8px",
    cursor: "pointer",
    color: "var(--text-primary)",
    fontSize: "13px",
    fontWeight: 500,
    width: "calc(100% - 24px)",
  } as React.CSSProperties,
  content: {
    flex: 1,
    overflowY: "auto" as const,
    padding: "12px",
  } as React.CSSProperties,
  sectionTitle: {
    fontSize: "11px",
    fontWeight: 500,
    color: "var(--text-tertiary)",
    textTransform: "uppercase" as const,
    letterSpacing: "0.05em",
    marginBottom: "8px",
    padding: "0 8px",
  } as React.CSSProperties,
  list: {
    display: "flex",
    flexDirection: "column" as const,
    gap: "2px",
  } as React.CSSProperties,
  item: {
    padding: "8px 10px",
    borderRadius: "6px",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    color: "var(--text-primary)",
    border: "none",
    background: "transparent",
    width: "100%",
    textAlign: "left" as const,
    fontSize: "13px",
  } as React.CSSProperties,
  itemActive: {
    background: "var(--bg-tertiary)",
  } as React.CSSProperties,
  itemHover: {
    background: "var(--bg-secondary)",
  } as React.CSSProperties,
  itemLeft: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flex: 1,
    minWidth: 0,
  } as React.CSSProperties,
  itemIcon: {
    flexShrink: 0,
    color: "var(--text-secondary)",
    width: "16px",
    height: "16px",
  } as React.CSSProperties,
  itemName: {
    whiteSpace: "nowrap" as const,
    overflow: "hidden",
    textOverflow: "ellipsis",
  } as React.CSSProperties,
  itemInput: {
    flex: 1,
    minWidth: 0,
    background: "var(--surface-primary)",
    border: "1px solid var(--border-primary)",
    borderRadius: "4px",
    padding: "2px 8px",
    fontSize: "13px",
    outline: "none",
    color: "var(--text-primary)",
  } as React.CSSProperties,
  itemActions: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    opacity: 0,
  } as React.CSSProperties,
  itemActionsVisible: {
    opacity: 1,
  } as React.CSSProperties,
  actionBtn: {
    padding: "4px",
    background: "transparent",
    border: "none",
    borderRadius: "4px",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  } as React.CSSProperties,
  footer: {
    padding: "12px",
    borderTop: "1px solid var(--border-primary)",
    textAlign: "center" as const,
  } as React.CSSProperties,
  footerText: {
    fontSize: "11px",
    color: "var(--text-tertiary)",
  } as React.CSSProperties,
  icon16: {
    width: "16px",
    height: "16px",
  } as React.CSSProperties,
  icon14: {
    width: "14px",
    height: "14px",
  } as React.CSSProperties,
};

export function BoardsSidebar({
  isOpen,
  currentBoardId,
  onSelectBoard,
  onClose,
  onNavigate,
}: BoardsSidebarProps) {
  const [boards, setBoards] = useState(boardsStore.getBoards());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [hoveredBtn, setHoveredBtn] = useState<string | null>(null);

  // Subscribe to store changes
  React.useEffect(() => {
    const unsubscribe = boardsStore.subscribe(() => {
      setBoards(boardsStore.getBoards());
    });
    return unsubscribe;
  }, []);

  const handleCreateBoard = () => {
    const id = boardsStore.createBoard("New Board");
    onSelectBoard(id);
  };

  const handleDeleteBoard = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (boards.length <= 1) {
      alert("Cannot delete the last board");
      return;
    }
    if (confirm("Delete this board?")) {
      boardsStore.deleteBoard(id);
      if (currentBoardId === id) {
        const remaining = boards.filter((b) => b.id !== id);
        if (remaining.length > 0) {
          onSelectBoard(remaining[0].id);
        }
      }
    }
  };

  const handleStartEdit = (id: string, name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(id);
    setEditName(name);
  };

  const handleSaveEdit = () => {
    if (editingId && editName.trim()) {
      boardsStore.updateBoard(editingId, editName.trim());
    }
    setEditingId(null);
    setEditName("");
  };

  if (!isOpen) return null;

  return (
    <div style={styles.sidebar}>
      {/* Header */}
      <div style={styles.header}>
        <div style={styles.headerLeft}>
          <div style={styles.logo}>
            <Layout style={styles.icon16} />
          </div>
          <span style={styles.title}>Boards</span>
        </div>
        <button
          onClick={onClose}
          style={{
            ...styles.closeBtn,
            ...(hoveredBtn === "close"
              ? { background: "var(--toolbar-button-hover)" }
              : {}),
          }}
          onMouseEnter={() => setHoveredBtn("close")}
          onMouseLeave={() => setHoveredBtn(null)}
          title="Close sidebar"
        >
          <ChevronLeft style={styles.icon16} />
        </button>
      </div>

      {/* Home link */}
      {onNavigate && (
        <button
          onClick={() => onNavigate("/")}
          style={{
            ...styles.homeBtn,
            ...(hoveredBtn === "home"
              ? { background: "var(--bg-secondary)" }
              : {}),
          }}
          onMouseEnter={() => setHoveredBtn("home")}
          onMouseLeave={() => setHoveredBtn(null)}
        >
          <Home style={styles.icon16} />
          <span>Back to Home</span>
        </button>
      )}

      {/* New Board button */}
      <button
        onClick={handleCreateBoard}
        style={{
          ...styles.newBtn,
          ...(hoveredBtn === "new"
            ? { background: "var(--toolbar-button-hover)" }
            : {}),
        }}
        onMouseEnter={() => setHoveredBtn("new")}
        onMouseLeave={() => setHoveredBtn(null)}
      >
        <Plus style={styles.icon16} />
        <span>New Board</span>
      </button>

      {/* Board list */}
      <div style={styles.content}>
        <div style={styles.sectionTitle}>My Boards</div>
        <div style={styles.list}>
          {boards.map((board) => {
            const isActive = currentBoardId === board.id;
            const isHovered = hoveredId === board.id;
            return (
              <div
                key={board.id}
                onClick={() => onSelectBoard(board.id)}
                onMouseEnter={() => setHoveredId(board.id)}
                onMouseLeave={() => setHoveredId(null)}
                style={{
                  ...styles.item,
                  ...(isActive ? styles.itemActive : {}),
                  ...(!isActive && isHovered ? styles.itemHover : {}),
                }}
              >
                <div style={styles.itemLeft}>
                  <FolderKanban style={styles.itemIcon} />
                  {editingId === board.id ? (
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onBlur={handleSaveEdit}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSaveEdit();
                        if (e.key === "Escape") {
                          setEditingId(null);
                          setEditName("");
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                      autoFocus
                      style={styles.itemInput}
                    />
                  ) : (
                    <span style={styles.itemName}>{board.name}</span>
                  )}
                </div>
                {!editingId && (
                  <div
                    style={{
                      ...styles.itemActions,
                      ...(isHovered ? styles.itemActionsVisible : {}),
                    }}
                  >
                    <button
                      onClick={(e) => handleStartEdit(board.id, board.name, e)}
                      style={{
                        ...styles.actionBtn,
                        ...(hoveredBtn === `edit-${board.id}`
                          ? { background: "var(--toolbar-button-hover)" }
                          : {}),
                      }}
                      onMouseEnter={() => setHoveredBtn(`edit-${board.id}`)}
                      onMouseLeave={() => setHoveredBtn(null)}
                      title="Rename"
                    >
                      <Edit2
                        style={{
                          ...styles.icon14,
                          color: "var(--text-secondary)",
                        }}
                      />
                    </button>
                    <button
                      onClick={(e) => handleDeleteBoard(board.id, e)}
                      style={{
                        ...styles.actionBtn,
                        ...(hoveredBtn === `delete-${board.id}`
                          ? { background: "var(--error-subtle)" }
                          : {}),
                      }}
                      onMouseEnter={() => setHoveredBtn(`delete-${board.id}`)}
                      onMouseLeave={() => setHoveredBtn(null)}
                      title="Delete"
                    >
                      <Trash2
                        style={{ ...styles.icon14, color: "var(--error)" }}
                      />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer */}
      <div style={styles.footer}>
        <div style={styles.footerText}>
          {boards.length} board{boards.length !== 1 ? "s" : ""}
        </div>
      </div>
    </div>
  );
}
