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

## Tech Stack

- **Runtime**: Bun
- **Frontend**: React 19 with Canvas API
- **Formula Engine**: IronCalc (WASM)
- **Storage**: sql.js (SQLite compiled to WASM)
- **File Import/Export**: xlsx
