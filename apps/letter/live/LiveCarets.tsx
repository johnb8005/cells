// Where everyone else editing the document is: a caret in their colour,
// with their name above it.
import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { EditorApi } from "../DocumentEditor";
import { presence } from ".";
import { resolvePoint } from "./dom";
import "./LiveCarets.css";

interface Caret {
  peer: string;
  name: string;
  color: string;
  x: number;
  y: number;
  h: number;
}

const subscribe = (l: () => void) => presence.subscribe(l);

function caretRect(root: HTMLElement, at: { b: string; o: number }) {
  const point = resolvePoint(root, at);
  if (!point) return null;
  const range = document.createRange();
  try {
    range.setStart(point.node, point.offset);
  } catch {
    return null;
  }
  range.collapse(true);
  const rect = range.getClientRects()[0];
  if (rect && rect.height) return rect;
  // An empty paragraph has no text to measure: use the paragraph
  const el =
    point.node.nodeType === Node.ELEMENT_NODE
      ? (point.node as HTMLElement)
      : point.node.parentElement;
  const box = el?.getBoundingClientRect();
  return box
    ? new DOMRect(box.left, box.top, 0, Math.min(box.height, 22) || 18)
    : null;
}

export function LiveCarets({ editor }: { editor: EditorApi }) {
  const people = useSyncExternalStore(subscribe, () => presence.get());
  const layer = useRef<HTMLDivElement>(null);
  const [carets, setCarets] = useState<Caret[]>([]);

  useEffect(() => {
    const placed = people.filter((p) => p.where && p.name);
    if (!placed.length) {
      setCarets([]);
      return;
    }
    // Text moves as people type and scroll: follow it every frame
    let frame = 0;
    let last = "";
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const root = editor.root();
      const box = layer.current?.getBoundingClientRect();
      if (!root || !box) return;
      const next: Caret[] = [];
      for (const p of placed) {
        const rect = caretRect(root, p.where!);
        if (!rect) continue;
        next.push({
          peer: p.peer,
          name: p.name,
          color: p.color,
          x: Math.round(rect.left - box.left),
          y: Math.round(rect.top - box.top),
          h: Math.round(rect.height),
        });
      }
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setCarets(next);
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [editor, people]);

  return (
    <div className="live-carets" ref={layer} aria-hidden>
      {carets.map((c) => (
        <div
          key={c.peer}
          className="live-caret"
          style={{
            transform: `translate(${c.x}px, ${c.y}px)`,
            height: c.h,
            background: c.color,
          }}
        >
          <span className="live-caret-name" style={{ background: c.color }}>
            {c.name}
          </span>
        </div>
      ))}
    </div>
  );
}
