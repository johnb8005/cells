import React from "react";
import {
  FileSpreadsheet,
  FileText,
  HardDrive,
  Moon,
  PenTool,
  Sparkles,
  Sun,
} from "lucide-react";
import { PWA_APPS, type PwaAppId } from "@desk/platform/pwa/apps";
import { themeStore } from "@desk/platform/theme/themeStore";
import { useTheme } from "@desk/platform/theme/useTheme";
import { APP_RELEASE, APP_VERSION } from "@desk/platform/version";
import "./Launcher.css";

// The home screen of the installed app (PWA window or desktop app): the apps,
// nothing to sell. The marketing landing page stays for the browser.

const ICONS: Partial<Record<PwaAppId, typeof FileSpreadsheet>> = {
  cells: FileSpreadsheet,
  letters: FileText,
  drawers: HardDrive,
  boards: PenTool,
};

const APPS = PWA_APPS.filter((app) => app.path !== "");

interface LauncherProps {
  onNavigate: (path: string) => void;
}

export function Launcher({ onNavigate }: LauncherProps) {
  const { resolvedTheme } = useTheme();

  return (
    <div className="launcher">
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

      <main className="launcher-main">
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
      </main>

      <footer className="launcher-footer">
        {APP_RELEASE} · {APP_VERSION}
      </footer>
    </div>
  );
}
