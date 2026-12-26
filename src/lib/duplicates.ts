import type { Field, RecordData, RecordItem } from "@/types";
import { hasFormula } from "@/lib/formula";
import { parseRecordData } from "@/lib/records";

export type KeeperStrategy = "most_complete" | "oldest" | "newest";

export interface DuplicateGroup {
  id: string;
  records: RecordItem[];
  dataById: Map<string, RecordData>;
  keySummary: string;
  hasDifferences: boolean;
  differingFieldKeys: string[];
  defaultKeeperId: string;
}

function normalizeVal(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (Array.isArray(val)) {
    return val
      .map((v) => String(v).trim().toLowerCase())
      .filter(Boolean)
      .sort()
      .join("|");
  }
  if (typeof val === "boolean") return val ? "true" : "false";
  return String(val).trim().toLowerCase();
}

export function isEmptyFieldValue(val: unknown): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === "string") return val.trim() === "";
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

export function getComparableFields(fields: Field[]): Field[] {
  return fields.filter((f) => f.type !== "formula" && !hasFormula(f));
}

function recordTimestamp(rec: RecordItem, mode: "created" | "updated"): number {
  const iso = mode === "updated" ? rec.updated_at || rec.created_at : rec.created_at;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

export function pickDefaultKeeper(
  records: RecordItem[],
  dataById: Map<string, RecordData>,
  comparableFields: Field[],
  strategy: KeeperStrategy
): string {
  const sorted = [...records].sort((a, b) => {
    if (strategy === "oldest") {
      return recordTimestamp(a, "created") - recordTimestamp(b, "created");
    }
    if (strategy === "newest") {
      return recordTimestamp(b, "created") - recordTimestamp(a, "created");
    }
    // "most_complete": highest count of non-empty fields, tie-break by newest
    const countFilled = (id: string) => {
      const data = dataById.get(id) ?? {};
      let n = 0;
      for (const f of comparableFields) {
        if (!isEmptyFieldValue(data[f.key])) n++;
      }
      return n;
    };
    const diff = countFilled(b.id) - countFilled(a.id);
    if (diff !== 0) return diff;
    return recordTimestamp(b, "updated") - recordTimestamp(a, "updated");
  });
  return sorted[0].id;
}

export function formatValuePreview(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (Array.isArray(val)) return val.join(", ");
  if (typeof val === "boolean") return val ? "Yes" : "No";
  const s = String(val).trim();
  return s.length > 48 ? `${s.slice(0, 48)}…` : s;
}

export function findDuplicateGroups(
  records: RecordItem[],
  fields: Field[],
  keyFieldKeys: string[],
  strategy: KeeperStrategy
): DuplicateGroup[] {
  const comparableFields = getComparableFields(fields);
  const validKeys = keyFieldKeys.filter((k) =>
    comparableFields.some((f) => f.key === k)
  );
  if (validKeys.length === 0) return [];

  const activeRecords = records.filter((r) => !r.archived_at);
  const buckets = new Map<
    string,
    { records: RecordItem[]; dataById: Map<string, RecordData>; displayParts: string[] }
  >();

  for (const rec of activeRecords) {
    const data = parseRecordData(rec.data);
    const normalizedParts: string[] = [];
    const displayParts: string[] = [];
    let hasNonEmpty = false;

    for (const k of validKeys) {
      const norm = normalizeVal(data[k]);
      normalizedParts.push(norm);
      if (norm !== "") {
        hasNonEmpty = true;
        if (displayParts.length < 3) {
          displayParts.push(formatValuePreview(data[k]));
        }
      }
    }

    // Ignore records where all selected match fields are blank.
    if (!hasNonEmpty) continue;

    const bucketKey = JSON.stringify(normalizedParts);
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = { records: [], dataById: new Map(), displayParts };
      buckets.set(bucketKey, bucket);
    }
    bucket.records.push(rec);
    bucket.dataById.set(rec.id, data);
  }

  const groups: DuplicateGroup[] = [];
  for (const [id, bucket] of buckets) {
    if (bucket.records.length < 2) continue;

    const differingFieldKeys: string[] = [];
    for (const f of comparableFields) {
      const firstNorm = normalizeVal(bucket.dataById.get(bucket.records[0].id)?.[f.key]);
      for (let i = 1; i < bucket.records.length; i++) {
        const curNorm = normalizeVal(bucket.dataById.get(bucket.records[i].id)?.[f.key]);
        if (curNorm !== firstNorm) {
          differingFieldKeys.push(f.key);
          break;
        }
      }
    }

    const defaultKeeperId = pickDefaultKeeper(
      bucket.records,
      bucket.dataById,
      comparableFields,
      strategy
    );

    groups.push({
      id,
      records: bucket.records,
      dataById: bucket.dataById,
      keySummary: bucket.displayParts.join(" · ") || "Duplicate group",
      hasDifferences: differingFieldKeys.length > 0,
      differingFieldKeys,
      defaultKeeperId,
    });
  }

  // Show conflicting groups first, then largest duplicate clusters first.
  groups.sort((a, b) => {
    if (a.hasDifferences !== b.hasDifferences) {
      return a.hasDifferences ? -1 : 1;
    }
    return b.records.length - a.records.length;
  });

  return groups;
}

export function buildFillBlanksPatch(
  keeperData: RecordData,
  removedRecords: RecordItem[],
  removedDataById: Map<string, RecordData>,
  comparableFields: Field[]
): { nextData: RecordData; filledFieldKeys: string[] } {
  const orderedRemoved = [...removedRecords].sort(
    (a, b) => recordTimestamp(b, "updated") - recordTimestamp(a, "updated")
  );
  const nextData: RecordData = { ...keeperData };
  const filledFieldKeys: string[] = [];

  for (const f of comparableFields) {
    if (!isEmptyFieldValue(nextData[f.key])) continue;
    for (const rem of orderedRemoved) {
      const candidate = removedDataById.get(rem.id)?.[f.key];
      if (candidate !== undefined && !isEmptyFieldValue(candidate)) {
        nextData[f.key] = candidate;
        filledFieldKeys.push(f.key);
        break;
      }
    }
  }

  return { nextData, filledFieldKeys };
}
