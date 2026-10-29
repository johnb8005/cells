import React, { useRef, useEffect, useState, useCallback } from "react";
import {
  Element,
  Tool,
  BoxData,
  ArrowData,
  DrawingData,
  FrameData,
  Point,
} from "./types";

interface UserCursor {
  userId: string;
  x: number;
  y: number;
}

interface UserSelection {
  userId: string;
  selectedIds: string[];
}

interface CanvasProps {
  boardId: string;
  userId: string;
  elements: Element[];
  selectedIds: string[];
  tool: Tool;
  zoom: number;
  pan: Point;
  onPanChange: (pan: Point) => void;
  onSelectIds: (ids: string[]) => void;
  onCreateElement: (
    element: Omit<Element, "created_at" | "updated_at">,
  ) => void;
  onUpdateElement: (id: string, updates: Partial<Element>) => void;
  onCursorMove?: (x: number, y: number) => void;
  userCursors?: UserCursor[];
  userSelections?: UserSelection[];
}

export default function Canvas({
  boardId,
  userId,
  elements,
  selectedIds,
  tool,
  zoom,
  pan,
  onPanChange,
  onSelectIds,
  onCreateElement,
  onUpdateElement,
  onCursorMove,
  userCursors = [],
  userSelections = [],
}: CanvasProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [currentPoint, setCurrentPoint] = useState<Point | null>(null);
  const [currentDrawing, setCurrentDrawing] = useState<Point[]>([]);
  const [currentArrow, setCurrentArrow] = useState<{
    start: Point;
    end: Point;
  } | null>(null);
  const [draggedElement, setDraggedElement] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<Point>({ x: 0, y: 0 });
  const [resizingElement, setResizingElement] = useState<{
    id: string;
    corner: string;
  } | null>(null);
  const [draggingArrowEnd, setDraggingArrowEnd] = useState<{
    id: string;
    end: "start" | "end";
  } | null>(null);
  const [editingElement, setEditingElement] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [isPanningCanvas, setIsPanningCanvas] = useState(false);

  const screenToCanvas = useCallback(
    (screenX: number, screenY: number): Point => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (screenX - rect.left - pan.x) / zoom,
        y: (screenY - rect.top - pan.y) / zoom,
      };
    },
    [zoom, pan],
  );

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (tool !== "select") return;

    const point = screenToCanvas(e.clientX, e.clientY);
    const clickedElement = findElementAtPoint(point);

    if (
      clickedElement &&
      (clickedElement.type === "box" || clickedElement.type === "frame")
    ) {
      setEditingElement(clickedElement.id);
      const data = clickedElement.data as BoxData | FrameData;
      setEditText(
        clickedElement.type === "box"
          ? (data as BoxData).text
          : (data as FrameData).title,
      );
    }
  };

  const handleResizeStart = (
    elementId: string,
    corner: string,
    e: React.PointerEvent,
  ) => {
    e.stopPropagation();
    setResizingElement({ id: elementId, corner });
    setDragStart(screenToCanvas(e.clientX, e.clientY));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    // Don't interfere with editing
    if (editingElement) return;

    const point = screenToCanvas(e.clientX, e.clientY);

    if (
      e.button === 1 ||
      e.button === 2 ||
      (e.button === 0 && e.shiftKey) ||
      (e.button === 0 && e.altKey)
    ) {
      // Middle mouse, right mouse, shift+left, or alt+left = pan
      e.preventDefault();
      setIsPanning(true);
      setDragStart({ x: e.clientX, y: e.clientY });
      return;
    }

    if (tool === "select") {
      // Check if clicking on an element
      const clickedElement = findElementAtPoint(point);
      if (clickedElement) {
        if (e.ctrlKey || e.metaKey) {
          // Multi-select
          if (selectedIds.includes(clickedElement.id)) {
            onSelectIds(selectedIds.filter((id) => id !== clickedElement.id));
          } else {
            onSelectIds([...selectedIds, clickedElement.id]);
          }
        } else if (!selectedIds.includes(clickedElement.id)) {
          onSelectIds([clickedElement.id]);
        }

        // Start dragging
        setDraggedElement(clickedElement.id);
        setDragOffset({
          x: point.x - clickedElement.x,
          y: point.y - clickedElement.y,
        });
      } else {
        // Clicked on empty space - start panning
        onSelectIds([]);
        setIsPanningCanvas(true);
        setDragStart({ x: e.clientX, y: e.clientY });
      }
    } else if (tool === "box" || tool === "text" || tool === "frame") {
      setIsDrawing(true);
      setDragStart(point);
    } else if (tool === "arrow") {
      setIsDrawing(true);
      setCurrentArrow({ start: point, end: point });
    } else if (tool === "draw") {
      setIsDrawing(true);
      setCurrentDrawing([point]);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const point = screenToCanvas(e.clientX, e.clientY);

    // Broadcast cursor position
    if (onCursorMove) {
      onCursorMove(point.x, point.y);
    }

    if ((isPanning || isPanningCanvas) && dragStart) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      onPanChange({ x: pan.x + dx, y: pan.y + dy });
      setDragStart({ x: e.clientX, y: e.clientY });
      return;
    }

    if (draggingArrowEnd) {
      const arrow = elements.find((el) => el.id === draggingArrowEnd.id);
      if (arrow && arrow.type === "arrow") {
        const data = arrow.data as ArrowData;

        if (draggingArrowEnd.end === "start") {
          onUpdateElement(draggingArrowEnd.id, {
            data: { ...data, startX: point.x, startY: point.y },
          });
        } else {
          onUpdateElement(draggingArrowEnd.id, {
            data: { ...data, endX: point.x, endY: point.y },
          });
        }
      }
      return;
    }

    if (resizingElement && dragStart) {
      const element = elements.find((el) => el.id === resizingElement.id);
      if (element && element.width && element.height) {
        const dx = point.x - dragStart.x;
        const dy = point.y - dragStart.y;

        let newX = element.x;
        let newY = element.y;
        let newWidth = element.width;
        let newHeight = element.height;

        const corner = resizingElement.corner;
        if (corner.includes("w")) {
          newX = element.x + dx;
          newWidth = element.width - dx;
        }
        if (corner.includes("e")) {
          newWidth = element.width + dx;
        }
        if (corner.includes("n")) {
          newY = element.y + dy;
          newHeight = element.height - dy;
        }
        if (corner.includes("s")) {
          newHeight = element.height + dy;
        }

        // Minimum size
        if (newWidth >= 20 && newHeight >= 20) {
          onUpdateElement(resizingElement.id, {
            x: newX,
            y: newY,
            width: newWidth,
            height: newHeight,
          });
          setDragStart(point);
        }
      }
      return;
    }

    if (draggedElement && tool === "select") {
      const newX = point.x - dragOffset.x;
      const newY = point.y - dragOffset.y;

      // If multiple elements selected, move them all
      if (selectedIds.includes(draggedElement)) {
        const draggedEl = elements.find((el) => el.id === draggedElement);
        if (draggedEl) {
          const dx = newX - draggedEl.x;
          const dy = newY - draggedEl.y;

          selectedIds.forEach((id) => {
            const el = elements.find((e) => e.id === id);
            if (el) {
              onUpdateElement(id, { x: el.x + dx, y: el.y + dy });
            }
          });
        }
      } else {
        onUpdateElement(draggedElement, { x: newX, y: newY });
      }
    }

    if (isDrawing) {
      if (tool === "draw") {
        setCurrentDrawing((prev) => [...prev, point]);
      } else if (tool === "arrow" && currentArrow) {
        setCurrentArrow({ ...currentArrow, end: point });
      } else if (tool === "box" || tool === "text" || tool === "frame") {
        setCurrentPoint(point);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const point = screenToCanvas(e.clientX, e.clientY);

    if (isPanning) {
      setIsPanning(false);
      setDragStart(null);
      return;
    }

    if (isPanningCanvas) {
      setIsPanningCanvas(false);
      setDragStart(null);
      return;
    }

    if (draggingArrowEnd) {
      const arrow = elements.find((el) => el.id === draggingArrowEnd.id);
      if (arrow && arrow.type === "arrow") {
        const data = arrow.data as ArrowData;

        // Check if endpoint is near an element
        const nearbyElement = findElementNearPoint(point);

        if (draggingArrowEnd.end === "start") {
          let startX = point.x;
          let startY = point.y;
          let startElementId = undefined;

          if (nearbyElement) {
            const connectionPoint = getConnectionPoint(nearbyElement, {
              x: data.endX,
              y: data.endY,
            });
            startX = connectionPoint.x;
            startY = connectionPoint.y;
            startElementId = nearbyElement.id;
          }

          onUpdateElement(draggingArrowEnd.id, {
            data: { ...data, startX, startY, startElementId },
          });
        } else {
          let endX = point.x;
          let endY = point.y;
          let endElementId = undefined;

          if (nearbyElement) {
            const connectionPoint = getConnectionPoint(nearbyElement, {
              x: data.startX,
              y: data.startY,
            });
            endX = connectionPoint.x;
            endY = connectionPoint.y;
            endElementId = nearbyElement.id;
          }

          onUpdateElement(draggingArrowEnd.id, {
            data: { ...data, endX, endY, endElementId },
          });
        }
      }

      setDraggingArrowEnd(null);
      return;
    }

    if (resizingElement) {
      setResizingElement(null);
      setDragStart(null);
      return;
    }

    if (draggedElement) {
      setDraggedElement(null);
      return;
    }

    if (isDrawing) {
      if (
        (tool === "box" || tool === "text" || tool === "frame") &&
        dragStart
      ) {
        const width = Math.abs(point.x - dragStart.x);
        const height = Math.abs(point.y - dragStart.y);

        if (width > 10 && height > 10) {
          const x = Math.min(point.x, dragStart.x);
          const y = Math.min(point.y, dragStart.y);

          if (tool === "frame") {
            const frameData: FrameData = {
              title: "Frame",
              bgColor: "#f5f5f5",
              borderColor: "#666666",
              borderWidth: 2,
            };

            onCreateElement({
              id: `frame-${Date.now()}`,
              board_id: boardId,
              user_id: userId,
              type: "frame",
              x,
              y,
              width,
              height,
              z_index: elements.length,
              data: frameData,
            });
          } else {
            const boxData: BoxData = {
              text: tool === "text" ? "Text" : "",
              fontSize: 16,
              borderColor: tool === "text" ? "transparent" : "#000000",
              bgColor: "#ffffff",
              textColor: "#000000",
              borderRadius: 4,
              borderWidth: tool === "text" ? 0 : 2,
              textAlign: "center",
              verticalAlign: "middle",
              bgOpacity: 1,
              borderOpacity: 1,
            };

            onCreateElement({
              id: `box-${Date.now()}`,
              board_id: boardId,
              user_id: userId,
              type: "box",
              x,
              y,
              width,
              height,
              z_index: elements.length,
              data: boxData,
            });
          }
        }
      } else if (tool === "arrow" && currentArrow) {
        const dx = currentArrow.end.x - currentArrow.start.x;
        const dy = currentArrow.end.y - currentArrow.start.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance > 20) {
          // Check if start/end points are near elements
          const startElement = findElementNearPoint(currentArrow.start);
          const endElement = findElementNearPoint(currentArrow.end);

          // Calculate actual start/end points (snap to edges if connected)
          let startX = currentArrow.start.x;
          let startY = currentArrow.start.y;
          let endX = currentArrow.end.x;
          let endY = currentArrow.end.y;

          if (startElement) {
            const connectionPoint = getConnectionPoint(
              startElement,
              currentArrow.end,
            );
            startX = connectionPoint.x;
            startY = connectionPoint.y;
          }

          if (endElement) {
            const connectionPoint = getConnectionPoint(
              endElement,
              currentArrow.start,
            );
            endX = connectionPoint.x;
            endY = connectionPoint.y;
          }

          const arrowData: ArrowData = {
            startX,
            startY,
            endX,
            endY,
            startElementId: startElement?.id,
            endElementId: endElement?.id,
            color: "#000000",
            strokeWidth: 2,
          };

          onCreateElement({
            id: `arrow-${Date.now()}`,
            board_id: boardId,
            user_id: userId,
            type: "arrow",
            x: Math.min(startX, endX),
            y: Math.min(startY, endY),
            z_index: elements.length,
            data: arrowData,
          });
        }
        setCurrentArrow(null);
      } else if (tool === "draw" && currentDrawing.length > 2) {
        const xs = currentDrawing.map((p) => p.x);
        const ys = currentDrawing.map((p) => p.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);

        const drawingData: DrawingData = {
          points: currentDrawing.map((p) => ({ x: p.x - minX, y: p.y - minY })),
          color: "#000000",
          strokeWidth: 2,
        };

        onCreateElement({
          id: `drawing-${Date.now()}`,
          board_id: boardId,
          user_id: userId,
          type: "drawing",
          x: minX,
          y: minY,
          z_index: elements.length,
          data: drawingData,
        });
        setCurrentDrawing([]);
      }

      setIsDrawing(false);
      setDragStart(null);
      setCurrentPoint(null);
    }
  };

  const findElementAtPoint = (point: Point): Element | null => {
    // Search in reverse order (top to bottom)
    for (let i = elements.length - 1; i >= 0; i--) {
      const el = elements[i];
      if (el.type === "box" || el.type === "frame") {
        if (
          point.x >= el.x &&
          point.x <= el.x + (el.width || 0) &&
          point.y >= el.y &&
          point.y <= el.y + (el.height || 0)
        ) {
          return el;
        }
      } else if (el.type === "arrow") {
        const data = el.data as ArrowData;
        // Check if point is near the arrow line (within 10px)
        const distance = distanceToLineSegment(
          point,
          { x: data.startX, y: data.startY },
          { x: data.endX, y: data.endY },
        );
        if (distance < 10) {
          return el;
        }
      } else if (el.type === "drawing") {
        // Check if point is within the drawing's bounding box
        if (
          point.x >= el.x - 10 &&
          point.x <= el.x + 100 &&
          point.y >= el.y - 10 &&
          point.y <= el.y + 100
        ) {
          return el;
        }
      }
    }
    return null;
  };

  // Helper function to calculate distance from point to line segment
  const distanceToLineSegment = (
    point: Point,
    lineStart: Point,
    lineEnd: Point,
  ): number => {
    const dx = lineEnd.x - lineStart.x;
    const dy = lineEnd.y - lineStart.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared === 0) {
      // Line segment is actually a point
      const pdx = point.x - lineStart.x;
      const pdy = point.y - lineStart.y;
      return Math.sqrt(pdx * pdx + pdy * pdy);
    }

    // Calculate the projection of point onto the line
    let t =
      ((point.x - lineStart.x) * dx + (point.y - lineStart.y) * dy) /
      lengthSquared;
    t = Math.max(0, Math.min(1, t));

    // Find the closest point on the line segment
    const closestX = lineStart.x + t * dx;
    const closestY = lineStart.y + t * dy;

    // Calculate distance
    const distX = point.x - closestX;
    const distY = point.y - closestY;
    return Math.sqrt(distX * distX + distY * distY);
  };

  // Find element near a point (for arrow connections)
  const findElementNearPoint = (
    point: Point,
    threshold = 50,
  ): Element | null => {
    for (let i = elements.length - 1; i >= 0; i--) {
      const el = elements[i];
      if (el.type === "box" || el.type === "frame") {
        const centerX = el.x + (el.width || 0) / 2;
        const centerY = el.y + (el.height || 0) / 2;
        const distance = Math.sqrt(
          Math.pow(point.x - centerX, 2) + Math.pow(point.y - centerY, 2),
        );

        if (
          distance <
          threshold + Math.max(el.width || 0, el.height || 0) / 2
        ) {
          return el;
        }
      }
    }
    return null;
  };

  // Get all connection points on element (midpoints of edges)
  const getConnectionPoints = (element: Element): Point[] => {
    const centerX = element.x + (element.width || 0) / 2;
    const centerY = element.y + (element.height || 0) / 2;
    const width = element.width || 0;
    const height = element.height || 0;

    return [
      { x: centerX, y: element.y }, // Top
      { x: element.x + width, y: centerY }, // Right
      { x: centerX, y: element.y + height }, // Bottom
      { x: element.x, y: centerY }, // Left
    ];
  };

  // Get nearest connection point on element
  const getConnectionPoint = (element: Element, fromPoint: Point): Point => {
    const points = getConnectionPoints(element);

    // Find closest connection point
    let closest = points[0];
    let minDistance = Infinity;

    points.forEach((point) => {
      const dx = point.x - fromPoint.x;
      const dy = point.y - fromPoint.y;
      const distance = dx * dx + dy * dy;

      if (distance < minDistance) {
        minDistance = distance;
        closest = point;
      }
    });

    return closest;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      const newZoom = Math.max(0.1, Math.min(5, zoom * delta));

      // Zoom towards mouse position
      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect) {
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const newPan = {
          x: mouseX - (mouseX - pan.x) * (newZoom / zoom),
          y: mouseY - (mouseY - pan.y) * (newZoom / zoom),
        };

        onPanChange(newPan);
      }
    }
  };

  const finishEditing = () => {
    if (editingElement) {
      const element = elements.find((el) => el.id === editingElement);
      if (element) {
        if (element.type === "box") {
          onUpdateElement(editingElement, {
            data: { ...(element.data as BoxData), text: editText },
          });
        } else if (element.type === "frame") {
          onUpdateElement(editingElement, {
            data: { ...(element.data as FrameData), title: editText },
          });
        }
      }
      setEditingElement(null);
      setEditText("");
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setEditingElement(null);
      setEditText("");
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      finishEditing();
    }
  };

  return (
    <div
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      onWheel={handleWheel}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        overflow: "hidden",
        background: "#f9fafb",
        cursor:
          isPanning || isPanningCanvas
            ? "grabbing"
            : tool === "select"
              ? "default"
              : "crosshair",
        touchAction: "none",
      }}
    >
      <div
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
          width: "100%",
          height: "100%",
        }}
      >
        {/* Render elements */}
        {elements.map((element) => {
          // Check if any other user has this element selected
          const otherUserSelection = userSelections.find((us) =>
            us.selectedIds.includes(element.id),
          );

          return (
            <CanvasElement
              key={element.id}
              element={element}
              elements={elements}
              isSelected={selectedIds.includes(element.id)}
              otherUserSelected={!!otherUserSelection}
              otherUserId={otherUserSelection?.userId}
              isEditing={editingElement === element.id}
              editText={editText}
              onEditTextChange={setEditText}
              onFinishEditing={finishEditing}
              onEditKeyDown={handleEditKeyDown}
              zoom={zoom}
              onResizeStart={handleResizeStart}
              onArrowEndDragStart={(id, end) =>
                setDraggingArrowEnd({ id, end })
              }
              isDragging={draggedElement === element.id}
            />
          );
        })}

        {/* Current drawing */}
        {tool === "draw" && currentDrawing.length > 0 && (
          <svg
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              pointerEvents: "none",
            }}
          >
            <polyline
              points={currentDrawing.map((p) => `${p.x},${p.y}`).join(" ")}
              stroke="#000000"
              strokeWidth={2 / zoom}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}

        {/* Arrow endpoint drag preview */}
        {draggingArrowEnd &&
          (() => {
            const arrow = elements.find((el) => el.id === draggingArrowEnd.id);
            if (!arrow || arrow.type !== "arrow") return null;

            const data = arrow.data as ArrowData;
            const dragPoint =
              draggingArrowEnd.end === "start"
                ? { x: data.startX, y: data.startY }
                : { x: data.endX, y: data.endY };

            const nearbyElement = findElementNearPoint(dragPoint);

            if (!nearbyElement) return null;

            const connectionPoints = getConnectionPoints(nearbyElement);
            const targetPoint = getConnectionPoint(nearbyElement, dragPoint);

            return (
              <svg
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: "100%",
                  pointerEvents: "none",
                }}
              >
                <rect
                  x={nearbyElement.x}
                  y={nearbyElement.y}
                  width={nearbyElement.width || 0}
                  height={nearbyElement.height || 0}
                  fill="none"
                  stroke="#0066ff"
                  strokeWidth={2 / zoom}
                  strokeDasharray={`${8 / zoom} ${4 / zoom}`}
                  rx={4}
                />

                {/* Show all 4 connection points */}
                {connectionPoints.map((point, i) => {
                  const isTarget =
                    point.x === targetPoint.x && point.y === targetPoint.y;
                  return (
                    <circle
                      key={i}
                      cx={point.x}
                      cy={point.y}
                      r={isTarget ? 6 / zoom : 4 / zoom}
                      fill={isTarget ? "#0066ff" : "#93c5fd"}
                      stroke="white"
                      strokeWidth={2 / zoom}
                    />
                  );
                })}
              </svg>
            );
          })()}

        {/* Current arrow */}
        {tool === "arrow" &&
          currentArrow &&
          (() => {
            // Check for nearby elements and show snap preview
            const startElement = findElementNearPoint(currentArrow.start);
            const endElement = findElementNearPoint(currentArrow.end);

            let displayStart = currentArrow.start;
            let displayEnd = currentArrow.end;

            if (startElement) {
              displayStart = getConnectionPoint(startElement, currentArrow.end);
            }

            if (endElement) {
              displayEnd = getConnectionPoint(endElement, currentArrow.start);
            }

            return (
              <svg
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: "100%",
                  pointerEvents: "none",
                }}
              >
                <defs>
                  <marker
                    id="arrowhead-temp"
                    markerWidth="10"
                    markerHeight="10"
                    refX="9"
                    refY="3"
                    orient="auto"
                  >
                    <polygon points="0 0, 10 3, 0 6" fill="#0066ff" />
                  </marker>
                </defs>

                {/* Highlight and show connection points for start element */}
                {startElement && (
                  <>
                    <rect
                      x={startElement.x}
                      y={startElement.y}
                      width={startElement.width || 0}
                      height={startElement.height || 0}
                      fill="none"
                      stroke="#0066ff"
                      strokeWidth={2 / zoom}
                      strokeDasharray={`${8 / zoom} ${4 / zoom}`}
                      rx={4}
                    />
                    {getConnectionPoints(startElement).map((point, i) => {
                      const isTarget =
                        point.x === displayStart.x &&
                        point.y === displayStart.y;
                      return (
                        <circle
                          key={`start-${i}`}
                          cx={point.x}
                          cy={point.y}
                          r={isTarget ? 6 / zoom : 4 / zoom}
                          fill={isTarget ? "#0066ff" : "#93c5fd"}
                          stroke="white"
                          strokeWidth={2 / zoom}
                        />
                      );
                    })}
                  </>
                )}

                {/* Highlight and show connection points for end element */}
                {endElement && (
                  <>
                    <rect
                      x={endElement.x}
                      y={endElement.y}
                      width={endElement.width || 0}
                      height={endElement.height || 0}
                      fill="none"
                      stroke="#0066ff"
                      strokeWidth={2 / zoom}
                      strokeDasharray={`${8 / zoom} ${4 / zoom}`}
                      rx={4}
                    />
                    {getConnectionPoints(endElement).map((point, i) => {
                      const isTarget =
                        point.x === displayEnd.x && point.y === displayEnd.y;
                      return (
                        <circle
                          key={`end-${i}`}
                          cx={point.x}
                          cy={point.y}
                          r={isTarget ? 6 / zoom : 4 / zoom}
                          fill={isTarget ? "#0066ff" : "#93c5fd"}
                          stroke="white"
                          strokeWidth={2 / zoom}
                        />
                      );
                    })}
                  </>
                )}

                <line
                  x1={displayStart.x}
                  y1={displayStart.y}
                  x2={displayEnd.x}
                  y2={displayEnd.y}
                  stroke="#0066ff"
                  strokeWidth={2 / zoom}
                  markerEnd="url(#arrowhead-temp)"
                />
              </svg>
            );
          })()}

        {/* Box/Text/Frame preview while dragging */}
        {(tool === "box" || tool === "text" || tool === "frame") &&
          isDrawing &&
          dragStart &&
          currentPoint && (
            <div
              style={{
                position: "absolute",
                left: Math.min(dragStart.x, currentPoint.x),
                top: Math.min(dragStart.y, currentPoint.y),
                width: Math.abs(currentPoint.x - dragStart.x),
                height: Math.abs(currentPoint.y - dragStart.y),
                border: "2px dashed #0066ff",
                backgroundColor:
                  tool === "text"
                    ? "rgba(0, 102, 255, 0.05)"
                    : "rgba(0, 102, 255, 0.1)",
                borderRadius: tool === "frame" ? "8px" : "4px",
                pointerEvents: "none",
              }}
            />
          )}

        {/* User cursors */}
        {userCursors.map((cursor) => (
          <div
            key={cursor.userId}
            style={{
              position: "absolute",
              left: cursor.x,
              top: cursor.y,
              pointerEvents: "none",
              zIndex: 10000,
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path
                d="M5.65376 12.3673L13.5076 20.2211L15.6547 15.6547L20.2211 13.5076L12.3673 5.65376L11.3646 10.3337L5.65376 12.3673Z"
                fill="#FF6B6B"
                stroke="white"
                strokeWidth="1.5"
              />
            </svg>
            <div
              style={{
                position: "absolute",
                top: 24,
                left: 0,
                backgroundColor: "#FF6B6B",
                color: "white",
                padding: "2px 6px",
                borderRadius: 4,
                fontSize: 12,
                whiteSpace: "nowrap",
                boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
              }}
            >
              {cursor.userId.substring(0, 8)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface CanvasElementProps {
  element: Element;
  elements: Element[];
  isSelected: boolean;
  otherUserSelected?: boolean;
  otherUserId?: string;
  isEditing: boolean;
  editText: string;
  onEditTextChange: (text: string) => void;
  onFinishEditing: () => void;
  onEditKeyDown: (e: React.KeyboardEvent) => void;
  zoom: number;
  onResizeStart: (
    elementId: string,
    corner: string,
    e: React.PointerEvent,
  ) => void;
  onArrowEndDragStart: (id: string, end: "start" | "end") => void;
  isDragging: boolean;
}

function CanvasElement({
  element,
  elements,
  isSelected,
  otherUserSelected,
  otherUserId,
  isEditing,
  editText,
  onEditTextChange,
  onFinishEditing,
  onEditKeyDown,
  zoom,
  onResizeStart,
  onArrowEndDragStart,
  isDragging,
}: CanvasElementProps) {
  const getSelectionStyle = () => {
    if (isSelected) {
      return "0 0 0 2px #0066ff";
    }
    if (otherUserSelected) {
      return "0 0 0 2px #FF6B6B";
    }
    return undefined;
  };

  const renderResizeHandles = () => {
    if (!isSelected || isEditing || !element.width || !element.height)
      return null;

    const handleSize = 10;
    const handleStyle: React.CSSProperties = {
      position: "absolute",
      width: handleSize + "px",
      height: handleSize + "px",
      backgroundColor: "rgba(255, 255, 255, 0.9)",
      border: "2px solid rgba(0, 102, 255, 0.8)",
      borderRadius: "50%",
      cursor: "pointer",
      zIndex: 99999,
      boxShadow: "0 2px 4px rgba(0,0,0,0.15)",
      pointerEvents: "auto",
      transition: "opacity 0.2s, transform 0.2s",
      opacity: 0.85,
    };

    const w = element.width || 0;
    const h = element.height || 0;

    const handles = [
      {
        corner: "nw",
        left: -handleSize / 2,
        top: -handleSize / 2,
        cursor: "nw-resize",
      },
      {
        corner: "n",
        left: w / 2 - handleSize / 2,
        top: -handleSize / 2,
        cursor: "n-resize",
      },
      {
        corner: "ne",
        left: w - handleSize / 2,
        top: -handleSize / 2,
        cursor: "ne-resize",
      },
      {
        corner: "e",
        left: w - handleSize / 2,
        top: h / 2 - handleSize / 2,
        cursor: "e-resize",
      },
      {
        corner: "se",
        left: w - handleSize / 2,
        top: h - handleSize / 2,
        cursor: "se-resize",
      },
      {
        corner: "s",
        left: w / 2 - handleSize / 2,
        top: h - handleSize / 2,
        cursor: "s-resize",
      },
      {
        corner: "sw",
        left: -handleSize / 2,
        top: h - handleSize / 2,
        cursor: "sw-resize",
      },
      {
        corner: "w",
        left: -handleSize / 2,
        top: h / 2 - handleSize / 2,
        cursor: "w-resize",
      },
    ];

    return (
      <>
        {handles.map((handle) => (
          <div
            key={handle.corner}
            style={{
              ...handleStyle,
              left: handle.left + "px",
              top: handle.top + "px",
              cursor: handle.cursor,
            }}
            onPointerDown={(e) => onResizeStart(element.id, handle.corner, e)}
            onMouseEnter={(e) => {
              (e.target as HTMLElement).style.opacity = "1";
              (e.target as HTMLElement).style.transform = "scale(1.2)";
            }}
            onMouseLeave={(e) => {
              (e.target as HTMLElement).style.opacity = "0.85";
              (e.target as HTMLElement).style.transform = "scale(1)";
            }}
          />
        ))}
      </>
    );
  };
  if (element.type === "box") {
    const data = element.data as BoxData;
    const textAlign = data.textAlign || "center";
    const verticalAlign = data.verticalAlign || "middle";

    const getJustifyContent = () => {
      switch (textAlign) {
        case "left":
          return "flex-start";
        case "right":
          return "flex-end";
        default:
          return "center";
      }
    };

    const getAlignItems = () => {
      switch (verticalAlign) {
        case "top":
          return "flex-start";
        case "bottom":
          return "flex-end";
        default:
          return "center";
      }
    };

    // Convert hex color to rgba with opacity
    const hexToRgba = (hex: string, opacity: number) => {
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${opacity})`;
    };

    const bgOpacity = data.bgOpacity ?? 1;
    const borderOpacity = data.borderOpacity ?? 1;
    const bgColor = hexToRgba(data.bgColor, bgOpacity);
    const borderColor = hexToRgba(data.borderColor, borderOpacity);

    return (
      <div
        style={{
          position: "absolute",
          left: element.x,
          top: element.y,
          width: element.width,
          height: element.height,
          zIndex: element.z_index,
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            backgroundColor: bgColor,
            border: `${data.borderWidth}px solid ${borderColor}`,
            borderRadius: data.borderRadius,
            color: data.textColor,
            fontSize: data.fontSize,
            display: "flex",
            alignItems: getAlignItems(),
            justifyContent: getJustifyContent(),
            padding: "8px",
            boxShadow: getSelectionStyle(),
            cursor: isEditing ? "text" : isDragging ? "grabbing" : "move",
            userSelect: isEditing ? "text" : "none",
            wordBreak: "break-word",
            opacity: isDragging ? 0.7 : 1,
            transition: isDragging ? "none" : "opacity 0.2s",
          }}
        >
          {isEditing ? (
            <textarea
              value={editText}
              onChange={(e) => onEditTextChange(e.target.value)}
              onBlur={onFinishEditing}
              onKeyDown={onEditKeyDown}
              autoFocus
              style={{
                width: "100%",
                height: "100%",
                backgroundColor: "transparent",
                border: "none",
                outline: "none",
                color: data.textColor,
                fontSize: data.fontSize,
                fontFamily: "inherit",
                resize: "none",
                textAlign: textAlign,
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            />
          ) : (
            <div
              style={{
                textAlign: textAlign,
                width: "100%",
                whiteSpace: "pre-wrap",
              }}
            >
              {data.text}
            </div>
          )}
        </div>
        {renderResizeHandles()}
      </div>
    );
  }

  if (element.type === "arrow") {
    const data = element.data as ArrowData;

    // Calculate dynamic connection points if arrow is connected to elements
    let startX = data.startX;
    let startY = data.startY;
    let endX = data.endX;
    let endY = data.endY;

    if (data.startElementId) {
      const startElement = elements.find((el) => el.id === data.startElementId);
      if (startElement) {
        const connectionPoint = getConnectionPoint(startElement, {
          x: endX,
          y: endY,
        });
        startX = connectionPoint.x;
        startY = connectionPoint.y;
      }
    }

    if (data.endElementId) {
      const endElement = elements.find((el) => el.id === data.endElementId);
      if (endElement) {
        const connectionPoint = getConnectionPoint(endElement, {
          x: startX,
          y: startY,
        });
        endX = connectionPoint.x;
        endY = connectionPoint.y;
      }
    }

    const handleArrowEndDrag = (
      end: "start" | "end",
      e: React.PointerEvent,
    ) => {
      e.stopPropagation();
      onArrowEndDragStart(element.id, end);
    };

    const strokeColor = isSelected
      ? "#0066ff"
      : otherUserSelected
        ? "#FF6B6B"
        : data.color;

    return (
      <svg
        style={{
          position: "absolute",
          left: Math.min(startX, endX) - 10,
          top: Math.min(startY, endY) - 10,
          width: Math.abs(endX - startX) + 20,
          height: Math.abs(endY - startY) + 20,
          overflow: "visible",
          pointerEvents: "auto",
          zIndex: element.z_index,
          cursor: "pointer",
        }}
      >
        <defs>
          <marker
            id={`arrowhead-${element.id}`}
            markerWidth="10"
            markerHeight="10"
            refX="9"
            refY="3"
            orient="auto"
          >
            <polygon points="0 0, 10 3, 0 6" fill={strokeColor} />
          </marker>
        </defs>
        {/* Invisible wider line for easier clicking */}
        <line
          x1={startX - (Math.min(startX, endX) - 10)}
          y1={startY - (Math.min(startY, endY) - 10)}
          x2={endX - (Math.min(startX, endX) - 10)}
          y2={endY - (Math.min(startY, endY) - 10)}
          stroke="transparent"
          strokeWidth={Math.max(20, data.strokeWidth * 5)}
          style={{ pointerEvents: "stroke" }}
        />
        {/* Visible line */}
        <line
          x1={startX - (Math.min(startX, endX) - 10)}
          y1={startY - (Math.min(startY, endY) - 10)}
          x2={endX - (Math.min(startX, endX) - 10)}
          y2={endY - (Math.min(startY, endY) - 10)}
          stroke={strokeColor}
          strokeWidth={data.strokeWidth}
          markerEnd={`url(#arrowhead-${element.id})`}
          style={{ pointerEvents: "none" }}
        />

        {/* Draggable handles when selected */}
        {isSelected && (
          <>
            <circle
              cx={startX - (Math.min(startX, endX) - 10)}
              cy={startY - (Math.min(startY, endY) - 10)}
              r={6}
              fill="white"
              stroke="#0066ff"
              strokeWidth={2}
              style={{ cursor: "grab", pointerEvents: "all" }}
              onPointerDown={(e) => handleArrowEndDrag("start", e)}
            />
            <circle
              cx={endX - (Math.min(startX, endX) - 10)}
              cy={endY - (Math.min(startY, endY) - 10)}
              r={6}
              fill="white"
              stroke="#0066ff"
              strokeWidth={2}
              style={{ cursor: "grab", pointerEvents: "all" }}
              onPointerDown={(e) => handleArrowEndDrag("end", e)}
            />
          </>
        )}
      </svg>
    );
  }

  // Helper functions for arrow connection points
  function getConnectionPoints(element: Element): Point[] {
    const centerX = element.x + (element.width || 0) / 2;
    const centerY = element.y + (element.height || 0) / 2;
    const width = element.width || 0;
    const height = element.height || 0;

    return [
      { x: centerX, y: element.y }, // Top
      { x: element.x + width, y: centerY }, // Right
      { x: centerX, y: element.y + height }, // Bottom
      { x: element.x, y: centerY }, // Left
    ];
  }

  function getConnectionPoint(element: Element, fromPoint: Point): Point {
    const points = getConnectionPoints(element);

    // Find closest connection point
    let closest = points[0];
    let minDistance = Infinity;

    points.forEach((point) => {
      const dx = point.x - fromPoint.x;
      const dy = point.y - fromPoint.y;
      const distance = dx * dx + dy * dy;

      if (distance < minDistance) {
        minDistance = distance;
        closest = point;
      }
    });

    return closest;
  }

  if (element.type === "drawing") {
    const data = element.data as DrawingData;
    const strokeColor = isSelected
      ? "#0066ff"
      : otherUserSelected
        ? "#FF6B6B"
        : data.color;
    return (
      <svg
        style={{
          position: "absolute",
          left: element.x,
          top: element.y,
          overflow: "visible",
          pointerEvents: "none",
          zIndex: element.z_index,
        }}
      >
        <polyline
          points={data.points.map((p) => `${p.x},${p.y}`).join(" ")}
          stroke={strokeColor}
          strokeWidth={data.strokeWidth}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (element.type === "frame") {
    const data = element.data as FrameData;
    return (
      <div
        style={{
          position: "absolute",
          left: element.x,
          top: element.y,
          width: element.width,
          height: element.height,
          zIndex: element.z_index,
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            backgroundColor: data.bgColor,
            border: `${data.borderWidth}px solid ${data.borderColor}`,
            borderRadius: 8,
            boxShadow: getSelectionStyle() || "0 2px 8px rgba(0,0,0,0.1)",
            cursor: isEditing ? "text" : isDragging ? "grabbing" : "move",
            userSelect: isEditing ? "text" : "none",
            display: "flex",
            flexDirection: "column",
            opacity: isDragging ? 0.7 : 1,
            transition: isDragging ? "none" : "opacity 0.2s",
          }}
        >
          <div
            style={{
              padding: "8px 12px",
              fontSize: 14,
              fontWeight: 600,
              color: "#333",
              borderBottom: `1px solid ${data.borderColor}`,
            }}
          >
            {isEditing ? (
              <input
                type="text"
                value={editText}
                onChange={(e) => onEditTextChange(e.target.value)}
                onBlur={onFinishEditing}
                onKeyDown={onEditKeyDown}
                autoFocus
                style={{
                  width: "100%",
                  backgroundColor: "transparent",
                  border: "none",
                  outline: "none",
                  color: "#333",
                  fontSize: 14,
                  fontWeight: 600,
                  fontFamily: "inherit",
                }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              />
            ) : (
              data.title
            )}
          </div>
        </div>
        {renderResizeHandles()}
      </div>
    );
  }

  return null;
}
