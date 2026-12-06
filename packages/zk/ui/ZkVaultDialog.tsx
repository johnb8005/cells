// The vault dialog: connect with ZK Store, unlock with a passkey or recovery
// phrase, create a vault, or lock it. Apps never render it themselves: they
// call openVault() from ./VaultConnect, so there is one dialog everywhere.
import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Fingerprint,
  KeyRound,
  Lock,
  ShieldCheck,
  X,
} from "lucide-react";
import { zkSession, ZK_DEFAULT_SERVER } from "../zkSession";
import { passkeysSupported } from "../zkPasskey";
import { inAppShell } from "../zkBrowserSignIn";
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
  // The desktop and Android apps are the user's own device: keep the vault
  // unlocked there by default, or Android ends the session whenever it
  // closes the app in the background (the key would only be in the page)
  const [remember, setRemember] = useState(inAppShell);
  const [newPhrase, setNewPhrase] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [server, setServer] = useState(state.server);
  /** Set after creating with a passkey: whether it unlocks by itself. */
  const [passkeyUnlocks, setPasskeyUnlocks] = useState<boolean | null>(null);
  const [needsPhrase, setNeedsPhrase] = useState(
    zkSession.needsPhraseForPasskey(),
  );
  const [passkeyNote, setPasskeyNote] = useState<string | null>(null);
  const [showPhraseForm, setShowPhraseForm] = useState(false);
  /** The recovery phrase / device passkey ways in, tucked under SSO. */
  const [showDeviceOptions, setShowDeviceOptions] = useState(false);
  const canPasskey = passkeysSupported();
  // The desktop and Android apps sign in through the system browser
  const viaBrowser = inAppShell();
  const [waitingForBrowser, setWaitingForBrowser] = useState(false);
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

  const createWithPasskey = async () => {
    try {
      const result = await zkSession.createWithPasskey(remember);
      setPasskeyUnlocks(result.passkeyUnlocks);
      setNewPhrase(result.recoveryPhrase);
    } catch {
      // Shown from state.error
    }
  };

  const continueWithZkStore = async () => {
    try {
      // This page goes to ZK Store and comes back signed in (in the apps,
      // the system browser does and the answer comes back to the app)
      if (viaBrowser) setWaitingForBrowser(true);
      await zkSession.signInWithZkStore(remember, appName);
    } catch {
      // Shown from state.error
    } finally {
      setWaitingForBrowser(false);
    }
  };

  const unlockWithPasskey = async () => {
    try {
      if (await zkSession.unlockWithPasskey(remember)) {
        setNeedsPhrase(true);
        setShowPhraseForm(true);
      } else onClose();
    } catch {
      // Shown from state.error
    }
  };

  const addPasskey = async () => {
    setPasskeyNote(null);
    try {
      const unlocks = await zkSession.addPasskey();
      setPasskeyNote(
        unlocks
          ? "Passkey added. Next time, sign in with it on this device."
          : "Passkey added, but this device can't unlock with it alone. You'll be asked for the phrase once when you use it.",
      );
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
        {passkeyUnlocks !== null && (
          <div className="zk-status">
            <Fingerprint size={20} aria-hidden />
            <div>
              <strong>Passkey created</strong>
              <span>
                {passkeyUnlocks
                  ? "It unlocks this vault on this device."
                  : "This device needs the phrase once the first time you sign in with it."}
              </span>
            </div>
          </div>
        )}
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
        {passkeyNote && <p className="zk-text">{passkeyNote}</p>}
        {state.error && (
          <p className="zk-error" role="alert">
            {state.error}
          </p>
        )}
        <div className="zk-actions">
          {canPasskey && !state.offline && (
            <button
              className="zk-btn zk-btn-ghost"
              onClick={addPasskey}
              disabled={busy}
            >
              <Fingerprint size={15} aria-hidden />
              {busy ? "Waiting for passkey…" : "Add a passkey"}
            </button>
          )}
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
        {!needsPhrase && (
          <div className="zk-sso">
            <button
              className="zk-btn zk-btn-primary zk-btn-wide"
              onClick={continueWithZkStore}
              disabled={busy}
              data-autofocus
            >
              <ShieldCheck size={16} aria-hidden />
              {waitingForBrowser
                ? "Waiting for your browser…"
                : "Continue with ZK Store"}
            </button>
            {waitingForBrowser ? (
              <>
                <p className="zk-hint">
                  Sign in and approve Desk in the browser that just opened, then
                  come back here.
                </p>
                <button
                  className="zk-link-btn"
                  onClick={() => zkSession.cancelBrowserSignIn()}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <p className="zk-hint">
                  {viaBrowser
                    ? "Opens ZK Store in your browser, where your passkey is. "
                    : ""}
                  Use the ZK Store account and passkey you already have, on any
                  device. New to ZK Store? You can create your vault there.
                </p>
                {/* The phrase and passkey forms below have their own */}
                {!showDeviceOptions && (
                  <RememberBox remember={remember} setRemember={setRemember} />
                )}
              </>
            )}
          </div>
        )}
        {state.error && (
          <p className="zk-error zk-error-top" role="alert">
            {state.error}
          </p>
        )}
        {!needsPhrase && (
          <button
            className="zk-link-btn"
            aria-expanded={showDeviceOptions}
            onClick={() => setShowDeviceOptions((v) => !v)}
          >
            {showDeviceOptions ? (
              <ChevronDown size={14} aria-hidden />
            ) : (
              <ChevronRight size={14} aria-hidden />
            )}
            Use a recovery phrase or passkey instead
          </button>
        )}
        {(needsPhrase || showDeviceOptions) && (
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
              <>
                {canPasskey && !needsPhrase && (
                  <>
                    <button
                      className="zk-btn zk-btn-ghost zk-btn-wide"
                      onClick={unlockWithPasskey}
                      disabled={busy}
                    >
                      <Fingerprint size={16} aria-hidden />
                      {busy ? "Waiting for passkey…" : "Passkey on this device"}
                    </button>
                    <div className="zk-or">
                      <span>or your recovery phrase</span>
                    </div>
                  </>
                )}
                {needsPhrase && (
                  <p className="zk-text">
                    This passkey can't unlock the vault by itself yet. Enter
                    your recovery phrase once; after that the passkey is enough
                    on this device.
                  </p>
                )}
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
                    {...(canPasskey && !needsPhrase
                      ? {}
                      : { "data-autofocus": true })}
                  />
                  <RememberBox remember={remember} setRemember={setRemember} />
                  <div className="zk-actions">
                    <button
                      type="submit"
                      className={`zk-btn ${canPasskey && !needsPhrase ? "zk-btn-ghost" : "zk-btn-primary"}`}
                      disabled={
                        busy || phrase.trim().split(/[\s-]+/).length < 12
                      }
                    >
                      <KeyRound size={15} aria-hidden />
                      {busy ? "Unlocking…" : "Unlock with phrase"}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <p className="zk-text">
                  A vault is your own end-to-end encrypted storage on ZK Store.
                  {` ${appName}`} encrypts every file in this browser before
                  uploading it, so only your devices can read them.
                  {canPasskey
                    ? " Sign in with a passkey on this device (Face ID, Touch ID, Windows Hello or a security key); you also get a 12-word recovery phrase for other devices."
                    : " You'll get a 12-word recovery phrase to open it anywhere."}
                </p>
                <RememberBox remember={remember} setRemember={setRemember} />
                <div className="zk-actions">
                  {canPasskey && (
                    <button
                      className="zk-btn zk-btn-ghost"
                      onClick={create}
                      disabled={busy}
                    >
                      <KeyRound size={15} aria-hidden />
                      Phrase only
                    </button>
                  )}
                  <button
                    className="zk-btn zk-btn-primary"
                    onClick={canPasskey ? createWithPasskey : create}
                    disabled={busy}
                    data-autofocus
                  >
                    {canPasskey ? (
                      <Fingerprint size={15} aria-hidden />
                    ) : (
                      <ShieldCheck size={15} aria-hidden />
                    )}
                    {busy
                      ? "Creating…"
                      : canPasskey
                        ? "Create with passkey"
                        : "Create vault"}
                  </button>
                </div>
              </>
            )}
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
