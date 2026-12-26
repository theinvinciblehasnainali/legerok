import type { Field, RecordData, RecordItem } from "@/types";
import { getDb } from "@/lib/db";
import { isEmptyFieldValue, formatValuePreview } from "@/lib/duplicates";
import { getRecords, parseRecordData } from "@/lib/records";

export interface OrphanedKeyInfo {
  key: string;
  /** Records that contain this key (including empty values). */
  presentCount: number;
  /** Records that contain a non-empty value for this key. */
  nonEmptyCount: number;
  totalRecords: number;
  samples: string[];
  suggestedFieldKey: string | null;
}

export function humanizeFieldKey(key: string): string {
  const cleaned = key
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return key;
  return cleaned
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function suggestTargetFieldKey(orphanKey: string, fields: Field[]): string | null {
  const target = orphanKey.toLowerCase();
  const nonFormula = fields.filter((f) => f.type !== "formula");
  if (nonFormula.length === 0) return null;

  // Prefer suffix/substring matches like "first_contact_date" -> "contact_date".
  let bestKey: string | null = null;
  let bestScore = 0;
  const orphanTokens = new Set(target.split(/[^a-z0-9]+/).filter(Boolean));

  for (const f of nonFormula) {
    const fKey = f.key.toLowerCase();
    const fName = f.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    let score = 0;
    if (target.includes(fKey) || fKey.includes(target)) score += 3;
    if (target.includes(fName) || fName.includes(target)) score += 2;
    const fTokens = fKey.split(/[^a-z0-9]+/).filter(Boolean);
    const shared = fTokens.filter((t) => orphanTokens.has(t)).length;
    if (shared > 0) score += shared;
    if (score > bestScore) {
      bestScore = score;
      bestKey = f.key;
    }
  }

  return bestScore >= 2 ? bestKey : null;
}

/**
 * Audits all records on a board (active + archived) for JSON keys
 * that are no longer present in the board's field schema.
 */
export function auditOrphanedKeys(
  records: RecordItem[],
  fields: Field[]
): OrphanedKeyInfo[] {
  const schemaKeys = new Set(fields.map((f) => f.key));
  const stats = new Map<
    string,
    { presentCount: number; nonEmptyCount: number; samples: string[] }
  >();

  for (const rec of records) {
    const data = parseRecordData(rec.data);
    for (const [k, v] of Object.entries(data)) {
      if (schemaKeys.has(k)) continue;
      let entry = stats.get(k);
      if (!entry) {
        entry = { presentCount: 0, nonEmptyCount: 0, samples: [] };
        stats.set(k, entry);
      }
      entry.presentCount++;
      if (!isEmptyFieldValue(v)) {
        entry.nonEmptyCount++;
        if (entry.samples.length < 3) {
          const preview = formatValuePreview(v);
          if (preview && !entry.samples.includes(preview)) {
            entry.samples.push(preview);
          }
        }
      }
    }
  }

  const results: OrphanedKeyInfo[] = [];
  for (const [key, entry] of stats) {
    results.push({
      key,
      presentCount: entry.presentCount,
      nonEmptyCount: entry.nonEmptyCount,
      totalRecords: records.length,
      samples: entry.samples,
      suggestedFieldKey: suggestTargetFieldKey(key, fields),
    });
  }

  results.sort((a, b) => {
    if (b.nonEmptyCount !== a.nonEmptyCount) return b.nonEmptyCount - a.nonEmptyCount;
    return a.key.localeCompare(b.key);
  });

  return results;
}

/**
 * Directly removes a key from every record's JSON on a board (active + archived)
 * without triggering automations or Relay hooks.
 */
export async function stripKeyFromBoardRecords(
  boardId: string,
  key: string
): Promise<number> {
  const records = await getRecords(boardId);
  if (records.length === 0) return 0;

  const updates: { id: string; json: string }[] = [];
  for (const rec of records) {
    const data = parseRecordData(rec.data);
    if (!(key in data)) continue;
    const next: RecordData = { ...data };
    delete next[key];
    updates.push({ id: rec.id, json: JSON.stringify(next) });
  }

  if (updates.length === 0) return 0;
  const db = await getDb();
  const now = new Date().toISOString();
  for (const u of updates) {
    await db.execute(
      "UPDATE records SET data = $1, updated_at = $2 WHERE id = $3",
      [u.json, now, u.id]
    );
  }
  return updates.length;
}

/**
 * Directly remaps an orphaned key into an existing field key across all records
 * (active + archived) without triggering automations or Relay hooks.
 */
export async function remapOrphanedKeyInBoard(
  boardId: string,
  fromKey: string,
  toKey: string,
  mode: "fill_blanks" | "overwrite"
): Promise<{ movedCount: number; strippedCount: number }> {
  if (fromKey === toKey) return { movedCount: 0, strippedCount: 0 };
  const records = await getRecords(boardId);
  if (records.length === 0) return { movedCount: 0, strippedCount: 0 };

  const updates: { id: string; json: string }[] = [];
  let movedCount = 0;

  for (const rec of records) {
    const data = parseRecordData(rec.data);
    if (!(fromKey in data)) continue;
    const next: RecordData = { ...data };
    const srcVal = next[fromKey];
    const shouldCopy =
      !isEmptyFieldValue(srcVal) &&
      (mode === "overwrite" || isEmptyFieldValue(next[toKey]));
    if (shouldCopy) {
      next[toKey] = srcVal;
      movedCount++;
    }
    delete next[fromKey];
    updates.push({ id: rec.id, json: JSON.stringify(next) });
  }

  if (updates.length === 0) return { movedCount: 0, strippedCount: 0 };
  const db = await getDb();
  const now = new Date().toISOString();
  for (const u of updates) {
    await db.execute(
      "UPDATE records SET data = $1, updated_at = $2 WHERE id = $3",
      [u.json, now, u.id]
    );
  }

  return { movedCount, strippedCount: updates.length };
}
