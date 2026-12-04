import { v4 as uuidv4 } from "uuid";
import type { Field, FieldValue, RecordData, RecordItem } from "@/types";
import { getDb } from "@/lib/db";
import { getFields } from "@/lib/fields";
import { notify } from "@/lib/notifications";
import { parseRecordData } from "@/lib/records";
import { evaluateGroup, type EvalContext } from "./conditions";
import { addRuleRunLog, getBoardRules } from "./db";
import { buildFieldMap } from "./reminders";
import type {
  AnyRule,
  AutomationAction,
  AutomationRule,
  ConditionField,
} from "./types";

export function isAutomation(rule: AnyRule): rule is AutomationRule {
  return rule.kind === "automation";
}

function formatLocalDate(d: Date, withTime: boolean): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (!withTime) return datePart;
  return `${datePart}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatFieldVal(val: FieldValue | undefined): string {
  if (val === undefined || val === null) return "";
  return Array.isArray(val) ? val.join(", ") : String(val);
}

export function interpolateText(
  template: string,
  data: RecordData,
  fields?: Field[]
): string {
  const byName = fields
    ? new Map(fields.map((f) => [f.name.trim().toLowerCase(), f.key]))
    : null;
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, rawToken: string) => {
    const token = rawToken.trim();
    if (token in data) return formatFieldVal(data[token]);
    const matchedKey = byName?.get(token.toLowerCase());
    if (matchedKey) return formatFieldVal(data[matchedKey]);
    return "";
  });
}

function makeEvalContext(
  fields: Map<string, ConditionField>,
  data: RecordData,
  now: Date,
  recordMeta?: RecordItem | null,
  previousData?: RecordData
): EvalContext {
  const nowIso = now.toISOString();
  const record: RecordItem = {
    id: recordMeta?.id ?? "pending-record",
    board_id: recordMeta?.board_id ?? "",
    data: "",
    created_at: recordMeta?.created_at ?? nowIso,
    updated_at: nowIso,
  };
  return { record, data, previousData, fields, now };
}

export interface FiredAutomationEntry {
  ruleId: string;
  ruleName: string;
  summary: string;
}

export interface AutomationRunResult {
  data: RecordData;
  fired: FiredAutomationEntry[];
  notifications: {
    type: "info" | "success" | "warning";
    title: string;
    message: string;
  }[];
  archiveDecision: boolean | null;
  copyToBoards: string[];
}

/**
 * Evaluates all enabled automation rules once in order (no recursive
 * re-triggering) and returns the updated record data + side effects.
 */
export function applyAutomations(opts: {
  event: "create" | "update" | "schedule" | "manual";
  rules: AutomationRule[];
  fields: Field[];
  beforeRecord?: RecordItem | null;
  afterData: RecordData;
  now?: Date;
}): AutomationRunResult {
  const now = opts.now ?? new Date();
  const nextData: RecordData = { ...opts.afterData };
  const fired: FiredAutomationEntry[] = [];
  const notifications: AutomationRunResult["notifications"] = [];
  let archiveDecision: boolean | null = null;
  const copyToBoards: string[] = [];

  const enabled = opts.rules.filter((r) => r.enabled || opts.event === "manual");
  if (enabled.length === 0) {
    return { data: nextData, fired, notifications, archiveDecision, copyToBoards };
  }

  const fieldMap = buildFieldMap(opts.fields);
  const fieldsByKey = new Map(opts.fields.map((f) => [f.key, f]));
  const beforeData = opts.beforeRecord
    ? parseRecordData(opts.beforeRecord.data)
    : undefined;

  for (const rule of enabled) {
    const { trigger, timing, when, actions } = rule.config;
    if (opts.event !== "manual") {
      if (trigger === "on_create" && opts.event !== "create") continue;
      if (trigger === "on_update" && opts.event !== "update") continue;
      if (
        (trigger === "on_create" ||
          trigger === "on_update" ||
          trigger === "on_create_or_update") &&
        opts.event === "schedule"
      ) {
        continue;
      }
      if (trigger === "on_schedule" && opts.event !== "schedule") continue;
    }
    if (when.conditions.length === 0 || actions.length === 0) continue;

    const afterCtx = makeEvalContext(
      fieldMap,
      nextData,
      now,
      opts.beforeRecord,
      opts.event === "update" ? beforeData : undefined
    );
    const afterMatches = evaluateGroup(when, afterCtx);
    if (!afterMatches) continue;

    if (
      timing === "when_became_true" &&
      opts.event === "update" &&
      beforeData &&
      opts.beforeRecord
    ) {
      const beforeCtx = makeEvalContext(
        fieldMap,
        beforeData,
        now,
        opts.beforeRecord
      );
      if (evaluateGroup(when, beforeCtx)) {
        continue;
      }
    }

    const actionSummaries: string[] = [];

    for (const action of actions) {
      if (action.type === "set_field") {
        const target = fieldsByKey.get(action.field);
        if (!target) continue;
        if (action.copyFromField && fieldsByKey.has(action.copyFromField)) {
          nextData[action.field] = nextData[action.copyFromField] ?? null;
          actionSummaries.push(`Copied to ${target.name}`);
        } else if (
          action.useToday &&
          (target.type === "date" || target.type === "datetime")
        ) {
          const stamped = new Date(now);
          const offset = Number(action.dateOffsetDays ?? 0);
          if (Number.isFinite(offset) && offset !== 0) {
            stamped.setDate(stamped.getDate() + offset);
          }
          nextData[action.field] = formatLocalDate(
            stamped,
            target.type === "datetime"
          );
          actionSummaries.push(`Stamped ${target.name}`);
        } else if (target.type === "number") {
          const num = Number(action.value);
          nextData[action.field] =
            action.value === "" || !Number.isFinite(num) ? null : num;
          actionSummaries.push(`Set ${target.name}`);
        } else if (typeof action.value === "string") {
          nextData[action.field] = interpolateText(
            action.value,
            nextData,
            opts.fields
          );
          actionSummaries.push(`Set ${target.name}`);
        } else {
          nextData[action.field] = action.value;
          actionSummaries.push(`Set ${target.name}`);
        }
      } else if (action.type === "clear_field") {
        const target = fieldsByKey.get(action.field);
        if (!target) continue;
        if (target.type === "checkbox") nextData[action.field] = false;
        else if (target.type === "multi_select") nextData[action.field] = [];
        else if (target.type === "number") nextData[action.field] = null;
        else nextData[action.field] = "";
        actionSummaries.push(`Cleared ${target.name}`);
      } else if (action.type === "increment_number") {
        const target = fieldsByKey.get(action.field);
        if (!target || target.type !== "number") continue;
        const current = Number(nextData[action.field] ?? 0);
        const base = Number.isFinite(current) ? current : 0;
        const delta = Number.isFinite(action.amount) ? action.amount : 0;
        nextData[action.field] = base + delta;
        actionSummaries.push(
          `Changed ${target.name} by ${delta >= 0 ? "+" : ""}${delta}`
        );
      } else if (action.type === "modify_tags") {
        const target = fieldsByKey.get(action.field);
        if (!target || target.type !== "multi_select") continue;
        const existing = Array.isArray(nextData[action.field])
          ? (nextData[action.field] as string[])
          : [];
        if (action.mode === "add") {
          const merged = Array.from(new Set([...existing, ...action.tags]));
          nextData[action.field] = merged;
          actionSummaries.push(`Added tags to ${target.name}`);
        } else {
          const toRemove = new Set(action.tags);
          nextData[action.field] = existing.filter((t) => !toRemove.has(t));
          actionSummaries.push(`Removed tags from ${target.name}`);
        }
      } else if (action.type === "append_text") {
        const target = fieldsByKey.get(action.field);
        if (!target) continue;
        const addition = interpolateText(action.text, nextData, opts.fields);
        if (!addition) continue;
        const prev = formatFieldVal(nextData[action.field]);
        const sep = target.type === "long_text" ? "\n" : " ";
        nextData[action.field] = prev ? `${prev}${sep}${addition}` : addition;
        actionSummaries.push(`Appended to ${target.name}`);
      } else if (action.type === "archive_record") {
        archiveDecision = action.archive;
        actionSummaries.push(
          action.archive ? "Archived record" : "Unarchived record"
        );
      } else if (action.type === "copy_to_board") {
        if (action.targetBoardId) {
          copyToBoards.push(action.targetBoardId);
          actionSummaries.push("Copied to another board");
        }
      } else if (action.type === "notify") {
        notifications.push({
          type: action.notificationType,
          title: interpolateText(
            action.title.trim() || rule.name,
            nextData,
            opts.fields
          ),
          message: interpolateText(
            action.message.trim(),
            nextData,
            opts.fields
          ),
        });
        actionSummaries.push("Sent notification");
      }
    }

    fired.push({
      ruleId: rule.id,
      ruleName: rule.name,
      summary: actionSummaries.join(", ") || "Matched",
    });
  }

  return { data: nextData, fired, notifications, archiveDecision, copyToBoards };
}

export async function copyRecordToBoard(
  sourceData: RecordData,
  sourceFields: Field[],
  targetBoardId: string
): Promise<void> {
  const targetFields = await getFields(targetBoardId);
  if (targetFields.length === 0) return;

  const sourceByName = new Map(
    sourceFields.map((f) => [f.name.trim().toLowerCase(), f.key])
  );
  const targetData: RecordData = {};
  for (const tf of targetFields) {
    if (tf.key in sourceData) {
      targetData[tf.key] = sourceData[tf.key];
    } else {
      const matchedKey = sourceByName.get(tf.name.trim().toLowerCase());
      if (matchedKey && matchedKey in sourceData) {
        targetData[tf.key] = sourceData[matchedKey];
      }
    }
  }

  const db = await getDb();
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO records (id, board_id, data, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [uuidv4(), targetBoardId, JSON.stringify(targetData), now, now]
  );
}

/**
 * Loads the board's automation rules + fields, runs matching automations,
 * executes side effects (copy/notify/logs), and returns updated data + archive flag.
 */
export async function runBoardAutomations(opts: {
  boardId: string;
  event: "create" | "update";
  recordId: string;
  beforeRecord?: RecordItem | null;
  afterData: RecordData;
}): Promise<{ data: RecordData; archiveDecision: boolean | null }> {
  const rules = (await getBoardRules(opts.boardId, "automation")).filter(
    isAutomation
  );
  if (rules.every((r) => !r.enabled)) {
    return { data: opts.afterData, archiveDecision: null };
  }

  const fields = await getFields(opts.boardId);
  const res = applyAutomations({
    event: opts.event,
    rules,
    fields,
    beforeRecord: opts.beforeRecord,
    afterData: opts.afterData,
  });

  for (const n of res.notifications) {
    notify[n.type](n.title, n.message);
  }
  for (const targetBoardId of res.copyToBoards) {
    if (targetBoardId !== opts.boardId) {
      await copyRecordToBoard(res.data, fields, targetBoardId);
    }
  }
  for (const entry of res.fired) {
    await addRuleRunLog({
      boardId: opts.boardId,
      ruleId: entry.ruleId,
      ruleName: entry.ruleName,
      recordId: opts.recordId,
      triggerType: opts.event,
      summary: entry.summary,
    });
  }

  return { data: res.data, archiveDecision: res.archiveDecision };
}

/**
 * Runs a single automation rule manually across all active records on a board.
 */
export async function runAutomationNow(
  rule: AutomationRule,
  boardId: string
): Promise<number> {
  const db = await getDb();
  const [fields, allRecords] = await Promise.all([
    getFields(boardId),
    db.select<RecordItem[]>(
      "SELECT * FROM records WHERE board_id = $1 ORDER BY created_at DESC",
      [boardId]
    ),
  ]);
  const activeRecords = allRecords.filter((r) => !r.archived_at);
  let matchedCount = 0;
  const now = new Date();

  for (const rec of activeRecords) {
    const res = applyAutomations({
      event: "manual",
      rules: [rule],
      fields,
      beforeRecord: rec,
      afterData: parseRecordData(rec.data),
      now,
    });
    if (res.fired.length === 0) continue;

    matchedCount++;
    const archivedAt =
      res.archiveDecision === true
        ? now.toISOString()
        : res.archiveDecision === false
          ? null
          : rec.archived_at ?? null;

    await db.execute(
      `UPDATE records SET data = $1, archived_at = $2, updated_at = $3 WHERE id = $4`,
      [JSON.stringify(res.data), archivedAt, now.toISOString(), rec.id]
    );

    for (const n of res.notifications) {
      notify[n.type](n.title, n.message);
    }
    for (const targetBoardId of res.copyToBoards) {
      if (targetBoardId !== boardId) {
        await copyRecordToBoard(res.data, fields, targetBoardId);
      }
    }
    for (const entry of res.fired) {
      await addRuleRunLog({
        boardId,
        ruleId: entry.ruleId,
        ruleName: entry.ruleName,
        recordId: rec.id,
        triggerType: "manual",
        summary: entry.summary,
      });
    }
  }

  return matchedCount;
}

export function describeAction(
  action: AutomationAction,
  fieldMap: Map<string, ConditionField>,
  boardNames?: Map<string, string>
): string {
  if (action.type === "set_field") {
    const name = fieldMap.get(action.field)?.name ?? "(missing field)";
    if (action.copyFromField) {
      const src = fieldMap.get(action.copyFromField)?.name ?? "(missing)";
      return `Set ${name} from ${src}`;
    }
    if (action.useToday) {
      const off = Number(action.dateOffsetDays ?? 0);
      return off !== 0
        ? `Set ${name} to Today ${off > 0 ? `+${off}` : off}d`
        : `Set ${name} to Today`;
    }
    const val = Array.isArray(action.value)
      ? action.value.join(", ")
      : String(action.value);
    return `Set ${name} = ${val || '""'}`;
  }
  if (action.type === "clear_field") {
    const name = fieldMap.get(action.field)?.name ?? "(missing field)";
    return `Clear ${name}`;
  }
  if (action.type === "increment_number") {
    const name = fieldMap.get(action.field)?.name ?? "(missing field)";
    const sign = action.amount >= 0 ? "+" : "";
    return `Change ${name} by ${sign}${action.amount}`;
  }
  if (action.type === "modify_tags") {
    const name = fieldMap.get(action.field)?.name ?? "(missing field)";
    return `${action.mode === "add" ? "Add" : "Remove"} tags on ${name}`;
  }
  if (action.type === "append_text") {
    const name = fieldMap.get(action.field)?.name ?? "(missing field)";
    return `Append to ${name}`;
  }
  if (action.type === "archive_record") {
    return action.archive ? "Archive record" : "Unarchive record";
  }
  if (action.type === "copy_to_board") {
    const bName = boardNames?.get(action.targetBoardId) ?? "another board";
    return `Copy to ${bName}`;
  }
  return `Notify "${action.title || "Automation"}"`;
}
