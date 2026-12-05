import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Crop,
  Images,
  Loader2,
  Maximize2,
  RotateCw,
  ScanLine,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { drawersStore } from "../drawersStore";
import type { DriveFile } from "../types";
import {
  detectQuad,
  FULL_QUAD,
  type Pixels,
  type Point,
  type Quad,
  type ScanFilter,
} from "./scanImage";
import {
  defaultScanName,
  loadPixels,
  makeScanPdf,
  pdfFileName,
  processPage,
  toCanvas,
} from "./scanBrowser";

/** One photo in the scan, with how to cut it out and turn it. */
interface ScanPage {
  id: string;
  file: Blob;
  /** The photo at screen size, for the corner editor and thumbnails. */
  preview: Pixels;
  /** The page as found in the photo, kept for "Auto". */
  detected: Quad;
  quad: Quad;
  turns: number;
}

const FILTERS: { id: ScanFilter; label: string }[] = [
  { id: "color", label: "Color" },
  { id: "gray", label: "Grayscale" },
  { id: "bw", label: "Black & white" },
  { id: "original", label: "Original" },
];

const PREVIEW_SIDE = 1400;
const THUMB_SIDE = 420;

let nextId = 0;

/**
 * Scan paper with the phone's camera: take a photo per page, adjust the
 * corners, pick how clean it should look and save it as a PDF into the
 * current folder (so into the vault, and onto the other devices).
 */
export function ScanDialog({
  onClose,
  onSaved,
}: {
  onClose(): void;
  onSaved?(file: DriveFile): void;
}) {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [filter, setFilter] = useState<ScanFilter>("color");
  const [name, setName] = useState(() => defaultScanName());
  const [editing, setEditing] = useState<{ id: string; fresh: boolean } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const folderName = drawersStore.getCurrentFolder()?.name ?? "My Drawers";

  const requestClose = () => {
    if (busy) return;
    if (pages.length) setConfirmClose(true);
    else onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (confirmClose) setConfirmClose(false);
      else if (editing) setEditing(null);
      else requestClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const addPhotos = async (files: File[], fromCamera: boolean) => {
    if (!files.length) return;
    setError(null);
    setBusy(
      files.length > 1
        ? `Reading ${files.length} photos…`
        : "Reading the photo…",
    );
    const added: ScanPage[] = [];
    try {
      for (const file of files) {
        // Let the spinner paint before the decoding blocks
        await new Promise((r) => setTimeout(r, 0));
        try {
          const preview = await loadPixels(file, PREVIEW_SIDE);
          const detected = detectQuad(preview);
          added.push({
            id: `scan-${++nextId}`,
            file,
            preview,
            detected,
            quad: detected,
            turns: 0,
          });
        } catch (e) {
          setError(
            e instanceof Error ? e.message : `Couldn't read ${file.name}`,
          );
        }
      }
    } finally {
      setBusy(null);
    }
    if (!added.length) return;
    setPages((prev) => [...prev, ...added]);
    // A photo just taken goes straight to the corners, to check them
    if (fromCamera && added.length === 1)
      setEditing({ id: added[0].id, fresh: true });
  };

  const onInput =
    (fromCamera: boolean) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = "";
      void addPhotos(files, fromCamera);
    };

  const update = (id: string, change: Partial<ScanPage>) =>
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...change } : p)),
    );
  const remove = (id: string) =>
    setPages((prev) => prev.filter((p) => p.id !== id));
  const move = (id: string, by: number) =>
    setPages((prev) => {
      const i = prev.findIndex((p) => p.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const save = async () => {
    if (!pages.length || busy) return;
    setError(null);
    const fileName = pdfFileName(name);
    setBusy(`Making the PDF… 0 of ${pages.length} pages`);
    try {
      const pdf = await makeScanPdf(
        pages,
        filter,
        fileName.replace(/\.pdf$/i, ""),
        (done) => setBusy(`Making the PDF… ${done} of ${pages.length} pages`),
      );
      setBusy("Saving…");
      const file = new File([pdf], fileName, { type: "application/pdf" });
      const [created] = await drawersStore.uploadFiles([file]);
      if (!created) {
        setError("Couldn't save the PDF. Is the vault unlocked and online?");
        return;
      }
      onSaved?.(created);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't make the PDF");
    } finally {
      setBusy(null);
    }
  };

  const editingPage = editing && pages.find((p) => p.id === editing.id);

  return (
    <div
      className="dr-scan"
      role="dialog"
      aria-modal="true"
      aria-label="Scan document"
    >
      {editingPage ? (
        <CornerEditor
          page={editingPage}
          fresh={!!editing?.fresh}
          onChange={(quad) => update(editingPage.id, { quad })}
          onRetake={() => {
            remove(editingPage.id);
            setEditing(null);
            cameraRef.current?.click();
          }}
          onDone={(another) => {
            setEditing(null);
            if (another) cameraRef.current?.click();
          }}
        />
      ) : (
        <>
          <header className="dr-scan-header">
            <button
              className="dr-icon-btn"
              onClick={requestClose}
              aria-label="Close scanner"
            >
              <X size={20} />
            </button>
            <div className="dr-scan-title">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="File name"
                spellCheck={false}
              />
              <span>
                {pages.length
                  ? `${pages.length} ${pages.length === 1 ? "page" : "pages"} · PDF in ${folderName}`
                  : `PDF in ${folderName}`}
              </span>
            </div>
            <button
              className="dr-primary-btn"
              onClick={save}
              disabled={!pages.length || !!busy}
            >
              <Check size={16} aria-hidden />
              Save PDF
            </button>
          </header>

          <div className="dr-scan-body">
            {pages.length === 0 ? (
              <div className="dr-scan-start">
                <ScanLine size={44} strokeWidth={1.5} aria-hidden />
                <p>Scan paper into a PDF</p>
                <span>
                  Lay the page on a darker surface and take a photo of it. You
                  can add as many pages as you like, then fix the corners and
                  pick how it should look.
                </span>
                <button
                  className="dr-primary-btn dr-scan-big"
                  onClick={() => cameraRef.current?.click()}
                >
                  <Camera size={18} aria-hidden />
                  Take a photo
                </button>
                <button
                  className="dr-ghost-btn"
                  onClick={() => pickRef.current?.click()}
                >
                  <Images size={16} aria-hidden />
                  Choose photos
                </button>
              </div>
            ) : (
              <ol className="dr-scan-pages">
                {pages.map((page, i) => (
                  <li key={page.id}>
                    <button
                      className="dr-scan-thumb"
                      onClick={() => setEditing({ id: page.id, fresh: false })}
                      aria-label={`Page ${i + 1}: adjust corners`}
                    >
                      <PageThumb page={page} filter={filter} />
                      <span className="dr-scan-pageno">{i + 1}</span>
                    </button>
                    <div className="dr-scan-page-actions">
                      <button
                        onClick={() => move(page.id, -1)}
                        disabled={i === 0}
                        aria-label={`Move page ${i + 1} earlier`}
                        title="Move earlier"
                      >
                        <ArrowLeft size={16} />
                      </button>
                      <button
                        onClick={() =>
                          setEditing({ id: page.id, fresh: false })
                        }
                        aria-label={`Adjust corners of page ${i + 1}`}
                        title="Adjust corners"
                      >
                        <Crop size={16} />
                      </button>
                      <button
                        onClick={() =>
                          update(page.id, { turns: (page.turns + 1) % 4 })
                        }
                        aria-label={`Rotate page ${i + 1}`}
                        title="Rotate"
                      >
                        <RotateCw size={16} />
                      </button>
                      <button
                        onClick={() => remove(page.id)}
                        aria-label={`Remove page ${i + 1}`}
                        title="Remove"
                      >
                        <Trash2 size={16} />
                      </button>
                      <button
                        onClick={() => move(page.id, 1)}
                        disabled={i === pages.length - 1}
                        aria-label={`Move page ${i + 1} later`}
                        title="Move later"
                      >
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {pages.length > 0 && (
            <footer className="dr-scan-footer">
              <div
                className="dr-scan-filters"
                role="radiogroup"
                aria-label="Look"
              >
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    role="radio"
                    aria-checked={filter === f.id}
                    className={filter === f.id ? "active" : ""}
                    onClick={() => setFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="dr-scan-add">
                <button
                  className="dr-primary-btn"
                  onClick={() => cameraRef.current?.click()}
                >
                  <Camera size={16} aria-hidden />
                  Add page
                </button>
                <button
                  className="dr-ghost-btn"
                  onClick={() => pickRef.current?.click()}
                >
                  <Images size={16} aria-hidden />
                  From photos
                </button>
              </div>
            </footer>
          )}
        </>
      )}

      {error && (
        <div className="dr-scan-error" role="alert">
          {error}
          <button onClick={() => setError(null)} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {busy && (
        <div className="dr-scan-busy" role="status">
          <Loader2 size={28} className="dr-spin" aria-hidden />
          <span>{busy}</span>
        </div>
      )}

      {confirmClose && (
        <div className="dr-overlay" onClick={() => setConfirmClose(false)}>
          <div
            className="dr-dialog"
            role="alertdialog"
            aria-label="Discard this scan?"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dr-dialog-header">
              <h2>Discard this scan?</h2>
            </div>
            <p className="dr-dialog-body">
              {pages.length === 1 ? "The page" : `The ${pages.length} pages`}{" "}
              you scanned haven't been saved.
            </p>
            <div className="dr-dialog-actions">
              <button
                className="dr-ghost-btn"
                onClick={() => setConfirmClose(false)}
              >
                Keep scanning
              </button>
              <button className="dr-danger-btn" onClick={onClose}>
                Discard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* capture="environment" opens the back camera on phones (and in the
          Android app); elsewhere it's a plain photo picker */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={onInput(true)}
        data-testid="scan-camera-input"
      />
      <input
        ref={pickRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={onInput(false)}
        data-testid="scan-pick-input"
      />
    </div>
  );
}

/** The page as it will come out, small. */
function PageThumb({ page, filter }: { page: ScanPage; filter: ScanFilter }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const result = useMemo(
    () => processPage(page.preview, page.quad, page.turns, filter, THUMB_SIDE),
    [page.preview, page.quad, page.turns, filter],
  );
  useEffect(() => {
    if (ref.current) toCanvas(result, ref.current);
  }, [result]);
  return <canvas ref={ref} className="dr-scan-thumb-canvas" />;
}

const CORNER_NAMES = ["top left", "top right", "bottom right", "bottom left"];

/** Drag the four corners onto the page's corners. */
function CornerEditor({
  page,
  fresh,
  onChange,
  onRetake,
  onDone,
}: {
  page: ScanPage;
  fresh: boolean;
  onChange(quad: Quad): void;
  onRetake(): void;
  onDone(another: boolean): void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState<number | null>(null);
  const { preview, quad } = page;

  useEffect(() => {
    if (canvasRef.current) toCanvas(preview, canvasRef.current);
  }, [preview]);

  // Fit the photo in the space there is
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const fit = () => {
      const pad = 28;
      const w = stage.clientWidth - pad * 2;
      const h = stage.clientHeight - pad * 2;
      const scale = Math.min(w / preview.width, h / preview.height);
      setSize({
        width: Math.max(1, Math.floor(preview.width * scale)),
        height: Math.max(1, Math.floor(preview.height * scale)),
      });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [preview]);

  const pointAt = (e: React.PointerEvent): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const nudge = (i: number, e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.02 : 0.005;
    const d = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key];
    if (!d) return;
    e.preventDefault();
    const next = [...quad] as Quad;
    next[i] = {
      x: Math.min(1, Math.max(0, quad[i].x + d[0])),
      y: Math.min(1, Math.max(0, quad[i].y + d[1])),
    };
    onChange(next);
  };

  const pts = quad.map((q) => ({ x: q.x * size.width, y: q.y * size.height }));
  const loupe = dragging !== null ? pts[dragging] : null;

  return (
    <>
      <header className="dr-scan-header">
        <div className="dr-scan-title">
          <strong>Adjust the corners</strong>
          <span>Drag each dot onto a corner of the page</span>
        </div>
        <button
          className="dr-ghost-btn"
          onClick={() => onChange(page.detected)}
          title="Find the page again"
        >
          <Wand2 size={16} aria-hidden />
          <span className="dr-hide-mobile">Auto</span>
        </button>
        <button
          className="dr-ghost-btn"
          onClick={() => onChange(FULL_QUAD)}
          title="Keep the whole photo"
        >
          <Maximize2 size={16} aria-hidden />
          <span className="dr-hide-mobile">Whole photo</span>
        </button>
      </header>
      <div className="dr-scan-stage" ref={stageRef}>
        <div
          className="dr-scan-crop"
          style={{ width: size.width, height: size.height }}
        >
          <canvas
            ref={canvasRef}
            style={{ width: size.width, height: size.height }}
          />
          <svg
            width={size.width}
            height={size.height}
            onPointerMove={(e) => {
              if (dragging === null) return;
              const next = [...quad] as Quad;
              next[dragging] = pointAt(e);
              onChange(next);
            }}
            onPointerUp={() => setDragging(null)}
            onPointerCancel={() => setDragging(null)}
          >
            <defs>
              <mask id="dr-scan-mask">
                <rect width="100%" height="100%" fill="white" />
                <polygon
                  points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="black"
                />
              </mask>
            </defs>
            <rect
              width="100%"
              height="100%"
              fill="rgba(0,0,0,0.5)"
              mask="url(#dr-scan-mask)"
            />
            <polygon
              className="dr-scan-outline"
              points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
            />
            {pts.map((p, i) => (
              <g
                key={i}
                className={`dr-scan-handle ${dragging === i ? "active" : ""}`}
                tabIndex={0}
                role="slider"
                aria-label={`${CORNER_NAMES[i]} corner`}
                aria-valuetext={`${Math.round(quad[i].x * 100)}% across, ${Math.round(quad[i].y * 100)}% down`}
                onKeyDown={(e) => nudge(i, e)}
                onPointerDown={(e) => {
                  e.preventDefault();
                  (
                    e.currentTarget.ownerSVGElement ?? e.currentTarget
                  ).setPointerCapture?.(e.pointerId);
                  setDragging(i);
                }}
              >
                <circle cx={p.x} cy={p.y} r={24} className="dr-scan-hit" />
                <circle cx={p.x} cy={p.y} r={11} />
              </g>
            ))}
          </svg>
          {loupe && <Loupe canvas={canvasRef.current} at={loupe} size={size} />}
        </div>
      </div>
      <footer className="dr-scan-footer dr-scan-crop-footer">
        {fresh ? (
          <button className="dr-ghost-btn" onClick={onRetake}>
            <Camera size={16} aria-hidden />
            Retake
          </button>
        ) : (
          <span />
        )}
        <div className="dr-scan-add">
          {fresh && (
            <button className="dr-ghost-btn" onClick={() => onDone(true)}>
              <Camera size={16} aria-hidden />
              Next page
            </button>
          )}
          <button className="dr-primary-btn" onClick={() => onDone(false)}>
            <Check size={16} aria-hidden />
            Done
          </button>
        </div>
      </footer>
    </>
  );
}

/** A magnified view under the finger, so the corner can be placed exactly. */
function Loupe({
  canvas,
  at,
  size,
}: {
  canvas: HTMLCanvasElement | null;
  at: Point;
  size: { width: number; height: number };
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const D = 96;
  const zoom = 2.5;
  useEffect(() => {
    const out = ref.current;
    if (!out || !canvas) return;
    const dpr = window.devicePixelRatio || 1;
    out.width = D * dpr;
    out.height = D * dpr;
    const ctx = out.getContext("2d")!;
    // From display pixels to the canvas's own pixels
    const sx = canvas.width / size.width;
    const sy = canvas.height / size.height;
    const span = D / zoom;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(
      canvas,
      (at.x - span / 2) * sx,
      (at.y - span / 2) * sy,
      span * sx,
      span * sy,
      0,
      0,
      out.width,
      out.height,
    );
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(out.width / 2, 0);
    ctx.lineTo(out.width / 2, out.height);
    ctx.moveTo(0, out.height / 2);
    ctx.lineTo(out.width, out.height / 2);
    ctx.stroke();
  });
  // Above the finger, or below it near the top
  const top = at.y > D + 40 ? at.y - D - 40 : at.y + 40;
  const left = Math.min(size.width - D, Math.max(0, at.x - D / 2));
  return (
    <canvas
      ref={ref}
      className="dr-scan-loupe"
      style={{ width: D, height: D, top, left }}
      aria-hidden
    />
  );
}
