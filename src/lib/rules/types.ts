import type { FieldType } from "@/types";

/**
 * Rules framework.
 *
 * A "rule" belongs to a board and has a `kind` which selects its behaviour.
 * Only `reminder` exists today; future kinds (validation, automation, ...)
 * add a new member to `RuleKind`, a config interface, and an entry in
 * `AnyRule`. Storage (`board_rules`) and the condition engine are shared.
 */
export type RuleKind = "reminder" | "format";

export interface RuleBase<K extends RuleKind, C> {
  id: string;
  boardId: string;
  kind: K;
  name: string;
  enabled: boolean;
  position: number;
  config: C;
  createdAt: string;
  updatedAt: string;
}

/* ---------------------------- Conditions ---------------------------- */

export type TimeUnit = "minutes" | "hours" | "days";

export type ConditionOperator =
  // text-like
  | "equals"
  | "not_equals"
  | "contains"
  | "not_contains"
  // number
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  // dates
  | "older_than"
  | "within_next"
  | "is_past"
  | "is_future"
  | "is_today"
  // selects
  | "is_any_of"
  | "is_none_of"
  | "contains_any"
  | "contains_all"
  | "contains_none"
  // checkbox
  | "is_checked"
  | "is_unchecked"
  // universal
  | "is_empty"
  | "is_not_empty";

export type ConditionValue = string | string[];

export interface Condition {
  id: string;
  /** Field key, or a system field key (see SYSTEM_FIELD_KEYS). */
  field: string;
  operator: ConditionOperator;
  value?: ConditionValue;
  unit?: TimeUnit;
}

export interface ConditionGroup {
  match: "all" | "any";
  conditions: Condition[];
}

/** A field as seen by the condition engine (real or system). */
export interface ConditionField {
  key: string;
  name: string;
  type: FieldType;
  choices?: string[];
  system?: boolean;
}

/* ----------------------------- Reminders ---------------------------- */

export type ReminderColor =
  | "red"
  | "amber"
  | "blue"
  | "green"
  | "purple"
  | "slate";

export interface ReminderConfig {
  /** Text shown on the badge. */
  label: string;
  color: ReminderColor;
  /** Field key whose cell gets the badge. null = first column. */
  targetField: string | null;
  /** Reminder is active while these conditions hold... */
  when: ConditionGroup;
  /** ...unless these hold (the "stop" conditions). Empty = never stops. */
  unless: ConditionGroup;
}

export type ReminderRule = RuleBase<"reminder", ReminderConfig>;

/* ------------------------ Conditional formatting --------------------- */

export type RuleColor = ReminderColor;

export interface FormatConfig {
  color: RuleColor;
  /** Color the whole row, or just one field's cell. */
  scope: "row" | "cell";
  /** Field key for scope "cell". */
  targetField: string | null;
  when: ConditionGroup;
}

export type FormatRule = RuleBase<"format", FormatConfig>;

export type AnyRule = ReminderRule | FormatRule;
