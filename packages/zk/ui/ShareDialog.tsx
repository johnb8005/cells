// Share a vault document with other people: a link that lets them view or
// edit it, the people who joined, and their roles. Also the dialog that
// opens such a link (ShareLinkDialog).
import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Link2,
  Send,
  Share2,
  Smartphone,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { loadTree } from "@nexys/zk-store";
import { zkSession, describeError } from "../zkSession";
import {
  changeLink,
  docShare,
  joinLink,
  previewShareLink,
  profileName,
  removeMember,
  setMemberRole,
  shareDoc,
  stopSharing,
  type DocShare,
  type LinkPreview,
  type MemberRole,
} from "../zkShares";
import {
  sessionLibrary,
  type LibraryOptions,
  type VaultDoc,
} from "../zkLibrary";
import { openVault, useZkState } from "./VaultConnect";
import {
  DOWNLOAD_URL,
  androidAppLink,
  canShareNatively,
  onAndroidBrowser,
  shareNatively,
} from "@desk/platform/shareLink";
import "./ZkVaultDialog.css";
import "./ShareDialog.css";

// Taken as the page loads: apps rewrite the address while starting up
const LINK_HASH = typeof location === "undefined" ? "" : location.hash;

/** A link opened later, in a tab already showing the app (the Android app). */
function useShareHash(): string {
  const [hash, setHash] = useState(LINK_HASH);
  useEffect(() => {
    const onChange = () => {
      if (location.hash.startsWith("#share:")) setHash(location.hash);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash;
}

const ROLE_LABEL: Record<MemberRole, string> = {
  viewer: "Can view",
  editor: "Can edit",
};

function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="zk-overlay" onMouseDown={onClose}>
      <div
        className="zk-dialog share-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
      >
        <div className="zk-header">
          <h2>
            <Share2 size={18} aria-hidden />
            {title}
          </h2>
          <button className="zk-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function RoleSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: MemberRole;
  onChange: (role: MemberRole) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <select
      className="share-role"
      value={value}
      aria-label={label}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as MemberRole)}
    >
      <option value="viewer">{ROLE_LABEL.viewer}</option>
      <option value="editor">{ROLE_LABEL.editor}</option>
    </select>
  );
}

export interface ShareDialogProps {
  doc: Pick<VaultDoc, "id" | "name"> & Partial<VaultDoc>;
  /** The app's document library, when its documents are saved in place. */
  library?: LibraryOptions;
  /** The page a link opens: this app's own ("https://…/cells"). */
  appUrl: string;
  onClose: () => void;
  /** After sharing starts or stops, so lists can show it. */
  onChange?: () => void;
  /** What people who join get unless the owner picks otherwise. */
  defaultRole?: MemberRole;
}

export function ShareDialog({
  doc,
  library,
  appUrl,
  onClose,
  onChange,
  defaultRole = "editor",
}: ShareDialogProps) {
  const zk = useZkState();
  const [share, setShare] = useState<DocShare | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<MemberRole>(defaultRole);
  const [copied, setCopied] = useState(false);
  const [ownerName, setOwnerName] = useState("");
  const userKey = zkSession.getUserKey();

  const reload = async () => {
    if (!userKey) return;
    const next = await docShare(userKey, doc.id, appUrl);
    setShare(next);
    if (next) setRole(next.info.linkRole);
    else setOwnerName((await profileName(userKey)) || "");
  };

  useEffect(() => {
    reload()
      .catch((e) => setError(describeError(e, zk.server)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(describeError(e, zk.server));
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const next = await shareDoc(
        userKey!,
        doc.id,
        role,
        appUrl,
        ownerName.trim(),
      );
      // From now on saves replace this file in place, from this version
      if (library) await sessionLibrary(library)?.noteVersion(doc.id);
      setShare(next);
      onChange?.();
    });

  const changeRole = (next: MemberRole) => {
    setRole(next);
    if (share)
      void run(async () => {
        await changeLink(userKey!, share.shareId, next, appUrl);
        await reload();
      });
  };

  const copy = async () => {
    if (!share?.url) return;
    try {
      await navigator.clipboard.writeText(share.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the link and copy it yourself.");
    }
  };

  const nativeShare = async () => {
    if (!share?.url) return;
    setError(null);
    await shareNatively({
      title: doc.name,
      text: `${ownerName.trim() || "I"} shared “${doc.name}” with you on Desk.`,
      url: share.url,
    });
  };

  const stop = () =>
    run(async () => {
      if (!share) return;
      if (
        !confirm(
          `Stop sharing “${doc.name}”? Everyone who joined loses access.`,
        )
      )
        return;
      await stopSharing(userKey!, share.shareId);
      setShare(null);
      onChange?.();
    });

  return (
    <Dialog title={`Share “${doc.name}”`} onClose={onClose}>
      {loading ? (
        <div className="zk-status">
          <span className="cloud-spinner" /> Loading…
        </div>
      ) : !share ? (
        <>
          <p className="zk-text">
            Anyone with the link can join with their own vault. It stays
            end-to-end encrypted: the key is in the link, never on a server.
          </p>
          <label className="zk-label" htmlFor="share-owner-name">
            Your name, as people who open the link see it
          </label>
          <input
            id="share-owner-name"
            className="zk-input"
            value={ownerName}
            onChange={(e) => setOwnerName(e.target.value)}
          />
          <label className="share-row">
            <span>People who join</span>
            <RoleSelect
              value={role}
              onChange={setRole}
              label="What people who join can do"
            />
          </label>
          {error && (
            <p className="zk-error" role="alert">
              {error}
            </p>
          )}
          <div className="zk-actions">
            <button className="zk-btn zk-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="zk-btn zk-btn-primary"
              onClick={start}
              disabled={busy || zk.offline || !ownerName.trim()}
            >
              <Link2 size={16} /> {busy ? "Creating link…" : "Create link"}
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="share-row">
            <span>Anyone with the link</span>
            <RoleSelect
              value={role}
              onChange={changeRole}
              label="What the link lets people do"
              disabled={busy}
            />
          </label>
          <div className="share-link">
            <input
              className="zk-input"
              readOnly
              value={share.url ?? "The link is turned off"}
              aria-label="Share link"
              onFocus={(e) => e.target.select()}
            />
            <button
              className={`zk-btn ${canShareNatively() ? "zk-btn-ghost" : "zk-btn-primary"}`}
              onClick={copy}
              disabled={!share.url}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          {canShareNatively() && (
            <button
              className="zk-btn zk-btn-primary share-send"
              onClick={() => void nativeShare()}
              disabled={!share.url}
            >
              <Send size={16} /> Send link…
            </button>
          )}
          <p className="zk-hint">
            Changing what the link allows makes a new link: the old one stops
            working, and people who joined keep their access.
          </p>

          <div className="share-people">
            <div className="share-people-title">
              <Users size={16} /> People with access
            </div>
            {share.info.members.length === 0 ? (
              <p className="zk-hint">Nobody has joined yet.</p>
            ) : (
              share.info.members.map((m) => (
                <div className="share-person" key={m.memberId}>
                  <span className="share-avatar" aria-hidden>
                    {(m.name || "?").slice(0, 1).toUpperCase()}
                  </span>
                  <span className="share-name">{m.name || "Unnamed"}</span>
                  <RoleSelect
                    value={m.role}
                    label={`What ${m.name} can do`}
                    disabled={busy}
                    onChange={(next) =>
                      void run(async () => {
                        await setMemberRole(share.shareId, m.memberId, next);
                        await reload();
                      })
                    }
                  />
                  <button
                    className="zk-icon-btn"
                    aria-label={`Remove ${m.name}`}
                    title="Remove"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await removeMember(share.shareId, m.memberId);
                        await reload();
                      })
                    }
                  >
                    <UserMinus size={16} />
                  </button>
                </div>
              ))
            )}
          </div>
          <p className="zk-hint">
            Removing someone stops them opening it from now on. A copy they
            already downloaded stays with them.
          </p>
          {error && (
            <p className="zk-error" role="alert">
              {error}
            </p>
          )}
          <div className="zk-actions">
            <button
              className="zk-btn zk-btn-ghost share-stop"
              onClick={stop}
              disabled={busy}
            >
              Stop sharing
            </button>
            <button className="zk-btn zk-btn-primary" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

/**
 * Opens a #share: link: shows what it is, asks to sign in to a vault, then
 * joins and calls onOpen with the file's id in the app's vault list.
 */
export function ShareLinkDialog({
  appName,
  noun,
  onOpen,
  onOpenFolder,
}: {
  appName: string;
  noun: string;
  onOpen: (fileId: string) => void;
  /** Apps that list shared folders (Drawers): called after joining one. */
  onOpenFolder?: () => void;
}) {
  const zk = useZkState();
  const hash = useShareHash();
  const [preview, setPreview] = useState<LinkPreview | null>(null);
  const [open, setOpen] = useState(hash.startsWith("#share:"));
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const unlocked = zk.status === "unlocked" && !zk.offline;

  useEffect(() => {
    if (!hash.startsWith("#share:")) return;
    setOpen(true);
    setPreview(null);
    setError(null);
    // The link's key is decoded with the vault crypto, loaded on demand
    zkSession
      .prepare()
      .then(() => previewShareLink(hash))
      .then((p) => {
        if (p) setPreview(p);
        else setOpen(false);
      })
      .catch((e) => setError(describeError(e, zk.server)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash]);

  // Suggest the name this vault already shows to others
  useEffect(() => {
    const key = zkSession.getUserKey();
    if (!unlocked || !key) return;
    loadTree(key)
      .then((t) => setName((n) => n || t.profile?.name || ""))
      .catch(() => {});
  }, [unlocked]);

  const close = () => {
    // Drop the key from the address bar either way
    if (location.hash === hash)
      history.replaceState({}, "", location.pathname + location.search);
    setOpen(false);
  };

  const join = async () => {
    const key = zkSession.getUserKey();
    if (!key || !preview || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const fileId = await joinLink(key, preview, name.trim());
      if (fileId) {
        close();
        onOpen(fileId);
      } else if (onOpenFolder) {
        close();
        onOpenFolder();
      } else setError("This is a shared folder: open it in Drawers.");
    } catch (e) {
      setError(describeError(e, zk.server));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <Dialog title={`Shared ${noun}`} onClose={close}>
      {!preview ? (
        error ? (
          <p className="zk-error" role="alert">
            {error}
          </p>
        ) : (
          <div className="zk-status">
            <span className="cloud-spinner" /> Opening link…
          </div>
        )
      ) : (
        <>
          <p className="zk-text">
            <strong>{preview.manifest.ownerName || "Someone"}</strong> shared{" "}
            <strong>{preview.manifest.name}</strong> with you.{" "}
            {preview.role === "editor"
              ? "You can view and edit it."
              : "You can view it."}
          </p>
          {unlocked ? (
            <>
              <label className="zk-label" htmlFor="share-name">
                Your name, as the owner will see it
              </label>
              <input
                id="share-name"
                className="zk-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void join()}
                autoFocus
              />
            </>
          ) : (
            <p className="zk-text">
              Connect your vault to open it, or make one: it's free. It's added
              to your vault list, still end-to-end encrypted.
            </p>
          )}
          {onAndroidBrowser() && (
            <div className="share-get-app">
              <Smartphone size={18} aria-hidden />
              <span>Desk works best in the app on your phone.</span>
              <a
                className="zk-btn zk-btn-ghost"
                href={androidAppLink(location.href)}
              >
                Open in the app
              </a>
              <a className="zk-btn zk-btn-ghost" href={DOWNLOAD_URL}>
                <Download size={16} aria-hidden /> Get the app
              </a>
            </div>
          )}
          {error && (
            <p className="zk-error" role="alert">
              {error}
            </p>
          )}
          <div className="zk-actions">
            <button className="zk-btn zk-btn-ghost" onClick={close}>
              Not now
            </button>
            {unlocked ? (
              <button
                className="zk-btn zk-btn-primary"
                onClick={join}
                disabled={busy || !name.trim()}
              >
                {busy ? "Opening…" : `Open ${noun}`}
              </button>
            ) : (
              <button
                className="zk-btn zk-btn-primary"
                onClick={() => openVault(appName)}
                disabled={zk.status === "busy"}
              >
                {zk.status === "busy" ? "Connecting…" : "Connect vault"}
              </button>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}
