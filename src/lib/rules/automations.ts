import type { Field, RecordData, RecordItem } from "@/types";
import { getFields } from "@/lib/fields";
import { notify } from "@/lib/notifications";
import { parseRecordData } from "@/lib/records";
import { evaluateGroup, type EvalContext } from "./conditions";
import { getBoardRules } from "./db";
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

function makeEvalContext(
  fields: Map<string, ConditionField>,
  data: RecordData,
  now: Date,
  recordMeta?: RecordItem | null
): EvalContext {
  const nowIso = now.toISOString();
  const record: RecordItem = {
    id: recordMeta?.id ?? "pending-record",
    board_id: recordMeta?.board_id ?? "",
    data: "",
    created_at: recordMeta?.created_at ?? nowIso,
    updated_at: nowIso,
  };
  return { record, data, fields, now };
}

export interface AutomationRunResult {
  data: RecordData;
  firedRules: string[];
  notifications: {
    type: "info" | "success" | "warning";
    title: string;
    message: string;
  }[];
}

/**
 * Evaluates all enabled automation rules once in order (no recursive
 * re-triggering) and returns the updated record data + pending notifications.
 */
export function applyAutomations(opts: {
  event: "create" | "update";
  rules: AutomationRule[];
  fields: Field[];
  beforeRecord?: RecordItem | null;
  afterData: RecordData;
  now?: Date;
}): AutomationRunResult {
  const now = opts.now ?? new Date();
  const nextData: RecordData = { ...opts.afterData };
  const firedRules: string[] = [];
  const notifications: AutomationRunResult["notifications"] = [];

  const enabled = opts.rules.filter((r) => r.enabled);
  if (enabled.length === 0) {
    return { data: nextData, firedRules, notifications };
  }

  const fieldMap = buildFieldMap(opts.fields);
  const fieldsByKey = new Map(opts.fields.map((f) => [f.key, f]));
  const beforeData = opts.beforeRecord
    ? parseRecordData(opts.beforeRecord.data)
    : null;

  for (const rule of enabled) {
    const { trigger, timing, when, actions } = rule.config;
    if (trigger === "on_create" && opts.event !== "create") continue;
    if (trigger === "on_update" && opts.event !== "update") continue;
    if (when.conditions.length === 0 || actions.length === 0) continue;

    const afterCtx = makeEvalContext(fieldMap, nextData, now, opts.beforeRecord);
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

    firedRules.push(rule.name);

    for (const action of actions) {
      if (action.type === "set_field") {
        const target = fieldsByKey.get(action.field);
        if (!target) continue;
        if (
          action.useToday &&
          (target.type === "date" || target.type === "datetime")
        ) {
          nextData[action.field] = formatLocalDate(
            now,
            target.type === "datetime"
          );
        } else if (target.type === "number") {
          const num = Number(action.value);
          nextData[action.field] =
            action.value === "" || !Number.isFinite(num) ? null : num;
        } else {
          nextData[action.field] = action.value;
        }
      } else if (action.type === "clear_field") {
        const target = fieldsByKey.get(action.field);
        if (!target) continue;
        if (target.type === "checkbox") nextData[action.field] = false;
        else if (target.type === "multi_select") nextData[action.field] = [];
        else if (target.type === "number") nextData[action.field] = null;
        else nextData[action.field] = "";
      } else if (action.type === "increment_number") {
        const target = fieldsByKey.get(action.field);
        if (!target || target.type !== "number") continue;
        const current = Number(nextData[action.field] ?? 0);
        const base = Number.isFinite(current) ? current : 0;
        const delta = Number.isFinite(action.amount) ? action.amount : 0;
        nextData[action.field] = base + delta;
      } else if (action.type === "notify") {
        notifications.push({
          type: action.notificationType,
          title: action.title.trim() || rule.name,
          message: action.message.trim(),
        });
      }
    }
  }

  return { data: nextData, firedRules, notifications };
}

/**
 * Loads the board's automation rules + fields, runs matching automations,
 * dispatches any notifications, and returns the updated RecordData.
 */
export async function runBoardAutomations(opts: {
  boardId: string;
  event: "create" | "update";
  beforeRecord?: RecordItem | null;
  afterData: RecordData;
}): Promise<RecordData> {
  const rules = (await getBoardRules(opts.boardId, "automation")).filter(
    isAutomation
  );
  if (rules.every((r) => !r.enabled)) {
    return opts.afterData;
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

  return res.data;
}

export function describeAction(
  action: AutomationAction,
  fieldMap: Map<string, ConditionField>
): string {
  if (action.type === "set_field") {
    const name = fieldMap.get(action.field)?.name ?? "(missing field)";
    if (action.useToday) return `Set ${name} to Today`;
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
  return `Notify "${action.title || "Automation"}"`;
}
