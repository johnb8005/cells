import React from "react";
import {
  BookOpen,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  StickyNote,
} from "lucide-react";
import { openWith } from "./drawersActions";
import { openWithApp } from "./drawersUtils";
import type { DriveFile } from "./types";

const APPS = {
  cells: { label: "Open with Cells", Icon: FileSpreadsheet },
  letter: { label: "Open with Letter", Icon: FileText },
  notes: { label: "Open with Notes", Icon: StickyNote },
  calendar: { label: "Open with Calendar", Icon: CalendarDays },
  reader: { label: "Open with Reader", Icon: BookOpen },
} as const;

/** "Open with Cells" / "Letter" / "Notes" / "Calendar" / "Reader", or nothing for other files. */
export function OpenWithButton({
  file,
  className,
  role,
  hideLabelOnMobile,
  onBeforeOpen,
  shortcut,
}: {
  file: DriveFile;
  className?: string;
  role?: string;
  hideLabelOnMobile?: boolean;
  onBeforeOpen?: () => void;
  /** The key that does the same, shown in menus. */
  shortcut?: string;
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
      {shortcut && <kbd>{shortcut}</kbd>}
    </button>
  );
}
