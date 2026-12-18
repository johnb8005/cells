import initSqlJs, { Database } from "sql.js";
import { store } from "./store";
import { formulaEngine } from "./formulas";
import { Cell, CellFormat, IterativeCalc, Sheet } from "./types";

type SheetView = Pick<
  Sheet,
  | "frozenRows"
  | "frozenCols"
  | "filter"
  | "merges"
  | "hiddenRows"
  | "hiddenCols"
  | "conditionalFormats"
  | "validations"
  | "notes"
  | "names"
  | "pageSetup"
  | "drawings"
> & {
  /** The workbook's iterative calculation, kept with its first sheet. */
  iterativeCalc?: IterativeCalc;
};
import { assetPath } from "@desk/platform/config";

// Persist SQL instance across HMR using globalThis
declare global {
  var __sqlInstance: any;
  var __dbInstance: Database | null;
}

globalThis.__sqlInstance = globalThis.__sqlInstance || null;
globalThis.__dbInstance = globalThis.__dbInstance || null;

class StorageEngine {
  private db: Database | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  async initialize(): Promise<void> {
    // Reuse existing db if available (HMR support)
    if (globalThis.__dbInstance) {
      this.db = globalThis.__dbInstance;
      this.initialized = true;
      return;
    }

    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        // Reuse SQL instance if available
        let SQL = globalThis.__sqlInstance;
        if (!SQL) {
          SQL = await initSqlJs({
            locateFile: () => assetPath("sql-wasm.wasm"),
          });
          globalThis.__sqlInstance = SQL;
        }

        // Try to load existing database from IndexedDB
        const savedData = await this.loadFromIndexedDB();
        if (savedData) {
          try {
            this.db = new SQL.Database(savedData);
            // Check if schema is compatible (workbooks table should exist)
            const tables = this.db!.exec(
              "SELECT name FROM sqlite_master WHERE type='table' AND name='workbooks'",
            );
            if (tables.length === 0 || tables[0].values.length === 0) {
              // Old schema, recreate database
              console.log("Migrating to new schema...");
              this.db!.close();
              this.db = new SQL.Database();
              this.createTables();
              await this.clearIndexedDB();
            } else {
              // Tables added since this database was created
              this.createTables();
            }
          } catch (e) {
            // Corrupted database, start fresh
            console.log("Creating fresh database...");
            this.db = new SQL.Database();
            this.createTables();
          }
          globalThis.__dbInstance = this.db;
        } else {
          this.db = new SQL.Database();
          globalThis.__dbInstance = this.db;
          this.createTables();
        }

        this.initialized = true;
      } catch (error) {
        console.error("Failed to initialize SQLite:", error);
        throw error;
      }
    })();

    return this.initPromise;
  }

  private createTables(): void {
    if (!this.db) return;

    this.db.run(`
      CREATE TABLE IF NOT EXISTS workbooks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS sheets (
        id TEXT PRIMARY KEY,
        workbook_id TEXT NOT NULL,
        name TEXT NOT NULL,
        FOREIGN KEY (workbook_id) REFERENCES workbooks(id)
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS cells (
        sheet_id TEXT NOT NULL,
        row INTEGER NOT NULL,
        col INTEGER NOT NULL,
        value TEXT,
        formula TEXT,
        format TEXT,
        PRIMARY KEY (sheet_id, row, col),
        FOREIGN KEY (sheet_id) REFERENCES sheets(id)
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS column_widths (
        sheet_id TEXT NOT NULL,
        col INTEGER NOT NULL,
        width INTEGER NOT NULL,
        PRIMARY KEY (sheet_id, col),
        FOREIGN KEY (sheet_id) REFERENCES sheets(id)
      )
    `);

    // Per-sheet view settings as JSON: frozen panes, the filter, merges
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sheet_views (
        sheet_id TEXT PRIMARY KEY,
        view TEXT NOT NULL,
        FOREIGN KEY (sheet_id) REFERENCES sheets(id)
      )
    `);

    this.db.run(`
      CREATE TABLE IF NOT EXISTS row_heights (
        sheet_id TEXT NOT NULL,
        row INTEGER NOT NULL,
        height INTEGER NOT NULL,
        PRIMARY KEY (sheet_id, row),
        FOREIGN KEY (sheet_id) REFERENCES sheets(id)
      )
    `);
  }

  // Save current workbook with all sheets to SQLite
  // Returns whether the workbook was persisted, so the UI can show save status
  async save(): Promise<boolean> {
    if (!this.db) {
      console.warn("SQLite not initialized");
      return false;
    }

    const workbook = store.getWorkbook();
    if (!workbook) return false;

    try {
      // One transaction: committing each row on its own makes saving a
      // large workbook take minutes and freezes the page meanwhile
      this.db.run("BEGIN");
      // Save/update workbook
      this.db.run("INSERT OR REPLACE INTO workbooks (id, name) VALUES (?, ?)", [
        workbook.id,
        "EuroSheets Workbook",
      ]);

      // Save each sheet
      for (const sheet of workbook.sheets) {
        // Clear existing data for this sheet
        this.db.run("DELETE FROM cells WHERE sheet_id = ?", [sheet.id]);
        this.db.run("DELETE FROM column_widths WHERE sheet_id = ?", [sheet.id]);
        this.db.run("DELETE FROM row_heights WHERE sheet_id = ?", [sheet.id]);
        this.db.run("DELETE FROM sheet_views WHERE sheet_id = ?", [sheet.id]);

        // Insert/update sheet
        this.db.run(
          "INSERT OR REPLACE INTO sheets (id, workbook_id, name) VALUES (?, ?, ?)",
          [sheet.id, workbook.id, sheet.name],
        );

        // Save cells
        const insertCell = this.db.prepare(
          "INSERT INTO cells (sheet_id, row, col, value, formula, format) VALUES (?, ?, ?, ?, ?, ?)",
        );

        sheet.cells.forEach((cell, key) => {
          const [rowStr, colStr] = key.split(",");
          const row = parseInt(rowStr, 10);
          const col = parseInt(colStr, 10);

          insertCell.run([
            sheet.id,
            row,
            col,
            cell.value !== null ? String(cell.value) : null,
            cell.formula || null,
            cell.format ? JSON.stringify(cell.format) : null,
          ]);
        });
        insertCell.free();

        // Save column widths
        sheet.columnWidths.forEach((width, col) => {
          this.db!.run(
            "INSERT INTO column_widths (sheet_id, col, width) VALUES (?, ?, ?)",
            [sheet.id, col, width],
          );
        });

        // Save row heights
        sheet.rowHeights.forEach((height, row) => {
          this.db!.run(
            "INSERT INTO row_heights (sheet_id, row, height) VALUES (?, ?, ?)",
            [sheet.id, row, height],
          );
        });

        const view: SheetView = {
          frozenRows: sheet.frozenRows,
          frozenCols: sheet.frozenCols,
          filter: sheet.filter,
          merges: sheet.merges,
          hiddenRows: sheet.hiddenRows,
          hiddenCols: sheet.hiddenCols,
          conditionalFormats: sheet.conditionalFormats,
          validations: sheet.validations,
          notes: sheet.notes,
          names: sheet.names,
          pageSetup: sheet.pageSetup,
          drawings: sheet.drawings,
          iterativeCalc:
            sheet === workbook.sheets[0] ? workbook.iterativeCalc : undefined,
        };
        if (Object.values(view).some((v) => v !== undefined)) {
          this.db.run(
            "INSERT INTO sheet_views (sheet_id, view) VALUES (?, ?)",
            [sheet.id, JSON.stringify(view)],
          );
        }
      }

      this.db.run("COMMIT");

      // Persist to IndexedDB
      await this.saveToIndexedDB();
      return true;
    } catch (error) {
      try {
        this.db.run("ROLLBACK");
      } catch {
        // No transaction was open
      }
      console.error("Error saving to SQLite:", error);
      return false;
    }
  }

  /** Forget a workbook on this device (before replacing it with its vault copy). */
  async deleteWorkbook(workbookId: string): Promise<void> {
    if (!this.db) return;
    const sheets = this.db.exec("SELECT id FROM sheets WHERE workbook_id = ?", [
      workbookId,
    ]);
    for (const [sheetId] of sheets[0]?.values ?? []) {
      for (const table of [
        "cells",
        "column_widths",
        "row_heights",
        "sheet_views",
      ])
        this.db.run(`DELETE FROM ${table} WHERE sheet_id = ?`, [sheetId]);
    }
    this.db.run("DELETE FROM sheets WHERE workbook_id = ?", [workbookId]);
    this.db.run("DELETE FROM workbooks WHERE id = ?", [workbookId]);
    await this.saveToIndexedDB();
  }

  // Load workbook from SQLite by ID (or first available if no ID specified)
  async load(workbookId?: string): Promise<boolean> {
    if (!this.db) {
      console.warn("SQLite not initialized");
      return false;
    }

    try {
      // Get workbook by ID or first available
      let targetWorkbookId: string;
      if (workbookId) {
        const stmt = this.db.prepare(
          "SELECT id, name FROM workbooks WHERE id = ?",
        );
        stmt.bind([workbookId]);
        if (stmt.step()) {
          const row = stmt.get();
          targetWorkbookId = row[0] as string;
        } else {
          stmt.free();
          return false;
        }
        stmt.free();
      } else {
        const workbooks = this.db.exec(
          "SELECT id, name FROM workbooks LIMIT 1",
        );
        if (workbooks.length === 0 || workbooks[0].values.length === 0) {
          return false;
        }
        targetWorkbookId = workbooks[0].values[0][0] as string;
      }

      // Get all sheets for this workbook
      const sheetsStmt = this.db.prepare(
        "SELECT id, name FROM sheets WHERE workbook_id = ?",
      );
      sheetsStmt.bind([targetWorkbookId]);

      const sheetRows: Array<[string, string]> = [];
      while (sheetsStmt.step()) {
        const row = sheetsStmt.get();
        sheetRows.push([row[0] as string, row[1] as string]);
      }
      sheetsStmt.free();

      if (sheetRows.length === 0) {
        return false;
      }

      // Build the workbook
      const sheets: any[] = [];
      let iterativeCalc: IterativeCalc | undefined;

      for (const [sheetId, sheetName] of sheetRows) {
        const cells = new Map();
        const columnWidths = new Map();
        const rowHeights = new Map();

        // Load cells for this sheet
        const cellsStmt = this.db.prepare(
          "SELECT row, col, value, formula, format FROM cells WHERE sheet_id = ?",
        );
        cellsStmt.bind([sheetId]);
        while (cellsStmt.step()) {
          const row = cellsStmt.get();
          const [r, c, value, formula, formatJson] = row as [
            number,
            number,
            string | null,
            string | null,
            string | null,
          ];
          const format: CellFormat | undefined = formatJson
            ? JSON.parse(formatJson)
            : undefined;
          const key = `${r},${c}`;

          let cellValue: string | number | null = value;
          if (value !== null && !formula) {
            const numValue = Number(value);
            if (!isNaN(numValue) && value !== "") {
              cellValue = numValue;
            }
          }

          cells.set(key, {
            value: cellValue,
            formula: formula || undefined,
            format,
          });
        }
        cellsStmt.free();

        // Load column widths
        const colWidthsStmt = this.db.prepare(
          "SELECT col, width FROM column_widths WHERE sheet_id = ?",
        );
        colWidthsStmt.bind([sheetId]);
        while (colWidthsStmt.step()) {
          const row = colWidthsStmt.get();
          const [col, width] = row as [number, number];
          columnWidths.set(col, width);
        }
        colWidthsStmt.free();

        // Load row heights
        const rowHeightsStmt = this.db.prepare(
          "SELECT row, height FROM row_heights WHERE sheet_id = ?",
        );
        rowHeightsStmt.bind([sheetId]);
        while (rowHeightsStmt.step()) {
          const row = rowHeightsStmt.get();
          const [r, height] = row as [number, number];
          rowHeights.set(r, height);
        }
        rowHeightsStmt.free();

        let view: SheetView = {};
        const viewStmt = this.db.prepare(
          "SELECT view FROM sheet_views WHERE sheet_id = ?",
        );
        viewStmt.bind([sheetId]);
        if (viewStmt.step()) {
          try {
            view = JSON.parse(viewStmt.get()[0] as string);
          } catch {
            // Unreadable view settings: open the sheet without them
          }
        }
        viewStmt.free();
        const { iterativeCalc: calc, ...sheetView } = view;
        iterativeCalc ??= calc;

        sheets.push({
          id: sheetId,
          name: sheetName,
          cells,
          columnWidths,
          rowHeights,
          ...sheetView,
        });
      }

      // Load the workbook into the store
      const firstSheetId = sheets[0]?.id || "";
      store.loadWorkbook({
        id: targetWorkbookId,
        sheets,
        activeSheetId: firstSheetId,
        iterativeCalc,
      });

      // One engine sheet per tab, so cross-sheet formulas resolve
      await formulaEngine.initialize();
      formulaEngine.loadWorkbook();

      return true;
    } catch (error) {
      console.error("Error loading from SQLite:", error);
      return false;
    }
  }

  // Save database to IndexedDB for persistence
  private async saveToIndexedDB(): Promise<void> {
    if (!this.db) return;

    return new Promise((resolve, reject) => {
      const data = this.db!.export();
      const request = indexedDB.open("EuroSheetsDB", 1);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("database")) {
          db.createObjectStore("database");
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("database", "readwrite");
        const store = tx.objectStore("database");
        store.put(data, "main");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };

      request.onerror = () => reject(request.error);
    });
  }

  // Load database from IndexedDB
  private async loadFromIndexedDB(): Promise<Uint8Array | null> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("EuroSheetsDB", 1);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("database")) {
          db.createObjectStore("database");
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("database", "readonly");
        const store = tx.objectStore("database");
        const getRequest = store.get("main");

        getRequest.onsuccess = () => {
          db.close();
          resolve(getRequest.result || null);
        };
        getRequest.onerror = () => {
          db.close();
          reject(getRequest.error);
        };
      };

      request.onerror = () => reject(request.error);
    });
  }

  // Clear IndexedDB (for schema migrations)
  private async clearIndexedDB(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("EuroSheetsDB", 1);

      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("database", "readwrite");
        const store = tx.objectStore("database");
        store.delete("main");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };

      request.onerror = () => reject(request.error);
    });
  }

  // Auto-save on changes
  enableAutoSave(intervalMs: number = 5000): () => void {
    const interval = setInterval(() => {
      if (this.initialized) {
        this.save();
      }
    }, intervalMs);

    return () => clearInterval(interval);
  }
}

export const storage = new StorageEngine();
