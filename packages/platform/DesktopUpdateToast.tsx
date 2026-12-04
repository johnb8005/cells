import React, { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { IS_DESKTOP } from "./desktop";
import {
  checkForDesktopUpdate,
  dismissDesktopUpdate,
  downloadDesktopUpdate,
  useDesktopUpdate,
} from "./desktopUpdate";
import { IN_SHELL } from "./shellHost";
import "./pwa/pwa.css";

/**
 * Desktop app only: checks once on launch whether a newer release is
 * deployed and, when there is one, offers its download. Mounted once, in
 * the window itself (not in each tab).
 */
export function DesktopUpdateToast() {
  const { available } = useDesktopUpdate();
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (IS_DESKTOP && !IN_SHELL) void checkForDesktopUpdate();
  }, []);

  if (!available) return null;

  return (
    <div className="pwa-update-toast" role="status" aria-live="polite">
      <Download size={16} />
      <span>
        {downloading
          ? `Install the downloaded Desk ${available.version}, then reopen Desk.`
          : `Desk ${available.version} is available.`}
      </span>
      {!downloading && (
        <button
          type="button"
          className="pwa-update-reload"
          onClick={() => {
            setDownloading(true);
            void downloadDesktopUpdate();
          }}
        >
          Download
        </button>
      )}
      <button
        type="button"
        className="pwa-update-dismiss"
        onClick={dismissDesktopUpdate}
        aria-label="Later"
        title="Later"
      >
        <X size={14} />
      </button>
    </div>
  );
}
