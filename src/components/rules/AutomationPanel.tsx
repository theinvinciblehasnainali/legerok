import { useEffect, useMemo, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import {
  ArrowDown,
  ArrowUp,
  History,
  Pencil,
  Play,
  Plus,
  Trash2,
  Zap,
  X,
} from "lucide-react";
import type { Board, Field } from "@/types";
import { getBoards } from "@/lib/boards";
import { parseFieldOptions } from "@/lib/fields";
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
import { TokenInput } from "@/components/ui/token-input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { notify } from "@/lib/notifications";
import {
  describeAction,
  isAutomation,
  runAutomationNow,
} from "@/lib/rules/automations";
import {
  describeGroup,
  findMissingFields,
  getConditionFields,
  validateConditionGroup,
} from "@/lib/rules/conditions";
import {
  clearRuleRunLogs,
  createAutomationRule,
  defaultAutomationConfig,
  deleteRule,
  getRuleRunLogs,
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
  RuleRunLog,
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
  on_schedule: "On schedule (run once while matching)",
};

const TIMING_LABELS: Record<AutomationTiming, string> = {
  when_became_true: "Only when conditions newly become true",
  when_matched: "Every time conditions match on save",
};

function makeAction(
  type: AutomationAction["type"],
  fields: Field[],
  otherBoards: Board[]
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
      dateOffsetDays: 0,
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
  if (type === "modify_tags") {
    const tagField = fields.find((f) => f.type === "multi_select");
    return {
      id: uuidv4(),
      type: "modify_tags",
      field: tagField?.key ?? "",
      mode: "add",
      tags: [],
    };
  }
  if (type === "append_text") {
    const textField = fields.find(
      (f) => f.type === "long_text" || f.type === "text"
    );
    return {
      id: uuidv4(),
      type: "append_text",
      field: textField?.key ?? first?.key ?? "",
      text: "",
    };
  }
  if (type === "archive_record") {
    return { id: uuidv4(), type: "archive_record", archive: true };
  }
  if (type === "copy_to_board") {
    return {
      id: uuidv4(),
      type: "copy_to_board",
      targetBoardId: otherBoards[0]?.id ?? "",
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
  allFields,
  onChange,
}: {
  action: Extract<AutomationAction, { type: "set_field" }>;
  field: Field | undefined;
  allFields: Field[];
  onChange: (patch: Partial<typeof action>) => void;
}) {
  if (!field) return null;

  const otherFields = allFields.filter((f) => f.key !== field.key);

  if (action.copyFromField) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="w-36"
          value="copy"
          onValueChange={(m) =>
            onChange(
              m === "copy"
                ? { copyFromField: otherFields[0]?.key ?? "" }
                : { copyFromField: undefined }
            )
          }
          options={[
            { value: "value", label: "Specific value" },
            { value: "copy", label: "Copy from field" },
          ]}
        />
        <Select
          className="w-44"
          value={action.copyFromField}
          onValueChange={(v) => onChange({ copyFromField: v })}
          options={otherFields.map((f) => ({ value: f.key, label: f.name }))}
        />
      </div>
    );
  }

  if (field.type === "date" || field.type === "datetime") {
    const mode = action.useToday ? "today" : "fixed";
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="w-36"
          value={mode}
          onValueChange={(next) => {
            if (next === "copy" && otherFields.length > 0) {
              onChange({
                copyFromField: otherFields[0].key,
                useToday: false,
                value: "",
              });
            } else {
              onChange({
                copyFromField: undefined,
                useToday: next === "today",
                value: "",
              });
            }
          }}
          options={[
            { value: "today", label: "Current date" },
            { value: "fixed", label: "Specific date" },
            ...(otherFields.length > 0
              ? [{ value: "copy", label: "Copy from field" }]
              : []),
          ]}
        />
        {action.useToday ? (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">+</span>
            <Input
              type="number"
              className="h-9 w-20"
              aria-label="Day offset"
              disableHistory
              value={String(action.dateOffsetDays ?? 0)}
              onChange={(e) =>
                onChange({ dateOffsetDays: Number(e.target.value) || 0 })
              }
            />
            <span className="text-xs text-muted-foreground">days</span>
          </div>
        ) : (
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
    <div className="flex flex-wrap items-center gap-2">
      {otherFields.length > 0 && (
        <Select
          className="w-36"
          value="value"
          onValueChange={(m) => {
            if (m === "copy") {
              onChange({ copyFromField: otherFields[0].key });
            }
          }}
          options={[
            { value: "value", label: "Specific value" },
            { value: "copy", label: "Copy from field" },
          ]}
        />
      )}
      {field.type === "number" ? (
        <Input
          type="number"
          className="h-9 w-44"
          placeholder="Value"
          disableHistory
          value={typeof action.value === "string" ? action.value : ""}
          onChange={(e) => onChange({ value: e.target.value })}
        />
      ) : (
        <TokenInput
          className="w-60"
          placeholder="Value (or @ for field)"
          fields={allFields}
          value={typeof action.value === "string" ? action.value : ""}
          onChange={(next) => onChange({ value: next })}
        />
      )}
    </div>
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
  const [runningId, setRunningId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AutomationRule | null>(
    null
  );
  const [otherBoards, setOtherBoards] = useState<Board[]>([]);
  const [logs, setLogs] = useState<RuleRunLog[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  useDraftDirty(draft, onDirtyChange);

  useEffect(() => {
    void getBoards()
      .then((all) => setOtherBoards(all.filter((b) => b.id !== boardId)))
      .catch(() => setOtherBoards([]));
    void getRuleRunLogs(boardId, 30)
      .then(setLogs)
      .catch(() => setLogs([]));
  }, [boardId, rules]);

  const boardNames = useMemo(
    () => new Map(otherBoards.map((b) => [b.id, b.name])),
    [otherBoards]
  );

  const conditionFields = useMemo(() => {
    const all = getConditionFields(fields);
    if (draft?.config.trigger === "on_schedule") return all;
    return all.filter((f) => !f.system);
  }, [fields, draft?.config.trigger]);

  const fieldMap = useMemo(() => buildFieldMap(fields), [fields]);
  const fieldsByKey = useMemo(
    () => new Map(fields.map((f) => [f.key, f])),
    [fields]
  );
  const numberFields = useMemo(
    () => fields.filter((f) => f.type === "number"),
    [fields]
  );
  const multiSelectFields = useMemo(
    () => fields.filter((f) => f.type === "multi_select"),
    [fields]
  );
  const textFields = useMemo(
    () => fields.filter((f) => f.type === "text" || f.type === "long_text"),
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
      return 'Add at least one action under "Then do".';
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
      } else if (a.type === "modify_tags") {
        const target = fieldsByKey.get(a.field);
        if (!target || target.type !== "multi_select") {
          return "Tag actions require a Multi Select field.";
        }
        if (a.tags.length === 0) {
          return "Pick at least one tag to add or remove.";
        }
      } else if (a.type === "append_text") {
        if (!a.field || !fieldsByKey.has(a.field)) {
          return "Append text requires a target field.";
        }
        if (!a.text.trim()) {
          return "Enter text to append.";
        }
      } else if (a.type === "copy_to_board") {
        if (!a.targetBoardId || !boardNames.has(a.targetBoardId)) {
          return "Choose a valid destination board.";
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

  async function handleRunNow(rule: AutomationRule) {
    setRunningId(rule.id);
    try {
      const count = await runAutomationNow(rule, boardId);
      notify.success(
        "Automation finished",
        count > 0
          ? `Applied "${rule.name}" to ${count} ${count === 1 ? "record" : "records"}.`
          : `No active records matched "${rule.name}".`
      );
      await onChanged();
    } catch (err) {
      notify.error(
        "Run failed",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setRunningId(null);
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
              {draft.config.trigger !== "on_schedule" && (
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
              )}
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">When</p>
                <p className="text-xs text-muted-foreground">
                  {draft.config.trigger === "on_schedule"
                    ? "Evaluated on startup and every 60s. Runs once per record while matching."
                    : "Check these conditions against the saved record."}
                </p>
              </div>
              <ConditionBuilder
                group={draft.config.when}
                fields={conditionFields}
                allowChangeOperators={
                  draft.config.trigger === "on_update" ||
                  draft.config.trigger === "on_create_or_update"
                }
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
                          const fresh = makeAction(
                            nextType,
                            fields,
                            otherBoards
                          );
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
                          { value: "modify_tags", label: "Modify tags" },
                          { value: "append_text", label: "Append text" },
                          { value: "archive_record", label: "Archive / restore" },
                          { value: "copy_to_board", label: "Copy to board" },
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
                                dateOffsetDays: 0,
                                copyFromField: undefined,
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
                            allFields={fields}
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

                      {action.type === "modify_tags" &&
                        (multiSelectFields.length === 0 ? (
                          <span className="text-xs text-muted-foreground self-center">
                            Add a Multi Select field first.
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 flex-1">
                            <Select
                              className="w-28"
                              value={action.mode}
                              onValueChange={(mode) =>
                                updateAction(action.id, { ...action, mode })
                              }
                              options={[
                                { value: "add", label: "Add" },
                                { value: "remove", label: "Remove" },
                              ]}
                            />
                            <Select
                              className="w-40"
                              value={action.field}
                              onValueChange={(fieldKey) =>
                                updateAction(action.id, {
                                  ...action,
                                  field: fieldKey,
                                  tags: [],
                                })
                              }
                              options={multiSelectFields.map((f) => ({
                                value: f.key,
                                label: f.name,
                              }))}
                            />
                            <div className="flex flex-wrap gap-1.5">
                              {(
                                parseFieldOptions(
                                  fieldsByKey.get(action.field)?.options ?? null
                                ).choices ?? []
                              ).map((c) => {
                                const on = action.tags.includes(c);
                                return (
                                  <button
                                    key={c}
                                    type="button"
                                    onClick={() =>
                                      updateAction(action.id, {
                                        ...action,
                                        tags: on
                                          ? action.tags.filter((x) => x !== c)
                                          : [...action.tags, c],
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
                              })}
                            </div>
                          </div>
                        ))}

                      {action.type === "append_text" && (
                        <>
                          <Select
                            className="w-40"
                            value={action.field}
                            onValueChange={(fieldKey) =>
                              updateAction(action.id, {
                                ...action,
                                field: fieldKey,
                              })
                            }
                            options={(textFields.length > 0
                              ? textFields
                              : fields
                            ).map((f) => ({
                              value: f.key,
                              label: f.name,
                            }))}
                          />
                          <TokenInput
                            className="flex-1 min-w-[200px]"
                            placeholder="Text to append (or @ for field)..."
                            fields={fields}
                            value={action.text}
                            onChange={(next) =>
                              updateAction(action.id, {
                                ...action,
                                text: next,
                              })
                            }
                          />
                        </>
                      )}

                      {action.type === "archive_record" && (
                        <Select
                          className="w-44"
                          value={action.archive ? "archive" : "unarchive"}
                          onValueChange={(v) =>
                            updateAction(action.id, {
                              ...action,
                              archive: v === "archive",
                            })
                          }
                          options={[
                            { value: "archive", label: "Archive record" },
                            { value: "unarchive", label: "Unarchive record" },
                          ]}
                        />
                      )}

                      {action.type === "copy_to_board" &&
                        (otherBoards.length === 0 ? (
                          <span className="text-xs text-muted-foreground self-center">
                            Create another board first.
                          </span>
                        ) : (
                          <Select
                            className="w-52"
                            value={action.targetBoardId}
                            onValueChange={(targetBoardId) =>
                              updateAction(action.id, {
                                ...action,
                                targetBoardId,
                              })
                            }
                            placeholder="Pick destination board..."
                            options={otherBoards.map((b) => ({
                              value: b.id,
                              label: b.name,
                            }))}
                          />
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
                          <TokenInput
                            className="flex-1 min-w-[200px]"
                            placeholder="Message (or @ for field)"
                            fields={fields}
                            value={action.message}
                            onChange={(next) =>
                              updateAction(action.id, {
                                ...action,
                                message: next,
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

              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={fields.length === 0}
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("set_field", fields, otherBoards),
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
                  disabled={fields.length === 0}
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("clear_field", fields, otherBoards),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Clear field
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
                        makeAction("increment_number", fields, otherBoards),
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
                  disabled={multiSelectFields.length === 0}
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("modify_tags", fields, otherBoards),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Modify tags
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={fields.length === 0}
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("append_text", fields, otherBoards),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Append text
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("archive_record", fields, otherBoards),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Archive
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={otherBoards.length === 0}
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("copy_to_board", fields, otherBoards),
                      ],
                    })
                  }
                >
                  <Plus className="size-3.5" />
                  Copy to board
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    patchConfig({
                      actions: [
                        ...draft.config.actions,
                        makeAction("notify", fields, otherBoards),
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
                Automations run from top to bottom. Use{" "}
                <span className="font-medium">Run now</span> to apply a rule to
                existing active records.
              </p>
              <ul className="space-y-2">
                {automations.map((rule, index) => {
                  const missingCond = findMissingFields(
                    [rule.config.when],
                    fieldMap
                  );
                  const missingAction = rule.config.actions.some(
                    (a) =>
                      (a.type === "set_field" ||
                        a.type === "clear_field" ||
                        a.type === "increment_number" ||
                        a.type === "modify_tags" ||
                        a.type === "append_text") &&
                      !fieldsByKey.has(a.field)
                  );
                  return (
                    <li
                      key={rule.id}
                      className="rounded-xl border p-3 flex items-start gap-3"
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
                            .map((a) =>
                              describeAction(a, fieldMap, boardNames)
                            )
                            .join(", ") || "no actions"}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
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
                          tooltip="Run now on active records"
                          disabled={runningId === rule.id}
                          onClick={() => void handleRunNow(rule)}
                        >
                          <Play className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          tooltip="Move up"
                          disabled={index === 0}
                          onClick={() => void handleMove(index, -1)}
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          tooltip="Move down"
                          disabled={index === automations.length - 1}
                          onClick={() => void handleMove(index, 1)}
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          tooltip="Edit automation"
                          onClick={() => startEdit(rule)}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="destructive-ghost"
                          size="icon-xs"
                          tooltip="Delete automation"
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

          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <Button size="sm" disabled={fields.length === 0} onClick={startNew}>
              <Plus className="size-3.5" />
              Add automation
            </Button>
            {logs.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowLogs((v) => !v)}
              >
                <History className="size-3.5" />
                {showLogs ? "Hide run log" : `Run log (${logs.length})`}
              </Button>
            )}
          </div>
          {fields.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Add fields to this board first.
            </p>
          )}

          {showLogs && logs.length > 0 && (
            <div className="rounded-xl border bg-muted/20 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Recent runs
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void clearRuleRunLogs(boardId).then(() => setLogs([]));
                  }}
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  Clear log
                </button>
              </div>
              <ul className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                {logs.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-2 text-muted-foreground"
                  >
                    <span className="truncate">
                      <strong className="text-foreground font-medium">
                        {entry.rule_name}
                      </strong>{" "}
                      ({entry.trigger_type}): {entry.summary}
                    </span>
                    <span className="shrink-0 text-[11px]">
                      {new Date(entry.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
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
