import { getDb } from "./db";
import { runBoardAutomations } from "./rules/automations";
import { runBoardRelayHooks } from "./rules/relayHooks";
import type { RecordData, RecordItem } from "@/types";
import { v4 as uuidv4 } from "uuid";

export function parseRecordData(dataJson: string): RecordData {
  try {
    return JSON.parse(dataJson) as RecordData;
  } catch {
    return {};
  }
}

export async function getRecords(boardId: string): Promise<RecordItem[]> {
  const db = await getDb();
  return await db.select<RecordItem[]>(
    "SELECT * FROM records WHERE board_id = $1 ORDER BY created_at ASC",
    [boardId]
  );
}

export async function createRecord(boardId: string, data: RecordData): Promise<RecordItem> {
  const db = await getDb();
  const id = uuidv4();
  const auto = await runBoardAutomations({
    boardId,
    event: "create",
    recordId: id,
    afterData: data,
  });
  const now = new Date().toISOString();
  const archivedAt = auto.archiveDecision === true ? now : null;

  await db.execute(
    `INSERT INTO records (id, board_id, data, archived_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, boardId, JSON.stringify(auto.data), archivedAt, now, now]
  );

  const rows = await db.select<RecordItem[]>("SELECT * FROM records WHERE id = $1", [id]);
  const created = rows[0];
  await runBoardRelayHooks({ boardId, event: "create", record: created });
  return created;
}

export async function updateRecord(id: string, data: RecordData): Promise<RecordItem> {
  const db = await getDb();
  const existingRows = await db.select<RecordItem[]>(
    "SELECT * FROM records WHERE id = $1",
    [id]
  );
  const existing = existingRows[0];
  const auto = existing
    ? await runBoardAutomations({
        boardId: existing.board_id,
        event: "update",
        recordId: id,
        beforeRecord: existing,
        afterData: data,
      })
    : { data, archiveDecision: null };
  const now = new Date().toISOString();
  const archivedAt =
    auto.archiveDecision === true
      ? now
      : auto.archiveDecision === false
        ? null
        : existing?.archived_at ?? null;

  await db.execute(
    `UPDATE records SET data = $1, archived_at = $2, updated_at = $3 WHERE id = $4`,
    [JSON.stringify(auto.data), archivedAt, now, id]
  );

  const rows = await db.select<RecordItem[]>("SELECT * FROM records WHERE id = $1", [id]);
  const updated = rows[0];
  if (existing && updated) {
    await runBoardRelayHooks({
      boardId: existing.board_id,
      event: "update",
      record: updated,
      beforeRecord: existing,
    });
  }
  return updated;
}

export async function deleteRecord(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM records WHERE id = $1", [id]);
}

const BULK_ID_BATCH_SIZE = 200;

export async function deleteRecords(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  for (let i = 0; i < ids.length; i += BULK_ID_BATCH_SIZE) {
    const chunk = ids.slice(i, i + BULK_ID_BATCH_SIZE);
    const placeholders = chunk.map((_, j) => `$${j + 1}`).join(", ");
    await db.execute(`DELETE FROM records WHERE id IN (${placeholders})`, chunk);
  }
}

export async function setRecordArchived(
  id: string,
  archived: boolean
): Promise<void> {
  const db = await getDb();
  const archivedAt = archived ? new Date().toISOString() : null;
  await db.execute("UPDATE records SET archived_at = $1 WHERE id = $2", [
    archivedAt,
    id,
  ]);
}

export async function setRecordsArchived(
  ids: string[],
  archived: boolean
): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const archivedAt = archived ? new Date().toISOString() : null;
  const now = new Date().toISOString();
  for (let i = 0; i < ids.length; i += BULK_ID_BATCH_SIZE) {
    const chunk = ids.slice(i, i + BULK_ID_BATCH_SIZE);
    const placeholders = chunk.map((_, j) => `$${j + 3}`).join(", ");
    await db.execute(
      `UPDATE records SET archived_at = $1, updated_at = $2 WHERE id IN (${placeholders})`,
      [archivedAt, now, ...chunk]
    );
  }
}

const BULK_INSERT_BATCH_SIZE = 100;

export async function bulkCreateRecords(
  boardId: string,
  rows: RecordData[],
  onProgress?: (done: number, total: number) => void
): Promise<number> {
  if (rows.length === 0) return 0;
  const db = await getDb();
  const now = new Date().toISOString();
  let done = 0;

  for (let i = 0; i < rows.length; i += BULK_INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + BULK_INSERT_BATCH_SIZE);
    const placeholders: string[] = [];
    const params: unknown[] = [];

    for (let j = 0; j < chunk.length; j++) {
      const base = j * 5;
      placeholders.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`
      );
      params.push(uuidv4(), boardId, JSON.stringify(chunk[j]), now, now);
    }

    await db.execute(
      `INSERT INTO records (id, board_id, data, created_at, updated_at)
       VALUES ${placeholders.join(", ")}`,
      params
    );
    done += chunk.length;
    onProgress?.(done, rows.length);
  }

  return done;
}

export async function restoreRecordSnapshot(
  snapshot: RecordItem
): Promise<RecordItem> {
  const db = await getDb();
  await db.execute(
    `INSERT OR REPLACE INTO records (id, board_id, data, archived_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      snapshot.id,
      snapshot.board_id,
      snapshot.data,
      snapshot.archived_at ?? null,
      snapshot.created_at,
      snapshot.updated_at,
    ]
  );
  const rows = await db.select<RecordItem[]>(
    "SELECT * FROM records WHERE id = $1",
    [snapshot.id]
  );
  return rows[0];
}

export async function bulkRestoreRecords(
  boardId: string,
  snapshots: Pick<RecordItem, "data" | "archived_at" | "created_at" | "updated_at">[],
  onProgress?: (done: number, total: number) => void
): Promise<number> {
  if (snapshots.length === 0) return 0;
  const db = await getDb();
  const fallbackNow = new Date().toISOString();
  let done = 0;

  for (let i = 0; i < snapshots.length; i += BULK_INSERT_BATCH_SIZE) {
    const chunk = snapshots.slice(i, i + BULK_INSERT_BATCH_SIZE);
    const placeholders: string[] = [];
    const params: unknown[] = [];

    for (let j = 0; j < chunk.length; j++) {
      const snap = chunk[j];
      const base = j * 6;
      placeholders.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`
      );
      params.push(
        uuidv4(),
        boardId,
        snap.data,
        snap.archived_at ?? null,
        snap.created_at || fallbackNow,
        snap.updated_at || snap.created_at || fallbackNow
      );
    }

    await db.execute(
      `INSERT INTO records (id, board_id, data, archived_at, created_at, updated_at)
       VALUES ${placeholders.join(", ")}`,
      params
    );
    done += chunk.length;
    onProgress?.(done, snapshots.length);
  }

  return done;
}
