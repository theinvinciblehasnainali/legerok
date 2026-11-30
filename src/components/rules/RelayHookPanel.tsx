import { useEffect, useMemo, useState } from "react";
import { Mail, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { notify } from "@/lib/notifications";
import { getCampaigns } from "@/modules/relay/db";
import type { RelayCampaign } from "@/modules/relay/types";
import {
  describeGroup,
  findMissingFields,
  getConditionFields,
  validateConditionGroup,
} from "@/lib/rules/conditions";
import {
  createRelayHookRule,
  defaultRelayHookConfig,
  deleteRule,
  setRuleEnabled,
  updateRelayHookRule,
} from "@/lib/rules/db";
import { countMatches } from "@/lib/rules/formatting";
import { isRelayHook } from "@/lib/rules/relayHooks";
import { buildFieldMap } from "@/lib/rules/reminders";
import type { RelayHookConfig, RelayHookRule } from "@/lib/rules/types";
import { ConditionBuilder } from "./ConditionBuilder";
import { MatchPreview } from "./MatchPreview";
import type { RulePanelProps } from "./kinds";
import { useDraftDirty } from "./useDraftDirty";

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: RelayHookConfig;
}

export function RelayHookPanel({
  boardId,
  fields,
  records,
  rules,
  onChanged,
  onDirtyChange,
  requestDiscard,
}: RulePanelProps) {
  const [campaigns, setCampaigns] = useState<RelayCampaign[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<RelayHookRule | null>(
    null
  );

  useDraftDirty(draft, onDirtyChange);

  useEffect(() => {
    let cancelled = false;
    setLoadingCampaigns(true);
    void getCampaigns()
      .then((all) => {
        if (!cancelled) {
          setCampaigns(all.filter((c) => c.board_id === boardId));
        }
      })
      .catch(() => {
        if (!cancelled) setCampaigns([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCampaigns(false);
      });
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  const conditionFields = useMemo(
    () => getConditionFields(fields).filter((f) => !f.system),
    [fields]
  );
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const campaignMap = useMemo(
    () => new Map(campaigns.map((c) => [c.id, c])),
    [campaigns]
  );
  const hookRules = rules.filter(isRelayHook);

  const matching = useMemo(
    () =>
      draft ? countMatches(draft.config.when, fields, records, new Date()) : 0,
    [draft, fields, records]
  );

  function startNew() {
    setDraft({
      id: null,
      name: "",
      enabled: true,
      config: {
        ...defaultRelayHookConfig(),
        campaignId: campaigns[0]?.id ?? null,
      },
    });
  }

  function startEdit(rule: RelayHookRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<RelayHookConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this Relay hook a name.");
      return;
    }
    if (!draft.config.campaignId || !campaignMap.has(draft.config.campaignId)) {
      notify.warning("Pick a campaign", "Choose a Relay campaign for this board.");
      return;
    }
    if (draft.config.when.conditions.length === 0) {
      notify.warning(
        "No condition yet",
        'Add at least one condition under "When".'
      );
      return;
    }
    const problem = validateConditionGroup(draft.config.when);
    if (problem) {
      notify.warning("Incomplete condition", problem);
      return;
    }
    if (findMissingFields([draft.config.when], fieldMap).length > 0) {
      notify.warning(
        "Missing field",
        "A condition uses a field that no longer exists."
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: draft.name,
        enabled: draft.enabled,
        config: draft.config,
      };
      if (draft.id) {
        await updateRelayHookRule(draft.id, payload);
      } else {
        await createRelayHookRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Relay hook updated" : "Relay hook created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save Relay hook",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: RelayHookRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update Relay hook",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success("Relay hook deleted", `Deleted "${confirmDelete.name}".`);
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete Relay hook",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Mail className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit Relay hook"
                : "New Relay hook"
              : "Relay hooks"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Runs when a record is created or when these conditions newly become true."
              : "Connect board changes to Relay campaigns — auto-enqueue records or stop unsent sequences."}
          </CardDescription>
        </div>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label htmlFor="relay-hook-name">Name</Label>
              <Input
                id="relay-hook-name"
                disableHistory
                placeholder="e.g. Auto-enroll matching records"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                autoFocus
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Campaign</Label>
                <Select
                  value={draft.config.campaignId ?? ""}
                  onValueChange={(v) =>
                    patchConfig({ campaignId: v === "" ? null : v })
                  }
                  placeholder="Pick a campaign..."
                  options={campaigns.map((c) => ({
                    value: c.id,
                    label: c.name,
                  }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Action</Label>
                <Select
                  value={draft.config.action}
                  onValueChange={(action) => patchConfig({ action })}
                  options={[
                    { value: "enqueue", label: "Enqueue into campaign" },
                    { value: "stop", label: "Stop unsent sequence emails" },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">When</p>
                <p className="text-xs text-muted-foreground">
                  Triggers on new records or when an edited record newly matches
                  these conditions.
                </p>
              </div>
              <ConditionBuilder
                group={draft.config.when}
                fields={conditionFields}
                onChange={(when) => patchConfig({ when })}
                emptyHint="No conditions yet."
              />
            </div>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                className="size-4 rounded border-input"
                checked={draft.config.notifyOnRun !== false}
                onChange={(e) =>
                  patchConfig({ notifyOnRun: e.target.checked })
                }
              />
              Notify when this hook runs
            </label>

            <MatchPreview
              total={records.length}
              matching={matching}
              hasTrigger={draft.config.when.conditions.length > 0}
              phrase={(m, t) =>
                `${m} of ${t} existing ${t === 1 ? "record" : "records"} match these conditions right now`
              }
            />

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                className="size-4 rounded border-input"
                checked={draft.enabled}
                onChange={(e) =>
                  setDraft({ ...draft, enabled: e.target.checked })
                }
              />
              Enabled
            </label>
          </CardContent>
          <CardFooter className="flex justify-end gap-2 border-t pt-4 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                requestDiscard
                  ? requestDiscard(() => setDraft(null))
                  : setDraft(null)
              }
              disabled={saving}
            >
              Back
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? "Saving..." : "Save rule"}
            </Button>
          </CardFooter>
        </>
      ) : (
        <CardContent className="space-y-4 pt-4 overflow-y-auto">
          {hookRules.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No Relay hooks yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Automatically enqueue records into a Relay campaign or stop
                pending emails when record fields change.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {hookRules.map((rule) => {
                const missingFields = findMissingFields(
                  [rule.config.when],
                  fieldMap
                );
                const campaign = rule.config.campaignId
                  ? campaignMap.get(rule.config.campaignId)
                  : undefined;
                return (
                  <li
                    key={rule.id}
                    className={`rounded-xl border p-3 flex items-start gap-3 ${
                      rule.enabled ? "" : "opacity-60"
                    }`}
                  >
                    <Mail className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{rule.name}</span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {rule.config.action === "enqueue"
                            ? "Enqueue"
                            : "Stop sequence"}
                          {campaign ? ` · ${campaign.name}` : ""}
                        </span>
                        {(missingFields.length > 0 || !campaign) && (
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                            {!campaign
                              ? "Missing campaign"
                              : "Needs attention: missing field"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground break-words">
                        When {describeGroup(rule.config.when, fieldMap) || "…"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer pr-1">
                        <input
                          type="checkbox"
                          className="size-3.5 rounded border-input"
                          checked={rule.enabled}
                          onChange={() => void handleToggle(rule)}
                        />
                        On
                      </label>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        title="Edit hook"
                        onClick={() => startEdit(rule)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="destructive"
                        size="icon-xs"
                        title="Delete hook"
                        onClick={() => setConfirmDelete(rule)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="border-t pt-4">
            <Button
              size="sm"
              disabled={
                loadingCampaigns ||
                fields.length === 0 ||
                campaigns.length === 0
              }
              onClick={startNew}
            >
              <Plus className="size-3.5" />
              Add Relay hook
            </Button>
            {!loadingCampaigns && campaigns.length === 0 && (
              <p className="text-xs text-muted-foreground mt-2">
                Create a Relay campaign linked to this board first.
              </p>
            )}
          </div>
        </CardContent>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete Relay hook?"
        description={`"${confirmDelete?.name}" will stop triggering Relay actions. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
