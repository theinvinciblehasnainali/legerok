import { useMemo, useState } from "react";
import { BellRing, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Field } from "@/types";
import { Button } from "@/components/ui/button";
import {
  Card,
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
  SYSTEM_FIELD_UPDATED,
} from "@/lib/rules/conditions";
import {
  createReminder,
  defaultReminderConfig,
  deleteRule,
  setRuleEnabled,
  updateReminder,
} from "@/lib/rules/db";
import {
  buildFieldMap,
  isReminder,
  REMINDER_COLORS,
  reminderBadgeText,
} from "@/lib/rules/reminders";
import type {
  AnyRule,
  ConditionGroup,
  ReminderColor,
  ReminderConfig,
  ReminderRule,
} from "@/lib/rules/types";
import { ConditionBuilder, newCondition } from "./ConditionBuilder";

interface RulesModalProps {
  open: boolean;
  boardId: string;
  fields: Field[];
  rules: AnyRule[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: ReminderConfig;
}

const COLOR_KEYS = Object.keys(REMINDER_COLORS) as ReminderColor[];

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

export function RulesModal({
  open,
  boardId,
  fields,
  rules,
  onClose,
  onChanged,
}: RulesModalProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ReminderRule | null>(null);

  const conditionFields = useMemo(() => getConditionFields(fields), [fields]);
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const reminders = rules.filter(isReminder);

  if (!open) return null;

  function startNew(template: "blank" | "deadline" | "stale") {
    const config = defaultReminderConfig();
    let name = "";
    if (template === "deadline") {
      const dateField = fields.find(
        (f) => f.type === "date" || f.type === "datetime"
      );
      name = "Deadline passed";
      config.label = "Overdue";
      config.color = "red";
      if (dateField) {
        config.targetField = dateField.key;
        const c = newCondition(conditionFields);
        c.field = dateField.key;
        c.operator = "is_past";
        c.value = "";
        config.when = { match: "all", conditions: [c] };
      }
    } else if (template === "stale") {
      name = "Needs follow-up";
      config.label = "Follow up";
      config.color = "amber";
      const c = newCondition(conditionFields);
      c.field = SYSTEM_FIELD_UPDATED;
      c.operator = "older_than";
      c.value = "3";
      c.unit = "days";
      config.when = { match: "all", conditions: [c] };
    }
    setDraft({ id: null, name, enabled: true, config });
  }

  function startEdit(rule: ReminderRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<ReminderConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this reminder a name.");
      return;
    }
    if (draft.config.when.conditions.length === 0) {
      notify.warning(
        "No trigger yet",
        "Add at least one condition under \"Remind me when\"."
      );
      return;
    }
    const problem =
      validateGroup(draft.config.when) ?? validateGroup(draft.config.unless);
    if (problem) {
      notify.warning("Incomplete condition", problem);
      return;
    }
    const missing = findMissingFields(
      [draft.config.when, draft.config.unless],
      fieldMap
    );
    if (missing.length > 0) {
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
          label: draft.config.label.trim() || draft.name.trim(),
        },
      };
      if (draft.id) {
        await updateReminder(draft.id, payload);
      } else {
        await createReminder(boardId, payload);
      }
      notify.success(
        draft.id ? "Reminder updated" : "Reminder created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save reminder",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: ReminderRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update reminder",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success("Reminder deleted", `Deleted "${confirmDelete.name}".`);
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete reminder",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function closeAll() {
    setDraft(null);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onClick={closeAll}
    >
      <Card
        className="w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BellRing className="size-4 text-primary" />
              {draft
                ? draft.id
                  ? "Edit reminder"
                  : "New reminder"
                : "Reminders"}
            </CardTitle>
            <CardDescription>
              {draft
                ? "A reminder highlights records that need attention."
                : "Highlight records and get notified when something needs attention."}
            </CardDescription>
          </div>
          <Button variant="ghost" size="icon-sm" onClick={closeAll}>
            <X className="size-4" />
          </Button>
        </CardHeader>

        {draft ? (
          <>
            <CardContent className="space-y-5 pt-4 overflow-y-auto">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="reminder-name">Name</Label>
                  <Input
                    id="reminder-name"
                    disableHistory
                    placeholder="e.g. Needs follow-up"
                    value={draft.name}
                    onChange={(e) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reminder-label">Badge text</Label>
                  <Input
                    id="reminder-label"
                    disableHistory
                    placeholder={draft.name || "Same as name"}
                    value={draft.config.label}
                    onChange={(e) => patchConfig({ label: e.target.value })}
                  />
                </div>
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
                  <Label>Show badge on</Label>
                  <Select
                    value={draft.config.targetField ?? ""}
                    onValueChange={(v) =>
                      patchConfig({ targetField: v === "" ? null : v })
                    }
                    options={[
                      { value: "", label: "First column" },
                      ...fields.map((f) => ({ value: f.key, label: f.name })),
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div>
                  <p className="text-sm font-medium">Remind me when</p>
                  <p className="text-xs text-muted-foreground">
                    The reminder is active while these conditions are true.
                  </p>
                </div>
                <ConditionBuilder
                  group={draft.config.when}
                  fields={conditionFields}
                  onChange={(when) => patchConfig({ when })}
                  emptyHint="No conditions yet."
                />
              </div>

              <div className="space-y-2">
                <div>
                  <p className="text-sm font-medium">
                    Stop when{" "}
                    <span className="text-muted-foreground font-normal">
                      (optional)
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    If any of these become true, the reminder is silenced for
                    that record, e.g. Status becomes Success or Failure.
                  </p>
                </div>
                <ConditionBuilder
                  group={draft.config.unless}
                  fields={conditionFields}
                  onChange={(unless) => patchConfig({ unless })}
                  addLabel="Add stop condition"
                />
              </div>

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
                {saving ? "Saving..." : "Save reminder"}
              </Button>
            </CardFooter>
          </>
        ) : (
          <CardContent className="space-y-4 pt-4 overflow-y-auto">
            {reminders.length === 0 ? (
              <div className="py-6 text-center space-y-1">
                <p className="font-medium">No reminders yet</p>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  Reminders flag records that need attention, such as a
                  follow-up that is overdue, and notify you once.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {reminders.map((rule) => {
                  const missing = findMissingFields(
                    [rule.config.when, rule.config.unless],
                    fieldMap
                  );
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
                            {reminderBadgeText(rule)}
                          </span>
                          {missing.length > 0 && (
                            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                              Needs attention: missing field
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground break-words">
                          When {describeGroup(rule.config.when, fieldMap) || "…"}
                          {rule.config.unless.conditions.length > 0 && (
                            <>
                              {" "}
                              — stops when{" "}
                              {describeGroup(rule.config.unless, fieldMap)}
                            </>
                          )}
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
                          title="Edit reminder"
                          onClick={() => startEdit(rule)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="Delete reminder"
                          onClick={() => setConfirmDelete(rule)}
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="space-y-2 border-t pt-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Add a reminder
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={fields.length === 0}
                  onClick={() => startNew("stale")}
                >
                  <Plus className="size-3.5" />
                  Needs follow-up
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={fields.length === 0}
                  onClick={() => startNew("deadline")}
                >
                  <Plus className="size-3.5" />
                  Deadline passed
                </Button>
                <Button
                  size="sm"
                  disabled={fields.length === 0}
                  onClick={() => startNew("blank")}
                >
                  <Plus className="size-3.5" />
                  Custom
                </Button>
              </div>
              {fields.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Add fields to this board first.
                </p>
              )}
            </div>
          </CardContent>
        )}
      </Card>

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete reminder?"
        description={`"${confirmDelete?.name}" will stop highlighting records. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
