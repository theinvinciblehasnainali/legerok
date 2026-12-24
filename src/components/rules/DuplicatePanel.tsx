import { useMemo, useState } from "react";
import { CopyCheck, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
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
  createDuplicateRule,
  defaultDuplicateConfig,
  deleteRule,
  setRuleEnabled,
  updateDuplicateRule,
} from "@/lib/rules/db";
import { isDuplicate } from "@/lib/rules/formRules";
import type { DuplicateConfig, DuplicateRule } from "@/lib/rules/types";
import type { RulePanelProps } from "./kinds";
import { useDraftDirty } from "./useDraftDirty";

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: DuplicateConfig;
}

export function DuplicatePanel({
  boardId,
  fields,
  rules,
  onChanged,
  onDirtyChange,
  requestDiscard,
}: RulePanelProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<DuplicateRule | null>(
    null
  );

  useDraftDirty(draft, onDirtyChange);

  const fieldsByKey = useMemo(
    () => new Map(fields.map((f) => [f.key, f])),
    [fields]
  );
  const dupRules = rules.filter(isDuplicate);

  function startNew() {
    setDraft({
      id: null,
      name: "",
      enabled: true,
      config: defaultDuplicateConfig(),
    });
  }

  function startEdit(rule: DuplicateRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<DuplicateConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this duplicate rule a name.");
      return;
    }
    if (draft.config.fields.length === 0) {
      notify.warning(
        "Pick fields",
        "Select at least one field to check for duplicates."
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: draft.name,
        enabled: draft.enabled,
        config: { ...draft.config, message: draft.config.message.trim() },
      };
      if (draft.id) {
        await updateDuplicateRule(draft.id, payload);
      } else {
        await createDuplicateRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Duplicate rule updated" : "Duplicate rule created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save duplicate rule",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: DuplicateRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update rule",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success(
        "Duplicate rule deleted",
        `Deleted "${confirmDelete.name}".`
      );
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete rule",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <CopyCheck className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit duplicate rule"
                : "New duplicate rule"
              : "Duplicate detection"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Checks new or edited records against existing rows on this board."
              : "Warn or block when a record shares values with an existing record."}
          </CardDescription>
        </div>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label htmlFor="dup-name">Name</Label>
              <Input
                id="dup-name"
                disableHistory
                placeholder="e.g. Unique email or ID"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label>Fields to check</Label>
              <div className="flex flex-wrap gap-1.5">
                {fields.map((f) => {
                  const selected = draft.config.fields.includes(f.key);
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() =>
                        patchConfig({
                          fields: selected
                            ? draft.config.fields.filter((k) => k !== f.key)
                            : [...draft.config.fields, f.key],
                        })
                      }
                      className={`px-3 py-1 rounded-full text-xs border transition-colors ${
                        selected
                          ? "bg-primary/15 border-primary/40 text-primary font-medium"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {f.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Match mode</Label>
                <Select
                  value={draft.config.matchMode}
                  onValueChange={(matchMode) => patchConfig({ matchMode })}
                  options={[
                    { value: "any", label: "Any selected field matches" },
                    { value: "all", label: "All selected fields match together" },
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <Label>When duplicate found</Label>
                <Select
                  value={draft.config.severity}
                  onValueChange={(severity) => patchConfig({ severity })}
                  options={[
                    { value: "warning", label: "Warn, but allow saving" },
                    { value: "error", label: "Block saving" },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dup-message">Message (optional)</Label>
              <Input
                id="dup-message"
                disableHistory
                placeholder="Defaults to 'A record with this field already exists.'"
                value={draft.config.message}
                onChange={(e) => patchConfig({ message: e.target.value })}
              />
            </div>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Switch
                size="sm"
                checked={draft.enabled}
                onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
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
          {dupRules.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No duplicate rules yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Prevent accidental duplicates by checking one or more fields
                whenever a record is saved.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {dupRules.map((rule) => {
                const missing = rule.config.fields.some(
                  (k) => !fieldsByKey.has(k)
                );
                const names = rule.config.fields
                  .map((k) => fieldsByKey.get(k)?.name ?? "(missing)")
                  .join(rule.config.matchMode === "all" ? " + " : " or ");
                return (
                  <li
                    key={rule.id}
                    className="rounded-xl border p-3 flex items-start gap-3"
                  >
                    <CopyCheck
                      className={`mt-0.5 size-4 shrink-0 ${
                        rule.config.severity === "error"
                          ? "text-red-500"
                          : "text-amber-500"
                      }`}
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{rule.name}</span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {rule.config.severity === "error"
                            ? "Blocks saving"
                            : "Warning"}
                        </span>
                        {missing && (
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                            Needs attention: missing field
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground break-words">
                        Check {names || "…"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Tooltip
                        content={rule.enabled ? "Disable rule" : "Enable rule"}
                        side="top"
                        className="mr-1"
                      >
                        <Switch
                          size="sm"
                          checked={rule.enabled}
                          aria-label={rule.enabled ? "Disable rule" : "Enable rule"}
                          onCheckedChange={() => void handleToggle(rule)}
                        />
                      </Tooltip>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        tooltip="Edit rule"
                        onClick={() => startEdit(rule)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="destructive-ghost"
                        size="icon-xs"
                        tooltip="Delete rule"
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
              Add duplicate rule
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
        title="Delete duplicate rule?"
        description={`"${confirmDelete?.name}" will stop checking for duplicates. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
