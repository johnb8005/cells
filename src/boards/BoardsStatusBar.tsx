import React from 'react';
import { Layout, Users, Layers, ZoomIn } from 'lucide-react';

interface BoardsStatusBarProps {
  zoom: number;
  elementCount: number;
  selectedCount: number;
  boardName: string;
  connectedUsers?: number;
}

export function BoardsStatusBar({
  zoom,
  elementCount,
  selectedCount,
  boardName,
  connectedUsers = 1,
}: BoardsStatusBarProps) {
  return (
    <div className="h-8 bg-white border-t border-gray-200 px-4 flex items-center justify-between text-xs text-gray-500">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1.5">
          <Layout className="w-3.5 h-3.5" />
          <span className="font-medium text-gray-700">{boardName}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5" />
          <span>
            {elementCount} element{elementCount !== 1 ? 's' : ''}
            {selectedCount > 0 && ` (${selectedCount} selected)`}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-4">
        {connectedUsers > 1 && (
          <div className="flex items-center gap-1.5 text-green-600">
            <Users className="w-3.5 h-3.5" />
            <span>{connectedUsers} online</span>
          </div>
        )}
        <div className="flex items-center gap-1.5">
          <ZoomIn className="w-3.5 h-3.5" />
          <span>{Math.round(zoom * 100)}%</span>
        </div>
      </div>
    </div>
  );
}
