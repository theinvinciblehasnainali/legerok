import { v4 as uuidv4 } from "uuid";
import type { ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import {
  fieldGroup,
  getOperatorsFor,
  isMultiValueOperator,
  isRelativeTimeOperator,
  operatorNeedsValue,
  supportsFieldComparison,
} from "@/lib/rules/conditions";
import type {
  Condition,
  ConditionField,
  ConditionGroup,
  ConditionOperator,
  TimeUnit,
} from "@/lib/rules/types";

interface ConditionBuilderProps {
  group: ConditionGroup;
  fields: ConditionField[];
  onChange: (group: ConditionGroup) => void;
  addLabel?: string;
  emptyHint?: string;
  /** Expose update-transition operators (changed, changed from, changed to). */
  allowChangeOperators?: boolean;
  /** Show an on/off toggle switch on each condition row. */
  allowToggle?: boolean;
  /** Optional right-aligned actions rendered on the same row as the add button. */
  footerActions?: ReactNode;
}

export function newCondition(fields: ConditionField[]): Condition {
  const first = fields[0];
  const op = first ? getOperatorsFor(first.type)[0].value : "equals";
  return {
    id: uuidv4(),
    field: first?.key ?? "",
    operator: op,
    value: first ? defaultValue(first, op) : "",
    unit: "days",
  };
}

function defaultValue(
  field: ConditionField,
  op: ConditionOperator
): string | string[] {
  if (isMultiValueOperator(op)) return [];
  if (isRelativeTimeOperator(op)) return "3";
  if (
    field.type === "single_select" &&
    (op === "equals" || op === "not_equals")
  ) {
    return field.choices?.[0] ?? "";
  }
  return "";
}

const UNIT_OPTIONS: { value: TimeUnit; label: string }[] = [
  { value: "minutes", label: "minutes" },
  { value: "hours", label: "hours" },
  { value: "days", label: "days" },
];

function ValueEditor({
  condition,
  field,
  allFields,
  onChange,
}: {
  condition: Condition;
  field: ConditionField;
  allFields: ConditionField[];
  onChange: (patch: Partial<Condition>) => void;
}) {
  const op = condition.operator;
  if (!operatorNeedsValue(op)) return null;

  if (isRelativeTimeOperator(op)) {
    // Date-only fields have no time of day, so only whole days make sense.
    const units =
      field.type === "date"
        ? UNIT_OPTIONS.filter((u) => u.value === "days")
        : UNIT_OPTIONS;
    return (
      <div className="flex items-center gap-2">
        <Input
          type="number"
          min={0}
          className="h-9 w-20"
          aria-label="Amount"
          disableHistory
          value={typeof condition.value === "string" ? condition.value : ""}
          onChange={(e) => onChange({ value: e.target.value })}
        />
        <Select
          className="w-28"
          value={field.type === "date" ? "days" : (condition.unit ?? "days")}
          onValueChange={(unit) => onChange({ unit })}
          options={units}
        />
      </div>
    );
  }

  if (isMultiValueOperator(op)) {
    const selected = Array.isArray(condition.value) ? condition.value : [];
    const choices = field.choices ?? [];
    if (choices.length === 0) {
      return (
        <span className="text-xs text-muted-foreground">
          This field has no options yet.
        </span>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-1.5 min-h-9">
        {choices.map((choice) => {
          const on = selected.includes(choice);
          return (
            <button
              key={choice}
              type="button"
              onClick={() =>
                onChange({
                  value: on
                    ? selected.filter((c) => c !== choice)
                    : [...selected, choice],
                })
              }
              className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                on
                  ? "bg-primary/15 border-primary/40 text-primary font-medium"
                  : "bg-background border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {choice}
            </button>
          );
        })}
      </div>
    );
  }

  let fixed: ReactNode;
  if (
    field.type === "single_select" &&
    (op === "equals" || op === "not_equals" || op === "changed_from" || op === "changed_to") &&
    (field.choices?.length ?? 0) > 0
  ) {
    fixed = (
      <Select
        className="w-44"
        value={typeof condition.value === "string" ? condition.value : ""}
        onValueChange={(value) => onChange({ value })}
        options={(field.choices ?? []).map((c) => ({ value: c, label: c }))}
      />
    );
  } else {
    const inputType =
      field.type === "number"
        ? "number"
        : field.type === "date"
          ? "date"
          : field.type === "datetime"
            ? "datetime-local"
            : "text";
    fixed = (
      <Input
        type={inputType}
        className="h-9 w-48"
        aria-label="Value"
        placeholder="Value"
        disableHistory
        value={typeof condition.value === "string" ? condition.value : ""}
        onChange={(e) => onChange({ value: e.target.value })}
      />
    );
  }

  // Compare against another field of a comparable type instead of a value.
  const candidates = allFields.filter(
    (f) => f.key !== condition.field && fieldGroup(f.type) === fieldGroup(field.type)
  );
  if (!supportsFieldComparison(op) || candidates.length === 0) {
    return <>{fixed}</>;
  }
  const fieldMode = condition.valueField !== undefined;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        className="w-36"
        value={fieldMode ? "field" : "value"}
        onValueChange={(mode) =>
          onChange(
            mode === "field"
              ? { valueField: candidates[0].key, value: "" }
              : { valueField: undefined, value: "" }
          )
        }
        options={[
          { value: "value", label: "a value" },
          { value: "field", label: "another field" },
        ]}
      />
      {fieldMode ? (
        <Select
          className="w-44"
          value={condition.valueField ?? ""}
          onValueChange={(key) => onChange({ valueField: key })}
          options={candidates.map((f) => ({ value: f.key, label: f.name }))}
        />
      ) : (
        fixed
      )}
    </div>
  );
}

export function ConditionBuilder({
  group,
  fields,
  onChange,
  addLabel = "Add condition",
  emptyHint,
  allowChangeOperators = false,
  allowToggle = false,
  footerActions,
}: ConditionBuilderProps) {
  const fieldMap = new Map(fields.map((f) => [f.key, f]));

  function updateCondition(id: string, patch: Partial<Condition>) {
    onChange({
      ...group,
      conditions: group.conditions.map((c) =>
        c.id === id ? { ...c, ...patch } : c
      ),
    });
  }

  function changeField(cond: Condition, key: string) {
    const field = fieldMap.get(key);
    if (!field) return;
    const ops = getOperatorsFor(field.type, allowChangeOperators && !field.system);
    const stillValid = ops.some((o) => o.value === cond.operator);
    const operator = stillValid ? cond.operator : ops[0].value;
    updateCondition(cond.id, {
      field: key,
      operator,
      valueField: undefined,
      value: stillValid && field.type === fieldMap.get(cond.field)?.type
        ? cond.value
        : defaultValue(field, operator),
    });
  }

  function changeOperator(cond: Condition, field: ConditionField, op: ConditionOperator) {
    updateCondition(cond.id, {
      operator: op,
      valueField: undefined,
      value: defaultValue(field, op),
    });
  }

  return (
    <div className="space-y-2">
      {group.conditions.length > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Match</span>
          <Select
            className="w-28"
            value={group.match}
            onValueChange={(match) => onChange({ ...group, match })}
            options={[
              { value: "all", label: "all" },
              { value: "any", label: "any" },
            ]}
          />
          <span className="text-muted-foreground">of these conditions</span>
        </div>
      )}

      {group.conditions.length === 0 && emptyHint && (
        <p className="text-xs text-muted-foreground">{emptyHint}</p>
      )}

      {group.conditions.map((cond) => {
        const field = fieldMap.get(cond.field);
        const operators = field
          ? getOperatorsFor(field.type, allowChangeOperators && !field.system)
          : [];
        const isEnabled = cond.enabled !== false;
        return (
          <div
            key={cond.id}
            className="flex flex-wrap items-start gap-2 rounded-xl border bg-muted/20 p-2"
          >
            {allowToggle && (
              <Tooltip
                content={isEnabled ? "Disable condition" : "Enable condition"}
                side="top"
                className="self-center mr-0.5"
              >
                <Switch
                  size="sm"
                  checked={isEnabled}
                  aria-label={isEnabled ? "Disable condition" : "Enable condition"}
                  onCheckedChange={(enabled) =>
                    updateCondition(cond.id, { enabled })
                  }
                />
              </Tooltip>
            )}
            <Select
              className="w-48"
              value={cond.field}
              onValueChange={(key) => changeField(cond, key)}
              placeholder={field ? undefined : "Missing field"}
              options={fields.map((f) => ({ value: f.key, label: f.name }))}
            />
            {field ? (
              <>
                <Select
                  className="w-44"
                  value={cond.operator}
                  onValueChange={(op) => changeOperator(cond, field, op)}
                  options={operators}
                />
                <ValueEditor
                  condition={cond}
                  field={field}
                  allFields={fields}
                  onChange={(patch) => updateCondition(cond.id, patch)}
                />
              </>
            ) : (
              <span className="text-xs text-destructive self-center">
                This field was deleted. Pick another or remove the condition.
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="ml-auto self-center"
              aria-label="Remove condition"
              onClick={() =>
                onChange({
                  ...group,
                  conditions: group.conditions.filter((c) => c.id !== cond.id),
                })
              }
            >
              <X className="size-3.5" />
            </Button>
          </div>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={fields.length === 0}
          onClick={() =>
            onChange({
              ...group,
              conditions: [...group.conditions, newCondition(fields)],
            })
          }
        >
          <Plus className="size-3.5" />
          {addLabel}
        </Button>
        {footerActions}
      </div>
    </div>
  );
}
