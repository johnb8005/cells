// The Desk web apps the mobile app opens, by their route on the web build.
export interface DeskApp {
  name: string;
  path: string;
  description: string;
}

export const APPS: DeskApp[] = [
  { name: "Cells", path: "cells", description: "Spreadsheets" },
  { name: "Letters", path: "docs", description: "Documents" },
  { name: "Boards", path: "boards", description: "Whiteboard" },
  { name: "Drawers", path: "drawers", description: "Files" },
  { name: "Notes", path: "notes", description: "Notes" },
  { name: "Calendar", path: "calendar", description: "Calendar" },
  { name: "Messages", path: "messages", description: "Chat" },
  { name: "Contacts", path: "contacts", description: "Contacts" },
  { name: "Mail", path: "mail", description: "Email" },
];

// Joins the Desk address (with or without a trailing slash) and an app route.
export function appUrl(base: string, app: DeskApp): string {
  return `${base.replace(/\/+$/, "")}/${app.path}`;
}
