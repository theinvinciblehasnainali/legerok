import { useMemo, useState } from "react";
import { Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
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
  createValidationRule,
  defaultValidationConfig,
  deleteRule,
  setRuleEnabled,
  updateValidationRule,
} from "@/lib/rules/db";
import { countMatches } from "@/lib/rules/formatting";
import { isValidation } from "@/lib/rules/formRules";
import { buildFieldMap } from "@/lib/rules/reminders";
import type { ValidationConfig, ValidationRule } from "@/lib/rules/types";
import { ConditionBuilder } from "./ConditionBuilder";
import { MatchPreview } from "./MatchPreview";
import type { RulePanelProps } from "./kinds";
import { useDraftDirty } from "./useDraftDirty";

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: ValidationConfig;
}

export function ValidationPanel({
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
  const [confirmDelete, setConfirmDelete] = useState<ValidationRule | null>(
    null
  );

  useDraftDirty(draft, onDirtyChange);

  // Validation runs while editing, so "last updated" style fields don't apply.
  const conditionFields = useMemo(
    () => getConditionFields(fields).filter((f) => !f.system),
    [fields]
  );
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const validations = rules.filter(isValidation);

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
      config: defaultValidationConfig(),
    });
  }

  function startEdit(rule: ValidationRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<ValidationConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this validation rule a name.");
      return;
    }
    if (!draft.config.message.trim()) {
      notify.warning("Message required", "Write the message users will see.");
      return;
    }
    if (draft.config.when.conditions.length === 0) {
      notify.warning(
        "No condition yet",
        'Add at least one condition under "Flag a problem when".'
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
        config: { ...draft.config, message: draft.config.message.trim() },
      };
      if (draft.id) {
        await updateValidationRule(draft.id, payload);
      } else {
        await createValidationRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Validation updated" : "Validation created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save validation",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: ValidationRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update validation",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success("Validation deleted", `Deleted "${confirmDelete.name}".`);
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete validation",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit validation rule"
                : "New validation rule"
              : "Validation"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Checked every time a record is saved from the form."
              : "Check records on save and block or warn when conditions are not met."}
          </CardDescription>
        </div>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label htmlFor="validation-name">Name</Label>
              <Input
                id="validation-name"
                disableHistory
                placeholder="e.g. End date before start date"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">Flag a problem when</p>
                <p className="text-xs text-muted-foreground">
                  The record has a problem while these conditions are true.
                  Tip: compare two fields by choosing "another field" as the
                  value.
                </p>
              </div>
              <ConditionBuilder
                group={draft.config.when}
                fields={conditionFields}
                onChange={(when) => patchConfig({ when })}
                emptyHint="No conditions yet."
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>When it happens</Label>
                <Select
                  value={draft.config.severity}
                  onValueChange={(severity) => patchConfig({ severity })}
                  options={[
                    { value: "error", label: "Block saving" },
                    { value: "warning", label: "Warn, but allow saving" },
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Show the message on</Label>
                <Select
                  value={draft.config.targetField ?? ""}
                  onValueChange={(v) =>
                    patchConfig({ targetField: v === "" ? null : v })
                  }
                  options={[
                    { value: "", label: "General notification" },
                    ...fields.map((f) => ({ value: f.key, label: f.name })),
                  ]}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="validation-message">Message</Label>
              <Input
                id="validation-message"
                disableHistory
                placeholder="e.g. End date cannot be earlier than start date."
                value={draft.config.message}
                onChange={(e) => patchConfig({ message: e.target.value })}
              />
            </div>

            <MatchPreview
              total={records.length}
              matching={matching}
              hasTrigger={draft.config.when.conditions.length > 0}
              phrase={(m, t) =>
                `${m} of ${t} existing ${t === 1 ? "record" : "records"} would be flagged`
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
          {validations.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No validation rules yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Validation rules check each record when you save it and can
                block or warn about problems.
              </p>
            </div>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Rules apply when saving from the record form. Spreadsheet
                imports are not checked.
              </p>
              <ul className="space-y-2">
                {validations.map((rule) => {
                  const missing = findMissingFields(
                    [rule.config.when],
                    fieldMap
                  );
                  const targetName = rule.config.targetField
                    ? (fieldMap.get(rule.config.targetField)?.name ??
                      "missing field")
                    : null;
                  return (
                    <li
                      key={rule.id}
                      className="rounded-xl border p-3 flex items-start gap-3"
                    >
                      <ShieldCheck
                        className={`mt-0.5 size-4 shrink-0 ${
                          rule.config.severity === "error"
                            ? "text-red-500"
                            : "text-amber-500"
                        }`}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-sm">
                            {rule.name}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            {rule.config.severity === "error"
                              ? "Blocks saving"
                              : "Warning"}
                            {targetName ? ` · ${targetName}` : ""}
                          </span>
                          {(missing.length > 0 ||
                            targetName === "missing field") && (
                            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                              Needs attention: missing field
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground break-words">
                          Problem when{" "}
                          {describeGroup(rule.config.when, fieldMap) || "…"}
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
            </>
          )}

          <div className="border-t pt-4">
            <Button size="sm" disabled={fields.length === 0} onClick={startNew}>
              <Plus className="size-3.5" />
              Add validation rule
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
        title="Delete validation rule?"
        description={`"${confirmDelete?.name}" will stop checking records. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
