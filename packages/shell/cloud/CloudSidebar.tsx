import React, { useState, useEffect } from "react";
import { authStore, User } from "@desk/platform/auth/authStore";
import { cloudStore } from "@desk/platform/cloud/cloudStore";
import { CloudFile } from "@desk/platform/cloud/types";
import { ProviderSelect } from "./ProviderSelect";
import { FileListItem } from "./FileListItem";
import {
  Cloud,
  X,
  LogOut,
  Upload,
  FolderOpen,
  User as UserIcon,
} from "lucide-react";
import "./CloudSidebar.css";

interface CloudSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  currentWorkbookId: string;
  currentWorkbookName: string;
  onOpenFile: (file: CloudFile) => void;
  onShowLogin: () => void;
}

export function CloudSidebar({
  isOpen,
  onClose,
  currentWorkbookId,
  currentWorkbookName,
  onOpenFile,
  onShowLogin,
}: CloudSidebarProps) {
  const [user, setUser] = useState<User | null>(authStore.getUser());
  const [files, setFiles] = useState<CloudFile[]>(cloudStore.getFiles());
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const unsubAuth = authStore.subscribe(setUser);
    const unsubCloud = cloudStore.subscribe(() => {
      setFiles(cloudStore.getFiles());
    });
    return () => {
      unsubAuth();
      unsubCloud();
    };
  }, []);

  const handleSaveToCloud = async () => {
    if (!user) {
      onShowLogin();
      return;
    }

    setIsSaving(true);
    // Simulate upload delay
    await new Promise((resolve) => setTimeout(resolve, 1000));
    cloudStore.saveFile(
      currentWorkbookId,
      currentWorkbookName || "Untitled Spreadsheet",
    );
    setIsSaving(false);
  };

  const handleLogout = () => {
    authStore.logout();
  };

  const handleDeleteFile = (id: string) => {
    cloudStore.deleteFile(id);
  };

  const handleToggleShare = (id: string) => {
    cloudStore.toggleShare(id);
  };

  const handleCopyShareLink = (file: CloudFile) => {
    const url = cloudStore.getShareUrl(file);
    if (url) {
      navigator.clipboard.writeText(url);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="cloud-sidebar">
      <div className="cloud-sidebar-header">
        <div className="cloud-sidebar-title">
          <Cloud size={22} />
          <span>Cloud Storage</span>
        </div>
        <button className="cloud-sidebar-close" onClick={onClose}>
          <X size={20} />
        </button>
      </div>

      {user ? (
        <>
          {/* User Info */}
          <div className="cloud-sidebar-user">
            <div className="cloud-user-avatar">
              <UserIcon size={20} />
            </div>
            <div className="cloud-user-info">
              <span className="cloud-user-name">{user.username}</span>
              <span className="cloud-user-status">Signed in</span>
            </div>
            <button
              className="cloud-logout-btn"
              onClick={handleLogout}
              title="Sign out"
            >
              <LogOut size={18} />
            </button>
          </div>

          {/* Provider Select */}
          <div className="cloud-sidebar-section">
            <ProviderSelect />
          </div>

          {/* Save Button */}
          <div className="cloud-sidebar-section">
            <button
              className="cloud-save-btn"
              onClick={handleSaveToCloud}
              disabled={isSaving}
            >
              {isSaving ? (
                <>
                  <span className="cloud-spinner" />
                  Saving...
                </>
              ) : (
                <>
                  <Upload size={18} />
                  Save to Cloud
                </>
              )}
            </button>
          </div>

          {/* File List */}
          <div className="cloud-sidebar-section cloud-files-section">
            <div className="cloud-section-header">
              <FolderOpen size={16} />
              <span>Your Files</span>
              <span className="cloud-file-count">{files.length}</span>
            </div>

            {files.length === 0 ? (
              <div className="cloud-empty-state">
                <Cloud size={32} />
                <p>No files saved yet</p>
                <span>Save your spreadsheet to access it anywhere</span>
              </div>
            ) : (
              <div className="cloud-file-list">
                {files.map((file) => (
                  <FileListItem
                    key={file.id}
                    file={file}
                    isCurrentFile={file.id === currentWorkbookId}
                    onOpen={() => onOpenFile(file)}
                    onDelete={() => handleDeleteFile(file.id)}
                    onToggleShare={() => handleToggleShare(file.id)}
                    onCopyLink={() => handleCopyShareLink(file)}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="cloud-sidebar-login-prompt">
          <div className="cloud-login-icon">
            <Cloud size={48} />
          </div>
          <h3>Sign in to sync</h3>
          <p>
            Save your spreadsheets to the cloud and access them from anywhere.
          </p>
          <button className="cloud-login-btn" onClick={onShowLogin}>
            Sign in with Passkey
          </button>
        </div>
      )}
    </div>
  );
}
