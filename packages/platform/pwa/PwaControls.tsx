import React, { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Share, X } from "lucide-react";
import { getPwaApp, type PwaAppId } from "./apps";
import { applyUpdate, dismissUpdate, promptInstall, usePwa } from "./client";
import "./pwa.css";

interface InstallButtonProps {
  appId: PwaAppId;
  variant?: "status" | "header";
}

// "Install Cells" etc. Only shown when the browser offers to install the app
// on screen, or on iOS where it explains Add to Home Screen.
export function InstallButton({
  appId,
  variant = "status",
}: InstallButtonProps) {
  const { installPrompt, iosInstallHint, standalone } = usePwa();
  const [showHint, setShowHint] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const app = getPwaApp(appId);

  useEffect(() => {
    if (!showHint) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setShowHint(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [showHint]);

  const canPrompt = installPrompt?.appId === appId;
  if (standalone || (!canPrompt && !iosInstallHint)) return null;

  return (
    <div className="pwa-install" ref={ref}>
      <button
        type="button"
        className={`pwa-install-btn pwa-install-${variant}`}
        onClick={() => (canPrompt ? promptInstall() : setShowHint(!showHint))}
        title={`Install ${app.name} as an app`}
      >
        <Download size={variant === "header" ? 16 : 12} />
        <span>
          Install<span className="pwa-install-app"> {app.name}</span>
        </span>
      </button>
      {showHint && (
        <div
          className={`pwa-install-hint pwa-install-hint-${variant}`}
          role="dialog"
        >
          To install {app.name}, tap{" "}
          <span className="pwa-install-share">
            <Share size={13} aria-label="Share" />
          </span>{" "}
          then <strong>Add to Home Screen</strong>.
        </div>
      )}
    </div>
  );
}

export function UpdateToast() {
  const { updateReady } = usePwa();
  if (!updateReady) return null;
  return (
    <div className="pwa-update-toast" role="status">
      <RefreshCw size={16} />
      <span>A new version of Desk is ready.</span>
      <button type="button" className="pwa-update-reload" onClick={applyUpdate}>
        Reload
      </button>
      <button
        type="button"
        className="pwa-update-dismiss"
        onClick={dismissUpdate}
        aria-label="Later"
        title="Later"
      >
        <X size={14} />
      </button>
    </div>
  );
}
