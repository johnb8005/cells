import React, { useEffect, useState } from "react";
import { FilePlus, FolderOpen, Printer, Save, X } from "lucide-react";
import { printDialog } from "./PrintDialog";
import {
  closeWindow,
  fileNameOf,
  folderOf,
  onRecentFilesChange,
  recentFiles,
} from "@desk/platform/desktopFiles";
import * as desktopFile from "../desktopFile";

const isMac =
  typeof navigator !== "undefined" && /mac/i.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl+";
const SHIFT = isMac ? "⇧" : "Shift+";

/** How many recent files the File menu lists. */
const RECENT_IN_MENU = 6;

interface Props {
  /** Close the menu */
  onDone: () => void;
  itemStyle: React.CSSProperties;
  dividerStyle: React.CSSProperties;
  shortcutStyle: React.CSSProperties;
}

/** The File menu of the desktop app: files on disk instead of import/export. */
export function DesktopFileMenu({
  onDone,
  itemStyle,
  dividerStyle,
  shortcutStyle,
}: Props) {
  const [recent, setRecent] = useState(() => recentFiles("cells"));
  useEffect(
    () => onRecentFilesChange(() => setRecent(recentFiles("cells"))),
    [],
  );

  const item = (
    label: string,
    icon: React.ReactNode,
    onSelect: () => void,
    shortcut?: string,
    title?: string,
  ) => (
    <button
      key={`${label}|${title ?? ""}`}
      className="desk-file-item"
      style={itemStyle}
      title={title}
      onClick={() => {
        onDone();
        onSelect();
      }}
    >
      {icon}
      <span
        style={{
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {label}
      </span>
      {shortcut && <span style={shortcutStyle}>{shortcut}</span>}
    </button>
  );

  const current = desktopFile.filePath();
  const others = recent
    .filter((f) => f.path !== current)
    .slice(0, RECENT_IN_MENU);

  return (
    <>
      {item(
        "New workbook",
        <FilePlus size={18} />,
        desktopFile.newWorkbook,
        `${MOD}N`,
      )}
      {item(
        "Open…",
        <FolderOpen size={18} />,
        () => void desktopFile.openFiles(),
        `${MOD}O`,
      )}
      {others.length > 0 && (
        <>
          <div
            style={{
              ...shortcutStyle,
              marginLeft: 0,
              padding: "6px 16px 2px",
            }}
          >
            Recent
          </div>
          {others.map((f) =>
            item(
              fileNameOf(f.path),
              <span style={{ width: 18 }} />,
              () => desktopFile.openPath(f.path),
              undefined,
              folderOf(f.path),
            ),
          )}
        </>
      )}
      <div style={dividerStyle} />
      {item(
        "Save",
        <Save size={18} />,
        () => void desktopFile.save(),
        `${MOD}S`,
      )}
      {item(
        "Save As…",
        <span style={{ width: 18 }} />,
        () => void desktopFile.saveAs(),
        `${MOD}${SHIFT}S`,
      )}
      <div style={dividerStyle} />
      {item(
        "Print…",
        <Printer size={18} />,
        () => printDialog.show(),
        `${MOD}P`,
      )}
      <div style={dividerStyle} />
      {item(
        "Close window",
        <X size={18} />,
        () => void closeWindow(),
        `${MOD}W`,
      )}
    </>
  );
}
