import React, { useEffect, useRef, useState } from "react";
import { Link2 } from "lucide-react";
import "./LinkDialog.css";

interface LinkDialogProps {
  initialText: string;
  initialUrl: string;
  onApply: (url: string, text: string) => void;
  onRemove?: () => void;
  onClose: () => void;
}

/** Adds "https://" to bare addresses like example.com. */
export function normalizeUrl(input: string): string {
  const url = input.trim();
  if (!url) return "";
  if (
    /^[a-z][a-z0-9+.-]*:/i.test(url) ||
    url.startsWith("#") ||
    url.startsWith("/")
  )
    return url;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(url)) return `mailto:${url}`;
  return `https://${url}`;
}

/** Insert or edit a link (Ctrl+K), like Google Docs' link box. */
export function LinkDialog({
  initialText,
  initialUrl,
  onApply,
  onRemove,
  onClose,
}: LinkDialogProps) {
  const [text, setText] = useState(initialText);
  const [url, setUrl] = useState(initialUrl);
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    urlRef.current?.focus();
  }, []);

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    const href = normalizeUrl(url);
    if (!href) return;
    onApply(href, text.trim());
  };

  return (
    <div className="link-dialog-overlay" onMouseDown={onClose}>
      <form
        className="link-dialog"
        role="dialog"
        aria-label="Link"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={apply}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <div className="link-dialog-title">
          <Link2 size={16} /> {initialUrl ? "Edit link" : "Insert link"}
        </div>
        <label>
          Text
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Text to show"
          />
        </label>
        <label>
          Link
          <input
            ref={urlRef}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste a link, e.g. example.com"
          />
        </label>
        <div className="link-dialog-actions">
          {onRemove && initialUrl && (
            <button type="button" className="link-remove" onClick={onRemove}>
              Remove link
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!url.trim()}>
            Apply
          </button>
        </div>
      </form>
    </div>
  );
}
