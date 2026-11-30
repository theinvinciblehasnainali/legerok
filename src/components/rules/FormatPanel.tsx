import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Paintbrush,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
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
  isMultiValueOperator,
  isRelativeTimeOperator,
  operatorNeedsValue,
} from "@/lib/rules/conditions";
import {
  createFormatRule,
  defaultFormatConfig,
  deleteRule,
  reorderRules,
  setRuleEnabled,
  updateFormatRule,
} from "@/lib/rules/db";
import { countMatches, isFormat } from "@/lib/rules/formatting";
import { buildFieldMap, REMINDER_COLORS } from "@/lib/rules/reminders";
import type {
  ConditionGroup,
  FormatConfig,
  FormatRule,
  RuleColor,
} from "@/lib/rules/types";
import { ConditionBuilder } from "./ConditionBuilder";
import { MatchPreview } from "./MatchPreview";
import type { RulePanelProps } from "./kinds";

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: FormatConfig;
}

const COLOR_KEYS = Object.keys(REMINDER_COLORS) as RuleColor[];

function validateGroup(group: ConditionGroup): string | null {
  for (const c of group.conditions) {
    if (!c.field) return "Every condition needs a field.";
    if (!operatorNeedsValue(c.operator)) continue;
    if (isMultiValueOperator(c.operator)) {
      if (!Array.isArray(c.value) || c.value.length === 0) {
        return "Pick at least one option in each condition.";
      }
    } else if (isRelativeTimeOperator(c.operator)) {
      const n = Number(c.value);
      if (c.value === "" || !Number.isFinite(n) || n < 0) {
        return "Enter a valid amount of time in each condition.";
      }
    } else if (typeof c.value !== "string" || c.value.trim() === "") {
      return "Fill in a value for each condition.";
    }
  }
  return null;
}

export function FormatPanel({
  boardId,
  fields,
  records,
  rules,
  onClose,
  onChanged,
}: RulePanelProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<FormatRule | null>(null);

  const conditionFields = useMemo(() => getConditionFields(fields), [fields]);
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const formats = rules.filter(isFormat);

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
      config: defaultFormatConfig(),
    });
  }

  function startEdit(rule: FormatRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<FormatConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this formatting rule a name.");
      return;
    }
    if (draft.config.when.conditions.length === 0) {
      notify.warning(
        "No condition yet",
        'Add at least one condition under "Format when".'
      );
      return;
    }
    if (draft.config.scope === "cell" && !draft.config.targetField) {
      notify.warning("Pick a field", "Choose which field's cell to color.");
      return;
    }
    const problem = validateGroup(draft.config.when);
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
        config: {
          ...draft.config,
          targetField:
            draft.config.scope === "cell" ? draft.config.targetField : null,
        },
      };
      if (draft.id) {
        await updateFormatRule(draft.id, payload);
      } else {
        await createFormatRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Formatting updated" : "Formatting created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save formatting",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: FormatRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update formatting",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= formats.length) return;
    const ordered = [...formats];
    const [moved] = ordered.splice(index, 1);
    ordered.splice(target, 0, moved);
    try {
      await reorderRules(ordered.map((r) => r.id));
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to reorder",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success("Formatting deleted", `Deleted "${confirmDelete.name}".`);
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete formatting",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Paintbrush className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit formatting rule"
                : "New formatting rule"
              : "Formatting"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Color rows or cells automatically. No alerts are sent."
              : "Color rows or cells based on their values, such as graying out finished records."}
          </CardDescription>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label htmlFor="format-name">Name</Label>
              <Input
                id="format-name"
                disableHistory
                placeholder="e.g. Finished records"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                autoFocus
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Color</Label>
                <div className="flex items-center gap-2 h-9">
                  {COLOR_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      aria-label={REMINDER_COLORS[key].label}
                      onClick={() => patchConfig({ color: key })}
                      className={`size-6 rounded-full ${REMINDER_COLORS[key].dot} transition-transform ${
                        draft.config.color === key
                          ? "ring-2 ring-offset-2 ring-foreground/60 scale-110"
                          : "opacity-70 hover:opacity-100"
                      }`}
                    />
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Apply to</Label>
                <div className="flex gap-2">
                  <Select
                    className="w-40"
                    value={draft.config.scope}
                    onValueChange={(scope) => patchConfig({ scope })}
                    options={[
                      { value: "row", label: "Whole row" },
                      { value: "cell", label: "One cell" },
                    ]}
                  />
                  {draft.config.scope === "cell" && (
                    <Select
                      className="flex-1"
                      value={draft.config.targetField ?? ""}
                      onValueChange={(v) =>
                        patchConfig({ targetField: v === "" ? null : v })
                      }
                      placeholder="Pick a field..."
                      options={fields.map((f) => ({
                        value: f.key,
                        label: f.name,
                      }))}
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">Format when</p>
                <p className="text-xs text-muted-foreground">
                  The color applies while these conditions are true.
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
              onClick={() => setDraft(null)}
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
          {formats.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No formatting rules yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Color rows or cells automatically, for example gray for
                finished records or green for a great fit.
              </p>
            </div>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Rules at the top win when several apply to the same row or cell.
              </p>
              <ul className="space-y-2">
                {formats.map((rule, index) => {
                  const missing = findMissingFields([rule.config.when], fieldMap);
                  const targetName =
                    rule.config.scope === "cell"
                      ? (fieldMap.get(rule.config.targetField ?? "")?.name ??
                        "missing field")
                      : null;
                  return (
                    <li
                      key={rule.id}
                      className={`rounded-xl border p-3 flex items-start gap-3 ${
                        rule.enabled ? "" : "opacity-60"
                      }`}
                    >
                      <span
                        className={`mt-1 size-3 rounded-full shrink-0 ${REMINDER_COLORS[rule.config.color].dot}`}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-sm">
                            {rule.name}
                          </span>
                          <span
                            className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded ${REMINDER_COLORS[rule.config.color].badge}`}
                          >
                            {targetName ? `Cell: ${targetName}` : "Row"}
                          </span>
                          {(missing.length > 0 ||
                            targetName === "missing field") && (
                            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                              Needs attention: missing field
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground break-words">
                          When {describeGroup(rule.config.when, fieldMap) || "…"}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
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
                          title="Move up (higher priority)"
                          disabled={index === 0}
                          onClick={() => void handleMove(index, -1)}
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="Move down"
                          disabled={index === formats.length - 1}
                          onClick={() => void handleMove(index, 1)}
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="Edit rule"
                          onClick={() => startEdit(rule)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="Delete rule"
                          onClick={() => setConfirmDelete(rule)}
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          <div className="border-t pt-4">
            <Button
              size="sm"
              disabled={fields.length === 0}
              onClick={startNew}
            >
              <Plus className="size-3.5" />
              Add formatting rule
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
        title="Delete formatting rule?"
        description={`"${confirmDelete?.name}" will stop coloring records. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
