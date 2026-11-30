import type { Field, RecordData, RecordItem } from "@/types";
import { evaluateGroup, type EvalContext } from "./conditions";
import { buildFieldMap } from "./reminders";
import type {
  AnyRule,
  FormLogicRule,
  ValidationRule,
} from "./types";

export function isValidation(rule: AnyRule): rule is ValidationRule {
  return rule.kind === "validation";
}

export function isFormLogic(rule: AnyRule): rule is FormLogicRule {
  return rule.kind === "form_logic";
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
