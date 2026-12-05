// The one way every Desk app connects to the ZK Store vault.
//
// Apps never show their own sign-in, unlock, new-vault or recovery-phrase
// UI. They call `openVault()`, show `VaultConnectScreen` when they can't
// work without the vault, show `VaultConnectPanel` in a sidebar, and use
// `VaultButton` for a header button. All of them open the same
// `ZkVaultDialog`.
//
// Inside the Desk shell there's one dialog for the whole window: the shell
// shows it over every tab (`DeskShellApi.openVault`), so it looks and
// behaves the same whichever app asked. Outside a shell (or with an older
// shell) the page shows it itself through `VaultDialogHost`.
import React, { useSyncExternalStore } from "react";
import { Loader2, Lock, LockOpen, ShieldCheck } from "lucide-react";
import { getPwaApp, type PwaAppId } from "@desk/platform/pwa/apps";
import { IN_SHELL, shellApi } from "@desk/platform/shellHost";
import type { ZkState } from "../zkSession";
import { ZkVaultDialog, useZkState } from "./ZkVaultDialog";
import "./ZkVaultDialog.css";
import "./VaultConnect.css";

export { useZkState };

// ---- the dialog ----

/** The app the dialog is open for, or null when it's closed. */
let openFor: string | null = null;
const listeners = new Set<() => void>();

function setOpenFor(app: string | null) {
  openFor = app;
  for (const l of listeners) l();
}

/**
 * Open the vault dialog: connect, unlock, create a vault, or see and lock
 * the one that's open. `appName` is the app asking, named in the dialog.
 */
export function openVault(appName = "Desk"): void {
  const shell = shellApi();
  if (shell?.openVault) shell.openVault(appName);
  else setOpenFor(appName);
}

/** Close the vault dialog this page shows (not the shell's). */
export function closeVault(): void {
  setOpenFor(null);
}

/** The app this page shows the vault dialog for, or null. */
export function vaultDialogApp(): string | null {
  return openFor;
}

/** Whether this page is showing the vault dialog. */
export function useVaultDialogOpen(): boolean {
  return (
    useSyncExternalStore(
      (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      () => openFor,
      () => null,
    ) !== null
  );
}

/**
 * Where this page shows the vault dialog. Mounted once at the top of the
 * page (the shell, and each tab's router for when it has no shell); it
 * stays put while the app behind it changes, so a new vault's recovery
 * phrase stays on screen until it's been saved.
 */
export function VaultDialogHost() {
  const app = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => openFor,
    () => null,
  );
  if (app === null) return null;
  return <ZkVaultDialog appName={app} onClose={closeVault} />;
}

// ---- labels ----

/** What a vault button says, the same in every app. */
export function vaultLabel(zk: Pick<ZkState, "status">): string {
  switch (zk.status) {
    case "unlocked":
      return "Vault";
    case "busy":
      return "Connecting…";
    default:
      return "Connect vault";
  }
}

/** The longer description for a vault button's tooltip. */
export function vaultTitle(zk: Pick<ZkState, "status" | "server">): string {
  return zk.status === "unlocked"
    ? `Vault connected · ${zk.server.replace(/^https?:\/\//, "")}`
    : "Connect your ZK Store vault, shared by every Desk app";
}

// ---- the button ----

/**
 * The vault button for a header or toolbar: a lock and "Connect vault"
 * until it's connected, then an open lock and "Vault". `iconOnly` keeps the
 * label for the tooltip, for tight toolbars.
 */
export function VaultButton({
  appName,
  iconOnly = false,
  title,
  className = "",
}: {
  appName: string;
  iconOnly?: boolean;
  /** A tooltip that says more (e.g. how syncing is going). */
  title?: string;
  className?: string;
}) {
  const zk = useZkState();
  const label = vaultLabel(zk);
  // Inside a Desk tab the shell's own vault button sits right above, at the
  // top right of the window: a second one in the app would only repeat it.
  if (IN_SHELL) return null;
  return (
    <button
      type="button"
      className={`zk-vault-btn is-${zk.status}${iconOnly ? " is-icon" : ""} ${className}`}
      onClick={() => openVault(appName)}
      title={title ?? vaultTitle(zk)}
      aria-label={iconOnly ? label : undefined}
    >
      {zk.status === "busy" ? (
        <Loader2 size={16} className="zk-spin" aria-hidden />
      ) : zk.status === "unlocked" ? (
        <LockOpen size={16} aria-hidden />
      ) : (
        <Lock size={16} aria-hidden />
      )}
      {!iconOnly && <span>{label}</span>}
    </button>
  );
}

// ---- the connect screen and panel ----

interface ConnectProps {
  /** The app, as in "Connect your vault to use Mail". */
  appName: string;
  /** What the vault does for this app, in a sentence or two. */
  description: React.ReactNode;
  /** A few short points under it. */
  points?: React.ReactNode[];
  /** Anything else to say (a note about a pending save, say). */
  children?: React.ReactNode;
  /** Another way forward, next to Connect vault (e.g. "Use this browser"). */
  secondary?: React.ReactNode;
}

function ConnectBody({
  appName,
  heading,
  description,
  points,
  children,
  secondary,
}: ConnectProps & { heading: string }) {
  const zk = useZkState();
  const busy = zk.status === "busy";
  return (
    <>
      <h2 className="zk-connect-title">{heading}</h2>
      <p className="zk-connect-text">{description}</p>
      {points && points.length > 0 && (
        <ul className="zk-connect-points">
          {points.map((point, i) => (
            <li key={i}>
              <ShieldCheck size={16} aria-hidden /> <span>{point}</span>
            </li>
          ))}
        </ul>
      )}
      {children}
      <div className="zk-connect-actions">
        <button
          type="button"
          className="zk-btn zk-btn-primary zk-connect-btn"
          onClick={() => openVault(appName)}
          disabled={busy}
        >
          {busy ? (
            <Loader2 size={18} className="zk-spin" aria-hidden />
          ) : (
            <Lock size={18} aria-hidden />
          )}
          {busy ? "Connecting…" : "Connect vault"}
        </button>
        {secondary}
      </div>
      {zk.error && (
        <p className="zk-error zk-connect-error" role="alert">
          {zk.error}
        </p>
      )}
    </>
  );
}

/**
 * What an app that needs the vault shows until it's connected: its icon,
 * why, and the one Connect vault button.
 */
export function VaultConnectScreen({
  icon,
  appId,
  className = "",
  as: Root = "main",
  ...props
}: ConnectProps & {
  icon: React.ReactNode;
  /** The app, for its colours on the icon tile. */
  appId: PwaAppId;
  className?: string;
  /** "div" when it's inside the app's own main area. */
  as?: "main" | "div";
}) {
  const [from, to] = getPwaApp(appId).gradient;
  return (
    <Root className={`zk-connect ${className}`}>
      <div className="zk-connect-card">
        <span
          className="zk-connect-icon"
          style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
          aria-hidden
        >
          {icon}
        </span>
        <ConnectBody
          {...props}
          heading={`Connect your vault to use ${props.appName}`}
        />
      </div>
    </Root>
  );
}

/**
 * The same, for a sidebar: apps that work without the vault and sync to it
 * once it's connected.
 */
export function VaultConnectPanel(props: ConnectProps & { heading?: string }) {
  return (
    <div className="zk-connect zk-connect-panel">
      <div className="zk-connect-card">
        <span className="zk-connect-icon is-plain" aria-hidden>
          <ShieldCheck size={32} />
        </span>
        <ConnectBody
          {...props}
          heading={props.heading ?? "Connect your vault to sync"}
        />
      </div>
    </div>
  );
}
