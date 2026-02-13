import React, { useState } from 'react';
import { Home, Plus, Trash2, Edit2, ChevronLeft, Layout, FolderKanban } from 'lucide-react';
import { boardsStore } from './boardsStore';

interface BoardsSidebarProps {
  isOpen: boolean;
  currentBoardId: string;
  onSelectBoard: (id: string) => void;
  onClose: () => void;
  onNavigate?: (path: string) => void;
}

export function BoardsSidebar({
  isOpen,
  currentBoardId,
  onSelectBoard,
  onClose,
  onNavigate,
}: BoardsSidebarProps) {
  const [boards, setBoards] = useState(boardsStore.getBoards());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  // Subscribe to store changes
  React.useEffect(() => {
    const unsubscribe = boardsStore.subscribe(() => {
      setBoards(boardsStore.getBoards());
    });
    return unsubscribe;
  }, []);

  const handleCreateBoard = () => {
    const id = boardsStore.createBoard('New Board');
    onSelectBoard(id);
  };

  const handleDeleteBoard = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (boards.length <= 1) {
      alert('Cannot delete the last board');
      return;
    }
    if (confirm('Delete this board?')) {
      boardsStore.deleteBoard(id);
      if (currentBoardId === id) {
        const remaining = boards.filter(b => b.id !== id);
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
    setEditName('');
  };

  if (!isOpen) return null;

  return (
    <div className="w-64 h-full bg-white border-r border-gray-200 flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-gray-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-gradient-to-br from-gray-500 to-gray-700 rounded-lg flex items-center justify-center">
            <Layout className="w-4 h-4 text-white" />
          </div>
          <span className="font-semibold text-gray-800">Boards</span>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors"
          title="Close sidebar"
        >
          <ChevronLeft className="w-4 h-4 text-gray-500" />
        </button>
      </div>

      {/* Home link */}
      {onNavigate && (
        <button
          onClick={() => onNavigate('/')}
          className="m-2 p-3 flex items-center gap-3 text-gray-600 hover:bg-gray-50 rounded-lg transition-colors"
        >
          <Home className="w-4 h-4" />
          <span className="text-sm">Back to Home</span>
        </button>
      )}

      {/* New Board button */}
      <div className="px-3 py-2">
        <button
          onClick={handleCreateBoard}
          className="w-full p-2.5 flex items-center justify-center gap-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span className="text-sm font-medium">New Board</span>
        </button>
      </div>

      {/* Board list */}
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <div className="text-xs font-medium text-gray-400 uppercase tracking-wider mb-2 px-2">
          My Boards
        </div>
        <div className="space-y-1">
          {boards.map(board => (
            <div
              key={board.id}
              onClick={() => onSelectBoard(board.id)}
              className={`group p-2.5 rounded-lg cursor-pointer transition-colors flex items-center justify-between ${
                currentBoardId === board.id
                  ? 'bg-gray-100 text-gray-900'
                  : 'hover:bg-gray-50 text-gray-700'
              }`}
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <FolderKanban className="w-4 h-4 flex-shrink-0 text-gray-500" />
                {editingId === board.id ? (
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onBlur={handleSaveEdit}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveEdit();
                      if (e.key === 'Escape') {
                        setEditingId(null);
                        setEditName('');
                      }
                    }}
                    onClick={(e) => e.stopPropagation()}
                    autoFocus
                    className="flex-1 min-w-0 bg-white border border-gray-300 rounded px-2 py-0.5 text-sm focus:outline-none focus:ring-2 focus:ring-gray-400"
                  />
                ) : (
                  <span className="text-sm truncate">{board.name}</span>
                )}
              </div>
              {!editingId && (
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={(e) => handleStartEdit(board.id, board.name, e)}
                    className="p-1 hover:bg-gray-200 rounded transition-colors"
                    title="Rename"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-gray-500" />
                  </button>
                  <button
                    onClick={(e) => handleDeleteBoard(board.id, e)}
                    className="p-1 hover:bg-red-100 rounded transition-colors"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-500" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <div className="p-3 border-t border-gray-200">
        <div className="text-xs text-gray-400 text-center">
          {boards.length} board{boards.length !== 1 ? 's' : ''}
        </div>
      </div>
    </div>
  );
}
