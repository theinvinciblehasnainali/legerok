import { useEffect, useMemo, useState } from "react";
import type { Field, RecordItem } from "@/types";
import {
  createField,
  deleteField,
  parseFieldOptions,
  updateField,
} from "@/lib/fields";
import {
  evaluateFormula,
  validateFormula,
} from "@/lib/formula";
import { notify } from "@/lib/notifications";
import { parseRecordData } from "@/lib/records";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Code2, FunctionSquare, Sparkles, Trash2, X } from "lucide-react";

type RecipeId =
  | "days_since"
  | "days_until"
  | "date_add"
  | "if_then_else"
  | "math"
  | "concat"
  | "round";

const RECIPES: { value: RecipeId; label: string }[] = [
  { value: "days_since", label: "Days since a date" },
  { value: "days_until", label: "Days until a date" },
  { value: "date_add", label: "Add days to a date" },
  { value: "if_then_else", label: "If / Then / Else condition" },
  { value: "math", label: "Math (+, −, ×, ÷)" },
  { value: "concat", label: "Combine two fields (text)" },
  { value: "round", label: "Round a number" },
];

const FUNCTION_SNIPPETS: { label: string; snippet: string }[] = [
  { label: "IF()", snippet: 'IF({Field} == "", "Yes", "No")' },
  { label: "DAYS_BETWEEN()", snippet: "DAYS_BETWEEN({Field}, TODAY())" },
  { label: "DATE_ADD()", snippet: "DATE_ADD({Field}, 7)" },
  { label: "TODAY()", snippet: "TODAY()" },
  { label: "CONCAT()", snippet: 'CONCAT({Field1}, " ", {Field2})' },
  { label: "ROUND()", snippet: "ROUND({Field}, 2)" },
  { label: "IS_EMPTY()", snippet: "IS_EMPTY({Field})" },
  { label: "COALESCE()", snippet: 'COALESCE({Field}, "Fallback")' },
];

function quoteLiteral(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed !== "" && !Number.isNaN(Number(trimmed))) {
    return trimmed;
  }
  const escaped = raw.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

interface FormulaBuilderPanelProps {
  boardId: string;
  fields: Field[];
  records: RecordItem[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

export function FormulaBuilderPanel({
  boardId,
  fields,
  records,
  onClose,
  onChanged,
}: FormulaBuilderPanelProps) {
  const formulaFields = useMemo(
    () => fields.filter((f) => f.type === "formula"),
    [fields]
  );
  const nonFormulaFields = useMemo(
    () => fields.filter((f) => f.type !== "formula"),
    [fields]
  );
  const dateFields = useMemo(
    () =>
      nonFormulaFields.filter(
        (f) => f.type === "date" || f.type === "datetime"
      ),
    [nonFormulaFields]
  );
  const numberFields = useMemo(
    () => nonFormulaFields.filter((f) => f.type === "number"),
    [nonFormulaFields]
  );

  const [targetId, setTargetId] = useState<string>("__new");
  const [columnName, setColumnName] = useState("");
  const [mode, setMode] = useState<"guided" | "power">("guided");
  const [powerExpr, setPowerExpr] = useState("");

  // Guided recipe state
  const [recipe, setRecipe] = useState<RecipeId>("if_then_else");
  const [fieldA, setFieldA] = useState("");
  const [fieldB, setFieldB] = useState("");
  const [ifOp, setIfOp] = useState("==");
  const [ifCompare, setIfCompare] = useState("");
  const [ifThen, setIfThen] = useState("Yes");
  const [ifElse, setIfElse] = useState("No");
  const [mathOp, setMathOp] = useState("+");
  const [mathRightMode, setMathRightMode] = useState<"number" | "field">(
    "number"
  );
  const [mathConst, setMathConst] = useState("1");
  const [dateDays, setDateDays] = useState("7");
  const [concatSep, setConcatSep] = useState(" ");
  const [roundDigits, setRoundDigits] = useState("2");

  const [previewRecordId, setPreviewRecordId] = useState<string>(
    records[0]?.id ?? ""
  );
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Keep sensible field defaults when fields load
  useEffect(() => {
    const first = nonFormulaFields[0]?.name ?? "";
    const second = nonFormulaFields[1]?.name ?? first;
    if (!fieldA || !nonFormulaFields.some((f) => f.name === fieldA)) {
      setFieldA(
        recipe === "days_since" ||
          recipe === "days_until" ||
          recipe === "date_add"
          ? dateFields[0]?.name ?? first
          : recipe === "math" || recipe === "round"
            ? numberFields[0]?.name ?? first
            : first
      );
    }
    if (!fieldB || !nonFormulaFields.some((f) => f.name === fieldB)) {
      setFieldB(second);
    }
  }, [nonFormulaFields, dateFields, numberFields, recipe]);

  useEffect(() => {
    if (records.length > 0 && !records.some((r) => r.id === previewRecordId)) {
      setPreviewRecordId(records[0].id);
    }
  }, [records, previewRecordId]);

  const editingField =
    formulaFields.find((f) => f.id === targetId) ?? null;

  function handleSelectTarget(nextId: string) {
    setTargetId(nextId);
    if (nextId === "__new") {
      setColumnName("");
      setPowerExpr("");
      return;
    }
    const found = formulaFields.find((f) => f.id === nextId);
    if (found) {
      setColumnName(found.name);
      const expr = parseFieldOptions(found.options).formula ?? "";
      setPowerExpr(expr);
      setMode("power");
    }
  }

  function handleRecipeChange(next: RecipeId) {
    setRecipe(next);
    if (
      (next === "days_since" || next === "days_until" || next === "date_add") &&
      dateFields[0]
    ) {
      setFieldA(dateFields[0].name);
    } else if ((next === "math" || next === "round") && numberFields[0]) {
      setFieldA(numberFields[0].name);
    } else if (nonFormulaFields[0]) {
      setFieldA(nonFormulaFields[0].name);
    }
  }

  const guidedExpr = useMemo(() => {
    const refA = fieldA ? `{${fieldA}}` : "{Field}";
    const refB = fieldB ? `{${fieldB}}` : "{Field}";
    switch (recipe) {
      case "days_since":
        return `DAYS_BETWEEN(${refA}, TODAY())`;
      case "days_until":
        return `DAYS_BETWEEN(TODAY(), ${refA})`;
      case "date_add":
        return `DATE_ADD(${refA}, ${Number(dateDays) || 0})`;
      case "if_then_else": {
        let cond = "";
        if (ifOp === "is_empty") cond = `IS_EMPTY(${refA})`;
        else if (ifOp === "is_not_empty") cond = `!IS_EMPTY(${refA})`;
        else if (ifOp === "contains")
          cond = `CONTAINS(${refA}, ${quoteLiteral(ifCompare)})`;
        else cond = `${refA} ${ifOp} ${quoteLiteral(ifCompare)}`;
        return `IF(${cond}, ${quoteLiteral(ifThen)}, ${quoteLiteral(ifElse)})`;
      }
      case "math": {
        const rhs =
          mathRightMode === "field" ? refB : String(Number(mathConst) || 0);
        return `${refA} ${mathOp} ${rhs}`;
      }
      case "concat":
        return `CONCAT(${refA}, ${quoteLiteral(concatSep)}, ${refB})`;
      case "round":
        return `ROUND(${refA}, ${Math.max(0, Math.round(Number(roundDigits) || 0))})`;
    }
  }, [
    recipe,
    fieldA,
    fieldB,
    dateDays,
    ifOp,
    ifCompare,
    ifThen,
    ifElse,
    mathOp,
    mathRightMode,
    mathConst,
    concatSep,
    roundDigits,
  ]);

  const activeExpr = mode === "guided" ? guidedExpr : powerExpr;
  const validation = validateFormula(activeExpr, fields, editingField?.key);

  const previewRecord =
    records.find((r) => r.id === previewRecordId) ?? records[0] ?? null;
  const previewResult = useMemo(() => {
    if (!activeExpr.trim() || !validation.ok) return null;
    const data = previewRecord ? parseRecordData(previewRecord.data) : {};
    return evaluateFormula(activeExpr, fields, data);
  }, [activeExpr, validation.ok, fields, previewRecord]);

  async function handleSave() {
    const trimmedName = columnName.trim();
    if (!trimmedName || !validation.ok) return;

    setSaving(true);
    try {
      if (editingField) {
        await updateField(editingField.id, {
          name: trimmedName,
          type: "formula",
          options: { formula: activeExpr.trim() },
          required: false,
        });
        notify.success("Formula updated", `"${trimmedName}" updated.`);
      } else {
        const created = await createField(boardId, {
          name: trimmedName,
          type: "formula",
          options: { formula: activeExpr.trim() },
          required: false,
        });
        setTargetId(created.id);
        notify.success("Formula column created", `"${trimmedName}" added to board.`);
      }
      await onChanged();
    } catch (err) {
      console.error("Failed to save formula:", err);
      notify.error("Failed to save formula", String(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!editingField) return;
    setConfirmDeleteOpen(false);
    setSaving(true);
    try {
      await deleteField(editingField.id);
      notify.success("Formula deleted", `"${editingField.name}" removed.`);
      handleSelectTarget("__new");
      await onChanged();
    } catch (err) {
      console.error("Failed to delete formula:", err);
      notify.error("Delete failed", String(err));
    } finally {
      setSaving(false);
    }
  }

  const fieldOptions = nonFormulaFields.map((f) => ({
    value: f.name,
    label: f.name,
  }));
  const previewRecordOptions = records.map((r, i) => {
    const data = parseRecordData(r.data);
    const firstField = nonFormulaFields[0];
    const labelVal = firstField ? data[firstField.key] : undefined;
    const label =
      labelVal !== undefined && labelVal !== null && labelVal !== ""
        ? String(labelVal)
        : `Record ${i + 1}`;
    return { value: r.id, label: `Row ${i + 1}: ${label}` };
  });

  return (
    <Card className="border-border/80 bg-muted/20">
      <CardContent className="py-4 space-y-4">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FunctionSquare className="size-4 text-primary" />
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Formula Builder
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Guided / Power Mode Switcher */}
            <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setMode("guided")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  mode === "guided"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Sparkles className="size-3" />
                Guided
              </button>
              <button
                type="button"
                onClick={() => {
                  if (mode === "guided" && !powerExpr.trim()) {
                    setPowerExpr(guidedExpr);
                  } else if (mode === "guided") {
                    setPowerExpr(guidedExpr);
                  }
                  setMode("power");
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  mode === "power"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Code2 className="size-3" />
                Power Editor
              </button>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onClose}
              tooltip="Close formula builder"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        </div>

        {/* Target Column + Column Name */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Formula column</Label>
            <div className="flex items-center gap-2">
              <Select
                value={targetId}
                onValueChange={handleSelectTarget}
                className="flex-1"
                options={[
                  { value: "__new", label: "+ New formula column" },
                  ...formulaFields.map((f) => ({
                    value: f.id,
                    label: f.name,
                  })),
                ]}
              />
              {editingField && (
                <Button
                  type="button"
                  variant="destructive-ghost"
                  size="icon-sm"
                  onClick={() => setConfirmDeleteOpen(true)}
                  tooltip="Delete formula column"
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor="formula-col-name" className="text-xs">
              Column name
            </Label>
            <Input
              id="formula-col-name"
              placeholder="e.g. Follow-up Stage, Days Since Contact"
              value={columnName}
              onChange={(e) => setColumnName(e.target.value)}
            />
          </div>
        </div>

        {/* Builder Body */}
        {mode === "guided" ? (
          <div className="rounded-xl border border-border bg-background/70 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div className="space-y-1">
                <Label className="text-xs">Formula type</Label>
                <Select
                  value={recipe}
                  onValueChange={(v) => handleRecipeChange(v as RecipeId)}
                  options={RECIPES}
                />
              </div>

              {(recipe === "days_since" || recipe === "days_until") && (
                <div className="space-y-1">
                  <Label className="text-xs">Date field</Label>
                  <Select
                    value={fieldA}
                    onValueChange={setFieldA}
                    options={
                      dateFields.length > 0
                        ? dateFields.map((f) => ({
                            value: f.name,
                            label: f.name,
                          }))
                        : fieldOptions
                    }
                  />
                </div>
              )}

              {recipe === "date_add" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Date field</Label>
                    <Select
                      value={fieldA}
                      onValueChange={setFieldA}
                      options={
                        dateFields.length > 0
                          ? dateFields.map((f) => ({
                              value: f.name,
                              label: f.name,
                            }))
                          : fieldOptions
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Days to add</Label>
                    <Input
                      type="number"
                      value={dateDays}
                      onChange={(e) => setDateDays(e.target.value)}
                    />
                  </div>
                </>
              )}

              {recipe === "if_then_else" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">If field</Label>
                    <Select
                      value={fieldA}
                      onValueChange={setFieldA}
                      options={fieldOptions}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Condition</Label>
                    <Select
                      value={ifOp}
                      onValueChange={setIfOp}
                      options={[
                        { value: "==", label: "equals (=)" },
                        { value: "!=", label: "does not equal (≠)" },
                        { value: ">", label: "greater than (>)" },
                        { value: ">=", label: "at least (≥)" },
                        { value: "<", label: "less than (<)" },
                        { value: "<=", label: "at most (≤)" },
                        { value: "contains", label: "contains" },
                        { value: "is_empty", label: "is empty" },
                        { value: "is_not_empty", label: "is not empty" },
                      ]}
                    />
                  </div>
                  {ifOp !== "is_empty" && ifOp !== "is_not_empty" && (
                    <div className="space-y-1">
                      <Label className="text-xs">Compare value</Label>
                      <Input
                        placeholder="e.g. 2 or Success"
                        value={ifCompare}
                        onChange={(e) => setIfCompare(e.target.value)}
                      />
                    </div>
                  )}
                </>
              )}

              {recipe === "math" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Field A</Label>
                    <Select
                      value={fieldA}
                      onValueChange={setFieldA}
                      options={fieldOptions}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Operation</Label>
                    <Select
                      value={mathOp}
                      onValueChange={setMathOp}
                      options={[
                        { value: "+", label: "Add (+)" },
                        { value: "-", label: "Subtract (−)" },
                        { value: "*", label: "Multiply (×)" },
                        { value: "/", label: "Divide (÷)" },
                      ]}
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs">Second value</Label>
                      <button
                        type="button"
                        onClick={() =>
                          setMathRightMode((m) =>
                            m === "number" ? "field" : "number"
                          )
                        }
                        className="text-[11px] text-primary hover:underline"
                      >
                        Use {mathRightMode === "number" ? "field" : "number"}
                      </button>
                    </div>
                    {mathRightMode === "number" ? (
                      <Input
                        type="number"
                        step="any"
                        value={mathConst}
                        onChange={(e) => setMathConst(e.target.value)}
                      />
                    ) : (
                      <Select
                        value={fieldB}
                        onValueChange={setFieldB}
                        options={fieldOptions}
                      />
                    )}
                  </div>
                </>
              )}

              {recipe === "concat" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">First field</Label>
                    <Select
                      value={fieldA}
                      onValueChange={setFieldA}
                      options={fieldOptions}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Separator</Label>
                    <Input
                      value={concatSep}
                      onChange={(e) => setConcatSep(e.target.value)}
                      placeholder="e.g. ' - ' or ', '"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Second field</Label>
                    <Select
                      value={fieldB}
                      onValueChange={setFieldB}
                      options={fieldOptions}
                    />
                  </div>
                </>
              )}

              {recipe === "round" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Number field</Label>
                    <Select
                      value={fieldA}
                      onValueChange={setFieldA}
                      options={fieldOptions}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Decimal places</Label>
                    <Input
                      type="number"
                      min={0}
                      max={6}
                      value={roundDigits}
                      onChange={(e) => setRoundDigits(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            {recipe === "if_then_else" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Then output</Label>
                  <Input
                    value={ifThen}
                    onChange={(e) => setIfThen(e.target.value)}
                    placeholder="Value when true"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Else output</Label>
                  <Input
                    value={ifElse}
                    onChange={(e) => setIfElse(e.target.value)}
                    placeholder="Value when false"
                  />
                </div>
              </div>
            )}

            <p className="text-[11px] font-mono text-muted-foreground">
              Generated: <span className="text-foreground">{guidedExpr}</span>
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-background/70 p-3.5 space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="power-formula-input" className="text-xs">
                Formula expression
              </Label>
              <Input
                id="power-formula-input"
                value={powerExpr}
                onChange={(e) => setPowerExpr(e.target.value)}
                placeholder='e.g. IF({No. of Touches} > 2, "Warm", "New")'
                className="font-mono text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="text-[11px] text-muted-foreground mr-1">
                Fields:
              </span>
              {nonFormulaFields.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() =>
                    setPowerExpr((prev) =>
                      prev ? `${prev} {${f.name}}` : `{${f.name}}`
                    )
                  }
                  className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-mono hover:border-primary/50 hover:bg-accent transition-colors"
                >
                  {`{${f.name}}`}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="text-[11px] text-muted-foreground mr-1">
                Functions:
              </span>
              {FUNCTION_SNIPPETS.map((fn) => (
                <button
                  key={fn.label}
                  type="button"
                  onClick={() =>
                    setPowerExpr((prev) =>
                      prev ? `${prev} ${fn.snippet}` : fn.snippet
                    )
                  }
                  className="rounded-md border border-border bg-muted/20 px-2 py-0.5 text-[11px] font-mono text-primary hover:border-primary/50 hover:bg-primary/5 transition-colors"
                >
                  {fn.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Row Preview + Save Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            {records.length > 0 && (
              <Select
                value={previewRecordId}
                onValueChange={setPreviewRecordId}
                className="w-56 h-8 text-xs"
                options={previewRecordOptions}
              />
            )}
            <div className="text-xs flex items-center gap-2 min-w-0">
              <span className="text-muted-foreground shrink-0">Preview:</span>
              {!activeExpr.trim() ? (
                <span className="text-muted-foreground">Enter a formula</span>
              ) : !validation.ok ? (
                <span className="text-destructive truncate">
                  {validation.error}
                </span>
              ) : previewResult?.error ? (
                <span className="text-destructive truncate">
                  {previewResult.error}
                </span>
              ) : (
                <span className="font-mono font-semibold text-foreground truncate">
                  {previewResult?.value === null ||
                  previewResult?.value === undefined ||
                  previewResult?.value === ""
                    ? "— (empty)"
                    : typeof previewResult.value === "boolean"
                      ? previewResult.value
                        ? "Yes (true)"
                        : "No (false)"
                      : String(previewResult.value)}
                </span>
              )}
            </div>
          </div>

          <Button
            type="button"
            size="sm"
            disabled={saving || !columnName.trim() || !validation.ok}
            onClick={() => void handleSave()}
          >
            {saving
              ? "Saving..."
              : editingField
                ? "Update Formula"
                : "Add Formula Column"}
          </Button>
        </div>
      </CardContent>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete formula column?"
        description={`Delete "${editingField?.name}"? This removes the computed column from this board.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </Card>
  );
}
