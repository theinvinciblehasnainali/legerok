import type { Field, RecordItem } from "@/types";
import { parseRecordData } from "@/lib/records";
import {
  evaluateGroup,
  getConditionFields,
  type EvalContext,
} from "./conditions";
import type { AnyRule, ConditionField, ReminderColor, ReminderRule } from "./types";

export const REMINDER_COLORS: Record<
  ReminderColor,
  { label: string; dot: string; badge: string; row: string }
> = {
  red: {
    label: "Red",
    dot: "bg-red-500",
    badge: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300",
    row: "bg-red-50/70 dark:bg-red-500/10",
  },
  amber: {
    label: "Amber",
    dot: "bg-amber-500",
    badge: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
    row: "bg-amber-50/70 dark:bg-amber-500/10",
  },
  blue: {
    label: "Blue",
    dot: "bg-blue-500",
    badge: "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300",
    row: "bg-blue-50/70 dark:bg-blue-500/10",
  },
  green: {
    label: "Green",
    dot: "bg-emerald-500",
    badge:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
    row: "bg-emerald-50/70 dark:bg-emerald-500/10",
  },
  purple: {
    label: "Purple",
    dot: "bg-purple-500",
    badge:
      "bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300",
    row: "bg-purple-50/70 dark:bg-purple-500/10",
  },
  slate: {
    label: "Gray",
    dot: "bg-slate-500",
    badge: "bg-slate-200 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300",
    row: "bg-slate-100/70 dark:bg-slate-500/10",
  },
};

export function isReminder(rule: AnyRule): rule is ReminderRule {
  return rule.kind === "reminder";
}

export function reminderBadgeText(rule: ReminderRule): string {
  return rule.config.label.trim() || rule.name;
}

/** Is this reminder active for this record right now? */
export function isReminderActive(
  rule: ReminderRule,
  ctx: EvalContext
): boolean {
  if (!rule.enabled) return false;
  const { when, unless } = rule.config;
  if (!evaluateGroup(when, ctx)) return false;
  if (unless.conditions.length > 0 && evaluateGroup(unless, ctx)) return false;
  return true;
}

export function buildFieldMap(fields: Field[]): Map<string, ConditionField> {
  return new Map(getConditionFields(fields).map((f) => [f.key, f]));
}

/** record id -> reminders currently active for it (in rule order). */
export function computeActiveReminders(
  rules: ReminderRule[],
  fields: Field[],
  records: RecordItem[],
  now: Date
): Map<string, ReminderRule[]> {
  const result = new Map<string, ReminderRule[]>();
  const enabled = rules.filter((r) => r.enabled);
  if (enabled.length === 0) return result;

  const fieldMap = buildFieldMap(fields);
  for (const record of records) {
    const ctx: EvalContext = {
      record,
      data: parseRecordData(record.data),
      fields: fieldMap,
      now,
    };
    const active = enabled.filter((r) => isReminderActive(r, ctx));
    if (active.length > 0) result.set(record.id, active);
  }
  return result;
}
