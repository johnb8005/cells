import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { AlignCenter, AlignLeft, AlignRight, Trash2 } from "lucide-react";
import type { EditorApi } from "./DocumentEditor";
import { blockOf } from "./editor/blocks";
import {
  PAGE_CONTENT_WIDTH,
  fitToPage,
  resizeKeepingRatio,
} from "./editor/images";
import { scaleOf } from "./editor/zoom";
import "./ImageTools.css";

interface ImageToolsProps {
  editor: EditorApi;
}

type Box = { left: number; top: number; width: number; height: number };

const SIZES: { label: string; fraction: number }[] = [
  { label: "S", fraction: 0.25 },
  { label: "M", fraction: 0.5 },
  { label: "L", fraction: 0.75 },
  { label: "Full", fraction: 1 },
];

/**
 * Click a picture to select it: a frame with handles to resize it (it keeps
 * its proportions), and a small bar for sizes, alignment and removing it.
 */
export function ImageTools({ editor }: ImageToolsProps) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [, setTick] = useState(0);
  const drag = useRef<{
    startX: number;
    scale: number;
    width: number;
    height: number;
    origWidth: string | null;
    origHeight: string | null;
    dir: 1 | -1;
  } | null>(null);
  const root = editor.root();
  const page = root?.parentElement ?? null;

  const measure = useCallback(() => {
    if (!image || !page || !image.isConnected) {
      setBox(null);
      return;
    }
    // The frame is drawn on the page, so in its (unzoomed) pixels
    const r = image.getBoundingClientRect();
    const p = page.getBoundingClientRect();
    const scale = scaleOf(page);
    setBox({
      left: (r.left - p.left) / scale,
      top: (r.top - p.top) / scale,
      width: r.width / scale,
      height: r.height / scale,
    });
  }, [image, page]);

  useLayoutEffect(measure, [measure]);

  // Select a picture on click; anything else deselects
  useEffect(() => {
    if (!root) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target instanceof HTMLImageElement && root.contains(target)) {
        e.preventDefault();
        setImage(target);
        const sel = document.getSelection();
        const r = document.createRange();
        r.selectNode(target);
        root.focus({ preventScroll: true });
        sel?.removeAllRanges();
        sel?.addRange(r);
      } else if (!target.closest(".image-tools")) {
        setImage(null);
      }
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, [root]);

  // Follow edits, scrolling and window size; drop the frame when the
  // picture goes away (deleted, undone) or the selection moves off it
  useEffect(() => {
    if (!image || !root) return;
    const observer = new MutationObserver(() => {
      if (!image.isConnected) setImage(null);
      else measure();
    });
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    const onSel = () => {
      const sel = document.getSelection();
      if (!sel?.rangeCount) return;
      const r = sel.getRangeAt(0);
      const selected =
        r.startContainer === r.endContainer &&
        r.endOffset - r.startOffset === 1 &&
        r.startContainer.childNodes[r.startOffset] === image;
      if (!selected && !drag.current) setImage(null);
    };
    const onResize = () => measure();
    document.addEventListener("selectionchange", onSel);
    window.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      document.removeEventListener("selectionchange", onSel);
      window.removeEventListener("resize", onResize);
    };
  }, [image, root, measure]);

  // Delete / Backspace removes the selected picture
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        document.activeElement === root
      ) {
        e.preventDefault();
        e.stopPropagation();
        editor.change(() => image.remove());
        setImage(null);
      } else if (e.key === "Escape") setImage(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [image, root, editor]);

  const setSize = (width: number) => {
    if (!image) return;
    const natural = {
      w: image.naturalWidth || image.width,
      h: image.naturalHeight || image.height,
    };
    const size = resizeKeepingRatio(
      natural.w,
      natural.h,
      Math.min(width, PAGE_CONTENT_WIDTH),
    );
    editor.change(() => {
      image.setAttribute("width", String(size.width));
      image.setAttribute("height", String(size.height));
    });
    reselect();
    setTick((t) => t + 1);
  };

  const reselect = () => {
    if (!image || !root) return;
    const r = document.createRange();
    r.selectNode(image);
    const sel = document.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
  };

  const align = (value: "left" | "center" | "right") => {
    if (!image || !root) return;
    editor.change(() => {
      const block = blockOf(root, image);
      if (block) {
        block.style.textAlign = value === "left" ? "" : value;
        if (!block.getAttribute("style")) block.removeAttribute("style");
      }
    });
    reselect();
    setTick((t) => t + 1);
  };

  // ---------- dragging a handle ----------

  const startDrag = (e: React.PointerEvent, dir: 1 | -1) => {
    if (!image) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const r = image.getBoundingClientRect();
    const scale = page ? scaleOf(page) : 1;
    drag.current = {
      startX: e.clientX,
      scale,
      width: r.width / scale,
      height: r.height / scale,
      origWidth: image.getAttribute("width"),
      origHeight: image.getAttribute("height"),
      dir,
    };
  };

  const onDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !image) return;
    const max = root?.clientWidth || PAGE_CONTENT_WIDTH;
    const w = Math.min(
      max,
      Math.max(24, d.width + ((e.clientX - d.startX) / d.scale) * d.dir),
    );
    const size = resizeKeepingRatio(d.width, d.height, w);
    image.setAttribute("width", String(size.width));
    image.setAttribute("height", String(size.height));
    measure();
  };

  const endDrag = () => {
    const d = drag.current;
    if (!d || !image) return;
    drag.current = null;
    const width = image.getAttribute("width");
    const height = image.getAttribute("height");
    // put the old size back so the undo step records it, then apply
    const restore = (name: string, value: string | null) =>
      value === null
        ? image.removeAttribute(name)
        : image.setAttribute(name, value);
    restore("width", d.origWidth);
    restore("height", d.origHeight);
    editor.change(() => {
      restore("width", width);
      restore("height", height);
    });
    reselect();
    measure();
  };

  if (!image || !box || !page) return null;

  const blockAlign = root
    ? blockOf(root, image)?.style.textAlign || "left"
    : "left";
  const original = fitToPage(image.naturalWidth, image.naturalHeight);

  return createPortal(
    <div className="image-tools" onMouseDown={(e) => e.preventDefault()}>
      <div
        className="image-frame"
        style={{
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
        }}
      >
        {(["nw", "ne", "sw", "se"] as const).map((corner) => (
          <span
            key={corner}
            className={`image-handle ${corner}`}
            onPointerDown={(e) => startDrag(e, corner.endsWith("e") ? 1 : -1)}
            onPointerMove={onDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
        ))}
        <span className="image-size-label">
          {Math.round(box.width)} × {Math.round(box.height)}
        </span>
      </div>
      <div
        className="image-bar"
        style={{
          left: Math.max(0, box.left),
          top: box.top + box.height + 8,
        }}
        role="toolbar"
        aria-label="Picture"
      >
        {SIZES.map((s) => (
          <button
            key={s.label}
            title={`${Math.round(s.fraction * 100)}% of the page width`}
            onClick={() => setSize(PAGE_CONTENT_WIDTH * s.fraction)}
          >
            {s.label}
          </button>
        ))}
        <button
          title="Original size (up to the page width)"
          onClick={() => setSize(original.width)}
        >
          Original
        </button>
        <span className="image-bar-sep" />
        <button
          className={
            blockAlign === "left" || blockAlign === "start" ? "on" : undefined
          }
          title="Align left"
          aria-label="Align left"
          onClick={() => align("left")}
        >
          <AlignLeft size={15} />
        </button>
        <button
          className={blockAlign === "center" ? "on" : undefined}
          title="Centre"
          aria-label="Centre"
          onClick={() => align("center")}
        >
          <AlignCenter size={15} />
        </button>
        <button
          className={blockAlign === "right" ? "on" : undefined}
          title="Align right"
          aria-label="Align right"
          onClick={() => align("right")}
        >
          <AlignRight size={15} />
        </button>
        <span className="image-bar-sep" />
        <button
          title="Remove picture (Delete)"
          aria-label="Remove picture"
          onClick={() => {
            editor.change(() => image.remove());
            setImage(null);
          }}
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>,
    page,
  );
}
