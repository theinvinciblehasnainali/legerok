import type {
  Field,
  FieldType,
  FieldValue,
  RecordData,
  RecordItem,
} from "@/types";
import { parseFieldOptions } from "@/lib/fields";
import type {
  Condition,
  ConditionField,
  ConditionGroup,
  ConditionOperator,
  TimeUnit,
} from "./types";

export const SYSTEM_FIELD_UPDATED = "__updated_at";
export const SYSTEM_FIELD_CREATED = "__created_at";

const SYSTEM_FIELDS: ConditionField[] = [
  {
    key: SYSTEM_FIELD_UPDATED,
    name: "Last updated (record)",
    type: "datetime",
    system: true,
  },
  {
    key: SYSTEM_FIELD_CREATED,
    name: "Created (record)",
    type: "datetime",
    system: true,
  },
];

/** Fields usable in conditions: the board's fields + system fields. */
export function getConditionFields(fields: Field[]): ConditionField[] {
  const real: ConditionField[] = fields.map((f) => ({
    key: f.key,
    name: f.name,
    type: f.type,
    choices: parseFieldOptions(f.options).choices,
  }));
  return [...real, ...SYSTEM_FIELDS];
}

/* ----------------------------- Operators ---------------------------- */

interface OperatorDef {
  value: ConditionOperator;
  label: string;
}

const EMPTY_OPS: OperatorDef[] = [
  { value: "is_empty", label: "is empty" },
  { value: "is_not_empty", label: "is not empty" },
];

export function getOperatorsFor(type: FieldType): OperatorDef[] {
  switch (type) {
    case "date":
    case "datetime":
      return [
        { value: "older_than", label: "is older than" },
        { value: "within_next", label: "is within the next" },
        { value: "is_past", label: "is in the past" },
        { value: "is_future", label: "is in the future" },
        { value: "is_today", label: "is today" },
        ...EMPTY_OPS,
      ];
    case "number":
      return [
        { value: "equals", label: "=" },
        { value: "not_equals", label: "≠" },
        { value: "gt", label: ">" },
        { value: "gte", label: "≥" },
        { value: "lt", label: "<" },
        { value: "lte", label: "≤" },
        ...EMPTY_OPS,
      ];
    case "single_select":
      return [
        { value: "equals", label: "is" },
        { value: "not_equals", label: "is not" },
        { value: "is_any_of", label: "is any of" },
        { value: "is_none_of", label: "is none of" },
        ...EMPTY_OPS,
      ];
    case "multi_select":
      return [
        { value: "contains_any", label: "contains any of" },
        { value: "contains_all", label: "contains all of" },
        { value: "contains_none", label: "contains none of" },
        ...EMPTY_OPS,
      ];
    case "checkbox":
      return [
        { value: "is_checked", label: "is checked" },
        { value: "is_unchecked", label: "is unchecked" },
      ];
    default:
      return [
        { value: "equals", label: "is" },
        { value: "not_equals", label: "is not" },
        { value: "contains", label: "contains" },
        { value: "not_contains", label: "does not contain" },
        ...EMPTY_OPS,
      ];
  }
}

const NO_VALUE_OPS = new Set<ConditionOperator>([
  "is_past",
  "is_future",
  "is_today",
  "is_checked",
  "is_unchecked",
  "is_empty",
  "is_not_empty",
]);

export function operatorNeedsValue(op: ConditionOperator): boolean {
  return !NO_VALUE_OPS.has(op);
}

export function isRelativeTimeOperator(op: ConditionOperator): boolean {
  return op === "older_than" || op === "within_next";
}

export function isMultiValueOperator(op: ConditionOperator): boolean {
  return (
    op === "is_any_of" ||
    op === "is_none_of" ||
    op === "contains_any" ||
    op === "contains_all" ||
    op === "contains_none"
  );
}

export function operatorLabel(type: FieldType, op: ConditionOperator): string {
  return getOperatorsFor(type).find((o) => o.value === op)?.label ?? op;
}

/* ---------------------------- Evaluation ---------------------------- */

export interface EvalContext {
  record: RecordItem;
  data: RecordData;
  fields: Map<string, ConditionField>;
  now: Date;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function unitMs(unit: TimeUnit | undefined): number {
  switch (unit) {
    case "minutes":
      return MINUTE;
    case "hours":
      return HOUR;
    default:
      return DAY;
  }
}

function startOfDay(d: Date): Date {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  return s;
}

function calendarDayDiff(a: Date, b: Date): number {
  // Whole calendar days from b to a (positive if a is later). Rounding
  // absorbs the 23/25-hour days around DST changes.
  return Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / DAY);
}

function parseDate(value: FieldValue | undefined, type: FieldType): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(type === "date" ? `${value}T00:00:00` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isEmptyValue(v: FieldValue | undefined): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

function rawValue(field: ConditionField, ctx: EvalContext): FieldValue | undefined {
  if (field.key === SYSTEM_FIELD_UPDATED) return ctx.record.updated_at;
  if (field.key === SYSTEM_FIELD_CREATED) return ctx.record.created_at;
  return ctx.data[field.key];
}

function toText(v: FieldValue | undefined): string {
  if (v === undefined || v === null) return "";
  return Array.isArray(v) ? v.join(", ") : String(v);
}

function evaluateDate(
  cond: Condition,
  field: ConditionField,
  val: FieldValue | undefined,
  now: Date
): boolean {
  const d = parseDate(val, field.type);
  if (!d) return false;
  const dateOnly = field.type === "date";
  const n = Number(cond.value);

  switch (cond.operator) {
    case "older_than": {
      if (!Number.isFinite(n)) return false;
      const threshold = n * unitMs(cond.unit);
      return dateOnly
        ? calendarDayDiff(now, d) > threshold / DAY
        : now.getTime() - d.getTime() > threshold;
    }
    case "within_next": {
      if (!Number.isFinite(n)) return false;
      const threshold = n * unitMs(cond.unit);
      if (dateOnly) {
        const diff = calendarDayDiff(d, now);
        return diff >= 0 && diff <= threshold / DAY;
      }
      const diff = d.getTime() - now.getTime();
      return diff >= 0 && diff <= threshold;
    }
    case "is_past":
      return dateOnly
        ? calendarDayDiff(d, now) < 0
        : d.getTime() < now.getTime();
    case "is_future":
      return dateOnly
        ? calendarDayDiff(d, now) > 0
        : d.getTime() > now.getTime();
    case "is_today":
      return calendarDayDiff(d, now) === 0;
    default:
      return false;
  }
}

export function evaluateCondition(cond: Condition, ctx: EvalContext): boolean {
  const field = ctx.fields.get(cond.field);
  // A condition on a deleted field can never be satisfied.
  if (!field) return false;

  const val = rawValue(field, ctx);
  const op = cond.operator;

  if (op === "is_empty") return isEmptyValue(val);
  if (op === "is_not_empty") return !isEmptyValue(val);

  if (field.type === "date" || field.type === "datetime") {
    return evaluateDate(cond, field, val, ctx.now);
  }

  if (field.type === "checkbox") {
    if (op === "is_checked") return val === true;
    if (op === "is_unchecked") return val !== true;
    return false;
  }

  if (field.type === "number") {
    const a = typeof val === "number" ? val : Number(val);
    const b = Number(cond.value);
    if (isEmptyValue(val) || !Number.isFinite(a) || !Number.isFinite(b)) {
      return false;
    }
    switch (op) {
      case "equals":
        return a === b;
      case "not_equals":
        return a !== b;
      case "gt":
        return a > b;
      case "gte":
        return a >= b;
      case "lt":
        return a < b;
      case "lte":
        return a <= b;
      default:
        return false;
    }
  }

  if (field.type === "multi_select") {
    const arr = Array.isArray(val) ? val : isEmptyValue(val) ? [] : [String(val)];
    const wanted = Array.isArray(cond.value) ? cond.value : [];
    switch (op) {
      case "contains_any":
        return wanted.some((w) => arr.includes(w));
      case "contains_all":
        return wanted.length > 0 && wanted.every((w) => arr.includes(w));
      case "contains_none":
        return !wanted.some((w) => arr.includes(w));
      default:
        return false;
    }
  }

  // text-like and single_select
  const text = toText(val);
  switch (op) {
    case "equals":
      return text.toLowerCase() === String(cond.value ?? "").toLowerCase();
    case "not_equals":
      return text.toLowerCase() !== String(cond.value ?? "").toLowerCase();
    case "contains":
      return text
        .toLowerCase()
        .includes(String(cond.value ?? "").toLowerCase());
    case "not_contains":
      return !text
        .toLowerCase()
        .includes(String(cond.value ?? "").toLowerCase());
    case "is_any_of": {
      const wanted = Array.isArray(cond.value) ? cond.value : [];
      return wanted.includes(text);
    }
    case "is_none_of": {
      const wanted = Array.isArray(cond.value) ? cond.value : [];
      return !wanted.includes(text);
    }
    default:
      return false;
  }
}

/** An empty group is "false" so it never triggers / never stops. */
export function evaluateGroup(group: ConditionGroup, ctx: EvalContext): boolean {
  if (group.conditions.length === 0) return false;
  return group.match === "any"
    ? group.conditions.some((c) => evaluateCondition(c, ctx))
    : group.conditions.every((c) => evaluateCondition(c, ctx));
}

/* ------------------------------ Display ----------------------------- */

export function describeCondition(
  cond: Condition,
  fieldMap: Map<string, ConditionField>
): string {
  const field = fieldMap.get(cond.field);
  if (!field) return "(missing field)";
  const op = operatorLabel(field.type, cond.operator);
  if (!operatorNeedsValue(cond.operator)) return `${field.name} ${op}`;
  if (isRelativeTimeOperator(cond.operator)) {
    return `${field.name} ${op} ${cond.value ?? "?"} ${cond.unit ?? "days"}`;
  }
  const v = Array.isArray(cond.value)
    ? cond.value.join(", ")
    : String(cond.value ?? "");
  return `${field.name} ${op} ${v || "…"}`;
}

export function describeGroup(
  group: ConditionGroup,
  fieldMap: Map<string, ConditionField>
): string {
  const joiner = group.match === "any" ? " or " : " and ";
  return group.conditions.map((c) => describeCondition(c, fieldMap)).join(joiner);
}

/** Names of fields referenced by conditions that no longer exist. */
export function findMissingFields(
  groups: ConditionGroup[],
  fieldMap: Map<string, ConditionField>
): string[] {
  const missing = new Set<string>();
  for (const g of groups) {
    for (const c of g.conditions) {
      if (!fieldMap.has(c.field)) missing.add(c.field);
    }
  }
  return [...missing];
}
