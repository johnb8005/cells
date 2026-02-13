import React, { useState, useEffect, useRef, useCallback } from 'react';
import BoardsToolbar from './BoardsToolbar';
import { BoardsSidebar } from './BoardsSidebar';
import BoardsCanvas from './BoardsCanvas';
import { BoardsStatusBar } from './BoardsStatusBar';
import BoardsPropertiesPanel from './BoardsPropertiesPanel';
import Minimap from './BoardsMinimap';
import { CloudSidebar } from '../components/cloud/CloudSidebar';
import { LoginModal } from '../components/auth/LoginModal';
import { Element, Tool, Point } from './types';
import { boardsStore } from './boardsStore';
import { CommandHistory, createElementCommand, updateElementCommand, deleteElementCommand } from './utils/commandHistory';
import { exportToSVG, downloadFile } from './utils/export';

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
  const [tool, setTool] = useState<Tool>('select');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [loading, setLoading] = useState(true);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [clipboard, setClipboard] = useState<Element[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [cloudSidebarOpen, setCloudSidebarOpen] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [currentBoardId, setCurrentBoardId] = useState('board-1');
  const [currentBoardName, setCurrentBoardName] = useState('My Board');

  // Multi-user collaboration state
  const [userId] = useState(() => `user-${Math.random().toString(36).substr(2, 9)}`);
  const [connectedUsers, setConnectedUsers] = useState<string[]>([]);
  const [userCursors, setUserCursors] = useState<Map<string, UserCursor>>(new Map());
  const [userSelections, setUserSelections] = useState<Map<string, UserSelection>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);

  const commandHistory = useRef(new CommandHistory()).current;

  // WebSocket connection for multi-user collaboration
  useEffect(() => {
    // Only connect if running on a server that supports WebSockets
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/boards?boardId=${currentBoardId}&userId=${userId}`;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('Boards WebSocket connected');
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          handleWebSocketMessage(message);
        } catch (error) {
          console.error('Failed to parse WebSocket message:', error);
        }
      };

      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
      };

      ws.onclose = () => {
        console.log('WebSocket disconnected');
      };

      return () => {
        ws.close();
      };
    } catch (e) {
      // WebSocket not available (local mode)
      console.log('WebSocket not available, running in local mode');
    }
  }, [currentBoardId, userId]);

  const handleWebSocketMessage = (message: any) => {
    switch (message.type) {
      case 'element:created':
        setElements(prev => {
          if (prev.some(el => el.id === message.element.id)) return prev;
          return [...prev, message.element];
        });
        break;

      case 'element:updated':
        setElements(prev =>
          prev.map(el => (el.id === message.id ? { ...el, ...message.updates } : el))
        );
        break;

      case 'element:deleted':
        setElements(prev => prev.filter(el => el.id !== message.id));
        break;

      case 'user:joined':
        setConnectedUsers(prev => [...prev, message.userId]);
        break;

      case 'user:left':
        setConnectedUsers(prev => prev.filter(id => id !== message.userId));
        setUserCursors(prev => {
          const next = new Map(prev);
          next.delete(message.userId);
          return next;
        });
        setUserSelections(prev => {
          const next = new Map(prev);
          next.delete(message.userId);
          return next;
        });
        break;

      case 'users:list':
        setConnectedUsers(message.userIds.filter((id: string) => id !== userId));
        break;

      case 'cursor:move':
        if (message.userId !== userId) {
          setUserCursors(prev => {
            const next = new Map(prev);
            next.set(message.userId, {
              userId: message.userId,
              x: message.x,
              y: message.y
            });
            return next;
          });
        }
        break;

      case 'selection:update':
        if (message.userId !== userId) {
          setUserSelections(prev => {
            const next = new Map(prev);
            next.set(message.userId, {
              userId: message.userId,
              selectedIds: message.selectedIds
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
  const createElementDirect = useCallback((element: Element) => {
    boardsStore.createElement(element);
    sendWebSocketMessage({ type: 'element:created', element });
  }, [sendWebSocketMessage]);

  const updateElementDirect = useCallback((id: string, updates: Partial<Element>) => {
    boardsStore.updateElement(id, updates);
    sendWebSocketMessage({ type: 'element:updated', id, updates });
  }, [sendWebSocketMessage]);

  const deleteElementDirect = useCallback((id: string) => {
    boardsStore.deleteElement(id);
    sendWebSocketMessage({ type: 'element:deleted', id });
  }, [sendWebSocketMessage]);

  // Functions with undo/redo support
  const handleCreateElement = useCallback((element: Omit<Element, 'created_at' | 'updated_at'>) => {
    const fullElement: Element = {
      ...element,
      created_at: Date.now(),
      updated_at: Date.now(),
    };

    const command = createElementCommand(
      fullElement,
      createElementDirect,
      deleteElementDirect
    );

    commandHistory.execute(command);
    setCanUndo(commandHistory.canUndo());
    setCanRedo(commandHistory.canRedo());
  }, [commandHistory, createElementDirect, deleteElementDirect]);

  const handleUpdateElement = useCallback((id: string, updates: Partial<Element>) => {
    const element = elements.find(el => el.id === id);
    if (!element) return;

    const oldData: Partial<Element> = {};
    Object.keys(updates).forEach(key => {
      const k = key as keyof Element;
      (oldData as any)[k] = element[k];
    });

    const command = updateElementCommand(
      id,
      oldData,
      updates,
      updateElementDirect
    );

    commandHistory.execute(command);
    setCanUndo(commandHistory.canUndo());
    setCanRedo(commandHistory.canRedo());
  }, [elements, commandHistory, updateElementDirect]);

  const handleDeleteElement = useCallback((id: string) => {
    const element = elements.find(el => el.id === id);
    if (!element) return;

    const command = deleteElementCommand(
      element,
      createElementDirect,
      deleteElementDirect
    );

    commandHistory.execute(command);
    setCanUndo(commandHistory.canUndo());
    setCanRedo(commandHistory.canRedo());
  }, [elements, commandHistory, createElementDirect, deleteElementDirect]);

  const handleZoomIn = useCallback(() => {
    setZoom(prev => Math.min(prev * 1.2, 5));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom(prev => Math.max(prev / 1.2, 0.1));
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
    const selectedElements = elements.filter(el => selectedIds.includes(el.id));
    setClipboard(selectedElements);
  }, [selectedIds, elements]);

  const handlePaste = useCallback(() => {
    if (clipboard.length === 0) return;
    const offset = 20;
    const newIds: string[] = [];
    clipboard.forEach(el => {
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
    selectedIds.forEach(id => handleDeleteElement(id));
    setSelectedIds([]);
  }, [selectedIds, handleDeleteElement]);

  const handleBringToFront = useCallback(() => {
    if (selectedIds.length === 0) return;
    const maxZ = Math.max(...elements.map(el => el.z_index), 0);
    selectedIds.forEach((id, index) => {
      handleUpdateElement(id, { z_index: maxZ + index + 1 });
    });
  }, [selectedIds, elements, handleUpdateElement]);

  const handleSendToBack = useCallback(() => {
    if (selectedIds.length === 0) return;
    const minZ = Math.min(...elements.map(el => el.z_index), 0);
    selectedIds.forEach((id, index) => {
      handleUpdateElement(id, { z_index: minZ - selectedIds.length + index });
    });
  }, [selectedIds, elements, handleUpdateElement]);

  const handleGroup = useCallback(() => {
    if (selectedIds.length < 2) return;
    const groupId = `group-${Date.now()}`;
    selectedIds.forEach(id => {
      handleUpdateElement(id, { group_id: groupId });
    });
  }, [selectedIds, handleUpdateElement]);

  const handleUngroup = useCallback(() => {
    selectedIds.forEach(id => {
      handleUpdateElement(id, { group_id: undefined });
    });
  }, [selectedIds, handleUpdateElement]);

  const handleExportSVG = useCallback(() => {
    const svg = exportToSVG(elements);
    downloadFile('board.svg', svg, 'image/svg+xml');
  }, [elements]);

  const handleCursorMove = useCallback((x: number, y: number) => {
    sendWebSocketMessage({ type: 'cursor:move', x, y });
  }, [sendWebSocketMessage]);

  const handleSelectIds = useCallback((ids: string[]) => {
    setSelectedIds(ids);
    sendWebSocketMessage({ type: 'selection:update', selectedIds: ids });
  }, [sendWebSocketMessage]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
      const modifier = isMac ? e.metaKey : e.ctrlKey;

      if (modifier && e.key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (modifier && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if (modifier && e.key === 'c') {
        e.preventDefault();
        handleCopy();
      } else if (modifier && e.key === 'v') {
        e.preventDefault();
        handlePaste();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key === 'Escape') {
        setSelectedIds([]);
        setTool('select');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, handleCopy, handlePaste, handleDeleteSelected, selectedIds]);

  const selectedElements = elements.filter(el => selectedIds.includes(el.id));

  if (loading) {
    return (
      <div className="flex items-center justify-center w-full h-full bg-gray-100">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-gray-300 border-t-gray-600 rounded-full animate-spin" />
          <span className="text-gray-600">Loading board...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full h-full bg-gray-100">
      <BoardsSidebar
        isOpen={sidebarOpen}
        currentBoardId={currentBoardId}
        onSelectBoard={(id) => {
          setCurrentBoardId(id);
          const board = boardsStore.getBoard(id);
          if (board) setCurrentBoardName(board.name);
        }}
        onClose={() => setSidebarOpen(false)}
        onNavigate={onNavigate}
      />
      <CloudSidebar
        isOpen={cloudSidebarOpen}
        onClose={() => setCloudSidebarOpen(false)}
        currentWorkbookId={currentBoardId}
        currentWorkbookName={currentBoardName}
        onOpenFile={() => {}}
        onShowLogin={() => setShowLoginModal(true)}
      />
      <div className="flex flex-col flex-1 overflow-hidden">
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
        />

        {/* User Presence Indicator */}
        {connectedUsers.length > 0 && (
          <div className="absolute top-16 right-4 z-50 bg-white rounded-lg shadow-lg p-3 flex items-center gap-2">
            <div className="flex items-center gap-1">
              <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
              <span className="text-sm font-medium text-gray-700">
                {connectedUsers.length + 1} online
              </span>
            </div>
            <div className="flex -space-x-2">
              <div
                className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold border-2 border-white"
                title={userId}
              >
                {userId.substring(0, 2).toUpperCase()}
              </div>
              {connectedUsers.slice(0, 3).map((user) => (
                <div
                  key={user}
                  className="w-8 h-8 rounded-full bg-red-400 flex items-center justify-center text-white text-xs font-bold border-2 border-white"
                  title={user}
                >
                  {user.substring(0, 2).toUpperCase()}
                </div>
              ))}
              {connectedUsers.length > 3 && (
                <div className="w-8 h-8 rounded-full bg-gray-400 flex items-center justify-center text-white text-xs font-bold border-2 border-white">
                  +{connectedUsers.length - 3}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="relative flex-1 overflow-hidden">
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
            canvasWidth={typeof window !== 'undefined' ? window.innerWidth : 1920}
            canvasHeight={typeof window !== 'undefined' ? window.innerHeight : 1080}
          />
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
