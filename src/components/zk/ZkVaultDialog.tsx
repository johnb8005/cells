// Unlock, create or lock the shared ZK Store vault. Used by Drawers; any app
// that keeps files in the vault can open it.
import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Check, Copy, KeyRound, Lock, ShieldCheck, X } from "lucide-react";
import { zkSession, ZK_DEFAULT_SERVER } from "../../zk/zkSession";
import "./ZkVaultDialog.css";

export function useZkState() {
  return useSyncExternalStore(
    (l) => zkSession.subscribe(l),
    () => zkSession.getState(),
  );
}

type Tab = "unlock" | "create";

export function ZkVaultDialog({
  onClose,
  appName = "Desk",
}: {
  onClose: () => void;
  appName?: string;
}) {
  const state = useZkState();
  const [tab, setTab] = useState<Tab>("unlock");
  const [phrase, setPhrase] = useState("");
  const [remember, setRemember] = useState(false);
  const [newPhrase, setNewPhrase] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [server, setServer] = useState(state.server);
  const ref = useRef<HTMLDivElement>(null);
  const busy = state.status === "busy";

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => previous?.focus?.();
  }, [tab, state.status === "unlocked"]);

  // A new phrase must be acknowledged before the dialog can close by itself
  const close = () => {
    if (newPhrase && !saved) return;
    onClose();
  };

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await zkSession.unlock(phrase, remember);
      setPhrase("");
      onClose();
    } catch {
      // Shown from state.error
    }
  };

  const create = async () => {
    try {
      setNewPhrase(await zkSession.create(remember));
    } catch {
      // Shown from state.error
    }
  };

  const copyPhrase = async () => {
    if (!newPhrase) return;
    try {
      await navigator.clipboard.writeText(newPhrase);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the words are on screen to write down
    }
  };

  const applyServer = () => zkSession.setServer(server);

  let body: React.ReactNode;
  if (newPhrase) {
    body = (
      <>
        <p className="zk-text">
          This is your <strong>recovery phrase</strong>. It's the only way back
          into your vault on a new device, and nobody can reset it, not even the
          server. Write it down or keep it in a password manager.
        </p>
        <ol className="zk-phrase" aria-label="Recovery phrase">
          {newPhrase.split(/[\s-]+/).map((word, i) => (
            <li key={i}>
              <span>{i + 1}</span>
              {word}
            </li>
          ))}
        </ol>
        <button className="zk-btn zk-btn-ghost" onClick={copyPhrase}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? "Copied" : "Copy phrase"}
        </button>
        <label className="zk-check">
          <input
            type="checkbox"
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
            data-autofocus
          />
          I've saved my recovery phrase somewhere safe
        </label>
        <div className="zk-actions">
          <button
            className="zk-btn zk-btn-primary"
            disabled={!saved}
            onClick={onClose}
          >
            Open my vault
          </button>
        </div>
      </>
    );
  } else if (state.status === "unlocked") {
    body = (
      <>
        <div className="zk-status">
          <ShieldCheck size={20} aria-hidden />
          <div>
            <strong>
              {state.offline ? "Vault unlocked, offline" : "Vault unlocked"}
            </strong>
            <span>
              {state.server.replace(/^https?:\/\//, "")}
              {state.vaultId ? ` · vault ${state.vaultId.slice(0, 8)}` : ""}
            </span>
          </div>
        </div>
        <p className="zk-text">
          Files are encrypted in this browser before they're uploaded. The
          server only stores ciphertext.{" "}
          {state.remembered
            ? "This device stays unlocked until you lock it."
            : "This tab stays unlocked until you close it or lock it."}
        </p>
        <div className="zk-actions">
          <button
            className="zk-btn zk-btn-ghost"
            onClick={() => zkSession.lock()}
          >
            <Lock size={15} aria-hidden />
            Lock vault
          </button>
          <button
            className="zk-btn zk-btn-primary"
            onClick={onClose}
            data-autofocus
          >
            Done
          </button>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <div className="zk-tabs" role="tablist">
          {(["unlock", "create"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "active" : ""}
              onClick={() => setTab(t)}
            >
              {t === "unlock" ? "Unlock vault" : "New vault"}
            </button>
          ))}
        </div>
        {tab === "unlock" ? (
          <form onSubmit={unlock}>
            <label className="zk-label" htmlFor="zk-phrase">
              Recovery phrase
            </label>
            <textarea
              id="zk-phrase"
              className="zk-input"
              rows={3}
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              placeholder="12 words, separated by spaces"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              data-autofocus
            />
            <RememberBox remember={remember} setRemember={setRemember} />
            {state.error && (
              <p className="zk-error" role="alert">
                {state.error}
              </p>
            )}
            <div className="zk-actions">
              <button
                type="submit"
                className="zk-btn zk-btn-primary"
                disabled={busy || phrase.trim().split(/[\s-]+/).length < 12}
              >
                <KeyRound size={15} aria-hidden />
                {busy ? "Unlocking…" : "Unlock"}
              </button>
            </div>
          </form>
        ) : (
          <>
            <p className="zk-text">
              A vault is your own end-to-end encrypted storage on ZK Store.
              {` ${appName}`} encrypts every file in this browser before
              uploading it, so only your devices can read them. You'll get a
              12-word recovery phrase to open it anywhere.
            </p>
            <RememberBox remember={remember} setRemember={setRemember} />
            {state.error && (
              <p className="zk-error" role="alert">
                {state.error}
              </p>
            )}
            <div className="zk-actions">
              <button
                className="zk-btn zk-btn-primary"
                onClick={create}
                disabled={busy}
                data-autofocus
              >
                <ShieldCheck size={15} aria-hidden />
                {busy ? "Creating…" : "Create vault"}
              </button>
            </div>
          </>
        )}
        <details className="zk-advanced">
          <summary>Server</summary>
          <div className="zk-server">
            <input
              className="zk-input"
              value={server}
              onChange={(e) => setServer(e.target.value)}
              onBlur={applyServer}
              onKeyDown={(e) => e.key === "Enter" && applyServer()}
              placeholder={ZK_DEFAULT_SERVER}
              aria-label="ZK Store server"
              spellCheck={false}
            />
          </div>
          <span className="zk-hint">
            Use your own ZK Store server if you self-host one.
          </span>
        </details>
      </>
    );
  }

  return (
    <div className="zk-overlay" onMouseDown={close}>
      <div
        ref={ref}
        className="zk-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="ZK vault"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") close();
        }}
      >
        <div className="zk-header">
          <h2>
            <ShieldCheck size={18} aria-hidden />
            {newPhrase ? "Save your recovery phrase" : "Encrypted vault"}
          </h2>
          {!(newPhrase && !saved) && (
            <button
              className="zk-icon-btn"
              onClick={onClose}
              aria-label="Close"
            >
              <X size={18} />
            </button>
          )}
        </div>
        {body}
      </div>
    </div>
  );
}

function RememberBox({
  remember,
  setRemember,
}: {
  remember: boolean;
  setRemember: (v: boolean) => void;
}) {
  return (
    <label className="zk-check">
      <input
        type="checkbox"
        checked={remember}
        onChange={(e) => setRemember(e.target.checked)}
      />
      Keep unlocked on this device
    </label>
  );
}
