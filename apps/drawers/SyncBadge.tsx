import React from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CloudAlert,
  CloudCheck,
  CloudOff,
  RefreshCw,
} from "lucide-react";
import { drawersSync, SYNC_LABELS, useDrawersSync } from "./drawersVaultSync";
import { drawersStore } from "./drawersStore";
import type { DriveFile } from "./types";

/** A small icon on files kept here that are synced to the vault. */
export function SyncBadge({ file }: { file: DriveFile }) {
  useDrawersSync();
  if (file.type !== "file" || drawersStore.getStorageKind() !== "local")
    return null;
  const state = drawersSync.getState(file.id);
  if (!state) return null;
  const error = drawersSync.getError(file.id);
  const label = error ? `${SYNC_LABELS[state]}: ${error}` : SYNC_LABELS[state];
  const Icon = {
    synced: CloudCheck,
    syncing: RefreshCw,
    "local-changes": ArrowUp,
    "vault-changes": ArrowDown,
    conflict: AlertTriangle,
    missing: CloudAlert,
    paused: CloudOff,
    error: CloudAlert,
  }[state];
  return (
    <span
      className={`dr-sync-badge ${state}`}
      title={label}
      aria-label={label}
      role="img"
    >
      <Icon size={14} aria-hidden />
    </span>
  );
}
