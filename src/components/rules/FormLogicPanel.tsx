import { useMemo, useState } from "react";
import { Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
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
  describeGroup,
  findMissingFields,
  getConditionFields,
  validateConditionGroup,
} from "@/lib/rules/conditions";
import {
  createFormLogicRule,
  defaultFormLogicConfig,
  deleteRule,
  setRuleEnabled,
  updateFormLogicRule,
} from "@/lib/rules/db";
import { countMatches } from "@/lib/rules/formatting";
import { isFormLogic } from "@/lib/rules/formRules";
import { buildFieldMap } from "@/lib/rules/reminders";
import type { FormLogicConfig, FormLogicRule } from "@/lib/rules/types";
import { ConditionBuilder } from "./ConditionBuilder";
import { MatchPreview } from "./MatchPreview";
import type { RulePanelProps } from "./kinds";
import { useDraftDirty } from "./useDraftDirty";

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: FormLogicConfig;
}

const EFFECT_LABELS: Record<FormLogicConfig["effect"], string> = {
  hide: "Hide this field",
  show: "Show this field only",
  require: "Make this field required",
};

export function FormLogicPanel({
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
  const [confirmDelete, setConfirmDelete] = useState<FormLogicRule | null>(
    null
  );

  useDraftDirty(draft, onDirtyChange);

  const conditionFields = useMemo(
    () => getConditionFields(fields).filter((f) => !f.system),
    [fields]
  );
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const logicRules = rules.filter(isFormLogic);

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
      config: defaultFormLogicConfig(),
    });
  }

  function startEdit(rule: FormLogicRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<FormLogicConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this form rule a name.");
      return;
    }
    if (!draft.config.targetField) {
      notify.warning("Pick a field", "Choose which field this rule controls.");
      return;
    }
    if (draft.config.when.conditions.length === 0) {
      notify.warning(
        "No condition yet",
        'Add at least one condition under "When".'
      );
      return;
    }
    if (
      draft.config.when.conditions.some(
        (c) => c.field === draft.config.targetField
      ) &&
      draft.config.effect !== "require"
    ) {
      notify.warning(
        "Circular rule",
        "A field can't be shown or hidden based on its own value. Use another field."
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
        await updateFormLogicRule(draft.id, payload);
      } else {
        await createFormLogicRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Form rule updated" : "Form rule created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save form rule",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: FormLogicRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update form rule",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success("Form rule deleted", `Deleted "${confirmDelete.name}".`);
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete form rule",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const targetName = (key: string | null) =>
    key ? (fieldMap.get(key)?.name ?? "missing field") : "—";

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit form rule"
                : "New form rule"
              : "Form behavior"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Changes the record form while you fill it in."
              : "Show, hide, or require fields in the record form depending on other fields."}
          </CardDescription>
        </div>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label htmlFor="formlogic-name">Name</Label>
              <Input
                id="formlogic-name"
                disableHistory
                placeholder="e.g. Require notes when closed"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                autoFocus
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Effect</Label>
                <Select
                  value={draft.config.effect}
                  onValueChange={(effect) => patchConfig({ effect })}
                  options={(
                    Object.keys(EFFECT_LABELS) as FormLogicConfig["effect"][]
                  ).map((k) => ({ value: k, label: EFFECT_LABELS[k] }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Field</Label>
                <Select
                  value={draft.config.targetField ?? ""}
                  onValueChange={(v) =>
                    patchConfig({ targetField: v === "" ? null : v })
                  }
                  placeholder="Pick a field..."
                  options={fields.map((f) => ({ value: f.key, label: f.name }))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">When</p>
                <p className="text-xs text-muted-foreground">
                  {draft.config.effect === "show"
                    ? "The field is visible only while these conditions are true."
                    : "The effect applies while these conditions are true."}
                </p>
              </div>
              <ConditionBuilder
                group={draft.config.when}
                fields={conditionFields}
                onChange={(when) => patchConfig({ when })}
                emptyHint="No conditions yet."
              />
            </div>

            <MatchPreview
              total={records.length}
              matching={matching}
              hasTrigger={draft.config.when.conditions.length > 0}
              phrase={(m, t) =>
                `Conditions hold for ${m} of ${t} existing ${t === 1 ? "record" : "records"}`
              }
            />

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
          {logicRules.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No form rules yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Dynamically show, hide, or require fields while filling out a
                record.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {logicRules.map((rule) => {
                const missing = findMissingFields([rule.config.when], fieldMap);
                const target = targetName(rule.config.targetField);
                return (
                  <li
                    key={rule.id}
                    className="rounded-xl border p-3 flex items-start gap-3"
                  >
                    <SlidersHorizontal className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{rule.name}</span>
                        <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {EFFECT_LABELS[rule.config.effect]} · {target}
                        </span>
                        {(missing.length > 0 || target === "missing field") && (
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
              Add form rule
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
        title="Delete form rule?"
        description={`"${confirmDelete?.name}" will stop changing the form. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
