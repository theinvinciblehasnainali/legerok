import { getDb } from "./db";
import type { Board, Field, RecordItem } from "@/types";
import { v4 as uuidv4 } from "uuid";

export async function getBoards(): Promise<Board[]> {
  const db = await getDb();
  return await db.select<Board[]>(
    "SELECT * FROM boards ORDER BY pinned DESC, position ASC, created_at ASC"
  );
}

export async function getBoard(id: string): Promise<Board | null> {
  const db = await getDb();
  const rows = await db.select<Board[]>("SELECT * FROM boards WHERE id = $1", [id]);
  return rows[0] ?? null;
}

export async function createBoard(name: string, description?: string): Promise<Board> {
  const db = await getDb();
  const now = new Date().toISOString();
  const id = uuidv4();

  await db.execute(
    `INSERT INTO boards (id, name, description, created_at, updated_at, position)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, name, description ?? null, now, now, 0]
  );

  const boards = await db.select<Board[]>("SELECT * FROM boards WHERE id = $1", [id]);
  return boards[0];
}

export async function updateBoard(
  id: string,
  updates: { name?: string; description?: string | null }
): Promise<Board> {
  const db = await getDb();
  const existing = await getBoard(id);
  if (!existing) throw new Error(`Board ${id} not found`);

  const now = new Date().toISOString();
  const name = updates.name !== undefined ? updates.name : existing.name;
  const description =
    updates.description !== undefined ? updates.description : existing.description;

  await db.execute(
    `UPDATE boards SET name = $1, description = $2, updated_at = $3 WHERE id = $4`,
    [name, description, now, id]
  );

  const updated = await getBoard(id);
  return updated!;
}

export async function deleteBoard(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM boards WHERE id = $1", [id]);
}

export async function deleteBoards(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(", ");
  await db.execute(`DELETE FROM boards WHERE id IN (${placeholders})`, ids);
}

export async function setBoardsPinned(
  ids: string[],
  pinned: boolean
): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const now = new Date().toISOString();
  const placeholders = ids.map((_, i) => `$${i + 3}`).join(", ");
  await db.execute(
    `UPDATE boards SET pinned = $1, updated_at = $2 WHERE id IN (${placeholders})`,
    [pinned ? 1 : 0, now, ...ids]
  );
}

export async function duplicateBoards(ids: string[]): Promise<Board[]> {
  if (ids.length === 0) return [];
  const db = await getDb();
  const created: Board[] = [];

  for (const sourceId of ids) {
    const source = await getBoard(sourceId);
    if (!source) continue;

    const now = new Date().toISOString();
    const newBoardId = uuidv4();
    const copyName = `${source.name} (Copy)`;

    await db.execute(
      `INSERT INTO boards (id, name, description, created_at, updated_at, position, pinned)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [newBoardId, copyName, source.description, now, now, source.position, 0]
    );

    const fields = await db.select<Field[]>(
      "SELECT * FROM fields WHERE board_id = $1 ORDER BY position ASC, created_at ASC",
      [sourceId]
    );
    for (const f of fields) {
      await db.execute(
        `INSERT INTO fields (id, board_id, name, key, type, options, required, position, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          uuidv4(),
          newBoardId,
          f.name,
          f.key,
          f.type,
          f.options,
          f.required,
          f.position,
          now,
          now,
        ]
      );
    }

    const records = await db.select<RecordItem[]>(
      "SELECT * FROM records WHERE board_id = $1 AND archived_at IS NULL",
      [sourceId]
    );
    for (const r of records) {
      await db.execute(
        `INSERT INTO records (id, board_id, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [uuidv4(), newBoardId, r.data, now, now]
      );
    }

    const inserted = await getBoard(newBoardId);
    if (inserted) created.push(inserted);
  }

  return created;
}
