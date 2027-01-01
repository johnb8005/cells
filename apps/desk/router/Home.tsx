import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  BookUser,
  CalendarDays,
  Check,
  Code,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  HardDrive,
  Laptop,
  Mail,
  MessageCircle,
  Monitor,
  Moon,
  PenTool,
  Shield,
  Smartphone,
  StickyNote,
  Sun,
  TabletSmartphone,
  Terminal,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { DeskLogo } from "@desk/platform/pwa/DeskLogo";
import { getPwaApp, type PwaAppId } from "@desk/platform/pwa/apps";
import { themeStore } from "@desk/platform/theme/themeStore";
import { InstallButton } from "@desk/platform/pwa/PwaControls";
import { useTheme } from "@desk/platform/theme/useTheme";
import { APP_RELEASE, APP_VERSION } from "@desk/platform/version";
import {
  RELEASES_URL,
  detectPlatform,
  downloadsFor,
  type Download as DownloadEntry,
  type Platform,
} from "./downloads";
import "./Home.css";

const PREVIEW_ROWS = [
  ["Category", "Budget", "Spent", "Left"],
  ["Rent", "1,200", "1,200", "0"],
  ["Groceries", "450", "312", "138"],
  ["Transport", "120", "86", "34"],
  ["Total", "1,770", "1,598", "172"],
];

interface AppEntry {
  id: PwaAppId;
  path: string;
  icon: LucideIcon;
  kind: string;
  blurb: string;
  tags: string[];
}

const APPS: AppEntry[] = [
  {
    id: "cells",
    path: "/cells",
    icon: FileSpreadsheet,
    kind: "Spreadsheets",
    blurb:
      "400+ formulas, charts and conditional formatting, with Excel and CSV in and out.",
    tags: ["Excel & CSV", "Live formulas", "Charts"],
  },
  {
    id: "letters",
    path: "/docs",
    icon: FileText,
    kind: "Documents",
    blurb:
      "Rich documents with styles, tables, images and track changes. Opens and saves Word files.",
    tags: ["Word import/export", "Track changes", "Print-ready"],
  },
  {
    id: "boards",
    path: "/boards",
    icon: PenTool,
    kind: "Whiteboard",
    blurb:
      "An infinite canvas for diagrams, flowcharts and sketches, edited live together.",
    tags: ["Infinite canvas", "Live together", "Connectors"],
  },
  {
    id: "drawers",
    path: "/drawers",
    icon: HardDrive,
    kind: "Files",
    blurb:
      "Folders, search and quick previews for your files, with a trash that forgives.",
    tags: ["Quick preview", "Folder upload", "Trash & undo"],
  },
  {
    id: "notes",
    path: "/notes",
    icon: StickyNote,
    kind: "Notes",
    blurb:
      "Quick notes and bullet lists, kept on your device and exported as Markdown.",
    tags: ["Bullets", "Markdown", "Offline"],
  },
  {
    id: "calendar",
    path: "/calendar",
    icon: CalendarDays,
    kind: "Calendar",
    blurb:
      "Month, week and day views, encrypted in your vault. Imports .ics from any calendar.",
    tags: ["Repeating events", ".ics", "Vault sync"],
  },
  {
    id: "messages",
    path: "/messages",
    icon: MessageCircle,
    kind: "Chat",
    blurb:
      "One-to-one and small group chat with other Desk users, end-to-end encrypted.",
    tags: ["Live delivery", "Read receipts", "Invite links"],
  },
  {
    id: "contacts",
    path: "/contacts",
    icon: BookUser,
    kind: "Address book",
    blurb:
      "Your contacts and each person's public keys, encrypted in your vault.",
    tags: ["vCard 3 & 4", "Public keys", "Vault sync"],
  },
  {
    id: "mail",
    path: "/mail",
    icon: Mail,
    kind: "Email",
    blurb:
      "Email on your own address, sealed in your vault. Search and spam filtering run on your device.",
    tags: ["Sealed inbox", "Private search", "Learns your spam"],
  },
  {
    id: "reader",
    path: "/reader",
    icon: BookOpen,
    kind: "PDF reader",
    blurb:
      "Read PDFs from your device, Drawers or your vault, with thumbnails, contents and search.",
    tags: ["Search", "Contents", "Print"],
  },
];

/** The apps in the order the page groups them: what you make, what you keep, who you talk to */
const APP_GROUPS: { title: string; blurb: string; ids: PwaAppId[] }[] = [
  {
    title: "Create",
    blurb: "Sheets, documents, boards and notes for the work itself.",
    ids: ["cells", "letters", "boards", "notes"],
  },
  {
    title: "Organize",
    blurb: "Your files, PDFs and days, in one place.",
    ids: ["drawers", "reader", "calendar"],
  },
  {
    title: "Connect",
    blurb: "Chat, mail and the people behind them, end-to-end encrypted.",
    ids: ["messages", "mail", "contacts"],
  },
];

const APP_BY_ID = new Map(APPS.map((app) => [app.id, app]));

const ORDERED_APPS = APP_GROUPS.flatMap((group) =>
  group.ids.flatMap((id) => APP_BY_ID.get(id) ?? []),
);

const NUMBER_WORDS = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
];
const APP_COUNT = NUMBER_WORDS[APPS.length] ?? String(APPS.length);

const FEATURES = [
  {
    icon: Shield,
    title: "Private by design",
    text: "Your work stays on your device or in your own end-to-end encrypted vault. No telemetry, no tracking.",
  },
  {
    icon: Zap,
    title: "Fast where it counts",
    text: "Everything runs on your device, and a WebAssembly engine calculates spreadsheets at native speed.",
  },
  {
    icon: Globe,
    title: "Works offline",
    text: "Everything works without a connection. Sync when you're ready, on your terms.",
  },
  {
    icon: Code,
    title: "Yours to keep",
    text: "Excel, Word, Markdown, vCard and .ics in and out. No lock-in, no data held hostage.",
  },
];

const PLATFORM_ICONS: Record<Platform, LucideIcon> = {
  android: Smartphone,
  ios: TabletSmartphone,
  linux: Terminal,
  macos: Laptop,
  windows: Monitor,
};

interface HomeProps {
  onNavigate: (path: string) => void;
}

function useVisitorPlatform(): Platform | null {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useEffect(() => {
    setPlatform(
      detectPlatform(
        navigator as Navigator & { userAgentData?: { platform?: string } },
      ),
    );
  }, []);
  return platform;
}

function AppIcon({
  id,
  icon: Icon,
  size = 22,
}: {
  id: PwaAppId;
  icon: LucideIcon;
  size?: number;
}) {
  const [from, to] = getPwaApp(id).gradient;
  return (
    <span
      className="app-icon"
      style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      <Icon size={size} strokeWidth={2} />
    </span>
  );
}

function AppCard({
  app,
  onNavigate,
}: {
  app: AppEntry;
  onNavigate: (path: string) => void;
}) {
  const pwa = getPwaApp(app.id);
  return (
    <button
      className="app-card"
      style={{ "--app-tint": pwa.gradient[0] } as React.CSSProperties}
      onClick={() => onNavigate(app.path)}
    >
      <div className="app-card-head">
        <AppIcon id={app.id} icon={app.icon} />
        <div>
          <h3>{pwa.name}</h3>
          <span className="app-card-kind">{app.kind}</span>
        </div>
        <ArrowRight className="app-card-arrow" size={18} />
      </div>
      <p>{app.blurb}</p>
      <ul className="app-card-tags">
        {app.tags.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </button>
  );
}

/** The big hero button: the build for the visitor's own system */
function PrimaryDownload({ entry }: { entry: DownloadEntry | null }) {
  if (!entry) {
    return (
      <a href="#download" className="btn btn-primary btn-lg">
        <Download size={18} />
        Download Desk
      </a>
    );
  }
  const Icon = PLATFORM_ICONS[entry.platform];
  if (!entry.href) {
    return (
      <a
        href="#download"
        className="btn btn-primary btn-lg is-placeholder"
        title={`The ${entry.os} app is not available yet`}
      >
        <Icon size={18} />
        <span className="btn-stack">
          <span>Desk for {entry.os}</span>
          <small>Coming soon</small>
        </span>
      </a>
    );
  }
  return (
    <a href={entry.href} className="btn btn-primary btn-lg" download>
      <Download size={18} />
      <span className="btn-stack">
        <span>Download for {entry.os}</span>
        <small>
          {entry.detail}
          {APP_RELEASE !== "dev" && ` · ${APP_RELEASE}`}
        </small>
      </span>
    </a>
  );
}

function DownloadCard({
  entry,
  mine,
}: {
  entry: DownloadEntry;
  mine: boolean;
}) {
  const Icon = PLATFORM_ICONS[entry.platform];
  const body = (
    <>
      <div className="dl-card-top">
        <span className="dl-card-icon">
          <Icon size={22} />
        </span>
        {mine && <span className="dl-badge dl-badge-mine">Your device</span>}
        {!entry.href && <span className="dl-badge">Coming soon</span>}
      </div>
      <h3>{entry.os}</h3>
      <p>
        {entry.label} · {entry.detail}
      </p>
      <span className="dl-card-action">
        {entry.href ? (
          <>
            Download <Download size={15} />
          </>
        ) : (
          "Not available yet"
        )}
      </span>
    </>
  );
  const className = `dl-card${mine ? " is-mine" : ""}${entry.href ? "" : " is-placeholder"}`;
  return entry.href ? (
    <a className={className} href={entry.href} download>
      {body}
    </a>
  ) : (
    <div className={className} aria-disabled="true">
      {body}
    </div>
  );
}

export function Home({ onNavigate }: HomeProps) {
  const { resolvedTheme } = useTheme();
  const platform = useVisitorPlatform();
  const downloads = useMemo(() => downloadsFor(APP_RELEASE), []);
  const mine = downloads.find((d) => d.platform === platform) ?? null;
  const others = downloads.filter((d) => d !== mine);

  return (
    <div className="home">
      <div className="home-bg" aria-hidden="true">
        <div className="home-bg-orb home-bg-orb-a" />
        <div className="home-bg-orb home-bg-orb-b" />
        <div className="home-bg-grid" />
      </div>

      <header className="home-header">
        <a className="home-logo" href="#top" aria-label="Desk home">
          <DeskLogo size={30} />
          <span>Desk</span>
        </a>
        <nav className="home-nav">
          <a href="#apps" className="home-nav-link">
            Apps
          </a>
          <a href="#why" className="home-nav-link">
            Why Desk
          </a>
          <a href="#download" className="home-nav-link">
            Download
          </a>
          <InstallButton appId="desk" variant="header" />
          <button
            className="home-theme-btn"
            onClick={() => themeStore.toggleTheme()}
            title="Toggle theme"
            aria-label="Toggle theme"
          >
            {resolvedTheme === "light" ? <Moon size={18} /> : <Sun size={18} />}
          </button>
        </nav>
      </header>

      <main id="top">
        {/* Hero */}
        <section className="hero">
          <div className="hero-copy">
            <div className="hero-eyebrow">
              <span className="hero-eyebrow-dot" />
              {APP_COUNT} apps · one private desk
            </div>
            <h1>
              Your whole desk.
              <br />
              <span className="hero-accent">Private by default.</span>
            </h1>
            <p className="hero-subtitle">
              Spreadsheets, documents, whiteboards, notes, files, PDFs,
              calendar, chat, mail and contacts. They live on your device or in
              your own encrypted vault. No sign-up, no subscription.
            </p>
            <div className="hero-cta">
              <PrimaryDownload entry={mine} />
              <button
                className="btn btn-ghost btn-lg"
                onClick={() => onNavigate("/apps")}
              >
                Open in your browser
                <ArrowRight size={18} />
              </button>
            </div>
            <p className="hero-other">
              Also for{" "}
              {others.map((d, i) => (
                <React.Fragment key={d.platform}>
                  {i > 0 && (i === others.length - 1 ? " and " : ", ")}
                  {d.href ? (
                    <a href={d.href} download>
                      {d.os}
                    </a>
                  ) : (
                    <a href="#download" className="is-soon">
                      {d.os} <em>(soon)</em>
                    </a>
                  )}
                </React.Fragment>
              ))}
              .
            </p>
            <ul className="hero-trust">
              <li>
                <Check size={14} /> No account needed
              </li>
              <li>
                <Check size={14} /> Works offline
              </li>
              <li>
                <Check size={14} /> End-to-end encrypted sync
              </li>
            </ul>
          </div>

          {/* A desktop window with Cells and a phone with the app grid */}
          <div className="hero-visual" aria-hidden="true">
            <div className="mock-window">
              <div className="mock-chrome">
                <span />
                <span />
                <span />
                <div className="mock-title">Monthly budget — Cells</div>
              </div>
              <div className="mock-formula">
                <span className="mock-ref">D5</span>
                <span className="mock-fx">=SUM(D2:D4)</span>
              </div>
              <table className="mock-grid">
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
              <div className="mock-bars">
                {[62, 38, 74, 50, 88, 44].map((h, i) => (
                  <span key={i} style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
            <div className="mock-phone">
              <div className="mock-phone-notch" />
              <div className="mock-phone-head">
                <DeskLogo size={18} />
                <span>Desk</span>
              </div>
              <div className="mock-phone-grid">
                {ORDERED_APPS.map((app) => (
                  <div key={app.id} className="mock-phone-app">
                    <AppIcon id={app.id} icon={app.icon} size={16} />
                    <span>{getPwaApp(app.id).shortName}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Apps, grouped */}
        <section id="apps" className="home-section">
          <div className="section-header">
            <span className="section-kicker">The apps</span>
            <h2>{APP_COUNT} apps, one desk</h2>
            <p>
              Pick a tool and start. They share one vault, so your files,
              contacts and keys follow you from app to app.
            </p>
          </div>
          <div className="app-groups">
            {APP_GROUPS.map((group) => (
              <div key={group.title} className="app-group">
                <div className="app-group-head">
                  <h3>{group.title}</h3>
                  <p>{group.blurb}</p>
                </div>
                <div
                  className="apps-grid"
                  data-cols={group.ids.length}
                  style={{ "--cols": group.ids.length } as React.CSSProperties}
                >
                  {group.ids.map((id) => {
                    const app = APP_BY_ID.get(id);
                    return app ? (
                      <AppCard key={id} app={app} onNavigate={onNavigate} />
                    ) : null;
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Why */}
        <section id="why" className="home-section">
          <div className="section-header">
            <span className="section-kicker">Why Desk</span>
            <h2>Built for people who value ownership</h2>
          </div>
          <div className="features-grid">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="feature-card">
                <span className="feature-icon">
                  <Icon size={20} />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Downloads */}
        <section id="download" className="home-section">
          <div className="section-header">
            <span className="section-kicker">Download</span>
            <h2>Take Desk everywhere</h2>
            <p>
              Native apps for your phone and computer, or install it straight
              from the browser.
            </p>
          </div>
          <div className="dl-grid">
            {downloads.map((d) => (
              <DownloadCard key={d.platform} entry={d} mine={d === mine} />
            ))}
            <button
              className="dl-card dl-card-web"
              onClick={() => onNavigate("/apps")}
            >
              <div className="dl-card-top">
                <span className="dl-card-icon">
                  <Globe size={22} />
                </span>
                <span className="dl-badge dl-badge-ready">Ready now</span>
              </div>
              <h3>Web</h3>
              <p>Any modern browser · installable</p>
              <span className="dl-card-action">
                Open Desk <ArrowRight size={15} />
              </span>
            </button>
          </div>
          <p className="dl-note">
            Looking for an older version?{" "}
            <a href={RELEASES_URL} target="_blank" rel="noreferrer">
              See all releases
            </a>
            .
          </p>
        </section>

        {/* Closing call to action */}
        <section className="home-section">
          <div className="cta-band">
            <div className="cta-band-mark" aria-hidden="true">
              <DeskLogo size={56} />
            </div>
            <h2>Your desk is ready when you are.</h2>
            <p>No account, nothing to set up. Open it and start working.</p>
            <div className="cta-band-actions">
              <button
                className="btn btn-light btn-lg"
                onClick={() => onNavigate("/apps")}
              >
                Open Desk
                <ArrowRight size={18} />
              </button>
              <a href="#download" className="btn btn-outline-light btn-lg">
                <Download size={18} />
                Get the apps
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="home-logo">
              <DeskLogo size={26} />
              <span>Desk</span>
            </div>
            <p>Productivity without compromise.</p>
          </div>
          <div className="footer-links">
            <a href="#apps">Apps</a>
            <a href="#why">Why Desk</a>
            <a href="#download">Download</a>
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
