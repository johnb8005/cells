import React from 'react';
import { Tool } from './types';

interface ToolbarProps {
  tool: Tool;
  onToolChange: (tool: Tool) => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onBringToFront: () => void;
  onSendToBack: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDelete: () => void;
  onExportSVG: () => void;
  onExportMermaid: () => void;
  onShowMermaidPreview: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCopy: () => void;
  onPaste: () => void;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  hasClipboard: boolean;
}

// Modern SVG icons
const Icons = {
  select: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  box: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="18" height="18" rx="2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  text: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="4 7 4 4 20 4 20 7" strokeLinecap="round" strokeLinejoin="round"/>
      <line x1="9" y1="20" x2="15" y2="20" strokeLinecap="round" strokeLinejoin="round"/>
      <line x1="12" y1="4" x2="12" y2="20" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  arrow: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="5" y1="12" x2="19" y2="12" strokeLinecap="round" strokeLinejoin="round"/>
      <polyline points="12 5 19 12 12 19" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  draw: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 19l7-7 3 3-7 7-3-3z" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M2 2l7.586 7.586" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  frame: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="2" width="20" height="20" rx="2" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="6" y="6" width="12" height="12" rx="1" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  undo: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 7v6h6" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M21 17a9 9 0 00-9-9 9 9 0 00-6 2.3L3 13" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  redo: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 7v6h-6" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M3 17a9 9 0 019-9 9 9 0 016 2.3l3 2.7" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  copy: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  paste: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="8" y="2" width="8" height="4" rx="1" ry="1" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  zoomIn: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="8" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M21 21l-4.35-4.35" strokeLinecap="round" strokeLinejoin="round"/>
      <line x1="11" y1="8" x2="11" y2="14" strokeLinecap="round" strokeLinejoin="round"/>
      <line x1="8" y1="11" x2="14" y2="11" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  zoomOut: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="8" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M21 21l-4.35-4.35" strokeLinecap="round" strokeLinejoin="round"/>
      <line x1="8" y1="11" x2="14" y2="11" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  bringToFront: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="17 11 12 6 7 11" strokeLinecap="round" strokeLinejoin="round"/>
      <polyline points="17 18 12 13 7 18" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  sendToBack: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="7 13 12 18 17 13" strokeLinecap="round" strokeLinejoin="round"/>
      <polyline points="7 6 12 11 17 6" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  group: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="7" height="7" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="14" y="3" width="7" height="7" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="14" y="14" width="7" height="7" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="3" y="14" width="7" height="7" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  ungroup: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="3" width="7" height="7" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="14" y="14" width="7" height="7" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  trash: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="3 6 5 6 21 6" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  eye: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" strokeLinecap="round" strokeLinejoin="round"/>
      <circle cx="12" cy="12" r="3" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
  download: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" strokeLinecap="round" strokeLinejoin="round"/>
      <polyline points="7 10 12 15 17 10" strokeLinecap="round" strokeLinejoin="round"/>
      <line x1="12" y1="15" x2="12" y2="3" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  ),
};

export default function Toolbar({
  tool,
  onToolChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onBringToFront,
  onSendToBack,
  onGroup,
  onUngroup,
  onDelete,
  onExportSVG,
  onExportMermaid,
  onShowMermaidPreview,
  onUndo,
  onRedo,
  onCopy,
  onPaste,
  canUndo,
  canRedo,
  hasSelection,
  hasClipboard,
}: ToolbarProps) {
  const tools: { id: Tool; label: string; icon: () => React.ReactElement }[] = [
    { id: 'select', label: 'Select', icon: Icons.select },
    { id: 'box', label: 'Box', icon: Icons.box },
    { id: 'text', label: 'Text', icon: Icons.text },
    { id: 'arrow', label: 'Arrow', icon: Icons.arrow },
    { id: 'draw', label: 'Draw', icon: Icons.draw },
    { id: 'frame', label: 'Frame', icon: Icons.frame },
  ];

  return (
    <div className="absolute top-4 left-1/2 transform -translate-x-1/2 z-50">
      <div className="bg-white rounded-xl shadow-lg p-2 flex items-center gap-1">
        {/* Tools */}
        <div className="flex gap-1 border-r pr-2 mr-1">
          {tools.map(t => (
            <button
              key={t.id}
              onClick={() => onToolChange(t.id)}
              className={`p-2.5 rounded-lg hover:bg-gray-100 transition-all ${
                tool === t.id ? 'bg-blue-500 text-white hover:bg-blue-600' : 'text-gray-700'
              }`}
              title={t.label}
            >
              {t.icon()}
            </button>
          ))}
        </div>

        {/* Undo/Redo */}
        <div className="flex gap-1 border-r pr-2 mr-1">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className={`p-2.5 rounded-lg transition-all ${
              canUndo ? 'hover:bg-gray-100 text-gray-700' : 'text-gray-300 cursor-not-allowed'
            }`}
            title="Undo (Ctrl+Z)"
          >
            <Icons.undo />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className={`p-2.5 rounded-lg transition-all ${
              canRedo ? 'hover:bg-gray-100 text-gray-700' : 'text-gray-300 cursor-not-allowed'
            }`}
            title="Redo (Ctrl+Y)"
          >
            <Icons.redo />
          </button>
        </div>

        {/* Copy/Paste */}
        <div className="flex gap-1 border-r pr-2 mr-1">
          <button
            onClick={onCopy}
            disabled={!hasSelection}
            className={`p-2.5 rounded-lg transition-all ${
              hasSelection ? 'hover:bg-gray-100 text-gray-700' : 'text-gray-300 cursor-not-allowed'
            }`}
            title="Copy (Ctrl+C)"
          >
            <Icons.copy />
          </button>
          <button
            onClick={onPaste}
            disabled={!hasClipboard}
            className={`p-2.5 rounded-lg transition-all ${
              hasClipboard ? 'hover:bg-gray-100 text-gray-700' : 'text-gray-300 cursor-not-allowed'
            }`}
            title="Paste (Ctrl+V)"
          >
            <Icons.paste />
          </button>
        </div>

        {/* Zoom controls */}
        <div className="flex gap-1 border-r pr-2 mr-1 items-center">
          <button
            onClick={onZoomOut}
            className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
            title="Zoom Out"
          >
            <Icons.zoomOut />
          </button>
          <button
            onClick={onResetZoom}
            className="px-3 py-2 rounded-lg hover:bg-gray-100 text-gray-700 min-w-[60px] text-sm font-medium transition-all"
            title="Reset Zoom"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            onClick={onZoomIn}
            className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
            title="Zoom In"
          >
            <Icons.zoomIn />
          </button>
        </div>

        {/* Stack controls */}
        {hasSelection && (
          <div className="flex gap-1 border-r pr-2 mr-1">
            <button
              onClick={onBringToFront}
              className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
              title="Bring to Front"
            >
              <Icons.bringToFront />
            </button>
            <button
              onClick={onSendToBack}
              className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
              title="Send to Back"
            >
              <Icons.sendToBack />
            </button>
          </div>
        )}

        {/* Group controls */}
        {hasSelection && (
          <div className="flex gap-1 border-r pr-2 mr-1">
            <button
              onClick={onGroup}
              className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
              title="Group"
            >
              <Icons.group />
            </button>
            <button
              onClick={onUngroup}
              className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
              title="Ungroup"
            >
              <Icons.ungroup />
            </button>
          </div>
        )}

        {/* Delete */}
        {hasSelection && (
          <button
            onClick={onDelete}
            className="p-2.5 rounded-lg hover:bg-red-50 text-red-600 transition-all mr-1"
            title="Delete"
          >
            <Icons.trash />
          </button>
        )}

        {/* Export controls */}
        <div className="flex gap-1 border-l pl-2 ml-1">
          <button
            onClick={onShowMermaidPreview}
            className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
            title="Preview Mermaid Diagram"
          >
            <Icons.eye />
          </button>
          <button
            onClick={onExportSVG}
            className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
            title="Export to SVG"
          >
            <Icons.download />
          </button>
          <button
            onClick={onExportMermaid}
            className="p-2.5 rounded-lg hover:bg-gray-100 text-gray-700 transition-all"
            title="Export to Mermaid"
          >
            <Icons.download />
          </button>
        </div>
      </div>
    </div>
  );
}
