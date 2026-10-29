# EU Spreadsheet - Technical Plan

## Vision

Web-first, SQLite-backed spreadsheet. 80% Excel compatibility. Data sovereignty for EU market.

## Tech Stack

| Layer          | Choice                                | Why                                            |
| -------------- | ------------------------------------- | ---------------------------------------------- |
| Runtime        | Bun                                   | Fast, simple, handles everything               |
| Frontend       | React 19                              | Familiar, good ecosystem                       |
| Grid           | Canvas (custom or fork Fortune-sheet) | Performance - DOM can't handle 10k+ cells      |
| Formulas       | HyperFormula                          | Battle-tested engine, 400+ functions           |
| Storage        | sql.js (SQLite WASM)                  | Local-first, portable, fast                    |
| Styling        | Vanilla CSS + CSS Modules             | Minimal UI chrome, not worth Tailwind overhead |
| File I/O       | SheetJS (xlsx)                        | Best .xlsx compatibility                       |
| Collab (later) | Yjs                                   | CRDTs for multiplayer                          |

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                    React App                         │
├─────────────────────────────────────────────────────┤
│  Toolbar    │  Formula Bar  │  Sheet Tabs           │
├─────────────────────────────────────────────────────┤
│                                                      │
│              Canvas Grid Component                   │
│              (virtual rendering)                     │
│                                                      │
├─────────────────────────────────────────────────────┤
│                  Grid Engine                         │
│     ┌─────────────┬─────────────┬─────────────┐     │
│     │ Cell Store  │ HyperFormula│ Selection   │     │
│     └─────────────┴─────────────┴─────────────┘     │
├─────────────────────────────────────────────────────┤
│                 Storage Layer                        │
│     ┌─────────────┬─────────────┬─────────────┐     │
│     │ SQLite WASM │ File System │ IndexedDB   │     │
│     └─────────────┴─────────────┴─────────────┘     │
└─────────────────────────────────────────────────────┘
```

## SQLite Schema

```sql
-- Each workbook is a .sqlite file
CREATE TABLE sheets (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);

CREATE TABLE cells (
  sheet_id INTEGER NOT NULL,
  row INTEGER NOT NULL,
  col INTEGER NOT NULL,
  value TEXT,           -- raw value
  formula TEXT,         -- if starts with =
  format TEXT,          -- JSON: {bold, color, etc}
  PRIMARY KEY (sheet_id, row, col),
  FOREIGN KEY (sheet_id) REFERENCES sheets(id)
);

CREATE TABLE columns (
  sheet_id INTEGER NOT NULL,
  col INTEGER NOT NULL,
  width INTEGER DEFAULT 100,
  PRIMARY KEY (sheet_id, col)
);

CREATE TABLE rows (
  sheet_id INTEGER NOT NULL,
  row INTEGER NOT NULL,
  height INTEGER DEFAULT 24,
  PRIMARY KEY (sheet_id, row)
);
```

## Phase 1: Foundation (MVP)

### 1.1 Project Setup

- [ ] Init Bun project with React
- [ ] Setup build pipeline (bun build)
- [ ] Basic HTML shell with Bun.serve()
- [ ] Hot reload dev environment

### 1.2 Canvas Grid

- [ ] Virtual scrolling (only render visible cells)
- [ ] Cell selection (single, range, multi-range)
- [ ] Keyboard navigation (arrows, tab, enter)
- [ ] Copy/paste (internal)
- [ ] Basic text editing in cells
- [ ] Column/row resize handles

### 1.3 Formula Engine

- [ ] Integrate HyperFormula
- [ ] Wire up cell dependencies
- [ ] Formula bar with live preview
- [ ] Error display (#REF!, #VALUE!, etc)
- [ ] 50 core formulas working:
  - Math: SUM, AVERAGE, MIN, MAX, COUNT, ROUND
  - Logic: IF, AND, OR, NOT, IFERROR
  - Lookup: VLOOKUP, HLOOKUP, INDEX, MATCH
  - Text: CONCAT, LEFT, RIGHT, MID, LEN, TRIM
  - Date: TODAY, NOW, DATE, YEAR, MONTH, DAY

### 1.4 SQLite Storage

- [ ] Initialize sql.js (WASM)
- [ ] Create/open workbook files
- [ ] Auto-save on change (debounced)
- [ ] Export .sqlite file (download)
- [ ] Import .sqlite file

### 1.5 Basic Formatting

- [ ] Bold, italic, underline
- [ ] Text color, background color
- [ ] Text alignment
- [ ] Number formats (currency, %, dates)
- [ ] Cell borders

## Phase 2: Excel Compatibility

### 2.1 File Import/Export

- [ ] Import .xlsx (SheetJS)
- [ ] Export .xlsx
- [ ] Import .csv
- [ ] Export .csv
- [ ] Handle multiple sheets

### 2.2 Keyboard Shortcuts (Excel-compatible)

```
Ctrl+C/V/X     Copy/Paste/Cut
Ctrl+Z/Y       Undo/Redo
Ctrl+B/I/U     Bold/Italic/Underline
Ctrl+S         Save
Ctrl+Home/End  Go to start/end
F2             Edit cell
Delete         Clear cell
Ctrl+Arrow     Jump to edge
Shift+Arrow    Extend selection
Ctrl+Shift+L   Toggle filters
```

### 2.3 More Formulas

- [ ] SUMIF, COUNTIF, AVERAGEIF
- [ ] SUMIFS, COUNTIFS (multi-condition)
- [ ] TEXT, VALUE
- [ ] CONCATENATE, TEXTJOIN
- [ ] UNIQUE, SORT, FILTER (modern Excel)

### 2.4 Filtering & Sorting

- [ ] Auto-filter dropdowns
- [ ] Multi-column sort
- [ ] Filter by value
- [ ] Filter by condition

## Phase 3: Polish

### 3.1 UI/UX

- [ ] Toolbar with common actions
- [ ] Right-click context menu
- [ ] Sheet tabs (add, rename, delete, reorder)
- [ ] Freeze panes (rows/columns)
- [ ] Find & replace

### 3.2 Performance

- [ ] Handle 100k rows smoothly
- [ ] Lazy formula calculation
- [ ] Web Worker for heavy ops
- [ ] Virtualized rendering optimization

### 3.3 Data Features

- [ ] Data validation (dropdowns, rules)
- [ ] Conditional formatting
- [ ] Basic charts (bar, line, pie)

## Phase 4: Collaboration (Optional/Later)

### 4.1 Sync Infrastructure

- [ ] Yjs CRDT integration
- [ ] WebSocket server for presence
- [ ] Cursor awareness (see others)
- [ ] Conflict resolution

### 4.2 Multi-user

- [ ] User avatars/colors
- [ ] Comments on cells
- [ ] Share via link

## File Structure

```
eurosheets/
├── package.json
├── index.html
├── src/
│   ├── index.tsx              # Entry point
│   ├── App.tsx                # Main app shell
│   ├── components/
│   │   ├── Toolbar.tsx
│   │   ├── FormulaBar.tsx
│   │   ├── Grid/
│   │   │   ├── Canvas.tsx     # Main canvas renderer
│   │   │   ├── Selection.tsx
│   │   │   └── Editor.tsx     # Cell editor overlay
│   │   └── SheetTabs.tsx
│   ├── engine/
│   │   ├── store.ts           # Cell data store
│   │   ├── formulas.ts        # HyperFormula wrapper
│   │   ├── selection.ts       # Selection state
│   │   └── history.ts         # Undo/redo
│   ├── storage/
│   │   ├── sqlite.ts          # SQLite operations
│   │   ├── xlsx.ts            # Excel import/export
│   │   └── csv.ts
│   ├── shortcuts.ts           # Keyboard handler
│   └── styles/
│       ├── grid.css
│       └── toolbar.css
└── public/
    └── sql-wasm.wasm          # SQLite WASM binary
```

## Dependencies

```json
{
  "dependencies": {
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "hyperformula": "^2.7.0",
    "sql.js": "^1.10.0",
    "xlsx": "^0.18.5"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "typescript": "^5.0.0"
  }
}
```

## MVP Success Criteria

1. Open app, see empty spreadsheet
2. Type in cells, navigate with keyboard
3. Enter formulas (=SUM(A1:A10))
4. Basic formatting works
5. Save to SQLite file
6. Reload page, data persists
7. Import simple .xlsx file
8. Export to .xlsx

## Not in Scope (the 20%)

- VBA macros
- Pivot tables
- Complex charts
- Add-ins/plugins
- Print layout
- Comments (v1)
- Version history (v1)
- Real-time collab (v1)

## Risks & Mitigations

| Risk                 | Mitigation                                         |
| -------------------- | -------------------------------------------------- |
| Canvas complexity    | Start with Fortune-sheet fork, replace later       |
| Formula edge cases   | HyperFormula handles most, document gaps           |
| .xlsx edge cases     | Support "common" files, fail gracefully on complex |
| Performance at scale | Virtual rendering, Web Workers, benchmark early    |

## Estimated Effort

| Phase                  | Solo dev  |
| ---------------------- | --------- |
| Phase 1 (MVP)          | 6-8 weeks |
| Phase 2 (Excel compat) | 4-6 weeks |
| Phase 3 (Polish)       | 4-6 weeks |
| Phase 4 (Collab)       | 6-8 weeks |

**MVP to first paying customer: ~3 months**
