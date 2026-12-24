import { useMemo, useState } from "react";
import { Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import type { Field } from "@/types";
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
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { notify } from "@/lib/notifications";
import {
  createDefaultsRule,
  defaultDefaultsConfig,
  deleteRule,
  setRuleEnabled,
  updateDefaultsRule,
} from "@/lib/rules/db";
import { isDefaults } from "@/lib/rules/formRules";
import type { DefaultsConfig, DefaultsRule } from "@/lib/rules/types";
import type { RulePanelProps } from "./kinds";
import { useDraftDirty } from "./useDraftDirty";

interface Draft {
  id: string | null;
  name: string;
  enabled: boolean;
  config: DefaultsConfig;
}

function DefaultValueInput({
  config,
  field,
  onChange,
}: {
  config: DefaultsConfig;
  field: Field | undefined;
  onChange: (patch: Partial<DefaultsConfig>) => void;
}) {
  if (!field) return null;

  if (field.type === "date" || field.type === "datetime") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="w-40"
          value={config.useToday ? "today" : "fixed"}
          onValueChange={(mode) =>
            onChange({ useToday: mode === "today", value: "" })
          }
          options={[
            { value: "today", label: "Current date" },
            { value: "fixed", label: "Specific date" },
          ]}
        />
        {!config.useToday && (
          <Input
            type={field.type === "datetime" ? "datetime-local" : "date"}
            className="h-9 w-48"
            disableHistory
            value={typeof config.value === "string" ? config.value : ""}
            onChange={(e) => onChange({ value: e.target.value })}
          />
        )}
      </div>
    );
  }

  if (field.type === "checkbox") {
    return (
      <Select
        className="w-40"
        value={config.value === true ? "true" : "false"}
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
        className="w-52"
        value={typeof config.value === "string" ? config.value : ""}
        onValueChange={(v) => onChange({ value: v })}
        placeholder="Pick an option..."
        options={choices.map((c) => ({ value: c, label: c }))}
      />
    );
  }

  if (field.type === "multi_select") {
    const choices = parseFieldOptions(field.options).choices ?? [];
    const selected = Array.isArray(config.value) ? config.value : [];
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
      className="h-9 w-full max-w-xs"
      placeholder="Default value"
      disableHistory
      value={typeof config.value === "string" ? config.value : ""}
      onChange={(e) => onChange({ value: e.target.value })}
    />
  );
}

export function DefaultsPanel({
  boardId,
  fields,
  rules,
  onChanged,
  onDirtyChange,
  requestDiscard,
}: RulePanelProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<DefaultsRule | null>(null);

  useDraftDirty(draft, onDirtyChange);

  const fieldsByKey = useMemo(
    () => new Map(fields.map((f) => [f.key, f])),
    [fields]
  );
  const defaultRules = rules.filter(isDefaults);

  function startNew() {
    const first = fields[0];
    const isDate = first?.type === "date" || first?.type === "datetime";
    setDraft({
      id: null,
      name: "",
      enabled: true,
      config: {
        ...defaultDefaultsConfig(),
        field: first?.key ?? null,
        value:
          first?.type === "checkbox"
            ? true
            : first?.type === "multi_select"
              ? []
              : "",
        useToday: isDate,
      },
    });
  }

  function startEdit(rule: DefaultsRule) {
    setDraft({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      config: structuredClone(rule.config),
    });
  }

  function patchConfig(patch: Partial<DefaultsConfig>) {
    setDraft((d) => (d ? { ...d, config: { ...d.config, ...patch } } : d));
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      notify.warning("Name required", "Give this default rule a name.");
      return;
    }
    if (!draft.config.field || !fieldsByKey.has(draft.config.field)) {
      notify.warning("Pick a field", "Choose which field to pre-fill.");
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
        await updateDefaultsRule(draft.id, payload);
      } else {
        await createDefaultsRule(boardId, payload);
      }
      notify.success(
        draft.id ? "Default updated" : "Default created",
        `"${draft.name.trim()}" saved.`
      );
      setDraft(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to save default",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: DefaultsRule) {
    try {
      await setRuleEnabled(rule.id, !rule.enabled);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to update default",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      await deleteRule(confirmDelete.id);
      notify.success("Default deleted", `Deleted "${confirmDelete.name}".`);
      setConfirmDelete(null);
      await onChanged();
    } catch (err) {
      notify.error(
        "Failed to delete default",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <>
      <CardHeader className="flex flex-row items-center justify-between border-b pb-4 shrink-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            {draft
              ? draft.id
                ? "Edit default value"
                : "New default value"
              : "Defaults & auto-fill"}
          </CardTitle>
          <CardDescription>
            {draft
              ? "Pre-fills this field whenever you open Add Record."
              : "Automatically pre-fill fields when creating a new record."}
          </CardDescription>
        </div>
      </CardHeader>

      {draft ? (
        <>
          <CardContent className="space-y-5 pt-4 overflow-y-auto">
            <div className="space-y-1.5">
              <Label htmlFor="default-name">Name</Label>
              <Input
                id="default-name"
                disableHistory
                placeholder="e.g. Default status for new items"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label>Field</Label>
              <Select
                value={draft.config.field ?? ""}
                onValueChange={(fieldKey) => {
                  const target = fieldsByKey.get(fieldKey);
                  const isDate =
                    target?.type === "date" || target?.type === "datetime";
                  patchConfig({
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
                placeholder="Pick a field..."
                options={fields.map((f) => ({ value: f.key, label: f.name }))}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Default value</Label>
              <DefaultValueInput
                config={draft.config}
                field={
                  draft.config.field
                    ? fieldsByKey.get(draft.config.field)
                    : undefined
                }
                onChange={patchConfig}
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
          {defaultRules.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="font-medium">No defaults yet</p>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Pre-fill fields such as an initial status or today&apos;s date
                whenever you create a new record.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {defaultRules.map((rule) => {
                const target = rule.config.field
                  ? fieldsByKey.get(rule.config.field)
                  : undefined;
                const valLabel = rule.config.useToday
                  ? "Current date"
                  : Array.isArray(rule.config.value)
                    ? rule.config.value.join(", ")
                    : String(rule.config.value);
                return (
                  <li
                    key={rule.id}
                    className="rounded-xl border p-3 flex items-start gap-3"
                  >
                    <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{rule.name}</span>
                        {!target && (
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">
                            Needs attention: missing field
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground break-words">
                        Set {target?.name ?? "(missing field)"} ={" "}
                        {valLabel || '""'}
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
              Add default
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
        title="Delete default rule?"
        description={`"${confirmDelete?.name}" will stop pre-filling new records. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}
