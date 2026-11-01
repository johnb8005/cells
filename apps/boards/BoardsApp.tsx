import React, { useState, useEffect, useRef, useCallback } from "react";
import BoardsToolbar from "./BoardsToolbar";
import { BoardsSidebar } from "./BoardsSidebar";
import BoardsCanvas from "./BoardsCanvas";
import { BoardsStatusBar } from "./BoardsStatusBar";
import BoardsPropertiesPanel from "./BoardsPropertiesPanel";
import Minimap from "./BoardsMinimap";
import { CloudSidebar } from "@desk/shell/cloud/CloudSidebar";
import { LoginModal } from "@desk/shell/auth/LoginModal";
import { Element, Tool, Point } from "./types";
import { boardsStore } from "./boardsStore";
import {
  CommandHistory,
  createElementCommand,
  updateElementCommand,
  deleteElementCommand,
} from "./utils/commandHistory";
import { exportToSVG, downloadFile } from "./utils/export";

// Import global app styles
import "@desk/shell/AppLayout.css";

interface BoardsAppProps {
  onNavigate?: (path: string) => void;
}

interface UserCursor {
  userId: string;
  x: number;
  y: number;
}

interface UserSelection {
  userId: string;
  selectedIds: string[];
}

export function BoardsApp({ onNavigate }: BoardsAppProps) {
  const [elements, setElements] = useState<Element[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>("select");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [loading, setLoading] = useState(true);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [clipboard, setClipboard] = useState<Element[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [currentBoardId, setCurrentBoardId] = useState("board-1");
  const [currentBoardName, setCurrentBoardName] = useState("My Board");

  // Multi-user collaboration state
  const [userId] = useState(
    () => `user-${Math.random().toString(36).substr(2, 9)}`,
  );
  const [connectedUsers, setConnectedUsers] = useState<string[]>([]);
  const [userCursors, setUserCursors] = useState<Map<string, UserCursor>>(
    new Map(),
  );
  const [userSelections, setUserSelections] = useState<
    Map<string, UserSelection>
  >(new Map());
  const wsRef = useRef<WebSocket | null>(null);

  const commandHistory = useRef(new CommandHistory()).current;

  // WebSocket connection for multi-user collaboration
  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws/boards?boardId=${currentBoardId}&userId=${userId}`;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log("Boards WebSocket connected");
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          handleWebSocketMessage(message);
        } catch (error) {
          console.error("Failed to parse WebSocket message:", error);
        }
      };

      ws.onerror = (error) => {
        console.error("WebSocket error:", error);
      };

      ws.onclose = () => {
        console.log("WebSocket disconnected");
      };

      return () => {
        ws.close();
      };
    } catch (e) {
      console.log("WebSocket not available, running in local mode");
    }
  }, [currentBoardId, userId]);

  const handleWebSocketMessage = (message: any) => {
    switch (message.type) {
      case "element:created":
        setElements((prev) => {
          if (prev.some((el) => el.id === message.element.id)) return prev;
          return [...prev, message.element];
        });
        break;

      case "element:updated":
        setElements((prev) =>
          prev.map((el) =>
            el.id === message.id ? { ...el, ...message.updates } : el,
          ),
        );
        break;

      case "element:deleted":
        setElements((prev) => prev.filter((el) => el.id !== message.id));
        break;

      case "user:joined":
        setConnectedUsers((prev) => [...prev, message.userId]);
        break;

      case "user:left":
        setConnectedUsers((prev) => prev.filter((id) => id !== message.userId));
        setUserCursors((prev) => {
          const next = new Map(prev);
          next.delete(message.userId);
          return next;
        });
        setUserSelections((prev) => {
          const next = new Map(prev);
          next.delete(message.userId);
          return next;
        });
        break;

      case "users:list":
        setConnectedUsers(
          message.userIds.filter((id: string) => id !== userId),
        );
        break;

      case "cursor:move":
        if (message.userId !== userId) {
          setUserCursors((prev) => {
            const next = new Map(prev);
            next.set(message.userId, {
              userId: message.userId,
              x: message.x,
              y: message.y,
            });
            return next;
          });
        }
        break;

      case "selection:update":
        if (message.userId !== userId) {
          setUserSelections((prev) => {
            const next = new Map(prev);
            next.set(message.userId, {
              userId: message.userId,
              selectedIds: message.selectedIds,
            });
            return next;
          });
        }
        break;
    }
  };

  const sendWebSocketMessage = useCallback((message: any) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message));
    }
  }, []);

  // Load elements from store
  useEffect(() => {
    const loadBoard = () => {
      setLoading(true);
      const board = boardsStore.getBoard(currentBoardId);
      if (board) {
        setCurrentBoardName(board.name);
      }
      const boardElements = boardsStore.getElements(currentBoardId);
      setElements(boardElements);
      setLoading(false);
    };
    loadBoard();
  }, [currentBoardId]);

  // Subscribe to store changes
  useEffect(() => {
    const unsubscribe = boardsStore.subscribe(() => {
      const boardElements = boardsStore.getElements(currentBoardId);
      setElements(boardElements);
    });
    return unsubscribe;
  }, [currentBoardId]);

  // Low-level functions that directly update state and store
  const createElementDirect = useCallback(
    (element: Element) => {
      boardsStore.createElement(element);
      sendWebSocketMessage({ type: "element:created", element });
    },
    [sendWebSocketMessage],
  );

  const updateElementDirect = useCallback(
    (id: string, updates: Partial<Element>) => {
      boardsStore.updateElement(id, updates);
      sendWebSocketMessage({ type: "element:updated", id, updates });
    },
    [sendWebSocketMessage],
  );

  const deleteElementDirect = useCallback(
    (id: string) => {
      boardsStore.deleteElement(id);
      sendWebSocketMessage({ type: "element:deleted", id });
    },
    [sendWebSocketMessage],
  );

  // Functions with undo/redo support
  const handleCreateElement = useCallback(
    (element: Omit<Element, "created_at" | "updated_at">) => {
      const fullElement: Element = {
        ...element,
        created_at: Date.now(),
        updated_at: Date.now(),
      };

      const command = createElementCommand(
        fullElement,
        createElementDirect,
        deleteElementDirect,
      );

      commandHistory.execute(command);
      setCanUndo(commandHistory.canUndo());
      setCanRedo(commandHistory.canRedo());
    },
    [commandHistory, createElementDirect, deleteElementDirect],
  );

  const handleUpdateElement = useCallback(
    (id: string, updates: Partial<Element>) => {
      const element = elements.find((el) => el.id === id);
      if (!element) return;

      const oldData: Partial<Element> = {};
      Object.keys(updates).forEach((key) => {
        const k = key as keyof Element;
        (oldData as any)[k] = element[k];
      });

      const command = updateElementCommand(
        id,
        oldData,
        updates,
        updateElementDirect,
      );

      commandHistory.execute(command);
      setCanUndo(commandHistory.canUndo());
      setCanRedo(commandHistory.canRedo());
    },
    [elements, commandHistory, updateElementDirect],
  );

  const handleDeleteElement = useCallback(
    (id: string) => {
      const element = elements.find((el) => el.id === id);
      if (!element) return;

      const command = deleteElementCommand(
        element,
        createElementDirect,
        deleteElementDirect,
      );

      commandHistory.execute(command);
      setCanUndo(commandHistory.canUndo());
      setCanRedo(commandHistory.canRedo());
    },
    [elements, commandHistory, createElementDirect, deleteElementDirect],
  );

  const handleZoomIn = useCallback(() => {
    setZoom((prev) => Math.min(prev * 1.2, 5));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom((prev) => Math.max(prev / 1.2, 0.1));
  }, []);

  const handleResetZoom = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleUndo = useCallback(() => {
    commandHistory.undo();
    setCanUndo(commandHistory.canUndo());
    setCanRedo(commandHistory.canRedo());
  }, [commandHistory]);

  const handleRedo = useCallback(() => {
    commandHistory.redo();
    setCanUndo(commandHistory.canUndo());
    setCanRedo(commandHistory.canRedo());
  }, [commandHistory]);

  const handleCopy = useCallback(() => {
    if (selectedIds.length === 0) return;
    const selectedElements = elements.filter((el) =>
      selectedIds.includes(el.id),
    );
    setClipboard(selectedElements);
  }, [selectedIds, elements]);

  const handlePaste = useCallback(() => {
    if (clipboard.length === 0) return;
    const offset = 20;
    const newIds: string[] = [];
    clipboard.forEach((el) => {
      const newId = `element-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      newIds.push(newId);
      handleCreateElement({
        ...el,
        id: newId,
        x: el.x + offset,
        y: el.y + offset,
      });
    });
    setSelectedIds(newIds);
  }, [clipboard, handleCreateElement]);

  const handleDeleteSelected = useCallback(() => {
    selectedIds.forEach((id) => handleDeleteElement(id));
    setSelectedIds([]);
  }, [selectedIds, handleDeleteElement]);

  const handleBringToFront = useCallback(() => {
    if (selectedIds.length === 0) return;
    const maxZ = Math.max(...elements.map((el) => el.z_index), 0);
    selectedIds.forEach((id, index) => {
      handleUpdateElement(id, { z_index: maxZ + index + 1 });
    });
  }, [selectedIds, elements, handleUpdateElement]);

  const handleSendToBack = useCallback(() => {
    if (selectedIds.length === 0) return;
    const minZ = Math.min(...elements.map((el) => el.z_index), 0);
    selectedIds.forEach((id, index) => {
      handleUpdateElement(id, { z_index: minZ - selectedIds.length + index });
    });
  }, [selectedIds, elements, handleUpdateElement]);

  const handleGroup = useCallback(() => {
    if (selectedIds.length < 2) return;
    const groupId = `group-${Date.now()}`;
    selectedIds.forEach((id) => {
      handleUpdateElement(id, { group_id: groupId });
    });
  }, [selectedIds, handleUpdateElement]);

  const handleUngroup = useCallback(() => {
    selectedIds.forEach((id) => {
      handleUpdateElement(id, { group_id: undefined });
    });
  }, [selectedIds, handleUpdateElement]);

  const handleExportSVG = useCallback(() => {
    const svg = exportToSVG(elements);
    downloadFile("board.svg", svg, "image/svg+xml");
  }, [elements]);

  const handleCursorMove = useCallback(
    (x: number, y: number) => {
      sendWebSocketMessage({ type: "cursor:move", x, y });
    },
    [sendWebSocketMessage],
  );

  const handleSelectIds = useCallback(
    (ids: string[]) => {
      setSelectedIds(ids);
      sendWebSocketMessage({ type: "selection:update", selectedIds: ids });
    },
    [sendWebSocketMessage],
  );

  const handleToggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => !prev);
    setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const modifier = isMac ? e.metaKey : e.ctrlKey;

      if (modifier && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (modifier && (e.key === "y" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if (modifier && e.key === "c") {
        e.preventDefault();
        handleCopy();
      } else if (modifier && e.key === "v") {
        e.preventDefault();
        handlePaste();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key === "Escape") {
        setSelectedIds([]);
        setTool("select");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleCopy,
    handlePaste,
    handleDeleteSelected,
    selectedIds,
  ]);

  const selectedElements = elements.filter((el) => selectedIds.includes(el.id));

  if (loading) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
          width: "100%",
          background: "#fff",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          color: "#6b7280",
          fontSize: "14px",
          gap: "12px",
        }}
      >
        <div
          style={{
            width: "24px",
            height: "24px",
            border: "3px solid #e5e7eb",
            borderTopColor: "#3b82f6",
            borderRadius: "50%",
            animation: "spin 1s linear infinite",
          }}
        />
        Loading board...
      </div>
    );
  }

  return (
    <div style={{ display: "flex", height: "100%", width: "100%" }}>
      <BoardsSidebar
        isOpen={sidebarOpen}
        currentBoardId={currentBoardId}
        onSelectBoard={(id) => {
          setCurrentBoardId(id);
          const board = boardsStore.getBoard(id);
          if (board) setCurrentBoardName(board.name);
        }}
        onClose={() => {
          setSidebarOpen(false);
          setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
        }}
        onNavigate={onNavigate}
      />
      <CloudSidebar
        isOpen={cloudSidebarOpen}
        onClose={() => {
          setCloudSidebarOpen(false);
          setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
        }}
        currentWorkbookId={currentBoardId}
        currentWorkbookName={currentBoardName}
        onOpenFile={() => {}}
        onShowLogin={() => setShowLoginModal(true)}
      />
      <div className="app">
        <BoardsToolbar
          tool={tool}
          onToolChange={setTool}
          zoom={zoom}
          onZoomIn={handleZoomIn}
          onZoomOut={handleZoomOut}
          onResetZoom={handleResetZoom}
          onBringToFront={handleBringToFront}
          onSendToBack={handleSendToBack}
          onGroup={handleGroup}
          onUngroup={handleUngroup}
          onDelete={handleDeleteSelected}
          onExportSVG={handleExportSVG}
          onExportMermaid={() => {}}
          onShowMermaidPreview={() => {}}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onCopy={handleCopy}
          onPaste={handlePaste}
          canUndo={canUndo}
          canRedo={canRedo}
          hasSelection={selectedIds.length > 0}
          hasClipboard={clipboard.length > 0}
          onToggleSidebar={handleToggleSidebar}
          onNavigate={onNavigate}
        />
        <div className="grid-wrapper">
          <BoardsCanvas
            boardId={currentBoardId}
            userId={userId}
            elements={elements}
            selectedIds={selectedIds}
            tool={tool}
            zoom={zoom}
            pan={pan}
            onPanChange={setPan}
            onSelectIds={handleSelectIds}
            onCreateElement={handleCreateElement}
            onUpdateElement={handleUpdateElement}
            onCursorMove={handleCursorMove}
            userCursors={Array.from(userCursors.values())}
            userSelections={Array.from(userSelections.values())}
          />
          {selectedIds.length > 0 && (
            <BoardsPropertiesPanel
              elements={selectedElements}
              onUpdate={handleUpdateElement}
            />
          )}
          <Minimap
            elements={elements}
            zoom={zoom}
            pan={pan}
            onPanChange={setPan}
            canvasWidth={
              typeof window !== "undefined" ? window.innerWidth : 1920
            }
            canvasHeight={
              typeof window !== "undefined" ? window.innerHeight : 1080
            }
          />
          {/* User Presence Indicator */}
          {connectedUsers.length > 0 && (
            <div
              style={{
                position: "absolute",
                top: "16px",
                right: "16px",
                zIndex: 50,
                background: "#ffffff",
                borderRadius: "8px",
                boxShadow: "0 2px 8px rgba(0, 0, 0, 0.1)",
                padding: "8px 12px",
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontFamily:
                  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                fontSize: "13px",
              }}
            >
              <div
                style={{
                  width: "8px",
                  height: "8px",
                  background: "#22c55e",
                  borderRadius: "50%",
                }}
              />
              <span style={{ fontWeight: 500, color: "#374151" }}>
                {connectedUsers.length + 1} online
              </span>
              <div style={{ display: "flex", marginLeft: "4px" }}>
                <div
                  style={{
                    width: "24px",
                    height: "24px",
                    borderRadius: "50%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "white",
                    fontSize: "10px",
                    fontWeight: "bold",
                    border: "2px solid white",
                    backgroundColor: "#3b82f6",
                  }}
                  title={userId}
                >
                  {userId.substring(5, 7).toUpperCase()}
                </div>
                {connectedUsers.slice(0, 3).map((user, i) => (
                  <div
                    key={user}
                    style={{
                      width: "24px",
                      height: "24px",
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "white",
                      fontSize: "10px",
                      fontWeight: "bold",
                      border: "2px solid white",
                      marginLeft: "-8px",
                      backgroundColor: "#f87171",
                    }}
                    title={user}
                  >
                    {user.substring(5, 7).toUpperCase()}
                  </div>
                ))}
                {connectedUsers.length > 3 && (
                  <div
                    style={{
                      width: "24px",
                      height: "24px",
                      borderRadius: "50%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "white",
                      fontSize: "9px",
                      fontWeight: "bold",
                      border: "2px solid white",
                      marginLeft: "-8px",
                      backgroundColor: "#9ca3af",
                    }}
                  >
                    +{connectedUsers.length - 3}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        <BoardsStatusBar
          zoom={zoom}
          elementCount={elements.length}
          selectedCount={selectedIds.length}
          boardName={currentBoardName}
          connectedUsers={connectedUsers.length + 1}
        />
      </div>
      {showLoginModal && (
        <LoginModal onClose={() => setShowLoginModal(false)} />
      )}
    </div>
  );
}

export default BoardsApp;
