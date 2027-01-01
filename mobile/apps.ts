// The Desk web build the mobile app opens: the Desk shell, which shows every
// app (Cells, Letters, Mail, …) in tabs with a bottom bar to switch between
// them. It opens on the shell's new tab page, or the tabs left open last time.
export const SHELL_ROUTE = "apps";

// Joins the Desk address (with or without a trailing slash) and the shell route.
export function shellUrl(base: string): string {
  return `${base.replace(/\/+$/, "")}/${SHELL_ROUTE}`;
}

/**
 * The Desk route that shows a file another app opened with Desk (see
 * modules/desk-server): Reader, which reads it from the app's server.
 */
export function openedFileRoute(file: { id: string; name: string }): string {
  return `/reader?${new URLSearchParams({ appFile: file.id, name: file.name })}`;
}
