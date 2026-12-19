import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Share2,
  X,
  WifiOff,
} from "lucide-react";
import { drawersStore } from "./drawersStore";
import { useObjectUrl } from "./useDrawers";
import { canShare, downloadFiles, useDrawersUi } from "./drawersActions";
import { OpenWithButton } from "./OpenWithButton";
import { PdfPages, hasPdfViewer } from "./PdfPages";
import { FileIcon } from "./fileIcons";
import {
  openWithApp,
  formatDate,
  formatSize,
  getExtension,
  getFileKind,
  parseCsv,
} from "./drawersUtils";
import type { DriveFile } from "./types";

const TEXT_PREVIEW_LIMIT = 512 * 1024;
const CSV_PREVIEW_ROWS = 200;

function useBlobText(
  file: DriveFile,
  enabled: boolean,
): { text: string | null; truncated: boolean } {
  const [state, setState] = useState<{
    text: string | null;
    truncated: boolean;
  }>({ text: null, truncated: false });
  useEffect(() => {
    let cancelled = false;
    setState({ text: null, truncated: false });
    if (!enabled) return;
    drawersStore.getBlob(file.id).then(async (blob) => {
      if (!blob || cancelled) return;
      const truncated = blob.size > TEXT_PREVIEW_LIMIT;
      const text = await blob.slice(0, TEXT_PREVIEW_LIMIT).text();
      if (!cancelled) setState({ text, truncated });
    });
    return () => {
      cancelled = true;
    };
  }, [file.id, enabled]);
  return state;
}

/** The stored body, once read, when `enabled`. */
function useBlob(id: string, enabled: boolean): Blob | null {
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let cancelled = false;
    setBlob(null);
    if (!enabled) return;
    drawersStore
      .getBlob(id)
      .then((b) => !cancelled && setBlob(b ?? null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, enabled]);
  return blob;
}

/** True once it's known the body can't be read (offline and never opened here). */
function useBodyMissing(id: string): boolean {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setMissing(false);
    drawersStore
      .getBlob(id)
      .then((blob) => !cancelled && setMissing(!blob))
      .catch(() => !cancelled && setMissing(true));
    return () => {
      cancelled = true;
    };
  }, [id]);
  return missing;
}

function PreviewBody({ file }: { file: DriveFile }) {
  const missing = useBodyMissing(file.id);
  const kind = getFileKind(file);
  const ext = getExtension(file.name);
  const isCsv = ext === "csv" || ext === "tsv";
  const isText = kind === "text" || isCsv;
  // Without a PDF viewer of the browser's own (Android), pdf.js draws it
  const drawPdf = kind === "pdf" && !hasPdfViewer();
  const url = useObjectUrl(
    ["image", "pdf", "audio", "video"].includes(kind) && !drawPdf
      ? file.id
      : null,
  );
  const pdfBlob = useBlob(file.id, drawPdf);
  const { text, truncated } = useBlobText(file, isText);

  if (missing) {
    const offline = drawersStore.isOffline();
    return (
      <div className="dr-preview-none">
        {offline ? (
          <WifiOff size={48} strokeWidth={1.5} aria-hidden />
        ) : (
          <FileIcon file={file} size={56} />
        )}
        <p>
          {offline
            ? "Not available offline yet"
            : "This file's contents couldn't be loaded"}
        </p>
        {offline && (
          <span className="dr-preview-hint">
            Open it once while online and it stays available on this device.
          </span>
        )}
      </div>
    );
  }

  if (kind === "image")
    return url ? (
      <img className="dr-preview-image" src={url} alt={file.name} />
    ) : null;
  if (drawPdf)
    return pdfBlob ? (
      <PdfPages
        blob={pdfBlob}
        name={file.name}
        fallback={
          <NoPreview file={file} message="This PDF can't be shown here" />
        }
      />
    ) : null;
  if (kind === "pdf")
    return url ? (
      <iframe className="dr-preview-frame" src={url} title={file.name} />
    ) : null;
  if (kind === "audio") return url ? <audio controls src={url} /> : null;
  if (kind === "video")
    return url ? (
      <video className="dr-preview-image" controls src={url} />
    ) : null;

  if (isCsv && text !== null) {
    const rows = parseCsv(text, CSV_PREVIEW_ROWS + 1);
    const [header, ...body] = rows;
    return (
      <div className="dr-preview-doc">
        <table className="dr-preview-table">
          {header && (
            <thead>
              <tr>
                {header.map((cell, i) => (
                  <th key={i}>{cell}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {body.slice(0, CSV_PREVIEW_ROWS).map((row, r) => (
              <tr key={r}>
                {row.map((cell, i) => (
                  <td key={i}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {(rows.length > CSV_PREVIEW_ROWS || truncated) && (
          <p className="dr-preview-note">
            Showing the first {CSV_PREVIEW_ROWS} rows. Open in Cells to see
            everything.
          </p>
        )}
      </div>
    );
  }

  if (isText && text !== null) {
    return (
      <div className="dr-preview-doc">
        <pre className="dr-preview-text">{text}</pre>
        {truncated && (
          <p className="dr-preview-note">
            Preview shows the first 512 KB. Download the file to see all of it.
          </p>
        )}
      </div>
    );
  }
  if (isText) return null;

  return (
    <NoPreview
      file={file}
      message={`No preview for ${ext ? `.${ext}` : "this"} files`}
    />
  );
}

function NoPreview({ file, message }: { file: DriveFile; message: string }) {
  return (
    <div className="dr-preview-none">
      <FileIcon file={file} size={56} />
      <p>{message}</p>
      {openWithApp(file) && !file.sharedBy ? (
        <OpenWithButton className="dr-primary-btn" file={file} />
      ) : (
        <button
          className="dr-primary-btn"
          onClick={() => downloadFiles([file])}
        >
          <Download size={16} aria-hidden />
          Download
        </button>
      )}
    </div>
  );
}

export function DrawersPreview({
  fileId,
  onNavigate,
  onClose,
}: {
  fileId: string;
  onNavigate: (id: string) => void;
  onClose: () => void;
}) {
  const ui = useDrawersUi();
  const file = drawersStore.getFile(fileId);
  const siblings = drawersStore
    .getVisibleFiles()
    .filter((f) => f.type === "file");
  const index = siblings.findIndex((f) => f.id === fileId);
  const prev = index > 0 ? siblings[index - 1] : null;
  const next =
    index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && prev) onNavigate(prev.id);
      else if (e.key === "ArrowRight" && next) onNavigate(next.id);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [prev, next, onClose, onNavigate]);

  if (!file) return null;

  return (
    <div
      className="dr-preview"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview of ${file.name}`}
    >
      <header className="dr-preview-header">
        <button
          className="dr-icon-btn"
          onClick={onClose}
          aria-label="Close preview"
        >
          <X size={20} />
        </button>
        <FileIcon file={file} size={20} />
        <div className="dr-preview-title">
          <strong>{file.name}</strong>
          <span>
            {formatSize(file.size)} ·{" "}
            {file.sharedBy
              ? `Shared by ${file.sharedBy}`
              : `Modified ${formatDate(file.updatedAt)}`}
          </span>
        </div>
        {!file.sharedBy && (
          <OpenWithButton
            className="dr-ghost-btn"
            file={file}
            hideLabelOnMobile
          />
        )}
        {canShare(file) && (
          <button className="dr-ghost-btn" onClick={() => ui.shareFile(file)}>
            <Share2 size={16} aria-hidden />
            <span className="dr-hide-mobile">Share</span>
          </button>
        )}
        <button className="dr-ghost-btn" onClick={() => downloadFiles([file])}>
          <Download size={16} aria-hidden />
          <span className="dr-hide-mobile">Download</span>
        </button>
      </header>
      <div
        className="dr-preview-stage"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        {prev && (
          <button
            className="dr-preview-nav prev"
            onClick={() => onNavigate(prev.id)}
            aria-label={`Previous: ${prev.name}`}
          >
            <ChevronLeft size={24} />
          </button>
        )}
        <PreviewBody key={file.id} file={file} />
        {next && (
          <button
            className="dr-preview-nav next"
            onClick={() => onNavigate(next.id)}
            aria-label={`Next: ${next.name}`}
          >
            <ChevronRight size={24} />
          </button>
        )}
      </div>
      {siblings.length > 1 && index >= 0 && (
        <div className="dr-preview-counter">
          {index + 1} of {siblings.length}
        </div>
      )}
    </div>
  );
}
