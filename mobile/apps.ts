// The Desk web build the mobile app opens: the Desk shell, which shows every
// app (Cells, Letters, Mail, …) in tabs with a bottom bar to switch between
// them. It opens on the shell's new tab page, or the tabs left open last time.
export const SHELL_ROUTE = "apps";

// Joins the Desk address (with or without a trailing slash) and the shell route.
export function shellUrl(base: string): string {
  return `${base.replace(/\/+$/, "")}/${SHELL_ROUTE}`;
}

// Which Desk app opens a file another app opened with Desk (see
// modules/desk-server and plugins/withOpenFiles.js), by its extension, else
// by the type Android gave: the same apps the desktop app opens them in
// (packages/platform/desktopFiles.ts).
const OPENED_FILE_APPS: {
  route: string;
  extensions: string[];
  types: string[];
}[] = [
  { route: "/reader", extensions: ["pdf"], types: ["application/pdf"] },
  {
    route: "/cells",
    extensions: ["xlsx", "xls", "csv", "tsv"],
    types: [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "text/csv",
      "text/comma-separated-values",
      "text/tab-separated-values",
    ],
  },
  {
    route: "/docs",
    extensions: ["docx", "txt"],
    types: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
    ],
  },
  {
    route: "/notes",
    extensions: ["md", "markdown"],
    types: ["text/markdown", "text/x-markdown"],
  },
];

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/**
 * The Desk route that shows a file another app opened with Desk: the app
 * for its kind (Reader, Cells, Letter or Notes), which reads it from the
 * app's server. Reader for anything else, as before.
 */
export function openedFileRoute(file: {
  id: string;
  name: string;
  type?: string;
}): string {
  const ext = extensionOf(file.name);
  const type = (file.type ?? "").toLowerCase().split(";")[0]!.trim();
  const app =
    OPENED_FILE_APPS.find((a) => a.extensions.includes(ext)) ??
    OPENED_FILE_APPS.find((a) => a.types.includes(type)) ??
    OPENED_FILE_APPS[0]!;
  return `${app.route}?${new URLSearchParams({ appFile: file.id, name: file.name })}`;
}
