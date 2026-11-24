// The cloud sidebar of Cells and Letter, on the ZK Store vault: sign in,
// save the open document, and open or delete the documents in the vault.
// Same look as the shell's CloudSidebar (it reuses its styles).
import React, {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Check,
  ExternalLink,
  FolderOpen,
  Lock,
  LogOut,
  MoreVertical,
  Share2,
  ShieldCheck,
  Users,
  Trash2,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { zkSession } from "../zkSession";
import { describeError } from "../zkSession";
import {
  sessionLibrary,
  type LibraryOptions,
  type VaultDoc,
} from "../zkLibrary";
import type { VaultDocSync } from "../zkDocSync";
import { ZkVaultDialog, useZkState } from "./ZkVaultDialog";
import { ShareDialog } from "./ShareDialog";
import "@desk/shell/cloud/CloudSidebar.css";
import "@desk/shell/cloud/FileListItem.css";
import "./VaultSidebar.css";

export interface VaultSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  /** Shown on zk.nexys.io when signing in ("Cells"). */
  appName: string;
  /** What a document is called here ("spreadsheet", "document"). */
  noun: string;
  library: LibraryOptions;
  sync: VaultDocSync;
  /** The name the open document will be saved under. */
  name: string;
  /** Lets the name be edited here (Cells); Letter uses its own title field. */
  onNameChange?: (name: string) => void;
  /** Open a vault document in the app. */
  onOpen: (doc: VaultDoc) => void;
  icon: React.ReactNode;
  /** The page share links open; defaults to this page. */
  appUrl?: string;
}

export function useVaultSync(sync: VaultDocSync) {
  return useSyncExternalStore(
    (l) => sync.subscribe(l),
    () => sync.getState(),
  );
}

function ago(at: number): string {
  const mins = Math.floor((Date.now() - at) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(at).toLocaleDateString();
}

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function VaultSidebar({
  isOpen,
  onClose,
  appName,
  noun,
  library,
  sync,
  name,
  onNameChange,
  onOpen,
  icon,
  appUrl,
}: VaultSidebarProps) {
  const zk = useZkState();
  const state = useVaultSync(sync);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [docs, setDocs] = useState<VaultDoc[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [draftName, setDraftName] = useState(name);
  const [sharing, setSharing] = useState<VaultDoc | null>(null);
  const unlocked = zk.status === "unlocked";

  useEffect(() => setDraftName(name), [name]);

  const refresh = useCallback(async () => {
    const lib = sessionLibrary(library);
    if (!lib) {
      setDocs(null);
      return;
    }
    try {
      setDocs(await lib.list());
      setListError(null);
    } catch (e) {
      setListError(describeError(e, zk.server));
    }
    // The folder name and extensions don't change for an app
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zk.server]);

  // Load the list when shown, after unlocking, and after each save
  useEffect(() => {
    if (isOpen && unlocked) void refresh();
    if (!unlocked) setDocs(null);
  }, [isOpen, unlocked, zk.vaultId, zk.offline, state.fileId, refresh]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (!trimmed) setDraftName(name);
    else if (trimmed !== name) onNameChange?.(trimmed);
  };

  const save = async () => {
    commitName();
    setSaveError(null);
    try {
      await sync.saveNow();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = async (doc: VaultDoc) => {
    setMenu(null);
    if (
      !confirm(
        doc.sharedBy
          ? `Remove “${doc.name}” from your list? You'll need the link again to open it.`
          : `Delete “${doc.name}” from your vault? This can't be undone.`,
      )
    )
      return;
    const lib = sessionLibrary(library);
    if (!lib) return;
    try {
      await lib.remove(doc.id);
      sync.removed(doc.id);
      await refresh();
    } catch (e) {
      setListError(describeError(e, zk.server));
    }
  };

  if (!isOpen) return null;

  const busy = state.status === "saving";
  const message = saveError ?? state.message;
  const current = docs?.find((d) => d.docId === state.docId) ?? null;
  const pageUrl =
    appUrl ??
    (typeof location === "undefined"
      ? ""
      : `${location.origin}${location.pathname}`);

  return (
    <div className="cloud-sidebar vault-sidebar">
      <div className="cloud-sidebar-header">
        <div className="cloud-sidebar-title">
          <ShieldCheck size={22} />
          <span>Vault</span>
        </div>
        <button
          className="cloud-sidebar-close"
          onClick={onClose}
          aria-label="Close"
        >
          <X size={20} />
        </button>
      </div>

      {unlocked ? (
        <>
          <div className="cloud-sidebar-user">
            <div className="cloud-user-avatar">
              {zk.offline ? <WifiOff size={20} /> : <ShieldCheck size={20} />}
            </div>
            <div className="cloud-user-info">
              <span className="cloud-user-name">ZK Store vault</span>
              <span className="cloud-user-status">
                {zk.offline
                  ? "Offline · this device's copy"
                  : "Unlocked · end-to-end encrypted"}
              </span>
            </div>
            <button
              className="cloud-logout-btn"
              onClick={() => zkSession.lock()}
              title="Lock vault"
              aria-label="Lock vault"
            >
              <Lock size={18} />
            </button>
          </div>

          <div className="cloud-sidebar-section">
            {onNameChange && (
              <label className="vault-name-field">
                <span>Name</span>
                <input
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter")
                      (e.target as HTMLInputElement).blur();
                    if (e.key === "Escape") setDraftName(name);
                  }}
                  aria-label={`${noun} name`}
                />
              </label>
            )}
            <button
              className="cloud-save-btn"
              onClick={save}
              disabled={busy || zk.offline}
            >
              {busy ? (
                <>
                  <span className="cloud-spinner" />
                  Saving…
                </>
              ) : state.status === "saved" ? (
                <>
                  <Check size={18} />
                  Saved to vault
                </>
              ) : state.status === "local" ? (
                <>
                  <Upload size={18} />
                  Save to vault
                </>
              ) : (
                <>
                  <Upload size={18} />
                  Save now
                </>
              )}
            </button>
            <p
              className={`vault-note${state.status === "error" || saveError ? " error" : ""}`}
              role="status"
            >
              {message ??
                (state.status === "local"
                  ? `This ${noun} is only in this browser.`
                  : state.savedAt
                    ? `Saved ${ago(state.savedAt).toLowerCase()} as ${state.name}. Changes save automatically.`
                    : "Changes save automatically.")}
            </p>
            {current && !current.sharedBy && !zk.offline && (
              <button
                className="vault-share-btn"
                onClick={() => setSharing(current)}
              >
                <Share2 size={16} />
                {current.shared ? "Shared · manage" : "Share"}
              </button>
            )}
            {current?.sharedBy && (
              <p className="vault-note">
                Shared by {current.sharedBy}.{" "}
                {current.readOnly
                  ? "You can view it: changes stay in this browser."
                  : "Your changes save to their copy."}
              </p>
            )}
          </div>

          <div className="cloud-sidebar-section cloud-files-section">
            <div className="cloud-section-header">
              <FolderOpen size={16} />
              <span>In your vault</span>
              {docs && <span className="cloud-file-count">{docs.length}</span>}
            </div>
            {listError && <p className="vault-note error">{listError}</p>}
            {!docs ? (
              !listError && (
                <div className="cloud-empty-state">
                  <span className="cloud-spinner vault-spinner" />
                </div>
              )
            ) : docs.length === 0 ? (
              <div className="cloud-empty-state">
                <ShieldCheck size={32} />
                <p>No {noun}s in your vault yet</p>
                <span>Save this {noun} to open it on any device</span>
              </div>
            ) : (
              <div className="cloud-file-list">
                {docs.map((doc) => {
                  const current = doc.docId === state.docId;
                  return (
                    <div
                      key={doc.id}
                      className={`file-list-item ${current ? "current" : ""}`}
                    >
                      <div className="file-item-icon">{icon}</div>
                      <button
                        className="file-item-info vault-open"
                        onClick={() => !current && onOpen(doc)}
                        title={current ? "Open now" : `Open ${doc.name}`}
                      >
                        <span className="file-item-name">{doc.name}</span>
                        <span className="file-item-meta">
                          {doc.sharedBy
                            ? `${doc.sharedBy} · ${doc.readOnly ? "Can view" : "Can edit"}`
                            : `${ago(doc.updatedAt)} · ${size(doc.size)}`}
                          {doc.shared && (
                            <span className="vault-shared-badge">
                              <Users size={11} /> Shared
                            </span>
                          )}
                          {current && (
                            <span className="file-current-badge">Current</span>
                          )}
                        </span>
                      </button>
                      <div className="file-menu-container">
                        <button
                          className="file-menu-btn"
                          onClick={() =>
                            setMenu(menu === doc.id ? null : doc.id)
                          }
                          aria-label={`More for ${doc.name}`}
                        >
                          <MoreVertical size={16} />
                        </button>
                        {menu === doc.id && (
                          <>
                            <div
                              className="file-menu-backdrop"
                              onClick={() => setMenu(null)}
                            />
                            <div className="file-menu-dropdown">
                              <button
                                // Others may have saved a shared one since
                                disabled={
                                  current && !doc.shared && !doc.sharedBy
                                }
                                onClick={() => {
                                  setMenu(null);
                                  onOpen(doc);
                                }}
                              >
                                <ExternalLink size={14} />
                                {current ? "Reopen latest" : "Open"}
                              </button>
                              {!doc.sharedBy && (
                                <button
                                  disabled={zk.offline}
                                  onClick={() => {
                                    setMenu(null);
                                    setSharing(doc);
                                  }}
                                >
                                  <Share2 size={14} />
                                  Share…
                                </button>
                              )}
                              <button
                                className="danger"
                                disabled={zk.offline}
                                onClick={() => remove(doc)}
                              >
                                {doc.sharedBy ? (
                                  <LogOut size={14} />
                                ) : (
                                  <Trash2 size={14} />
                                )}
                                {doc.sharedBy ? "Remove from list" : "Delete"}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="cloud-sidebar-login-prompt">
          <div className="cloud-login-icon">
            <ShieldCheck size={48} />
          </div>
          <h3>Sign in to sync</h3>
          <p>
            Save your {noun}s to your end-to-end encrypted ZK Store vault and
            open them on any device. Only you can read them.
          </p>
          {state.status === "pending" && state.message && (
            <p className="vault-note">{state.message}</p>
          )}
          <button
            className="cloud-login-btn"
            onClick={() => setDialogOpen(true)}
            disabled={zk.status === "busy"}
          >
            {zk.status === "busy" ? "Opening vault…" : "Sign in to your vault"}
          </button>
        </div>
      )}

      {dialogOpen && (
        <ZkVaultDialog appName={appName} onClose={() => setDialogOpen(false)} />
      )}
      {sharing && (
        <ShareDialog
          doc={sharing}
          library={library}
          appUrl={pageUrl}
          onClose={() => setSharing(null)}
          onChange={() => void refresh()}
        />
      )}
    </div>
  );
}
