import { v4 as uuidv4 } from "uuid";
import { getDb } from "@/lib/db";
import type {
  AnyRule,
  AutomationConfig,
  AutomationRule,
  ConditionGroup,
  DefaultsConfig,
  DefaultsRule,
  DuplicateConfig,
  DuplicateRule,
  FormatConfig,
  FormatRule,
  FormLogicConfig,
  FormLogicRule,
  LifecycleConfig,
  LifecycleRule,
  RelayHookConfig,
  RelayHookRule,
  ReminderConfig,
  ReminderRule,
  RuleKind,
  RuleRunLog,
  ValidationConfig,
  ValidationRule,
} from "./types";

interface RuleRow {
  id: string;
  board_id: string;
  kind: string;
  name: string;
  enabled: number;
  position: number;
  config: string;
  created_at: string;
  updated_at: string;
}

const EMPTY_GROUP: ConditionGroup = { match: "all", conditions: [] };

function normalizeGroup(g: Partial<ConditionGroup> | undefined): ConditionGroup {
  return {
    match: g?.match === "any" ? "any" : "all",
    conditions: Array.isArray(g?.conditions) ? g.conditions : [],
  };
}

export function defaultReminderConfig(): ReminderConfig {
  return {
    label: "",
    color: "amber",
    targetField: null,
    when: { ...EMPTY_GROUP },
    unless: { ...EMPTY_GROUP },
  };
}

function parseReminderConfig(json: string): ReminderConfig {
  let raw: Partial<ReminderConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<ReminderConfig>;
  } catch {
    // fall through to defaults
  }
  const base = defaultReminderConfig();
  return {
    label: typeof raw.label === "string" ? raw.label : base.label,
    color: raw.color ?? base.color,
    targetField: raw.targetField ?? null,
    when: normalizeGroup(raw.when),
    unless: normalizeGroup(raw.unless),
  };
}

export function defaultValidationConfig(): ValidationConfig {
  return {
    severity: "error",
    message: "",
    targetField: null,
    when: { ...EMPTY_GROUP },
  };
}

function parseValidationConfig(json: string): ValidationConfig {
  let raw: Partial<ValidationConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<ValidationConfig>;
  } catch {
    // fall through to defaults
  }
  const base = defaultValidationConfig();
  return {
    severity: raw.severity === "warning" ? "warning" : "error",
    message: typeof raw.message === "string" ? raw.message : base.message,
    targetField: raw.targetField ?? null,
    when: normalizeGroup(raw.when),
  };
}

export function defaultFormLogicConfig(): FormLogicConfig {
  return { effect: "hide", targetField: null, when: { ...EMPTY_GROUP } };
}

export function defaultDefaultsConfig(): DefaultsConfig {
  return { field: null, value: "", useToday: false };
}

function parseDefaultsConfig(json: string): DefaultsConfig {
  let raw: Partial<DefaultsConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<DefaultsConfig>;
  } catch {
    // fall through
  }
  return {
    field: raw.field ?? null,
    value: raw.value ?? "",
    useToday: Boolean(raw.useToday),
  };
}

export function defaultDuplicateConfig(): DuplicateConfig {
  return {
    fields: [],
    matchMode: "any",
    severity: "warning",
    message: "",
  };
}

function parseDuplicateConfig(json: string): DuplicateConfig {
  let raw: Partial<DuplicateConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<DuplicateConfig>;
  } catch {
    // fall through
  }
  return {
    fields: Array.isArray(raw.fields) ? raw.fields : [],
    matchMode: raw.matchMode === "all" ? "all" : "any",
    severity: raw.severity === "error" ? "error" : "warning",
    message: typeof raw.message === "string" ? raw.message : "",
  };
}

export function defaultLifecycleConfig(): LifecycleConfig {
  return {
    action: "archive",
    when: { ...EMPTY_GROUP },
    notifyOnArchive: true,
  };
}

export function defaultRelayHookConfig(): RelayHookConfig {
  return {
    campaignId: null,
    action: "enqueue",
    when: { ...EMPTY_GROUP },
    notifyOnRun: true,
  };
}

function parseRelayHookConfig(json: string): RelayHookConfig {
  let raw: Partial<RelayHookConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<RelayHookConfig>;
  } catch {
    // fall through
  }
  return {
    campaignId: raw.campaignId ?? null,
    action: raw.action === "stop" ? "stop" : "enqueue",
    when: normalizeGroup(raw.when),
    notifyOnRun: raw.notifyOnRun !== false,
  };
}

function parseLifecycleConfig(json: string): LifecycleConfig {
  let raw: Partial<LifecycleConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<LifecycleConfig>;
  } catch {
    // fall through
  }
  return {
    action: raw.action === "notify" ? "notify" : "archive",
    when: normalizeGroup(raw.when),
    notifyOnArchive: raw.notifyOnArchive !== false,
  };
}

export function defaultAutomationConfig(): AutomationConfig {
  return {
    trigger: "on_create_or_update",
    timing: "when_became_true",
    when: { ...EMPTY_GROUP },
    actions: [],
  };
}

function parseAutomationConfig(json: string): AutomationConfig {
  let raw: Partial<AutomationConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<AutomationConfig>;
  } catch {
    // fall through to defaults
  }
  const base = defaultAutomationConfig();
  return {
    trigger:
      raw.trigger === "on_create" ||
      raw.trigger === "on_update" ||
      raw.trigger === "on_schedule"
        ? raw.trigger
        : base.trigger,
    timing: raw.timing === "when_matched" ? "when_matched" : base.timing,
    when: normalizeGroup(raw.when),
    actions: Array.isArray(raw.actions) ? raw.actions : [],
  };
}

function parseFormLogicConfig(json: string): FormLogicConfig {
  let raw: Partial<FormLogicConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<FormLogicConfig>;
  } catch {
    // fall through to defaults
  }
  return {
    effect:
      raw.effect === "show" || raw.effect === "require" ? raw.effect : "hide",
    targetField: raw.targetField ?? null,
    when: normalizeGroup(raw.when),
  };
}

export function defaultFormatConfig(): FormatConfig {
  return {
    color: "green",
    scope: "row",
    targetField: null,
    when: { ...EMPTY_GROUP },
  };
}

function parseFormatConfig(json: string): FormatConfig {
  let raw: Partial<FormatConfig> = {};
  try {
    raw = JSON.parse(json) as Partial<FormatConfig>;
  } catch {
    // fall through to defaults
  }
  const base = defaultFormatConfig();
  return {
    color: raw.color ?? base.color,
    scope: raw.scope === "cell" ? "cell" : "row",
    targetField: raw.targetField ?? null,
    when: normalizeGroup(raw.when),
  };
}

function rowToRule(row: RuleRow): AnyRule | null {
  // Add new kinds here as the rules framework grows.
  if (row.kind === "validation") {
    const rule: ValidationRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "validation",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseValidationConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "form_logic") {
    const rule: FormLogicRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "form_logic",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseFormLogicConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "automation") {
    const rule: AutomationRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "automation",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseAutomationConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "defaults") {
    const rule: DefaultsRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "defaults",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseDefaultsConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "duplicate") {
    const rule: DuplicateRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "duplicate",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseDuplicateConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "lifecycle") {
    const rule: LifecycleRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "lifecycle",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseLifecycleConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "relay_hook") {
    const rule: RelayHookRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "relay_hook",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseRelayHookConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "format") {
    const rule: FormatRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "format",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseFormatConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  if (row.kind === "reminder") {
    const rule: ReminderRule = {
      id: row.id,
      boardId: row.board_id,
      kind: "reminder",
      name: row.name,
      enabled: row.enabled === 1,
      position: row.position,
      config: parseReminderConfig(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return rule;
  }
  return null;
}

function rowsToRules(rows: RuleRow[]): AnyRule[] {
  return rows.map(rowToRule).filter((r): r is AnyRule => r !== null);
}

export async function getBoardRules(
  boardId: string,
  kind?: RuleKind
): Promise<AnyRule[]> {
  const db = await getDb();
  const rows = kind
    ? await db.select<RuleRow[]>(
        "SELECT * FROM board_rules WHERE board_id = $1 AND kind = $2 ORDER BY position ASC, created_at ASC",
        [boardId, kind]
      )
    : await db.select<RuleRow[]>(
        "SELECT * FROM board_rules WHERE board_id = $1 ORDER BY position ASC, created_at ASC",
        [boardId]
      );
  return rowsToRules(rows);
}

export async function getAllRules(kind: RuleKind): Promise<AnyRule[]> {
  const db = await getDb();
  const rows = await db.select<RuleRow[]>(
    "SELECT * FROM board_rules WHERE kind = $1 ORDER BY position ASC, created_at ASC",
    [kind]
  );
  return rowsToRules(rows);
}

async function insertRule(
  kind: RuleKind,
  boardId: string,
  input: { name: string; enabled?: boolean; config: unknown }
): Promise<void> {
  const db = await getDb();
  const existing = await getBoardRules(boardId, kind);
  const maxPos = existing.reduce((m, r) => Math.max(m, r.position), -1);
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO board_rules (id, board_id, kind, name, enabled, position, config, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      uuidv4(),
      boardId,
      kind,
      input.name.trim(),
      input.enabled === false ? 0 : 1,
      maxPos + 1,
      JSON.stringify(input.config),
      now,
      now,
    ]
  );
}

export async function restoreBoardRule(
  boardId: string,
  rule: AnyRule
): Promise<void> {
  await insertRule(rule.kind, boardId, {
    name: rule.name,
    enabled: rule.enabled,
    config: rule.config,
  });
}

async function updateRuleRow(
  id: string,
  input: { name: string; enabled: boolean; config: unknown }
): Promise<void> {
  const db = await getDb();
  await db.execute(
    `UPDATE board_rules SET name = $1, enabled = $2, config = $3, updated_at = $4 WHERE id = $5`,
    [
      input.name.trim(),
      input.enabled ? 1 : 0,
      JSON.stringify(input.config),
      new Date().toISOString(),
      id,
    ]
  );
}

export async function createReminder(
  boardId: string,
  input: { name: string; enabled?: boolean; config: ReminderConfig }
): Promise<void> {
  await insertRule("reminder", boardId, input);
}

export async function updateReminder(
  id: string,
  input: { name: string; enabled: boolean; config: ReminderConfig }
): Promise<void> {
  await updateRuleRow(id, input);
  // Conditions may have changed: let the rule notify afresh.
  const db = await getDb();
  await db.execute("DELETE FROM rule_alert_state WHERE rule_id = $1", [id]);
}

export async function createFormatRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: FormatConfig }
): Promise<void> {
  await insertRule("format", boardId, input);
}

export async function updateFormatRule(
  id: string,
  input: { name: string; enabled: boolean; config: FormatConfig }
): Promise<void> {
  await updateRuleRow(id, input);
}

export async function createValidationRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: ValidationConfig }
): Promise<void> {
  await insertRule("validation", boardId, input);
}

export async function updateValidationRule(
  id: string,
  input: { name: string; enabled: boolean; config: ValidationConfig }
): Promise<void> {
  await updateRuleRow(id, input);
}

export async function createFormLogicRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: FormLogicConfig }
): Promise<void> {
  await insertRule("form_logic", boardId, input);
}

export async function updateFormLogicRule(
  id: string,
  input: { name: string; enabled: boolean; config: FormLogicConfig }
): Promise<void> {
  await updateRuleRow(id, input);
}

export async function createAutomationRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: AutomationConfig }
): Promise<void> {
  await insertRule("automation", boardId, input);
}

export async function updateAutomationRule(
  id: string,
  input: { name: string; enabled: boolean; config: AutomationConfig }
): Promise<void> {
  await updateRuleRow(id, input);
  const db = await getDb();
  await db.execute("DELETE FROM rule_alert_state WHERE rule_id = $1", [id]);
}

export async function createDefaultsRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: DefaultsConfig }
): Promise<void> {
  await insertRule("defaults", boardId, input);
}

export async function updateDefaultsRule(
  id: string,
  input: { name: string; enabled: boolean; config: DefaultsConfig }
): Promise<void> {
  await updateRuleRow(id, input);
}

export async function createDuplicateRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: DuplicateConfig }
): Promise<void> {
  await insertRule("duplicate", boardId, input);
}

export async function updateDuplicateRule(
  id: string,
  input: { name: string; enabled: boolean; config: DuplicateConfig }
): Promise<void> {
  await updateRuleRow(id, input);
}

export async function createLifecycleRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: LifecycleConfig }
): Promise<void> {
  await insertRule("lifecycle", boardId, input);
}

export async function updateLifecycleRule(
  id: string,
  input: { name: string; enabled: boolean; config: LifecycleConfig }
): Promise<void> {
  await updateRuleRow(id, input);
  const db = await getDb();
  await db.execute("DELETE FROM rule_alert_state WHERE rule_id = $1", [id]);
}

export async function createRelayHookRule(
  boardId: string,
  input: { name: string; enabled?: boolean; config: RelayHookConfig }
): Promise<void> {
  await insertRule("relay_hook", boardId, input);
}

export async function updateRelayHookRule(
  id: string,
  input: { name: string; enabled: boolean; config: RelayHookConfig }
): Promise<void> {
  await updateRuleRow(id, input);
}

/** Persist a new order for rules (first id = highest priority). */
export async function reorderRules(orderedIds: string[]): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  for (let i = 0; i < orderedIds.length; i++) {
    await db.execute(
      "UPDATE board_rules SET position = $1, updated_at = $2 WHERE id = $3",
      [i, now, orderedIds[i]]
    );
  }
}

export async function setRuleEnabled(id: string, enabled: boolean): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE board_rules SET enabled = $1, updated_at = $2 WHERE id = $3",
    [enabled ? 1 : 0, new Date().toISOString(), id]
  );
}

export async function deleteRule(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM rule_alert_state WHERE rule_id = $1", [id]);
  await db.execute("DELETE FROM board_rules WHERE id = $1", [id]);
}

/* ------------------------- Notification state ------------------------ */

export async function getAlertState(): Promise<
  { rule_id: string; record_id: string }[]
> {
  const db = await getDb();
  return await db.select<{ rule_id: string; record_id: string }[]>(
    "SELECT rule_id, record_id FROM rule_alert_state"
  );
}

export async function markAlerted(
  ruleId: string,
  recordIds: string[]
): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  for (const recordId of recordIds) {
    await db.execute(
      `INSERT OR IGNORE INTO rule_alert_state (rule_id, record_id, notified_at)
       VALUES ($1, $2, $3)`,
      [ruleId, recordId, now]
    );
  }
}

export async function clearAlerted(
  ruleId: string,
  recordIds: string[]
): Promise<void> {
  const db = await getDb();
  for (const recordId of recordIds) {
    await db.execute(
      "DELETE FROM rule_alert_state WHERE rule_id = $1 AND record_id = $2",
      [ruleId, recordId]
    );
  }
}

export async function clearAlertedForRule(ruleId: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM rule_alert_state WHERE rule_id = $1", [ruleId]);
}

/* ----------------------------- Run logs ------------------------------ */

export async function addRuleRunLog(input: {
  boardId: string;
  ruleId: string;
  ruleName: string;
  recordId: string;
  triggerType: string;
  summary: string;
}): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO rule_run_logs (id, board_id, rule_id, rule_name, record_id, trigger_type, summary, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      uuidv4(),
      input.boardId,
      input.ruleId,
      input.ruleName,
      input.recordId,
      input.triggerType,
      input.summary,
      new Date().toISOString(),
    ]
  );
  // Keep latest 200 logs per board
  await db.execute(
    `DELETE FROM rule_run_logs
     WHERE board_id = $1 AND id NOT IN (
       SELECT id FROM rule_run_logs WHERE board_id = $1 ORDER BY created_at DESC LIMIT 200
     )`,
    [input.boardId]
  );
}

export async function getRuleRunLogs(
  boardId: string,
  limit = 40
): Promise<RuleRunLog[]> {
  const db = await getDb();
  return await db.select<RuleRunLog[]>(
    "SELECT * FROM rule_run_logs WHERE board_id = $1 ORDER BY created_at DESC LIMIT $2",
    [boardId, limit]
  );
}

export async function clearRuleRunLogs(boardId: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM rule_run_logs WHERE board_id = $1", [boardId]);
}
