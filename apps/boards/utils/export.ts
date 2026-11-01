import { Element, BoxData, ArrowData, DrawingData } from "../types";

/**
 * Export board elements to SVG format
 */
export function exportToSVG(elements: Element[]): string {
  if (elements.length === 0) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"></svg>';
  }

  // Calculate bounding box
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  elements.forEach((el) => {
    minX = Math.min(minX, el.x);
    minY = Math.min(minY, el.y);

    if (el.type === "box" && el.width && el.height) {
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    } else if (el.type === "arrow") {
      const data = el.data as ArrowData;
      maxX = Math.max(maxX, data.startX, data.endX);
      maxY = Math.max(maxY, data.startY, data.endY);
    } else if (el.type === "drawing") {
      const data = el.data as DrawingData;
      data.points.forEach((p) => {
        maxX = Math.max(maxX, el.x + p.x);
        maxY = Math.max(maxY, el.y + p.y);
      });
    }
  });

  // Add padding
  const padding = 20;
  minX -= padding;
  minY -= padding;
  maxX += padding;
  maxY += padding;

  const width = maxX - minX;
  const height = maxY - minY;

  // Sort by z_index
  const sortedElements = [...elements].sort((a, b) => a.z_index - b.z_index);

  // Generate SVG content
  let svgContent = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}">\n`;

  // Add defs for arrowheads
  svgContent += "  <defs>\n";
  sortedElements.forEach((el) => {
    if (el.type === "arrow") {
      const data = el.data as ArrowData;
      svgContent += `    <marker id="arrowhead-${el.id}" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto">\n`;
      svgContent += `      <polygon points="0 0, 10 3, 0 6" fill="${data.color}" />\n`;
      svgContent += `    </marker>\n`;
    }
  });
  svgContent += "  </defs>\n\n";

  // Render elements
  sortedElements.forEach((el) => {
    if (el.type === "box") {
      const data = el.data as BoxData;
      svgContent += `  <g id="${el.id}">\n`;
      svgContent += `    <rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" `;
      svgContent += `fill="${data.bgColor}" stroke="${data.borderColor}" stroke-width="${data.borderWidth}" `;
      svgContent += `rx="${data.borderRadius}" />\n`;

      if (data.text) {
        // Center text in box
        const textX = el.x + (el.width || 0) / 2;
        const textY = el.y + (el.height || 0) / 2;
        svgContent += `    <text x="${textX}" y="${textY}" font-size="${data.fontSize}" `;
        svgContent += `fill="${data.textColor}" text-anchor="middle" dominant-baseline="middle">${escapeXml(data.text)}</text>\n`;
      }
      svgContent += `  </g>\n`;
    } else if (el.type === "arrow") {
      const data = el.data as ArrowData;
      svgContent += `  <line id="${el.id}" x1="${data.startX}" y1="${data.startY}" x2="${data.endX}" y2="${data.endY}" `;
      svgContent += `stroke="${data.color}" stroke-width="${data.strokeWidth}" marker-end="url(#arrowhead-${el.id})" />\n`;
    } else if (el.type === "drawing") {
      const data = el.data as DrawingData;
      const points = data.points
        .map((p) => `${el.x + p.x},${el.y + p.y}`)
        .join(" ");
      svgContent += `  <polyline id="${el.id}" points="${points}" stroke="${data.color}" `;
      svgContent += `stroke-width="${data.strokeWidth}" fill="none" stroke-linecap="round" stroke-linejoin="round" />\n`;
    }
  });

  svgContent += "</svg>";
  return svgContent;
}

/**
 * Convert board elements to Mermaid diagram syntax
 */
export function exportToMermaid(elements: Element[]): string {
  const boxes = elements.filter((el) => el.type === "box");
  const arrows = elements.filter((el) => el.type === "arrow");

  if (boxes.length === 0 && arrows.length === 0) {
    return "graph TD\n  A[Empty Board]";
  }

  let mermaid = "graph TD\n";

  // Create nodes from boxes
  const boxMap = new Map<string, { element: Element; nodeId: string }>();
  boxes.forEach((box, index) => {
    const data = box.data as BoxData;
    const nodeId = `node${index}`;
    boxMap.set(box.id, { element: box, nodeId });

    // Determine node shape based on border radius
    let nodeText = data.text || "Box";
    nodeText = nodeText.replace(/\n/g, "<br/>");

    if (data.borderRadius > 20) {
      // Round box
      mermaid += `  ${nodeId}(${nodeText})\n`;
    } else if (data.borderRadius === 0 && data.borderWidth === 0) {
      // Plain text
      mermaid += `  ${nodeId}[${nodeText}]\n`;
    } else {
      // Regular box
      mermaid += `  ${nodeId}[${nodeText}]\n`;
    }

    // Add styling
    if (data.bgColor !== "#ffffff" || data.textColor !== "#000000") {
      mermaid += `  style ${nodeId} fill:${data.bgColor},stroke:${data.borderColor},color:${data.textColor}\n`;
    }
  });

  // Create connections from arrows
  arrows.forEach((arrow) => {
    const data = arrow.data as ArrowData;

    // Find closest boxes to arrow start and end points
    const startBox = findClosestBox(data.startX, data.startY, boxes);
    const endBox = findClosestBox(data.endX, data.endY, boxes);

    if (
      startBox &&
      endBox &&
      boxMap.has(startBox.id) &&
      boxMap.has(endBox.id)
    ) {
      const startNode = boxMap.get(startBox.id)!.nodeId;
      const endNode = boxMap.get(endBox.id)!.nodeId;

      // Add arrow connection
      mermaid += `  ${startNode} --> ${endNode}\n`;
    }
  });

  // If no connections were made but we have arrows, add a note
  if (arrows.length > 0 && !mermaid.includes("-->")) {
    mermaid +=
      "  %% Note: Arrows detected but could not be connected to boxes\n";
  }

  return mermaid;
}

/**
 * Find the closest box to a point
 */
function findClosestBox(
  x: number,
  y: number,
  boxes: Element[],
): Element | null {
  let closest: Element | null = null;
  let minDistance = Infinity;

  for (const box of boxes) {
    if (!box.width || !box.height) continue;

    // Check if point is inside box - if so, return immediately
    if (
      x >= box.x &&
      x <= box.x + box.width &&
      y >= box.y &&
      y <= box.y + box.height
    ) {
      return box;
    }

    // Calculate distance to box center
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    const distance = Math.sqrt(
      Math.pow(x - centerX, 2) + Math.pow(y - centerY, 2),
    );

    if (distance < minDistance) {
      minDistance = distance;
      closest = box;
    }
  }

  // Only return if reasonably close (within 100 pixels)
  return minDistance < 100 ? closest : null;
}

/**
 * Escape XML special characters
 */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Download a file with given content
 */
export function downloadFile(
  filename: string,
  content: string,
  mimeType: string = "text/plain",
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
