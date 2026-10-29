import { Database } from "bun:sqlite";

const db = new Database("miro.db");

// Initialize database schema
export function initDB() {
  // Boards table
  db.exec(`
    CREATE TABLE IF NOT EXISTS boards (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )
  `);

  // Board elements table
  db.exec(`
    CREATE TABLE IF NOT EXISTS board_elements (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      width REAL,
      height REAL,
      z_index INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL,
      group_id TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
    )
  `);

  // Create indexes
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_boards_tenant ON boards(tenant_id);
    CREATE INDEX IF NOT EXISTS idx_elements_board ON board_elements(board_id);
    CREATE INDEX IF NOT EXISTS idx_elements_group ON board_elements(group_id);
  `);

  // Insert a dummy board for development
  const now = Date.now();
  db.run(
    "INSERT OR IGNORE INTO boards (id, tenant_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    ["board-1", "tenant-1", "My Board", now, now],
  );
}

export default db;
