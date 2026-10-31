# EuroSheets

[![CI](https://github.com/johnb8005/cells/actions/workflows/ci.yml/badge.svg)](https://github.com/johnb8005/cells/actions/workflows/ci.yml)

A web-based spreadsheet application built with Bun, React 19, and Canvas rendering.

## Features

- Canvas-based grid rendering for performance
- Formula support via IronCalc WASM engine
- Client-side persistence with sql.js (SQLite in the browser)
- Multi-sheet workbooks
- Cell formatting (bold, italic, colors, borders)
- Column/row resizing
- XLSX import/export

## Getting Started

```bash
# Install dependencies
bun install

# Run development server
bun run dev

# Run tests
bun test

# Type check
bun run typecheck

# Build for production
bun run build
```

## Letters (documents)

`/docs` is a word processor for everyday letters, notes and reports, saved in the browser:

- A4 page view with a Google Docs style menu bar and formatting bar: paragraph styles
  (Title, Headings), fonts and point sizes, bold/italic/underline/strike, colours and
  highlight, alignment, line spacing, bullets, numbers and checklists, links
- Pictures (upload, paste, drag and drop; click to resize), tables (size grid, Tab
  between cells, right-click to add or remove rows and columns), page breaks
- Find and replace (Ctrl+F / Ctrl+H), undo/redo for every change
- Open Word (.docx) and Markdown; download as Word, PDF (print), Markdown or HTML

The editor (`src/docs/DocumentEditor.tsx`) is a contentEditable page whose HTML is the
document; `src/docs/editor/` holds the pieces: cleaning pasted HTML and Markdown
conversion (`html.ts`), Word export/import (`docx.ts`), undo history, paragraph styles,
lists, tables, pictures and find.

## Installable apps (PWA)

Each app installs on its own: Desk (`/`), Cells (`/cells`), Letters (`/docs`), Boards
(`/boards`) and Drawers (`/drawers`) each have a web manifest with its own scope, name,
colour and icons (`src/pwa/apps.ts`). The router swaps the manifest link when the app on
screen changes, and an "Install" button appears in each app's status bar (and in the Desk
header) when the browser offers to install it; on iOS it explains Add to Home Screen.

`bun run build` (`scripts/build.ts`) bundles the app, writes the manifests and icons to
`dist/pwa/` and generates `dist/sw.js`. One service worker at the deployment base precaches
the whole build and caches the WASM from jsDelivr, so the apps work offline. A new deploy
installs in the background and shows a "new version" toast; Reload switches to it.

```bash
bun run build && bun run preview   # http://localhost:4173/desk/
bun scripts/generate-pwa-icons.ts  # regenerate src/pwa/icons (needs Playwright)
```

## Tech Stack

- **Runtime**: Bun
- **Frontend**: React 19 with Canvas API
- **Formula Engine**: IronCalc (WASM)
- **Storage**: sql.js (SQLite compiled to WASM)
- **File Import/Export**: xlsx
