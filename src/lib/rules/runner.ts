import { getBoards } from "@/lib/boards";
import { getFields } from "@/lib/fields";
import { getRecords } from "@/lib/records";
import { notify } from "@/lib/notifications";
import {
  clearAlerted,
  getAlertState,
  getAllRules,
  markAlerted,
} from "./db";
import { computeActiveReminders, isReminder, reminderBadgeText } from "./reminders";
import type { ReminderRule } from "./types";

let running = false;

/**
 * Evaluates every enabled reminder across all boards and posts ONE bell
 * notification per reminder for records that newly became active. A
 * (rule, record) pair notifies once; it can notify again only after it
 * stopped being active.
 */
export async function runReminderCheck(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const rules = (await getAllRules("reminder"))
      .filter(isReminder)
      .filter((r) => r.enabled);
    const state = await getAlertState();
    const enabledIds = new Set(rules.map((r) => r.id));

    // Forget state of rules that were disabled or removed.
    const staleRuleIds = new Set(
      state.filter((s) => !enabledIds.has(s.rule_id)).map((s) => s.rule_id)
    );
    for (const ruleId of staleRuleIds) {
      const ids = state.filter((s) => s.rule_id === ruleId).map((s) => s.record_id);
      await clearAlerted(ruleId, ids);
    }
    if (rules.length === 0) return;

    const boards = await getBoards();
    const boardNames = new Map(boards.map((b) => [b.id, b.name]));
    const byBoard = new Map<string, ReminderRule[]>();
    for (const rule of rules) {
      if (!boardNames.has(rule.boardId)) continue;
      const list = byBoard.get(rule.boardId) ?? [];
      list.push(rule);
      byBoard.set(rule.boardId, list);
    }

    const now = new Date();
    for (const [boardId, boardRules] of byBoard) {
      const [fields, records] = await Promise.all([
        getFields(boardId),
        getRecords(boardId),
      ]);
      const active = computeActiveReminders(boardRules, fields, records, now);

      for (const rule of boardRules) {
        const activeIds = new Set<string>();
        for (const [recordId, list] of active) {
          if (list.some((r) => r.id === rule.id)) activeIds.add(recordId);
        }
        const known = new Set(
          state.filter((s) => s.rule_id === rule.id).map((s) => s.record_id)
        );

        const newlyActive = [...activeIds].filter((id) => !known.has(id));
        const noLongerActive = [...known].filter((id) => !activeIds.has(id));

        if (noLongerActive.length > 0) {
          await clearAlerted(rule.id, noLongerActive);
        }
        if (newlyActive.length > 0) {
          await markAlerted(rule.id, newlyActive);
          const n = newlyActive.length;
          notify.warning(
            reminderBadgeText(rule),
            `${n} ${n === 1 ? "record needs" : "records need"} attention on "${boardNames.get(boardId)}".`
          );
        }
      }
    }
  } catch (err) {
    console.error("Reminder check failed:", err);
  } finally {
    running = false;
  }
}
