import React, { useEffect, useState } from "react";
import {
  BookOpen,
  BookUser,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Mail,
  MessageCircle,
  Moon,
  PenTool,
  Sparkles,
  StickyNote,
  Sun,
} from "lucide-react";
import { PWA_APPS, type PwaAppId } from "@desk/platform/pwa/apps";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { APP_RELEASE, APP_VERSION } from "@desk/platform/version";
import { IS_DESKTOP } from "@desk/platform/desktop";
import {
  FILE_APPS,
  fileNameOf,
  fileUrl,
  folderOf,
  onRecentFilesChange,
  openWindow,
  pickFilesToOpen,
  recentFiles,
  showError,
} from "@desk/platform/desktopFiles";
import "./Launcher.css";

// The home screen of the installed app (PWA window or desktop app): the apps,
// nothing to sell. The marketing landing page stays for the browser.

const ICONS: Partial<Record<PwaAppId, typeof FileSpreadsheet>> = {
  cells: FileSpreadsheet,
  letters: FileText,
  drawers: HardDrive,
  boards: PenTool,
  notes: StickyNote,
  calendar: CalendarDays,
  messages: MessageCircle,
  contacts: BookUser,
  mail: Mail,
  reader: BookOpen,
};

const APPS = PWA_APPS.filter((app) => app.path !== "");

/** How many recent files the desktop launcher lists. */
const RECENT_ON_LAUNCHER = 8;

/**
 * Desktop app: open files from disk, each in the app that reads it. The
 * first one opens in this window, the others in new windows.
 */
export async function openFiles(
  paths: string[],
  openUrls?: (urls: string[]) => void,
) {
  const unknown = paths.filter((p) => !fileUrl(p));
  if (unknown.length)
    await showError(
      `Desk can't open ${unknown.map((p) => `“${fileNameOf(p)}”`).join(", ")}. It opens spreadsheets (.xlsx, .csv) in Cells, documents (.docx, .txt) in Letter, Markdown (.md) in Notes, calendars (.ics) in Calendar, contacts (.vcf) in Contacts and PDFs in Reader.`,
    );
  const urls = paths.map(fileUrl).filter((u): u is string => !!u);
  // In the shell every file gets a tab
  if (openUrls) return void (urls.length && openUrls(urls));
  urls.slice(1).forEach((url) => void openWindow(url));
  if (urls[0]) window.location.assign(urls[0]);
}

function pickAndOpen(openUrls?: (urls: string[]) => void) {
  void pickFilesToOpen([
    {
      name: "Spreadsheets and documents",
      extensions: [
        ...FILE_APPS.cells.extensions,
        ...FILE_APPS.letter.extensions,
      ],
    },
    { name: "All files", extensions: ["*"] },
  ]).then((paths) => void (paths.length && openFiles(paths, openUrls)));
}

function RecentFiles({ openUrls }: { openUrls?: (urls: string[]) => void }) {
  const [recent, setRecent] = useState(() => recentFiles());
  useEffect(() => onRecentFilesChange(() => setRecent(recentFiles())), []);
  return (
    <section className="launcher-recent" aria-label="Recent files">
      <div className="launcher-recent-head">
        <h2>Recent files</h2>
        <button
          className="launcher-open-btn"
          onClick={() => pickAndOpen(openUrls)}
        >
          <FolderOpen size={16} /> Open file…
        </button>
      </div>
      {recent.length === 0 ? (
        <p className="launcher-recent-empty">
          Files you open or save in Cells and Letter show up here.
        </p>
      ) : (
        <ul>
          {recent.slice(0, RECENT_ON_LAUNCHER).map((f) => {
            const Icon = f.app === "cells" ? FileSpreadsheet : FileText;
            return (
              <li key={f.path}>
                <button
                  className="launcher-recent-file"
                  onClick={() => void openFiles([f.path], openUrls)}
                  title={f.path}
                >
                  <Icon size={18} className={`launcher-recent-icon ${f.app}`} />
                  <span className="launcher-recent-name">
                    {fileNameOf(f.path)}
                  </span>
                  <span className="launcher-recent-folder">
                    {folderOf(f.path)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface LauncherProps {
  onNavigate: (path: string) => void;
  /** In the Desk shell: open these addresses (files from disk) as tabs. */
  onOpenUrls?: (urls: string[]) => void;
  /** In the Desk shell, which has its own header: shown above the apps. */
  top?: React.ReactNode;
  /** In the Desk shell: shown under the apps (recently closed tabs). */
  children?: React.ReactNode;
}

export function Launcher({
  onNavigate,
  onOpenUrls,
  top,
  children,
}: LauncherProps) {
  const inShell = !!onOpenUrls;
  const { resolvedTheme } = useTheme();

  return (
    <div className={`launcher${inShell ? " launcher-in-shell" : ""}`}>
      {!inShell && (
        <header className="launcher-header">
          <div className="launcher-logo">
            <div className="launcher-logo-icon">
              <Sparkles size={18} />
            </div>
            <span>Desk</span>
          </div>
          <button
            className="launcher-theme-btn"
            onClick={() => themeStore.toggleTheme()}
            title="Toggle theme"
            aria-label="Toggle theme"
          >
            {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </header>
      )}

      <main className="launcher-main">
        {top}
        <ul className="launcher-grid">
          {APPS.map((app) => {
            const Icon = ICONS[app.id] ?? Sparkles;
            return (
              <li key={app.id}>
                <button
                  className="launcher-tile"
                  onClick={() => onNavigate(app.path)}
                >
                  <span
                    className="launcher-tile-icon"
                    style={{
                      background: `linear-gradient(135deg, ${app.gradient[0]}, ${app.gradient[1]})`,
                    }}
                  >
                    <Icon size={28} />
                  </span>
                  <span className="launcher-tile-name">{app.name}</span>
                  <span className="launcher-tile-desc">{app.description}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {IS_DESKTOP && <RecentFiles openUrls={onOpenUrls} />}
        {children}
      </main>

      <footer className="launcher-footer">
        Desk {APP_RELEASE} · {APP_VERSION}
      </footer>
    </div>
  );
}
