import React, { useState } from "react";
import { CloudFile } from "@desk/platform/cloud/types";
import {
  FileSpreadsheet,
  Trash2,
  Link,
  ExternalLink,
  MoreVertical,
  Copy,
} from "lucide-react";
import "./FileListItem.css";

interface FileListItemProps {
  file: CloudFile;
  isCurrentFile: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onToggleShare: () => void;
  onCopyLink: () => void;
}

export function FileListItem({
  file,
  isCurrentFile,
  onOpen,
  onDelete,
  onToggleShare,
  onCopyLink,
}: FileListItemProps) {
  const [showMenu, setShowMenu] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyLink = () => {
    onCopyLink();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  return (
    <div className={`file-list-item ${isCurrentFile ? "current" : ""}`}>
      <div className="file-item-icon">
        <FileSpreadsheet size={20} />
      </div>

      <div className="file-item-info" onClick={onOpen}>
        <span className="file-item-name">{file.name}</span>
        <span className="file-item-meta">
          {formatDate(file.updatedAt)}
          {isCurrentFile && <span className="file-current-badge">Current</span>}
        </span>
      </div>

      {/* Share Toggle */}
      <button
        className={`file-share-toggle ${file.isPublic ? "shared" : ""}`}
        onClick={onToggleShare}
        title={file.isPublic ? "Sharing enabled" : "Enable sharing"}
      >
        <Link size={16} />
      </button>

      {/* Copy Link (only visible when shared) */}
      {file.isPublic && (
        <button
          className="file-copy-link"
          onClick={handleCopyLink}
          title={copied ? "Copied!" : "Copy link"}
        >
          {copied ? (
            <span className="copied-text">Copied!</span>
          ) : (
            <Copy size={14} />
          )}
        </button>
      )}

      {/* Menu Button */}
      <div className="file-menu-container">
        <button
          className="file-menu-btn"
          onClick={() => setShowMenu(!showMenu)}
        >
          <MoreVertical size={16} />
        </button>

        {showMenu && (
          <>
            <div
              className="file-menu-backdrop"
              onClick={() => setShowMenu(false)}
            />
            <div className="file-menu-dropdown">
              <button
                onClick={() => {
                  onOpen();
                  setShowMenu(false);
                }}
              >
                <ExternalLink size={14} />
                Open
              </button>
              <button
                className="danger"
                onClick={() => {
                  onDelete();
                  setShowMenu(false);
                }}
              >
                <Trash2 size={14} />
                Delete
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
