import { getBoards } from "@/lib/boards";
import { getDb } from "@/lib/db";
import { getFields } from "@/lib/fields";
import { getRecords, parseRecordData, setRecordArchived } from "@/lib/records";
import { notify } from "@/lib/notifications";
import {
  applyAutomations,
  copyRecordToBoard,
  isAutomation,
} from "./automations";
import { evaluateGroup } from "./conditions";
import {
  addRuleRunLog,
  clearAlerted,
  getAlertState,
  getAllRules,
  markAlerted,
} from "./db";
import {
  buildFieldMap,
  computeActiveReminders,
  isReminder,
  reminderBadgeText,
} from "./reminders";
import type {
  AnyRule,
  AutomationRule,
  LifecycleRule,
  ReminderRule,
} from "./types";

function isLifecycle(rule: AnyRule): rule is LifecycleRule {
  return rule.kind === "lifecycle";
}

let running = false;

/**
 * Evaluates every enabled reminder across all boards and posts ONE bell
 * notification per reminder for records that newly became active. A
 * (rule, record) pair notifies once; it can notify again only after it
 * stopped being active.
 */
export async function runReminderCheck(): Promise<boolean> {
  if (!running) {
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
        const ids = state
          .filter((s) => s.rule_id === ruleId)
          .map((s) => s.record_id);
        await clearAlerted(ruleId, ids);
      }

      if (rules.length > 0) {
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
          const [fields, allRecords] = await Promise.all([
            getFields(boardId),
            getRecords(boardId),
          ]);
          const records = allRecords.filter((r) => !r.archived_at);
          const active = computeActiveReminders(
            boardRules,
            fields,
            records,
            now
          );

          for (const rule of boardRules) {
            const activeIds = new Set<string>();
            for (const [recordId, list] of active) {
              if (list.some((r) => r.id === rule.id)) activeIds.add(recordId);
            }
            const known = new Set(
              state.filter((s) => s.rule_id === rule.id).map((s) => s.record_id)
            );

            const newlyActive = [...activeIds].filter((id) => !known.has(id));
            const noLongerActive = [...known].filter(
              (id) => !activeIds.has(id)
            );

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
      }
    } catch (err) {
      console.error("Reminder check failed:", err);
    } finally {
      running = false;
    }
  }
  const lifecycleChanged = await runLifecycleCheck();
  const scheduleChanged = await runScheduledAutomations();
  return lifecycleChanged || scheduleChanged;
}

let lifecycleRunning = false;

/** Evaluates enabled lifecycle rules across all boards (auto-archive / notify). */
export async function runLifecycleCheck(): Promise<boolean> {
  if (lifecycleRunning) return false;
  lifecycleRunning = true;
  let archivedAny = false;
  try {
    const rules = (await getAllRules("lifecycle"))
      .filter(isLifecycle)
      .filter((r) => r.enabled);
    if (rules.length === 0) return false;

    const boards = await getBoards();
    const boardNames = new Map(boards.map((b) => [b.id, b.name]));
    const byBoard = new Map<string, LifecycleRule[]>();
    for (const rule of rules) {
      if (!boardNames.has(rule.boardId)) continue;
      const list = byBoard.get(rule.boardId) ?? [];
      list.push(rule);
      byBoard.set(rule.boardId, list);
    }

    const state = await getAlertState();
    const now = new Date();

    for (const [boardId, boardRules] of byBoard) {
      const [fields, allRecords] = await Promise.all([
        getFields(boardId),
        getRecords(boardId),
      ]);
      const activeRecords = allRecords.filter((r) => !r.archived_at);
      const fieldMap = buildFieldMap(fields);

      for (const rule of boardRules) {
        if (rule.config.when.conditions.length === 0) continue;
        const matchedIds: string[] = [];
        for (const rec of activeRecords) {
          if (
            evaluateGroup(rule.config.when, {
              record: rec,
              data: parseRecordData(rec.data),
              fields: fieldMap,
              now,
            })
          ) {
            matchedIds.push(rec.id);
          }
        }

        if (rule.config.action === "archive") {
          if (matchedIds.length > 0) {
            for (const id of matchedIds) {
              await setRecordArchived(id, true);
            }
            archivedAny = true;
            if (rule.config.notifyOnArchive !== false) {
              const n = matchedIds.length;
              notify.info(
                rule.name,
                `Archived ${n} ${n === 1 ? "record" : "records"} on "${boardNames.get(boardId)}".`
              );
            }
          }
        } else {
          const activeSet = new Set(matchedIds);
          const known = new Set(
            state.filter((s) => s.rule_id === rule.id).map((s) => s.record_id)
          );
          const newlyActive = matchedIds.filter((id) => !known.has(id));
          const noLongerActive = [...known].filter((id) => !activeSet.has(id));
          if (noLongerActive.length > 0) {
            await clearAlerted(rule.id, noLongerActive);
          }
          if (newlyActive.length > 0) {
            await markAlerted(rule.id, newlyActive);
            const n = newlyActive.length;
            notify.info(
              rule.name,
              `${n} ${n === 1 ? "record" : "records"} matched "${rule.name}" on "${boardNames.get(boardId)}".`
            );
          }
        }
      }
    }
  } catch (err) {
    console.error("Lifecycle check failed:", err);
  } finally {
    lifecycleRunning = false;
  }
  return archivedAny;
}

let scheduleRunning = false;

/**
 * Evaluates scheduled automations across all boards. Uses rule_alert_state so
 * each (rule, record) pair fires once while matching and only resets if the
 * record stops matching.
 */
export async function runScheduledAutomations(): Promise<boolean> {
  if (scheduleRunning) return false;
  scheduleRunning = true;
  let changedAny = false;
  try {
    const rules = (await getAllRules("automation"))
      .filter(isAutomation)
      .filter((r) => r.enabled && r.config.trigger === "on_schedule");
    if (rules.length === 0) return false;

    const boards = await getBoards();
    const boardIds = new Set(boards.map((b) => b.id));
    const byBoard = new Map<string, AutomationRule[]>();
    for (const rule of rules) {
      if (!boardIds.has(rule.boardId)) continue;
      const list = byBoard.get(rule.boardId) ?? [];
      list.push(rule);
      byBoard.set(rule.boardId, list);
    }

    const state = await getAlertState();
    const db = await getDb();
    const now = new Date();

    for (const [boardId, boardRules] of byBoard) {
      const [fields, allRecords] = await Promise.all([
        getFields(boardId),
        getRecords(boardId),
      ]);
      const activeRecords = allRecords.filter((r) => !r.archived_at);
      const fieldMap = buildFieldMap(fields);

      for (const rule of boardRules) {
        if (
          rule.config.when.conditions.length === 0 ||
          rule.config.actions.length === 0
        ) {
          continue;
        }

        const matchedIds: string[] = [];
        for (const rec of activeRecords) {
          if (
            evaluateGroup(rule.config.when, {
              record: rec,
              data: parseRecordData(rec.data),
              fields: fieldMap,
              now,
            })
          ) {
            matchedIds.push(rec.id);
          }
        }

        const matchedSet = new Set(matchedIds);
        const known = new Set(
          state.filter((s) => s.rule_id === rule.id).map((s) => s.record_id)
        );
        const newlyMatched = activeRecords.filter(
          (r) => matchedSet.has(r.id) && !known.has(r.id)
        );
        const noLongerMatched = [...known].filter((id) => !matchedSet.has(id));

        if (noLongerMatched.length > 0) {
          await clearAlerted(rule.id, noLongerMatched);
        }

        if (newlyMatched.length > 0) {
          await markAlerted(
            rule.id,
            newlyMatched.map((r) => r.id)
          );
          for (const rec of newlyMatched) {
            const res = applyAutomations({
              event: "schedule",
              rules: [rule],
              fields,
              beforeRecord: rec,
              afterData: parseRecordData(rec.data),
              now,
            });
            if (res.fired.length === 0) continue;

            const archivedAt =
              res.archiveDecision === true
                ? now.toISOString()
                : res.archiveDecision === false
                  ? null
                  : rec.archived_at ?? null;

            await db.execute(
              `UPDATE records SET data = $1, archived_at = $2, updated_at = $3 WHERE id = $4`,
              [JSON.stringify(res.data), archivedAt, now.toISOString(), rec.id]
            );
            changedAny = true;

            for (const n of res.notifications) {
              notify[n.type](n.title, n.message);
            }
            for (const targetBoardId of res.copyToBoards) {
              if (targetBoardId !== boardId) {
                await copyRecordToBoard(res.data, fields, targetBoardId);
              }
            }
            for (const entry of res.fired) {
              await addRuleRunLog({
                boardId,
                ruleId: entry.ruleId,
                ruleName: entry.ruleName,
                recordId: rec.id,
                triggerType: "schedule",
                summary: entry.summary,
              });
            }
          }
        }
      }
    }
  } catch (err) {
    console.error("Scheduled automation check failed:", err);
  } finally {
    scheduleRunning = false;
  }
  return changedAny;
}
