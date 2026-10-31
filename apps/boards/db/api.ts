import db from "./schema";

export interface Board {
  id: string;
  tenant_id: string;
  name: string;
  created_at: number;
  updated_at: number;
}

export interface BoardElement {
  id: string;
  board_id: string;
  user_id: string;
  type: "box" | "arrow" | "drawing";
  x: number;
  y: number;
  width?: number;
  height?: number;
  z_index: number;
  data: any;
  group_id?: string;
  created_at: number;
  updated_at: number;
}

export function getBoard(boardId: string): Board | undefined {
  return db.query("SELECT * FROM boards WHERE id = ?").get(boardId) as
    Board | undefined;
}

export function getBoardElements(boardId: string): BoardElement[] {
  const rows = db
    .query(
      "SELECT * FROM board_elements WHERE board_id = ? ORDER BY z_index ASC",
    )
    .all(boardId) as any[];
  return rows.map((row) => ({
    ...row,
    data: JSON.parse(row.data),
  }));
}

export function createElement(
  element: Omit<BoardElement, "created_at" | "updated_at">,
): BoardElement {
  const now = Date.now();

  db.run(
    `
    INSERT INTO board_elements (id, board_id, user_id, type, x, y, width, height, z_index, data, group_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      element.id,
      element.board_id,
      element.user_id,
      element.type,
      element.x,
      element.y,
      element.width ?? null,
      element.height ?? null,
      element.z_index,
      JSON.stringify(element.data),
      element.group_id ?? null,
      now,
      now,
    ],
  );

  return { ...element, created_at: now, updated_at: now };
}

export function updateElement(
  id: string,
  updates: Partial<BoardElement>,
): void {
  const fields: string[] = [];
  const values: any[] = [];

  if (updates.x !== undefined) {
    fields.push("x = ?");
    values.push(updates.x);
  }
  if (updates.y !== undefined) {
    fields.push("y = ?");
    values.push(updates.y);
  }
  if (updates.width !== undefined) {
    fields.push("width = ?");
    values.push(updates.width);
  }
  if (updates.height !== undefined) {
    fields.push("height = ?");
    values.push(updates.height);
  }
  if (updates.z_index !== undefined) {
    fields.push("z_index = ?");
    values.push(updates.z_index);
  }
  if (updates.data !== undefined) {
    fields.push("data = ?");
    values.push(JSON.stringify(updates.data));
  }
  if (updates.group_id !== undefined) {
    fields.push("group_id = ?");
    values.push(updates.group_id);
  }

  if (fields.length === 0) return;

  fields.push("updated_at = ?");
  values.push(Date.now());
  values.push(id);

  db.run(`UPDATE board_elements SET ${fields.join(", ")} WHERE id = ?`, values);
}

export function deleteElement(id: string): void {
  db.run("DELETE FROM board_elements WHERE id = ?", [id]);
}

export function updateElementZIndices(
  updates: { id: string; z_index: number }[],
): void {
  const now = Date.now();

  db.transaction(() => {
    for (const update of updates) {
      db.run(
        "UPDATE board_elements SET z_index = ?, updated_at = ? WHERE id = ?",
        [update.z_index, now, update.id],
      );
    }
  })();
}

// Board management functions
export function getAllBoards(tenantId: string = "tenant-1"): Board[] {
  return db
    .query("SELECT * FROM boards WHERE tenant_id = ? ORDER BY updated_at DESC")
    .all(tenantId) as Board[];
}

export function createBoard(
  board: Omit<Board, "created_at" | "updated_at">,
): Board {
  const now = Date.now();

  db.run(
    `
    INSERT INTO boards (id, tenant_id, name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `,
    [board.id, board.tenant_id, board.name, now, now],
  );

  return { ...board, created_at: now, updated_at: now };
}

export function updateBoard(id: string, name: string): void {
  db.run("UPDATE boards SET name = ?, updated_at = ? WHERE id = ?", [
    name,
    Date.now(),
    id,
  ]);
}

export function deleteBoard(id: string): void {
  db.run("DELETE FROM boards WHERE id = ?", [id]);
}
