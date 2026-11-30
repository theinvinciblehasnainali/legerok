import { useMemo, useState } from "react";
import { Archive, Pencil, Plus, Trash2 } from "lucide-react";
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
import {
  describeGroup,
  findMissingFields,
  getConditionFields,
  validateConditionGroup,
} from "@/lib/rules/conditions";
import {
  createLifecycleRule,
  defaultLifecycleConfig,
  deleteRule,
  setRuleEnabled,
  updateLifecycleRule,
} from "@/lib/rules/db";
import { countMatches } from "@/lib/rules/formatting";
import { buildFieldMap } from "@/lib/rules/reminders";
import type { AnyRule, LifecycleConfig, LifecycleRule } from "@/lib/rules/types";
import { ConditionBuilder } from "./ConditionBuilder";
import { MatchPreview } from "./MatchPreview";
import type { RulePanelProps } from "./kinds";
import { useDraftDirty } from "./useDraftDirty";

export function isLifecycle(rule: AnyRule): rule is LifecycleRule {
  return rule.kind === "lifecycle";
}

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: LifecycleConfig;
}

export function LifecyclePanel({
  boardId,
  fields,
  records,
  rules,
  onChanged,
  onDirtyChange,
  requestDiscard,
}: RulePanelProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LifecycleRule | null>(
    null
  );

  useDraftDirty(draft, onDirtyChange);

  const conditionFields = useMemo(() => getConditionFields(fields), [fields]);
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const lifecycleRules = rules.filter(isLifecycle);

  const activeRecords = useMemo(
    () => records.filter((r) => !r.archived_at),
    [records]
  );

  const matching = useMemo(
    () =>
      draft
        ? countMatches(draft.config.when, fields, activeRecords, new Date())
        : 0,
    [draft, fields, activeRecords]
  );

  function startNew() {
    setDraft({
      id: null,
      name: "",
      enabled: true,
      config: defaultLifecycleConfig(),
    });
  }

  function startEdit(rule: LifecycleRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<LifecycleConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this lifecycle rule a name.");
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
        await updateLifecycleRule(draft.id, payload);
      } else {
        await createLifecycleRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Lifecycle rule updated" : "Lifecycle rule created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save lifecycle rule",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: LifecycleRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update lifecycle rule",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success(
        "Lifecycle rule deleted",
        `Deleted "${confirmDelete.name}".`
      );
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete lifecycle rule",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Archive className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit lifecycle rule"
                : "New lifecycle rule"
              : "Lifecycle"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Checked periodically on active records."
              : "Automatically archive or flag aging records on a timer."}
          </CardDescription>
        </div>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="lifecycle-name">Name</Label>
                <Input
                  id="lifecycle-name"
                  disableHistory
                  placeholder="e.g. Archive old completed items"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label>Action</Label>
                <Select
                  value={draft.config.action}
                  onValueChange={(action) => patchConfig({ action })}
                  options={[
                    { value: "archive", label: "Archive matching records" },
                    { value: "notify", label: "Send summary notification" },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">When</p>
                <p className="text-xs text-muted-foreground">
                  Applies to active (non-archived) records matching these
                  conditions.
                </p>
              </div>
              <ConditionBuilder
                group={draft.config.when}
                fields={conditionFields}
                onChange={(when) => patchConfig({ when })}
                emptyHint="No conditions yet."
              />
            </div>

            {draft.config.action === "archive" && (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  className="size-4 rounded border-input"
                  checked={draft.config.notifyOnArchive !== false}
                  onChange={(e) =>
                    patchConfig({ notifyOnArchive: e.target.checked })
                  }
                />
                Notify when records are archived
              </label>
            )}

            <MatchPreview
              total={activeRecords.length}
              matching={matching}
              hasTrigger={draft.config.when.conditions.length > 0}
              phrase={(m, t) =>
                `Applies to ${m} of ${t} active ${t === 1 ? "record" : "records"} right now`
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
          {lifecycleRules.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No lifecycle rules yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Keep boards tidy by archiving or flagging records after a period
                of inactivity.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {lifecycleRules.map((rule) => {
                const missing = findMissingFields([rule.config.when], fieldMap);
                return (
                  <li
                    key={rule.id}
                    className={`rounded-xl border p-3 flex items-start gap-3 ${
                      rule.enabled ? "" : "opacity-60"
                    }`}
                  >
                    <Archive className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{rule.name}</span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {rule.config.action === "archive"
                            ? "Auto-archive"
                            : "Notify"}
                        </span>
                        {missing.length > 0 && (
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                            Needs attention: missing field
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
                        title="Edit rule"
                        onClick={() => startEdit(rule)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="destructive"
                        size="icon-xs"
                        title="Delete rule"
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
            <Button size="sm" disabled={fields.length === 0} onClick={startNew}>
              <Plus className="size-3.5" />
              Add lifecycle rule
            </Button>
            {fields.length === 0 && (
              <p className="text-xs text-muted-foreground mt-2">
                Add fields to this board first.
              </p>
            )}
          </div>
        </CardContent>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete lifecycle rule?"
        description={`"${confirmDelete?.name}" will stop running. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
