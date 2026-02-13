import React from 'react';
import { Element, BoxData, ArrowData, DrawingData, FrameData } from './types';

interface PropertiesPanelProps {
  elements: Element[];
  onUpdate: (id: string, updates: Partial<Element>) => void;
}

export default function PropertiesPanel({ elements, onUpdate }: PropertiesPanelProps) {
  if (elements.length === 0) return null;

  // Single element selected
  if (elements.length === 1) {
    const element = elements[0];

    if (element.type === 'box') {
      return <BoxProperties element={element} onUpdate={onUpdate} />;
    } else if (element.type === 'frame') {
      return <FrameProperties element={element} onUpdate={onUpdate} />;
    } else if (element.type === 'arrow') {
      return <ArrowProperties element={element} onUpdate={onUpdate} />;
    } else if (element.type === 'drawing') {
      return <DrawingProperties element={element} onUpdate={onUpdate} />;
    }
  }

  // Multiple elements selected
  return <MultipleSelectionProperties elements={elements} onUpdate={onUpdate} />;
}

function BoxProperties({ element, onUpdate }: { element: Element; onUpdate: (id: string, updates: Partial<Element>) => void }) {
  const data = element.data as BoxData;

  const updateData = (updates: Partial<BoxData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div className="absolute top-20 right-4 w-64 bg-white rounded-lg shadow-lg p-4 z-50 max-h-[80vh] overflow-y-auto">
      <h3 className="font-semibold mb-4">Box Properties</h3>

      <div className="space-y-3">
        {/* Text */}
        <div>
          <label className="block text-sm font-medium mb-1">Text</label>
          <textarea
            value={data.text}
            onChange={(e) => updateData({ text: e.target.value })}
            className="w-full px-2 py-1 border rounded"
            rows={3}
          />
        </div>

        {/* Text Alignment */}
        <div>
          <label className="block text-sm font-medium mb-1">Horizontal Align</label>
          <div className="flex gap-1">
            <button
              onClick={() => updateData({ textAlign: 'left' })}
              className={`flex-1 px-2 py-1 border rounded text-xs ${
                (data.textAlign || 'center') === 'left' ? 'bg-blue-500 text-white' : 'bg-white'
              }`}
            >
              Left
            </button>
            <button
              onClick={() => updateData({ textAlign: 'center' })}
              className={`flex-1 px-2 py-1 border rounded text-xs ${
                (data.textAlign || 'center') === 'center' ? 'bg-blue-500 text-white' : 'bg-white'
              }`}
            >
              Center
            </button>
            <button
              onClick={() => updateData({ textAlign: 'right' })}
              className={`flex-1 px-2 py-1 border rounded text-xs ${
                (data.textAlign || 'center') === 'right' ? 'bg-blue-500 text-white' : 'bg-white'
              }`}
            >
              Right
            </button>
          </div>
        </div>

        {/* Vertical Alignment */}
        <div>
          <label className="block text-sm font-medium mb-1">Vertical Align</label>
          <div className="flex gap-1">
            <button
              onClick={() => updateData({ verticalAlign: 'top' })}
              className={`flex-1 px-2 py-1 border rounded text-xs ${
                (data.verticalAlign || 'middle') === 'top' ? 'bg-blue-500 text-white' : 'bg-white'
              }`}
            >
              Top
            </button>
            <button
              onClick={() => updateData({ verticalAlign: 'middle' })}
              className={`flex-1 px-2 py-1 border rounded text-xs ${
                (data.verticalAlign || 'middle') === 'middle' ? 'bg-blue-500 text-white' : 'bg-white'
              }`}
            >
              Middle
            </button>
            <button
              onClick={() => updateData({ verticalAlign: 'bottom' })}
              className={`flex-1 px-2 py-1 border rounded text-xs ${
                (data.verticalAlign || 'middle') === 'bottom' ? 'bg-blue-500 text-white' : 'bg-white'
              }`}
            >
              Bottom
            </button>
          </div>
        </div>

        {/* Font Size */}
        <div>
          <label className="block text-sm font-medium mb-1">Font Size: {data.fontSize}px</label>
          <input
            type="range"
            min="8"
            max="72"
            value={data.fontSize}
            onChange={(e) => updateData({ fontSize: parseInt(e.target.value) })}
            className="w-full"
          />
        </div>

        {/* Colors */}
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-xs font-medium mb-1">BG Color</label>
            <input
              type="color"
              value={data.bgColor}
              onChange={(e) => updateData({ bgColor: e.target.value })}
              className="w-full h-8 rounded cursor-pointer"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Text Color</label>
            <input
              type="color"
              value={data.textColor}
              onChange={(e) => updateData({ textColor: e.target.value })}
              className="w-full h-8 rounded cursor-pointer"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Border</label>
            <input
              type="color"
              value={data.borderColor}
              onChange={(e) => updateData({ borderColor: e.target.value })}
              className="w-full h-8 rounded cursor-pointer"
            />
          </div>
        </div>

        {/* Opacity Controls */}
        <div>
          <label className="block text-sm font-medium mb-1">
            BG Opacity: {Math.round((data.bgOpacity ?? 1) * 100)}%
          </label>
          <input
            type="range"
            min="0"
            max="100"
            value={(data.bgOpacity ?? 1) * 100}
            onChange={(e) => updateData({ bgOpacity: parseInt(e.target.value) / 100 })}
            className="w-full"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-1">
            Border Opacity: {Math.round((data.borderOpacity ?? 1) * 100)}%
          </label>
          <input
            type="range"
            min="0"
            max="100"
            value={(data.borderOpacity ?? 1) * 100}
            onChange={(e) => updateData({ borderOpacity: parseInt(e.target.value) / 100 })}
            className="w-full"
          />
        </div>

        {/* Border Width */}
        <div>
          <label className="block text-sm font-medium mb-1">Border Width: {data.borderWidth}px</label>
          <input
            type="range"
            min="0"
            max="10"
            value={data.borderWidth}
            onChange={(e) => updateData({ borderWidth: parseInt(e.target.value) })}
            className="w-full"
          />
        </div>

        {/* Border Radius */}
        <div>
          <label className="block text-sm font-medium mb-1">Border Radius: {data.borderRadius}px</label>
          <input
            type="range"
            min="0"
            max="50"
            value={data.borderRadius}
            onChange={(e) => updateData({ borderRadius: parseInt(e.target.value) })}
            className="w-full"
          />
        </div>

        {/* Size */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-sm font-medium mb-1">Width</label>
            <input
              type="number"
              value={element.width || 0}
              onChange={(e) => onUpdate(element.id, { width: parseInt(e.target.value) })}
              className="w-full px-2 py-1 border rounded"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Height</label>
            <input
              type="number"
              value={element.height || 0}
              onChange={(e) => onUpdate(element.id, { height: parseInt(e.target.value) })}
              className="w-full px-2 py-1 border rounded"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function FrameProperties({ element, onUpdate }: { element: Element; onUpdate: (id: string, updates: Partial<Element>) => void }) {
  const data = element.data as FrameData;

  const updateData = (updates: Partial<FrameData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div className="absolute top-20 right-4 w-64 bg-white rounded-lg shadow-lg p-4 z-50 max-h-[80vh] overflow-y-auto">
      <h3 className="font-semibold mb-4">Frame Properties</h3>

      <div className="space-y-3">
        {/* Title */}
        <div>
          <label className="block text-sm font-medium mb-1">Title</label>
          <input
            type="text"
            value={data.title}
            onChange={(e) => updateData({ title: e.target.value })}
            className="w-full px-2 py-1 border rounded"
          />
        </div>

        {/* Colors */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-medium mb-1">BG Color</label>
            <input
              type="color"
              value={data.bgColor}
              onChange={(e) => updateData({ bgColor: e.target.value })}
              className="w-full h-8 rounded cursor-pointer"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Border</label>
            <input
              type="color"
              value={data.borderColor}
              onChange={(e) => updateData({ borderColor: e.target.value })}
              className="w-full h-8 rounded cursor-pointer"
            />
          </div>
        </div>

        {/* Border Width */}
        <div>
          <label className="block text-sm font-medium mb-1">Border Width: {data.borderWidth}px</label>
          <input
            type="range"
            min="0"
            max="10"
            value={data.borderWidth}
            onChange={(e) => updateData({ borderWidth: parseInt(e.target.value) })}
            className="w-full"
          />
        </div>

        {/* Size */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-sm font-medium mb-1">Width</label>
            <input
              type="number"
              value={element.width || 0}
              onChange={(e) => onUpdate(element.id, { width: parseInt(e.target.value) })}
              className="w-full px-2 py-1 border rounded"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Height</label>
            <input
              type="number"
              value={element.height || 0}
              onChange={(e) => onUpdate(element.id, { height: parseInt(e.target.value) })}
              className="w-full px-2 py-1 border rounded"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function ArrowProperties({ element, onUpdate }: { element: Element; onUpdate: (id: string, updates: Partial<Element>) => void }) {
  const data = element.data as ArrowData;

  const updateData = (updates: Partial<ArrowData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div className="absolute top-20 right-4 w-64 bg-white rounded-lg shadow-lg p-4 z-50 max-h-[80vh] overflow-y-auto">
      <h3 className="font-semibold mb-4">Arrow Properties</h3>

      <div className="space-y-3">
        {/* Color */}
        <div>
          <label className="block text-sm font-medium mb-1">Color</label>
          <input
            type="color"
            value={data.color}
            onChange={(e) => updateData({ color: e.target.value })}
            className="w-full h-8 rounded cursor-pointer"
          />
        </div>

        {/* Stroke Width */}
        <div>
          <label className="block text-sm font-medium mb-1">Stroke Width: {data.strokeWidth}px</label>
          <input
            type="range"
            min="1"
            max="10"
            value={data.strokeWidth}
            onChange={(e) => updateData({ strokeWidth: parseInt(e.target.value) })}
            className="w-full"
          />
        </div>
      </div>
    </div>
  );
}

function DrawingProperties({ element, onUpdate }: { element: Element; onUpdate: (id: string, updates: Partial<Element>) => void }) {
  const data = element.data as DrawingData;

  const updateData = (updates: Partial<DrawingData>) => {
    onUpdate(element.id, { data: { ...data, ...updates } });
  };

  return (
    <div className="absolute top-20 right-4 w-64 bg-white rounded-lg shadow-lg p-4 z-50 max-h-[80vh] overflow-y-auto">
      <h3 className="font-semibold mb-4">Drawing Properties</h3>

      <div className="space-y-3">
        {/* Color */}
        <div>
          <label className="block text-sm font-medium mb-1">Color</label>
          <input
            type="color"
            value={data.color}
            onChange={(e) => updateData({ color: e.target.value })}
            className="w-full h-8 rounded cursor-pointer"
          />
        </div>

        {/* Stroke Width */}
        <div>
          <label className="block text-sm font-medium mb-1">Stroke Width: {data.strokeWidth}px</label>
          <input
            type="range"
            min="1"
            max="10"
            value={data.strokeWidth}
            onChange={(e) => updateData({ strokeWidth: parseInt(e.target.value) })}
            className="w-full"
          />
        </div>
      </div>
    </div>
  );
}

function MultipleSelectionProperties({ elements, onUpdate }: { elements: Element[]; onUpdate: (id: string, updates: Partial<Element>) => void }) {
  return (
    <div className="absolute top-20 right-4 w-64 bg-white rounded-lg shadow-lg p-4 z-50 max-h-[80vh] overflow-y-auto">
      <h3 className="font-semibold mb-4">Multiple Elements Selected</h3>

      <div className="space-y-3">
        <p className="text-sm text-gray-600">{elements.length} elements selected</p>
        <p className="text-xs text-gray-500">Use the toolbar to group, delete, or change layer order</p>
      </div>
    </div>
  );
}
