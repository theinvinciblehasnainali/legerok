import type { Field, RecordData, RecordItem } from "@/types";
import { parseRecordData } from "@/lib/records";
import { evaluateGroup, type EvalContext } from "./conditions";
import { buildFieldMap } from "./reminders";
import type {
  AnyRule,
  DefaultsRule,
  DuplicateRule,
  FormLogicRule,
  ValidationRule,
} from "./types";

export function isValidation(rule: AnyRule): rule is ValidationRule {
  return rule.kind === "validation";
}

export function isFormLogic(rule: AnyRule): rule is FormLogicRule {
  return rule.kind === "form_logic";
}

export function isDefaults(rule: AnyRule): rule is DefaultsRule {
  return rule.kind === "defaults";
}

export function isDuplicate(rule: AnyRule): rule is DuplicateRule {
  return rule.kind === "duplicate";
}

/** Rules that act while a record is being edited in the form. */
export function isFormTimeRule(rule: AnyRule): boolean {
  return isValidation(rule) || isFormLogic(rule);
}

function formContext(
  fields: Field[],
  data: RecordData,
  editing: RecordItem | null
): EvalContext {
  const nowIso = new Date().toISOString();
  const record: RecordItem = {
    id: editing?.id ?? "new-record",
    board_id: editing?.board_id ?? "",
    data: "",
    created_at: editing?.created_at ?? nowIso,
    updated_at: nowIso,
  };
  return { record, data, fields: buildFieldMap(fields), now: new Date() };
}

export interface FormLogicState {
  hidden: Set<string>;
  required: Set<string>;
}

/** Which fields are hidden / required given the current form values. */
export function computeFormLogic(
  rules: AnyRule[],
  fields: Field[],
  data: RecordData,
  editing: RecordItem | null
): FormLogicState {
  const hidden = new Set<string>();
  const required = new Set<string>();
  const logic = rules.filter(isFormLogic).filter((r) => r.enabled);
  if (logic.length === 0) return { hidden, required };

  const realKeys = new Set(fields.map((f) => f.key));
  const ctx = formContext(fields, data, editing);

  const showRules = new Map<string, boolean[]>();
  for (const rule of logic) {
    const target = rule.config.targetField;
    if (!target || !realKeys.has(target)) continue;
    const active = evaluateGroup(rule.config.when, ctx);

    if (rule.config.effect === "hide" && active) hidden.add(target);
    if (rule.config.effect === "require" && active) required.add(target);
    if (rule.config.effect === "show") {
      const list = showRules.get(target) ?? [];
      list.push(active);
      showRules.set(target, list);
    }
  }
  // A "show only when" field stays visible if any of its show rules hold.
  for (const [target, results] of showRules) {
    if (!results.some(Boolean)) hidden.add(target);
  }
  return { hidden, required };
}

export interface RuleViolation {
  ruleId: string;
  severity: "error" | "warning";
  message: string;
  targetField: string | null;
}

/** Validation rules violated by the current form values. */
export function computeViolations(
  rules: AnyRule[],
  fields: Field[],
  data: RecordData,
  editing: RecordItem | null,
  hiddenFields: Set<string>
): RuleViolation[] {
  const validation = rules.filter(isValidation).filter((r) => r.enabled);
  if (validation.length === 0) return [];

  const realKeys = new Set(fields.map((f) => f.key));
  const ctx = formContext(fields, data, editing);
  const violations: RuleViolation[] = [];

  for (const rule of validation) {
    const { targetField, message, severity, when } = rule.config;
    // Skip rules whose target field was deleted or is currently hidden.
    if (targetField && (!realKeys.has(targetField) || hiddenFields.has(targetField))) {
      continue;
    }
    if (!evaluateGroup(when, ctx)) continue;
    violations.push({
      ruleId: rule.id,
      severity,
      message: message.trim() || rule.name,
      targetField,
    });
  }
  return violations;
}

function formatLocalDate(d: Date, withTime: boolean): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${datePart}T${pad(d.getHours())}:${pad(d.getMinutes())}` : datePart;
}

/** Applies enabled Defaults rules to a newly initialized record. */
export function applyDefaultRules(
  rules: AnyRule[],
  fields: Field[],
  baseData: RecordData,
  now = new Date()
): RecordData {
  const defaults = rules.filter(isDefaults).filter((r) => r.enabled);
  if (defaults.length === 0) return baseData;

  const fieldsByKey = new Map(fields.map((f) => [f.key, f]));
  const next: RecordData = { ...baseData };

  for (const rule of defaults) {
    const key = rule.config.field;
    if (!key) continue;
    const field = fieldsByKey.get(key);
    if (!field) continue;

    if (
      rule.config.useToday &&
      (field.type === "date" || field.type === "datetime")
    ) {
      next[key] = formatLocalDate(now, field.type === "datetime");
    } else {
      next[key] = rule.config.value;
    }
  }
  return next;
}

function normalizeComparable(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (Array.isArray(val)) return val.map((v) => String(v).trim().toLowerCase()).sort().join("|");
  return String(val).trim().toLowerCase();
}

/** Checks enabled Duplicate detection rules against existing board records. */
export function computeDuplicateViolations(
  rules: AnyRule[],
  fields: Field[],
  data: RecordData,
  existingRecords: RecordItem[],
  editing: RecordItem | null,
  hiddenFields: Set<string>
): RuleViolation[] {
  const dupRules = rules.filter(isDuplicate).filter((r) => r.enabled);
  if (dupRules.length === 0) return [];

  const fieldsByKey = new Map(fields.map((f) => [f.key, f]));
  const violations: RuleViolation[] = [];

  for (const rule of dupRules) {
    const activeKeys = rule.config.fields.filter(
      (k) => fieldsByKey.has(k) && !hiddenFields.has(k)
    );
    if (activeKeys.length === 0) continue;

    const currentVals = new Map<string, string>();
    for (const k of activeKeys) {
      currentVals.set(k, normalizeComparable(data[k]));
    }

    // If all checked fields are empty (or for 'all' mode, any is empty), skip.
    const nonEmptyKeys = activeKeys.filter((k) => currentVals.get(k) !== "");
    if (nonEmptyKeys.length === 0) continue;
    if (rule.config.matchMode === "all" && nonEmptyKeys.length < activeKeys.length) {
      continue;
    }

    let matchedField: string | null = null;
    for (const rec of existingRecords) {
      if (editing && rec.id === editing.id) continue;
      const recData = parseRecordData(rec.data);

      if (rule.config.matchMode === "all") {
        const allMatch = activeKeys.every(
          (k) => normalizeComparable(recData[k]) === currentVals.get(k)
        );
        if (allMatch) {
          matchedField = activeKeys[0];
          break;
        }
      } else {
        const hit = nonEmptyKeys.find(
          (k) => normalizeComparable(recData[k]) === currentVals.get(k)
        );
        if (hit) {
          matchedField = hit;
          break;
        }
      }
    }

    if (matchedField) {
      const fieldName = fieldsByKey.get(matchedField)?.name ?? matchedField;
      violations.push({
        ruleId: rule.id,
        severity: rule.config.severity,
        message:
          rule.config.message.trim() ||
          `A record with this ${fieldName} already exists.`,
        targetField: matchedField,
      });
    }
  }

  return violations;
}
