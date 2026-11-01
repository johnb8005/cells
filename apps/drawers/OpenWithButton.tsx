import React from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { openWith } from "./drawersActions";
import { openWithApp } from "./drawersUtils";
import type { DriveFile } from "./types";

const APPS = {
  cells: { label: "Open with Cells", Icon: FileSpreadsheet },
  letter: { label: "Open with Letter", Icon: FileText },
} as const;

/** "Open with Cells" / "Open with Letter", or nothing for other files. */
export function OpenWithButton({
  file,
  className,
  role,
  hideLabelOnMobile,
  onBeforeOpen,
}: {
  file: DriveFile;
  className?: string;
  role?: string;
  hideLabelOnMobile?: boolean;
  onBeforeOpen?: () => void;
}) {
  const app = openWithApp(file);
  if (!app) return null;
  const { label, Icon } = APPS[app];
  return (
    <button
      role={role}
      className={className}
      onClick={() => {
        onBeforeOpen?.();
        openWith(file);
      }}
    >
      <Icon size={16} aria-hidden />
      {hideLabelOnMobile ? (
        <span className="dr-hide-mobile">{label}</span>
      ) : (
        label
      )}
    </button>
  );
}
