import { useMemo, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  ArrowDown,
  ArrowUp,
  Pencil,
  Plus,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import type { Field } from "@/types";
import { parseFieldOptions } from "@/lib/fields";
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
  describeAction,
  isAutomation,
} from "@/lib/rules/automations";
import {
  describeGroup,
  findMissingFields,
  getConditionFields,
  validateConditionGroup,
} from "@/lib/rules/conditions";
import {
  createAutomationRule,
  defaultAutomationConfig,
  deleteRule,
  reorderRules,
  setRuleEnabled,
  updateAutomationRule,
} from "@/lib/rules/db";
import { countMatches } from "@/lib/rules/formatting";
import { buildFieldMap } from "@/lib/rules/reminders";
import type {
  AutomationAction,
  AutomationConfig,
  AutomationRule,
  AutomationTiming,
  AutomationTrigger,
} from "@/lib/rules/types";
import { ConditionBuilder } from "./ConditionBuilder";
import { MatchPreview } from "./MatchPreview";
import type { RulePanelProps } from "./kinds";
import { useDraftDirty } from "./useDraftDirty";

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: AutomationConfig;
}

const TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  on_create_or_update: "When a record is created or updated",
  on_create: "Only when a record is created",
  on_update: "Only when a record is updated",
};

const TIMING_LABELS: Record<AutomationTiming, string> = {
  when_became_true: "Only when conditions newly become true",
  when_matched: "Every time conditions match on save",
};

function makeAction(
  type: AutomationAction["type"],
  fields: Field[]
): AutomationAction {
  const first = fields[0];
  if (type === "set_field") {
    const isDate = first?.type === "date" || first?.type === "datetime";
    return {
      id: uuidv4(),
      type: "set_field",
      field: first?.key ?? "",
      value:
        first?.type === "checkbox"
          ? true
          : first?.type === "multi_select"
            ? []
            : "",
      useToday: isDate,
    };
  }
  if (type === "clear_field") {
    return { id: uuidv4(), type: "clear_field", field: first?.key ?? "" };
  }
  if (type === "increment_number") {
    const numField = fields.find((f) => f.type === "number");
    return {
      id: uuidv4(),
      type: "increment_number",
      field: numField?.key ?? "",
      amount: 1,
    };
  }
  return {
    id: uuidv4(),
    type: "notify",
    notificationType: "info",
    title: "",
    message: "",
  };
}

function ActionValueInput({
  action,
  field,
  onChange,
}: {
  action: Extract<AutomationAction, { type: "set_field" }>;
  field: Field | undefined;
  onChange: (patch: Partial<typeof action>) => void;
}) {
  if (!field) return null;

  if (field.type === "date" || field.type === "datetime") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="w-36"
          value={action.useToday ? "today" : "fixed"}
          onValueChange={(mode) =>
            onChange({ useToday: mode === "today", value: "" })
          }
          options={[
            { value: "today", label: "Current date" },
            { value: "fixed", label: "Specific date" },
          ]}
        />
        {!action.useToday && (
          <Input
            type={field.type === "datetime" ? "datetime-local" : "date"}
            className="h-9 w-44"
            disableHistory
            value={typeof action.value === "string" ? action.value : ""}
            onChange={(e) => onChange({ value: e.target.value })}
          />
        )}
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <Select
        className="w-36"
        value={action.value === true ? "true" : "false"}
        onValueChange={(v) => onChange({ value: v === "true" })}
        options={[
          { value: "true", label: "Checked" },
          { value: "false", label: "Unchecked" },
        ]}
      />
    );
  }

  if (field.type === "single_select") {
    const choices = parseFieldOptions(field.options).choices ?? [];
    return (
      <Select
        className="w-44"
        value={typeof action.value === "string" ? action.value : ""}
        onValueChange={(v) => onChange({ value: v })}
        placeholder="Pick option..."
        options={choices.map((c) => ({ value: c, label: c }))}
      />
    );
  }

  if (field.type === "multi_select") {
    const choices = parseFieldOptions(field.options).choices ?? [];
    const selected = Array.isArray(action.value) ? action.value : [];
    return (
      <div className="flex flex-wrap gap-1.5">
        {choices.length === 0 ? (
          <span className="text-xs text-muted-foreground">No options</span>
        ) : (
          choices.map((c) => {
            const on = selected.includes(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() =>
                  onChange({
                    value: on
                      ? selected.filter((x) => x !== c)
                      : [...selected, c],
                  })
                }
                className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                  on
                    ? "bg-primary/15 border-primary/40 text-primary font-medium"
                    : "bg-background border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {c}
              </button>
            );
          })
        )}
      </div>
    );
  }

  return (
    <Input
      type={field.type === "number" ? "number" : "text"}
      className="h-9 w-44"
      placeholder="Value"
      disableHistory
      value={typeof action.value === "string" ? action.value : ""}
      onChange={(e) => onChange({ value: e.target.value })}
    />
  );
}

export function AutomationPanel({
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
  const [confirmDelete, setConfirmDelete] = useState<AutomationRule | null>(
    null
  );

  useDraftDirty(draft, onDirtyChange);

  const conditionFields = useMemo(
    () => getConditionFields(fields).filter((f) => !f.system),
    [fields]
  );
  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const fieldsByKey = useMemo(
    () => new Map(fields.map((f) => [f.key, f])),
    [fields]
  );
  const numberFields = useMemo(
    () => fields.filter((f) => f.type === "number"),
    [fields]
  );
  const automations = rules.filter(isAutomation);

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
      config: defaultAutomationConfig(),
    });
  }

  function startEdit(rule: AutomationRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<AutomationConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  function updateAction(id: string, next: AutomationAction) {
    if (!draft) return;
    patchConfig({
      actions: draft.config.actions.map((a) => (a.id === id ? next : a)),
    });
  }

  function validateActions(actions: AutomationAction[]): string | null {
    if (actions.length === 0) {
      return "Add at least one action under \"Then do\".";
    }
    for (const a of actions) {
      if (a.type === "set_field" || a.type === "clear_field") {
        if (!a.field || !fieldsByKey.has(a.field)) {
          return "Every field action needs a valid target field.";
        }
      } else if (a.type === "increment_number") {
        const target = fieldsByKey.get(a.field);
        if (!target || target.type !== "number") {
          return "Increment actions require a Number field.";
        }
        if (!Number.isFinite(a.amount) || a.amount === 0) {
          return "Enter a non-zero number amount to add or subtract.";
        }
      } else if (a.type === "notify") {
        if (!a.title.trim() && !a.message.trim()) {
          return "Notification actions need a title or message.";
        }
      }
    }
    return null;
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this automation a name.");
      return;
    }
    if (draft.config.when.conditions.length === 0) {
      notify.warning(
        "No condition yet",
        'Add at least one condition under "When".'
      );
      return;
    }
    const condErr = validateConditionGroup(draft.config.when);
    if (condErr) {
      notify.warning("Incomplete condition", condErr);
      return;
    }
    if (findMissingFields([draft.config.when], fieldMap).length > 0) {
      notify.warning(
        "Missing field",
        "A condition uses a field that no longer exists."
      );
      return;
    }
    const actErr = validateActions(draft.config.actions);
    if (actErr) {
      notify.warning("Incomplete action", actErr);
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
        await updateAutomationRule(draft.id, payload);
      } else {
        await createAutomationRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Automation updated" : "Automation created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save automation",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: AutomationRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update automation",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= automations.length) return;
    const ordered = [...automations];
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
      notify.success(
        "Automation deleted",
        `Deleted "${confirmDelete.name}".`
      );
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete automation",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Zap className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit automation"
                : "New automation"
              : "Automations"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Runs once per save in rule order without re-triggering itself."
              : "Automatically update fields, increment counters, or notify you when records are created or updated."}
          </CardDescription>
        </div>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label htmlFor="automation-name">Name</Label>
              <Input
                id="automation-name"
                disableHistory
                placeholder="e.g. Stamp date when status changes"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                autoFocus
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Trigger</Label>
                <Select
                  value={draft.config.trigger}
                  onValueChange={(trigger) => patchConfig({ trigger })}
                  options={(
                    Object.keys(TRIGGER_LABELS) as AutomationTrigger[]
                  ).map((k) => ({ value: k, label: TRIGGER_LABELS[k] }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Firing</Label>
                <Select
                  value={draft.config.timing}
                  onValueChange={(timing) => patchConfig({ timing })}
                  options={(
                    Object.keys(TIMING_LABELS) as AutomationTiming[]
                  ).map((k) => ({ value: k, label: TIMING_LABELS[k] }))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">When</p>
                <p className="text-xs text-muted-foreground">
                  Check these conditions against the saved record.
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
                <p className="text-sm font-medium">Then do</p>
                <p className="text-xs text-muted-foreground">
                  Actions run in order. Each rule runs once per save.
                </p>
              </div>

              {draft.config.actions.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No actions yet. Add one below.
                </p>
              ) : (
                <div className="space-y-2">
                  {draft.config.actions.map((action) => (
                    <div
                      key={action.id}
                      className="flex flex-wrap items-start gap-2 rounded-xl border bg-muted/20 p-2"
                    >
                      <Select
                        className="w-40"
                        value={action.type}
                        onValueChange={(nextType) => {
                          const fresh = makeAction(nextType, fields);
                          fresh.id = action.id;
                          updateAction(action.id, fresh);
                        }}
                        options={[
                          { value: "set_field", label: "Set field" },
                          { value: "clear_field", label: "Clear field" },
                          {
                            value: "increment_number",
                            label: "Increment number",
                          },
                          { value: "notify", label: "Send notification" },
                        ]}
                      />

                      {action.type === "set_field" && (
                        <>
                          <Select
                            className="w-44"
                            value={action.field}
                            onValueChange={(fieldKey) => {
                              const target = fieldsByKey.get(fieldKey);
                              const isDate =
                                target?.type === "date" ||
                                target?.type === "datetime";
                              updateAction(action.id, {
                                ...action,
                                field: fieldKey,
                                value:
                                  target?.type === "checkbox"
                                    ? true
                                    : target?.type === "multi_select"
                                      ? []
                                      : "",
                                useToday: isDate,
                              });
                            }}
                            options={fields.map((f) => ({
                              value: f.key,
                              label: f.name,
                            }))}
                          />
                          <ActionValueInput
                            action={action}
                            field={fieldsByKey.get(action.field)}
                            onChange={(patch) =>
                              updateAction(action.id, { ...action, ...patch })
                            }
                          />
                        </>
                      )}

                      {action.type === "clear_field" && (
                        <Select
                          className="w-44"
                          value={action.field}
                          onValueChange={(fieldKey) =>
                            updateAction(action.id, {
                              ...action,
                              field: fieldKey,
                            })
                          }
                          options={fields.map((f) => ({
                            value: f.key,
                            label: f.name,
                          }))}
                        />
                      )}

                      {action.type === "increment_number" &&
                        (numberFields.length === 0 ? (
                          <span className="text-xs text-muted-foreground self-center">
                            Add a Number field first.
                          </span>
                        ) : (
                          <>
                            <Select
                              className="w-44"
                              value={action.field}
                              onValueChange={(fieldKey) =>
                                updateAction(action.id, {
                                  ...action,
                                  field: fieldKey,
                                })
                              }
                              options={numberFields.map((f) => ({
                                value: f.key,
                                label: f.name,
                              }))}
                            />
                            <Input
                              type="number"
                              className="h-9 w-24"
                              aria-label="Amount"
                              disableHistory
                              value={String(action.amount)}
                              onChange={(e) =>
                                updateAction(action.id, {
                                  ...action,
                                  amount: Number(e.target.value),
                                })
                              }
                            />
                          </>
                        ))}

                      {action.type === "notify" && (
                        <div className="flex flex-wrap items-center gap-2 flex-1">
                          <Select
                            className="w-32"
                            value={action.notificationType}
                            onValueChange={(notificationType) =>
                              updateAction(action.id, {
                                ...action,
                                notificationType,
                              })
                            }
                            options={[
                              { value: "info", label: "Info" },
                              { value: "success", label: "Success" },
                              { value: "warning", label: "Warning" },
                            ]}
                          />
                          <Input
                            className="h-9 w-40"
                            placeholder="Title"
                            disableHistory
                            value={action.title}
                            onChange={(e) =>
                              updateAction(action.id, {
                                ...action,
                                title: e.target.value,
                              })
                            }
                          />
                          <Input
                            className="h-9 flex-1 min-w-[160px]"
                            placeholder="Message"
                            disableHistory
                            value={action.message}
                            onChange={(e) =>
                              updateAction(action.id, {
                                ...action,
                                message: e.target.value,
                              })
                            }
                          />
                        </div>
                      )}

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="ml-auto self-center"
                        aria-label="Remove action"
                        onClick={() =>
                          patchConfig({
                            actions: draft.config.actions.filter(
                              (a) => a.id !== action.id
                            ),
                          })
                        }
                      >
                        <X className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={fields.length === 0}
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("set_field", fields),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Set field
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={numberFields.length === 0}
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("increment_number", fields),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Increment number
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("notify", fields),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Send notification
                </Button>
              </div>
            </div>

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
          {automations.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No automations yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Automatically update fields, increment counters, or send
                notifications when records are created or updated.
              </p>
            </div>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Automations run from top to bottom on record create or update.
              </p>
              <ul className="space-y-2">
                {automations.map((rule, index) => {
                  const missingCond = findMissingFields(
                    [rule.config.when],
                    fieldMap
                  );
                  const missingAction = rule.config.actions.some(
                    (a) =>
                      a.type !== "notify" && !fieldsByKey.has(a.field)
                  );
                  return (
                    <li
                      key={rule.id}
                      className={`rounded-xl border p-3 flex items-start gap-3 ${
                        rule.enabled ? "" : "opacity-60"
                      }`}
                    >
                      <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-sm">
                            {rule.name}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                            {rule.config.trigger.replace(/_/g, " ")}
                          </span>
                          {(missingCond.length > 0 || missingAction) && (
                            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                              Needs attention: missing field
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground break-words">
                          When {describeGroup(rule.config.when, fieldMap) || "…"} →{" "}
                          {rule.config.actions
                            .map((a) => describeAction(a, fieldMap))
                            .join(", ") || "no actions"}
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
                          title="Move up"
                          disabled={index === 0}
                          onClick={() => void handleMove(index, -1)}
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="Move down"
                          disabled={index === automations.length - 1}
                          onClick={() => void handleMove(index, 1)}
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="Edit automation"
                          onClick={() => startEdit(rule)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="destructive"
                          size="icon-xs"
                          title="Delete automation"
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
              Add automation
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
        title="Delete automation?"
        description={`"${confirmDelete?.name}" will stop running on saves. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
