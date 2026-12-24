import type { FieldType } from "@/types";

/**
 * Rules framework.
 *
 * A "rule" belongs to a board and has a `kind` which selects its behaviour.
 * Only `reminder` exists today; future kinds (validation, automation, ...)
 * add a new member to `RuleKind`, a config interface, and an entry in
 * `AnyRule`. Storage (`board_rules`) and the condition engine are shared.
 */
export type RuleKind =
  | "reminder"
  | "format"
  | "validation"
  | "form_logic"
  | "automation"
  | "defaults"
  | "duplicate"
  | "lifecycle"
  | "relay_hook";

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
  | "is_before"
  | "is_after"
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
  | "is_not_empty"
  // update transitions (automations)
  | "changed"
  | "changed_from"
  | "changed_to";

export type ConditionValue = string | string[];

export interface Condition {
  id: string;
  /** Field key, or a system field key (see SYSTEM_FIELD_KEYS). */
  field: string;
  operator: ConditionOperator;
  value?: ConditionValue;
  /**
   * When set, the condition compares against this other field's value
   * instead of `value` (e.g. "Last Followup is before First Contact").
   */
  valueField?: string;
  unit?: TimeUnit;
  /** Optional on/off toggle (defaults to true when omitted). */
  enabled?: boolean;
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

/* --------------------------- Validation rules ------------------------ */

export interface ValidationConfig {
  /** error blocks saving; warning asks the user to confirm. */
  severity: "error" | "warning";
  /** Shown to the user when the rule is violated. */
  message: string;
  /** Field whose input shows the message. null = general notification. */
  targetField: string | null;
  /** The rule is VIOLATED while these conditions are true. */
  when: ConditionGroup;
}

export type ValidationRule = RuleBase<"validation", ValidationConfig>;

/* ------------------------ Conditional form behavior ------------------ */

export interface FormLogicConfig {
  /**
   * show: field is visible only while the conditions hold.
   * hide: field is hidden while the conditions hold.
   * require: field becomes required while the conditions hold.
   */
  effect: "show" | "hide" | "require";
  targetField: string | null;
  when: ConditionGroup;
}

export type FormLogicRule = RuleBase<"form_logic", FormLogicConfig>;

/* ----------------------------- Automations --------------------------- */

export type AutomationTrigger =
  | "on_create"
  | "on_update"
  | "on_create_or_update"
  | "on_schedule";

export type AutomationTiming = "when_became_true" | "when_matched";

export type AutomationAction =
  | {
      id: string;
      type: "set_field";
      field: string;
      value: string | boolean | string[];
      /** For date/datetime fields: set to current date/time (+ optional dateOffsetDays). */
      useToday?: boolean;
      /** Offset in days when useToday is true (e.g. 3 for Today + 3 days). */
      dateOffsetDays?: number;
      /** Optional source field key to copy value from instead of a static value. */
      copyFromField?: string;
    }
  | {
      id: string;
      type: "clear_field";
      field: string;
    }
  | {
      id: string;
      type: "increment_number";
      field: string;
      amount: number;
    }
  | {
      id: string;
      type: "modify_tags";
      field: string;
      mode: "add" | "remove";
      tags: string[];
    }
  | {
      id: string;
      type: "append_text";
      field: string;
      text: string;
    }
  | {
      id: string;
      type: "archive_record";
      archive: boolean;
    }
  | {
      id: string;
      type: "copy_to_board";
      targetBoardId: string;
    }
  | {
      id: string;
      type: "notify";
      notificationType: "info" | "success" | "warning";
      title: string;
      message: string;
    };

export interface RuleRunLog {
  id: string;
  board_id: string;
  rule_id: string;
  rule_name: string;
  record_id: string;
  trigger_type: string;
  summary: string;
  created_at: string;
}

export interface AutomationConfig {
  trigger: AutomationTrigger;
  timing: AutomationTiming;
  when: ConditionGroup;
  actions: AutomationAction[];
}

export type AutomationRule = RuleBase<"automation", AutomationConfig>;

/* ------------------------- Defaults & auto-fill ---------------------- */

export interface DefaultsConfig {
  field: string | null;
  value: string | boolean | string[];
  /** For date/datetime fields: pre-fill with current date/time. */
  useToday?: boolean;
}

export type DefaultsRule = RuleBase<"defaults", DefaultsConfig>;

/* -------------------------- Duplicate detection ---------------------- */

export interface DuplicateConfig {
  /** Field keys checked for duplicate values against existing records. */
  fields: string[];
  /** 'any' = match if any selected field duplicates; 'all' = all selected fields must match together. */
  matchMode: "any" | "all";
  severity: "error" | "warning";
  message: string;
}

export type DuplicateRule = RuleBase<"duplicate", DuplicateConfig>;

/* ----------------------------- Lifecycle ----------------------------- */

export interface LifecycleConfig {
  action: "archive" | "notify";
  when: ConditionGroup;
  /** When action is 'archive', also post a summary notification. */
  notifyOnArchive?: boolean;
}

export type LifecycleRule = RuleBase<"lifecycle", LifecycleConfig>;

/* ----------------------------- Relay hooks --------------------------- */

export interface RelayHookConfig {
  campaignId: string | null;
  action: "enqueue" | "stop";
  when: ConditionGroup;
  notifyOnRun?: boolean;
}

export type RelayHookRule = RuleBase<"relay_hook", RelayHookConfig>;

export type AnyRule =
  | ReminderRule
  | FormatRule
  | ValidationRule
  | FormLogicRule
  | AutomationRule
  | DefaultsRule
  | DuplicateRule
  | LifecycleRule
  | RelayHookRule;
