import { v4 as uuidv4 } from "uuid";
import { getDb } from "@/lib/db";
import type {
  AnyRule,
  ConditionGroup,
  ReminderConfig,
  ReminderRule,
  RuleKind,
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

function rowToRule(row: RuleRow): AnyRule | null {
  // Add new kinds here as the rules framework grows.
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

export async function createReminder(
  boardId: string,
  input: { name: string; enabled?: boolean; config: ReminderConfig }
): Promise<void> {
  const db = await getDb();
  const existing = await getBoardRules(boardId, "reminder");
  const maxPos = existing.reduce((m, r) => Math.max(m, r.position), -1);
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO board_rules (id, board_id, kind, name, enabled, position, config, created_at, updated_at)
     VALUES ($1, $2, 'reminder', $3, $4, $5, $6, $7, $8)`,
    [
      uuidv4(),
      boardId,
      input.name.trim(),
      input.enabled === false ? 0 : 1,
      maxPos + 1,
      JSON.stringify(input.config),
      now,
      now,
    ]
  );
}

export async function updateReminder(
  id: string,
  input: { name: string; enabled: boolean; config: ReminderConfig }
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
  // Conditions may have changed: let the rule notify afresh.
  await db.execute("DELETE FROM rule_alert_state WHERE rule_id = $1", [id]);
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
