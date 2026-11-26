import React, { useEffect, useState } from "react";
import {
  BookUser,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  HardDrive,
  PenTool,
  StickyNote,
  MessageCircle,
  Mail,
  Moon,
  Sun,
  Shield,
  Zap,
  Globe,
  Code,
  ArrowRight,
  Check,
} from "lucide-react";
import { DeskLogo } from "@desk/platform/pwa/DeskLogo";
import { themeStore } from "@desk/platform/theme/themeStore";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { useTheme } from "@desk/platform/theme/useTheme";
import "./Home.css";
import { APP_RELEASE, APP_VERSION } from "@desk/platform/version";

const PREVIEW_ROWS = [
  ["Category", "Budget", "Spent", "Left"],
  ["Rent", "1,200", "1,200", "0"],
  ["Groceries", "450", "312", "138"],
  ["Transport", "120", "86", "34"],
  ["Total", "1,770", "1,598", "172"],
];

interface HomeProps {
  onNavigate: (path: string) => void;
}

export function Home({ onNavigate }: HomeProps) {
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const toggleTheme = () => {
    themeStore.toggleTheme();
  };

  return (
    <div className="home">
      {/* Animated background */}
      <div className="home-bg">
        <div className="home-bg-gradient" />
        <div className="home-bg-grid" />
      </div>

      {/* Header */}
      <header className="home-header">
        <div className="home-logo">
          <DeskLogo size={32} />
          <span>Desk</span>
        </div>
        <nav className="home-nav">
          <a href="#apps" className="home-nav-link">
            Apps
          </a>
          <a href="#features" className="home-nav-link">
            Features
          </a>
          <InstallButton appId="desk" variant="header" />
          <button
            className="home-theme-btn"
            onClick={toggleTheme}
            title="Toggle theme"
          >
            {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </nav>
      </header>

      {/* Hero */}
      <section className={`home-hero ${mounted ? "mounted" : ""}`}>
        <div className="hero-badge">
          <span className="hero-badge-dot" />
          Privacy-First
        </div>
        <h1>
          Your productivity.
          <br />
          <span className="hero-gradient">Your rules.</span>
        </h1>
        <p className="hero-subtitle">
          Spreadsheets, documents, files, whiteboards, notes and a calendar that
          live on your device. No account, no cloud lock-in, no subscription.
        </p>
        <div className="hero-cta">
          <button className="btn-primary" onClick={() => onNavigate("/cells")}>
            Open Cells
            <ArrowRight size={18} />
          </button>
          <a href="#apps" className="btn-secondary">
            Explore all apps
          </a>
        </div>
        <ul className="hero-trust">
          <li>
            <Check size={14} /> No sign-up
          </li>
          <li>
            <Check size={14} /> Works offline
          </li>
          <li>
            <Check size={14} /> Export to Excel anytime
          </li>
        </ul>

        {/* Product preview: a static mock of Cells so visitors see the app */}
        <button
          className="hero-preview"
          onClick={() => onNavigate("/cells")}
          aria-label="Open Cells"
        >
          <div className="hero-preview-chrome">
            <span />
            <span />
            <span />
            <div className="hero-preview-title">Monthly budget</div>
          </div>
          <div className="hero-preview-formula">
            <span className="hero-preview-ref">D5</span>
            <span className="hero-preview-fx">=SUM(D2:D4)</span>
          </div>
          <table className="hero-preview-grid">
            <thead>
              <tr>
                <th />
                <th>A</th>
                <th>B</th>
                <th>C</th>
                <th>D</th>
              </tr>
            </thead>
            <tbody>
              {PREVIEW_ROWS.map((row, i) => (
                <tr key={i}>
                  <th>{i + 1}</th>
                  {row.map((cell, j) => (
                    <td
                      key={j}
                      className={
                        i === 4 && j === 3
                          ? "is-active"
                          : i === 0 || i === 4
                            ? "is-header"
                            : undefined
                      }
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </button>
      </section>

      {/* Apps */}
      <section id="apps" className={`home-apps ${mounted ? "mounted" : ""}`}>
        <div className="section-header">
          <h2>Nine apps, one desk</h2>
          <p>Pick a tool. Everything stays on your device.</p>
        </div>

        <div className="apps-grid">
          <button
            className="app-card app-card-cells"
            onClick={() => onNavigate("/cells")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <FileSpreadsheet size={28} />
                </div>
                <span className="app-card-badge">Spreadsheets</span>
              </div>
              <h3>Cells</h3>
              <p>
                Full-featured spreadsheets with 400+ formulas, charts, and Excel
                import/export.
              </p>
              <ul className="app-card-features">
                <li>Excel & CSV compatible</li>
                <li>Real-time formulas</li>
                <li>Charts & visualizations</li>
              </ul>
              <div className="app-card-action">
                Open Cells
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-letters"
            onClick={() => onNavigate("/docs")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <FileText size={28} />
                </div>
                <span className="app-card-badge">Documents</span>
              </div>
              <h3>Letters</h3>
              <p>
                Beautiful markdown editor with live preview, DOCX export, and
                distraction-free writing.
              </p>
              <ul className="app-card-features">
                <li>Markdown native</li>
                <li>Word import/export</li>
                <li>Focus mode</li>
              </ul>
              <div className="app-card-action">
                Open Letters
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-drawers"
            onClick={() => onNavigate("/drawers")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <HardDrive size={28} />
                </div>
                <span className="app-card-badge">Storage</span>
              </div>
              <h3>Drawers</h3>
              <p>
                Organize your files locally with folders, search, and quick
                preview. Your files, your device.
              </p>
              <ul className="app-card-features">
                <li>File organization</li>
                <li>Quick preview</li>
                <li>Local-first storage</li>
              </ul>
              <div className="app-card-action">
                Open Drawers
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-boards"
            onClick={() => onNavigate("/boards")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <PenTool size={28} />
                </div>
                <span className="app-card-badge">Whiteboard</span>
              </div>
              <h3>Boards</h3>
              <p>
                Infinite canvas for diagrams, flowcharts, and visual
                collaboration. Think and create freely.
              </p>
              <ul className="app-card-features">
                <li>Infinite canvas</li>
                <li>Real-time collaboration</li>
                <li>Shapes & connectors</li>
              </ul>
              <div className="app-card-action">
                Open Boards
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-notes"
            onClick={() => onNavigate("/notes")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <StickyNote size={28} />
                </div>
                <span className="app-card-badge">Notes</span>
              </div>
              <h3>Notes</h3>
              <p>
                Quick notes and bullet lists with a title, kept on your device
                and exported as Markdown.
              </p>
              <ul className="app-card-features">
                <li>Plain text or bullets</li>
                <li>Markdown export</li>
                <li>Works offline</li>
              </ul>
              <div className="app-card-action">
                Open Notes
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-calendar"
            onClick={() => onNavigate("/calendar")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <CalendarDays size={28} />
                </div>
                <span className="app-card-badge">Calendar</span>
              </div>
              <h3>Calendar</h3>
              <p>
                Month, week and day views, end-to-end encrypted in your vault.
                Import .ics files from Google, Outlook or Apple Calendar.
              </p>
              <ul className="app-card-features">
                <li>Month, week and day</li>
                <li>.ics import/export</li>
                <li>Synced through your vault</li>
              </ul>
              <div className="app-card-action">
                Open Calendar
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-messages"
            onClick={() => onNavigate("/messages")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <MessageCircle size={28} />
                </div>
                <span className="app-card-badge">Messages</span>
              </div>
              <h3>Messages</h3>
              <p>
                Chat one to one or in small groups with other Desk users,
                end-to-end encrypted through your ZK Store vault.
              </p>
              <ul className="app-card-features">
                <li>Delivered live</li>
                <li>Read receipts</li>
                <li>Invite by link</li>
              </ul>
              <div className="app-card-action">
                Open Messages
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-contacts"
            onClick={() => onNavigate("/contacts")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <BookUser size={28} />
                </div>
                <span className="app-card-badge">Contacts</span>
              </div>
              <h3>Contacts</h3>
              <p>
                Your address book and each person's public keys, end-to-end
                encrypted in your vault. Import and export vCard (.vcf).
              </p>
              <ul className="app-card-features">
                <li>vCard 3.0 and 4.0</li>
                <li>Public keys per contact</li>
                <li>Synced through your vault</li>
              </ul>
              <div className="app-card-action">
                Open Contacts
                <ArrowRight size={16} />
              </div>
            </div>
          </button>

          <button
            className="app-card app-card-mail"
            onClick={() => onNavigate("/mail")}
          >
            <div className="app-card-glow" />
            <div className="app-card-inner">
              <div className="app-card-header">
                <div className="app-card-icon">
                  <Mail size={28} />
                </div>
                <span className="app-card-badge">Mail</span>
              </div>
              <h3>Mail</h3>
              <p>
                Email on your own address, kept end-to-end encrypted in your ZK
                Store vault. Search and spam filtering run on your device.
              </p>
              <ul className="app-card-features">
                <li>Sealed inbox</li>
                <li>Private search</li>
                <li>Learns your spam</li>
              </ul>
              <div className="app-card-action">
                Open Mail
                <ArrowRight size={16} />
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Features */}
      <section
        id="features"
        className={`home-features ${mounted ? "mounted" : ""}`}
      >
        <div className="section-header">
          <h2>Why Desk?</h2>
          <p>Built for people who value ownership</p>
        </div>

        <div className="features-grid">
          <div className="feature-card">
            <div className="feature-icon">
              <Shield size={24} />
            </div>
            <h3>Privacy by Design</h3>
            <p>
              Your data never leaves your device unless you want it to. No
              telemetry, no tracking.
            </p>
          </div>

          <div className="feature-card">
            <div className="feature-icon">
              <Zap size={24} />
            </div>
            <h3>Instant Performance</h3>
            <p>
              WebAssembly-powered engine for spreadsheet calculations at native
              speed.
            </p>
          </div>

          <div className="feature-card">
            <div className="feature-icon">
              <Globe size={24} />
            </div>
            <h3>Works Offline</h3>
            <p>
              Full functionality without internet. Sync when you're ready, on
              your terms.
            </p>
          </div>

          <div className="feature-card">
            <div className="feature-icon">
              <Code size={24} />
            </div>
            <h3>Full Control</h3>
            <p>
              Export your data anytime. No vendor lock-in, no data hostage
              situations.
            </p>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="home-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="home-logo">
              <DeskLogo size={28} />
              <span>Desk</span>
            </div>
            <p>Productivity without compromise.</p>
          </div>
          <div className="footer-links">
            <a href="#apps">Apps</a>
            <a href="#features">Features</a>
            <button
              className="footer-link-btn"
              onClick={() => onNavigate("/terms")}
            >
              Terms
            </button>
          </div>
        </div>
        <div className="footer-bottom">
          <p>Built for the open web. No cookies, no tracking.</p>
          <p className="footer-version">
            {APP_RELEASE === "dev" ? (
              "Version: dev build"
            ) : (
              <>
                Version{" "}
                <a
                  href={`https://github.com/johnb8005/cells/releases/tag/${APP_RELEASE}`}
                  target="_blank"
                  rel="noreferrer"
                  title="View this release"
                >
                  {APP_RELEASE}
                </a>
                {" · "}
                <a
                  href={`https://github.com/johnb8005/cells/commit/${APP_VERSION}`}
                  target="_blank"
                  rel="noreferrer"
                  title="View this build's commit"
                >
                  {APP_VERSION}
                </a>
              </>
            )}
          </p>
        </div>
      </footer>
    </div>
  );
}
