import React, { useEffect } from "react";
import { Download, X } from "lucide-react";
import { IS_DESKTOP } from "./desktop";
import {
  checkForDesktopUpdate,
  dismissDesktopUpdate,
  installDesktopUpdate,
  useDesktopUpdate,
} from "./desktopUpdate";
import { IN_SHELL } from "./shellHost";
import "./pwa/pwa.css";

/**
 * Desktop app only: checks for a new version once on launch and, when there
 * is one, offers to install it and restart. Mounted once, in the window
 * itself (not in each tab).
 */
export function DesktopUpdateToast() {
  const { phase, version, progress, error } = useDesktopUpdate();

  useEffect(() => {
    if (IS_DESKTOP && !IN_SHELL) void checkForDesktopUpdate();
  }, []);

  if (phase === "idle") return null;

  const busy = phase === "downloading" || phase === "restarting";
  let text: string;
  if (phase === "available") text = `Desk ${version} is available.`;
  else if (phase === "downloading")
    text =
      progress === null
        ? `Downloading Desk ${version}…`
        : `Downloading Desk ${version}… ${Math.round(progress * 100)}%`;
  else if (phase === "restarting") text = `Restarting Desk…`;
  else if (phase === "installed")
    text = `Desk ${version} is installed. Quit and reopen Desk to use it.`;
  else text = `Couldn't install Desk ${version}${error ? `: ${error}` : "."}`;

  return (
    <div className="pwa-update-toast" role="status" aria-live="polite">
      <Download size={16} />
      <span>{text}</span>
      {(phase === "available" || phase === "failed") && (
        <button
          type="button"
          className="pwa-update-reload"
          onClick={() => void installDesktopUpdate()}
        >
          {phase === "failed" ? "Try again" : "Update and restart"}
        </button>
      )}
      {!busy && (
        <button
          type="button"
          className="pwa-update-dismiss"
          onClick={dismissDesktopUpdate}
          aria-label={phase === "installed" ? "Close" : "Later"}
          title={phase === "installed" ? "Close" : "Later"}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
