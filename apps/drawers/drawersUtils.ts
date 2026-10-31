import type { DriveFile, FileKind, SortBy, SortOrder } from "./types";

export function getExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "json",
  "js",
  "ts",
  "tsx",
  "jsx",
  "css",
  "html",
  "xml",
  "yml",
  "yaml",
  "toml",
  "log",
  "sh",
  "py",
  "sql",
]);

export function getFileKind(
  file: Pick<DriveFile, "type" | "name" | "mimeType">,
): FileKind {
  if (file.type === "folder") return "folder";
  const mime = file.mimeType || "";
  const ext = getExtension(file.name);
  if (mime.startsWith("image/")) return "image";
  if (
    ["xlsx", "xls", "csv", "tsv", "ods"].includes(ext) ||
    mime.includes("spreadsheet") ||
    mime === "text/csv"
  ) {
    return "spreadsheet";
  }
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (
    ["doc", "docx", "odt", "rtf"].includes(ext) ||
    mime.includes("wordprocessing")
  ) {
    return "document";
  }
  if (
    TEXT_EXTENSIONS.has(ext) ||
    mime.startsWith("text/") ||
    mime === "application/json"
  ) {
    return "text";
  }
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (["zip", "gz", "tar", "7z", "rar"].includes(ext)) return "archive";
  return "other";
}

/** Files Cells can import into a new spreadsheet. */
export function canOpenInCells(file: DriveFile): boolean {
  return (
    file.type === "file" && ["xlsx", "csv"].includes(getExtension(file.name))
  );
}

export function formatSize(bytes?: number): string {
  if (bytes === undefined) return "—";
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(
    Math.floor(Math.log(bytes) / Math.log(k)),
    sizes.length - 1,
  );
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

export function formatDate(
  timestamp: number,
  now: number = Date.now(),
): string {
  const date = new Date(timestamp);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString(undefined, {
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Sort folders first, then by the chosen key. Ties fall back to name so the
 * order is stable when sorting by size or type.
 */
export function sortFiles(
  files: DriveFile[],
  sortBy: SortBy,
  sortOrder: SortOrder,
): DriveFile[] {
  const byName = (a: DriveFile, b: DriveFile) =>
    a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  return [...files].sort((a, b) => {
    if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
    let comparison = 0;
    switch (sortBy) {
      case "name":
        comparison = byName(a, b);
        break;
      case "date":
        comparison = a.updatedAt - b.updatedAt;
        break;
      case "size":
        comparison = (a.size || 0) - (b.size || 0);
        break;
      case "type":
        comparison = getExtension(a.name).localeCompare(getExtension(b.name));
        break;
    }
    if (comparison === 0 && sortBy !== "name") comparison = byName(a, b);
    return sortOrder === "asc" ? comparison : -comparison;
  });
}

/**
 * Return `name`, or `name (1)`, `name (2)`… (before the extension for files)
 * so it does not clash with any of `taken` (case-insensitive).
 */
export function uniqueName(
  name: string,
  taken: Iterable<string>,
  isFolder = false,
): string {
  const used = new Set(Array.from(taken, (n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const ext = isFolder ? "" : getExtension(name);
  const base = ext ? name.slice(0, -(ext.length + 1)) : name;
  const suffix = ext ? `.${ext}` : "";
  for (let i = 1; ; i++) {
    const candidate = `${base} (${i})${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** All ids under `rootId` (not including it). */
export function collectDescendants(
  files: DriveFile[],
  rootId: string,
): string[] {
  const result: string[] = [];
  const queue = [rootId];
  while (queue.length) {
    const parent = queue.shift()!;
    for (const f of files) {
      if (f.parentId === parent) {
        result.push(f.id);
        if (f.type === "folder") queue.push(f.id);
      }
    }
  }
  return result;
}

/** True when `folderId` is `ancestorId` or sits somewhere inside it. */
export function isInside(
  files: DriveFile[],
  folderId: string | null,
  ancestorId: string,
): boolean {
  let current = folderId;
  while (current) {
    if (current === ancestorId) return true;
    current = files.find((f) => f.id === current)?.parentId ?? null;
  }
  return false;
}

export function getPathNames(
  files: DriveFile[],
  folderId: string | null,
  rootName = "My Drawers",
): string[] {
  const names: string[] = [];
  let current = folderId;
  while (current) {
    const folder = files.find((f) => f.id === current);
    if (!folder) break;
    names.unshift(folder.name);
    current = folder.parentId;
  }
  return [rootName, ...names];
}

/** Validate a user-typed name. Returns an error message or null. */
export function validateName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Name can't be empty";
  if (/[/\\]/.test(trimmed)) return "Name can't contain / or \\";
  if (trimmed === "." || trimmed === "..") return "That name is reserved";
  return null;
}

/** Minimal CSV parser for previews: handles quoted fields, escaped quotes and CRLF. */
export function parseCsv(text: string, maxRows = Infinity): string[][] {
  const delimiter =
    text.split("\n", 1)[0].includes("\t") &&
    !text.split("\n", 1)[0].includes(",")
      ? "\t"
      : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if ((field || row.length) && rows.length < maxRows) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
