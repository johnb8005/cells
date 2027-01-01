// Each Desk app is its own installable PWA: same origin and service worker,
// one web manifest per app with its own name, colours, icons and start page.

export type PwaAppId =
  | "desk"
  | "cells"
  | "letters"
  | "boards"
  | "drawers"
  | "notes"
  | "calendar"
  | "messages"
  | "contacts"
  | "mail"
  | "reader";

export interface PwaApp {
  id: PwaAppId;
  name: string;
  shortName: string;
  description: string;
  // Route relative to the deployment base ("" is the Desk home)
  path:
    | ""
    | "/cells"
    | "/docs"
    | "/boards"
    | "/drawers"
    | "/notes"
    | "/calendar"
    | "/messages"
    | "/contacts"
    | "/mail"
    | "/reader";
  themeColor: string;
  backgroundColor: string;
  // Icon background, top-left to bottom-right
  gradient: [string, string];
}

// Ordered most specific first; the Desk home matches everything else
export const PWA_APPS: PwaApp[] = [
  {
    id: "cells",
    name: "Cells",
    shortName: "Cells",
    description: "Spreadsheets with formulas, charts and Excel import/export",
    path: "/cells",
    themeColor: "#217346",
    backgroundColor: "#ffffff",
    gradient: ["#2a8a55", "#1b5e39"],
  },
  {
    id: "letters",
    name: "Letters",
    shortName: "Letters",
    description: "Rich documents with Word import/export",
    path: "/docs",
    themeColor: "#7c3aed",
    backgroundColor: "#ffffff",
    gradient: ["#8b5cf6", "#6d28d9"],
  },
  {
    id: "boards",
    name: "Boards",
    shortName: "Boards",
    description: "Infinite whiteboards for sketches and diagrams",
    path: "/boards",
    themeColor: "#4b5563",
    backgroundColor: "#ffffff",
    gradient: ["#6b7280", "#374151"],
  },
  {
    id: "drawers",
    name: "Drawers",
    shortName: "Drawers",
    description: "Files and folders stored on your device",
    path: "/drawers",
    themeColor: "#d97706",
    backgroundColor: "#ffffff",
    gradient: ["#f59e0b", "#d97706"],
  },
  {
    id: "notes",
    name: "Notes",
    shortName: "Notes",
    description: "Quick notes and bullet lists",
    path: "/notes",
    themeColor: "#0f766e",
    backgroundColor: "#ffffff",
    gradient: ["#14b8a6", "#0f766e"],
  },
  {
    id: "calendar",
    name: "Calendar",
    shortName: "Calendar",
    description: "Month and week calendar with .ics import/export",
    path: "/calendar",
    themeColor: "#e11d48",
    backgroundColor: "#ffffff",
    gradient: ["#f43f5e", "#be123c"],
  },
  {
    id: "messages",
    name: "Messages",
    shortName: "Messages",
    description: "End-to-end encrypted chats between Desk users",
    path: "/messages",
    themeColor: "#0369a1",
    backgroundColor: "#ffffff",
    gradient: ["#0ea5e9", "#0369a1"],
  },
  {
    id: "contacts",
    name: "Contacts",
    shortName: "Contacts",
    description: "Contacts and their public keys, with vCard import/export",
    path: "/contacts",
    themeColor: "#4338ca",
    backgroundColor: "#ffffff",
    gradient: ["#6366f1", "#4338ca"],
  },
  {
    id: "mail",
    name: "Mail",
    shortName: "Mail",
    description: "Email, end-to-end encrypted in your ZK Store vault",
    path: "/mail",
    themeColor: "#a21caf",
    backgroundColor: "#ffffff",
    gradient: ["#d946ef", "#a21caf"],
  },
  {
    id: "reader",
    name: "Reader",
    shortName: "Reader",
    description: "Read PDFs: pages, thumbnails, contents, search and print",
    path: "/reader",
    themeColor: "#b91c1c",
    backgroundColor: "#ffffff",
    gradient: ["#ef4444", "#b91c1c"],
  },
  {
    id: "desk",
    name: "Desk",
    shortName: "Desk",
    description:
      "Spreadsheets, documents, files, whiteboards, notes, a calendar, messages, contacts, mail and a PDF reader on your device",
    path: "",
    themeColor: "#1a73e8",
    backgroundColor: "#ffffff",
    gradient: ["#1a73e8", "#8b5cf6"],
  },
];

export function getPwaApp(id: PwaAppId): PwaApp {
  return PWA_APPS.find((app) => app.id === id)!;
}

// routePath is the pathname with the deployment base removed
export function pwaAppForRoute(routePath: string): PwaApp {
  return (
    PWA_APPS.find(
      (app) =>
        app.path !== "" &&
        (routePath === app.path ||
          routePath.startsWith(`${app.path}/`) ||
          routePath.startsWith(`${app.path}?`)),
    ) ?? getPwaApp("desk")
  );
}

export const ICON_DIR = "pwa";

export function manifestFile(app: PwaApp): string {
  return `${ICON_DIR}/${app.id}.manifest.json`;
}

export function iconFile(
  app: PwaApp,
  kind: "any" | "maskable" | "apple",
  size: number,
): string {
  if (kind === "apple") return `${ICON_DIR}/${app.id}-apple-touch.png`;
  return `${ICON_DIR}/${app.id}-${kind === "maskable" ? "maskable-" : ""}${size}.png`;
}

export function faviconFile(app: PwaApp): string {
  return `${ICON_DIR}/${app.id}.svg`;
}

export const ICON_SIZES = [192, 512] as const;
export const APPLE_TOUCH_SIZE = 180;

// Manifests live in <base>/pwa/, so every URL in them is relative to that
// folder and the same files work at the root, under /desk/ or under a
// Bramble /p/<id>/<secret>/ prefix.
export function buildManifest(app: PwaApp) {
  // Icons sit next to the manifests
  const fromManifest = (file: string) => file.slice(ICON_DIR.length + 1);
  // Every app opens in the Desk shell, which moves between apps in tabs, so
  // each one starts on its own route ("../cells") but its scope is all of
  // Desk: switching tabs never leaves an installed app's window
  const startUrl = `../${app.path.replace(/^\//, "")}`;
  const scope = "../";
  const others = PWA_APPS.filter((other) => other.id !== app.id);
  return {
    // Resolved against start_url, so a bare name keeps the apps distinct
    id: app.id,
    name: app.name,
    short_name: app.shortName,
    description: app.description,
    start_url: startUrl,
    scope,
    display: "standalone",
    orientation: "any",
    theme_color: app.themeColor,
    background_color: app.backgroundColor,
    categories: ["productivity", "business", "utilities"],
    icons: [
      {
        src: fromManifest(faviconFile(app)),
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      ...ICON_SIZES.map((size) => ({
        src: fromManifest(iconFile(app, "any", size)),
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose: "any",
      })),
      ...ICON_SIZES.map((size) => ({
        src: fromManifest(iconFile(app, "maskable", size)),
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose: "maskable",
      })),
    ],
    shortcuts:
      app.id === "desk"
        ? others.map((other) => ({
            name: other.name,
            short_name: other.shortName,
            description: other.description,
            url: `../${other.path.replace(/^\//, "")}`,
            icons: [
              {
                src: fromManifest(iconFile(other, "any", 192)),
                sizes: "192x192",
                type: "image/png",
              },
            ],
          }))
        : undefined,
  };
}
