import type { RecordData, RecordItem } from "@/types";
import { getFields } from "@/lib/fields";
import { getModuleStates } from "@/lib/modules";
import { notify } from "@/lib/notifications";
import {
  deleteQueueItem,
  enqueueEmail,
  getCampaigns,
  getQueueItems,
  getSequenceSteps,
} from "@/modules/relay/db";
import { evaluateGroup } from "./conditions";
import { getBoardRules } from "./db";
import { buildFieldMap } from "./reminders";
import type { AnyRule, RelayHookRule } from "./types";

export function isRelayHook(rule: AnyRule): rule is RelayHookRule {
  return rule.kind === "relay_hook";
}

function parseData(json: string): RecordData {
  try {
    return JSON.parse(json) as RecordData;
  } catch {
    return {};
  }
}

function interpolateTemplate(template: string, data: RecordData): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
    const val = data[key];
    if (val === undefined || val === null) return "";
    return Array.isArray(val) ? val.join(", ") : String(val);
  });
}

const UNSENT_STATUSES = new Set(["draft", "pending_approval", "scheduled"]);

/**
 * Evaluates enabled Relay hook rules for a board when a record is created or
 * updated. Enqueues sequence steps or cancels unsent queue items when the
 * rule's conditions newly become true.
 */
export async function runBoardRelayHooks(opts: {
  boardId: string;
  event: "create" | "update";
  record: RecordItem;
  beforeRecord?: RecordItem | null;
}): Promise<void> {
  try {
    const rules = (await getBoardRules(opts.boardId, "relay_hook"))
      .filter(isRelayHook)
      .filter((r) => r.enabled);
    if (rules.length === 0) return;

    const moduleStates = await getModuleStates();
    const relayEnabled = moduleStates.some(
      (m) => m.id === "relay" && m.enabled === 1
    );
    if (!relayEnabled) return;

    const [fields, allCampaigns] = await Promise.all([
      getFields(opts.boardId),
      getCampaigns(),
    ]);
    const campaignMap = new Map(
      allCampaigns
        .filter((c) => c.board_id === opts.boardId)
        .map((c) => [c.id, c])
    );
    if (campaignMap.size === 0) return;

    const fieldMap = buildFieldMap(fields);
    const afterData = parseData(opts.record.data);
    const beforeData = opts.beforeRecord
      ? parseData(opts.beforeRecord.data)
      : null;
    const now = new Date();

    for (const rule of rules) {
      const { campaignId, action, when, notifyOnRun } = rule.config;
      if (!campaignId || when.conditions.length === 0) continue;
      const campaign = campaignMap.get(campaignId);
      if (!campaign) continue;

      const afterMatches = evaluateGroup(when, {
        record: opts.record,
        data: afterData,
        fields: fieldMap,
        now,
      });
      if (!afterMatches) continue;

      // On update, only trigger when the condition newly becomes true.
      if (opts.event === "update" && opts.beforeRecord && beforeData) {
        const beforeMatches = evaluateGroup(when, {
          record: opts.beforeRecord,
          data: beforeData,
          fields: fieldMap,
          now,
        });
        if (beforeMatches) continue;
      }

      const existingQueue = await getQueueItems(campaign.id);
      const recordItems = existingQueue.filter(
        (item) => item.record_id === opts.record.id
      );

      if (action === "enqueue") {
        // Never double-enqueue a record that is already in this campaign.
        if (recordItems.length > 0) continue;

        const rawEmail = afterData[campaign.email_field_key];
        const toEmail = typeof rawEmail === "string" ? rawEmail.trim() : "";
        if (!toEmail || !toEmail.includes("@")) continue;

        const steps = await getSequenceSteps(campaign.id);
        if (steps.length === 0) continue;

        for (const step of steps) {
          const subject = interpolateTemplate(step.subject_template, afterData);
          const body = interpolateTemplate(step.body_template, afterData);
          const scheduledDate = new Date(now);
          scheduledDate.setDate(scheduledDate.getDate() + step.delay_days);

          await enqueueEmail({
            campaign_id: campaign.id,
            record_id: opts.record.id,
            mailbox_id: campaign.mailbox_id,
            step_id: step.id,
            to_email: toEmail,
            subject,
            body,
            status: campaign.mode === "auto" ? "scheduled" : "pending_approval",
            scheduled_at:
              campaign.mode === "auto" ? scheduledDate.toISOString() : null,
          });
        }

        if (notifyOnRun !== false) {
          notify.info(
            rule.name,
            `Queued ${steps.length} email(s) for ${toEmail} in "${campaign.name}".`
          );
        }
      } else {
        const unsent = recordItems.filter((item) =>
          UNSENT_STATUSES.has(item.status)
        );
        if (unsent.length === 0) continue;

        for (const item of unsent) {
          await deleteQueueItem(item.id);
        }

        if (notifyOnRun !== false) {
          notify.info(
            rule.name,
            `Stopped "${campaign.name}" sequence for record (${unsent.length} unsent removed).`
          );
        }
      }
    }
  } catch (err) {
    console.error("Relay hook execution failed:", err);
  }
}
