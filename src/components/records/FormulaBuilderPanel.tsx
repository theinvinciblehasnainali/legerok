import { useEffect, useMemo, useRef, useState } from "react";
import type { Field, FieldType, RecordItem } from "@/types";
import {
  createField,
  deleteField,
  parseFieldOptions,
  updateField,
} from "@/lib/fields";
import {
  canonicalizeFormulaToKeys,
  evaluateFormula,
  formatFormulaForDisplay,
  getFormulaExpression,
  hasFormula,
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
import {
  ArrowRight,
  Code2,
  FunctionSquare,
  Plus,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
  Unlink,
  X,
} from "lucide-react";

type RecipeId =
  | "date_diff"
  | "date_add"
  | "if_then_else"
  | "math"
  | "concat"
  | "text_transform"
  | "round"
  | "list_check";

type DateDiffDirection = "since" | "until" | "between";
type DateDiffUnit = "years" | "months" | "days" | "hours";
type DateAddUnit = "days" | "months" | "years";
type TextTransformOp =
  | "split_get"
  | "left"
  | "right"
  | "replace"
  | "upper"
  | "lower"
  | "trim";

interface IfBranch {
  id: string;
  field: string;
  op: string;
  compare: string;
  output: string;
}

const COMPATIBLE_EXISTING_TYPES = new Set<FieldType>([
  "number",
  "text",
  "long_text",
  "date",
  "datetime",
  "checkbox",
]);

const RECIPES: { value: RecipeId; label: string }[] = [
  { value: "date_diff", label: "Date difference" },
  { value: "date_add", label: "Add time to a date" },
  { value: "if_then_else", label: "If / Elif / Else (multi-branch)" },
  { value: "math", label: "Math (+, −, ×, ÷, ^)" },
  { value: "concat", label: "Combine two fields (text)" },
  { value: "text_transform", label: "Text transform / extract" },
  { value: "round", label: "Round a number" },
  { value: "list_check", label: "Check tag / multi-select" },
];

const FUNCTION_GROUPS: {
  category: string;
  items: { label: string; snippet: string }[];
}[] = [
  {
    category: "Logic",
    items: [
      { label: "IF()", snippet: 'IF({Field} == "", "Yes", "No")' },
      { label: "IFS()", snippet: 'IFS({Score} >= 90, "A", {Score} >= 80, "B", "C")' },
      { label: "SWITCH()", snippet: 'SWITCH({Status}, "New", 1, "Done", 2, 0)' },
      { label: "AND()", snippet: "AND({Cond1}, {Cond2})" },
      { label: "OR()", snippet: "OR({Cond1}, {Cond2})" },
      { label: "NOT()", snippet: "NOT({Cond})" },
      { label: "IS_EMPTY()", snippet: "IS_EMPTY({Field})" },
      { label: "COALESCE()", snippet: 'COALESCE({Field}, "Fallback")' },
      { label: "HAS()", snippet: 'HAS({Tags}, "Urgent")' },
      { label: "COUNT_ITEMS()", snippet: "COUNT_ITEMS({Tags})" },
    ],
  },
  {
    category: "Date",
    items: [
      { label: "AGE()", snippet: "AGE({Date})" },
      { label: "DAYS_BETWEEN()", snippet: "DAYS_BETWEEN({Start}, TODAY())" },
      { label: "DATE_DIFF()", snippet: 'DATE_DIFF({Start}, TODAY(), "months")' },
      { label: "DATE_ADD()", snippet: 'DATE_ADD({Date}, 1, "months")' },
      { label: "TODAY()", snippet: "TODAY()" },
      { label: "NOW()", snippet: "NOW()" },
      { label: "YEAR()", snippet: "YEAR({Date})" },
      { label: "MONTH()", snippet: "MONTH({Date})" },
      { label: "DAY()", snippet: "DAY({Date})" },
      { label: "WEEKDAY()", snippet: "WEEKDAY({Date})" },
    ],
  },
  {
    category: "Math",
    items: [
      { label: "ROUND()", snippet: "ROUND({Field}, 2)" },
      { label: "FLOOR()", snippet: "FLOOR({Field})" },
      { label: "CEIL()", snippet: "CEIL({Field})" },
      { label: "ABS()", snippet: "ABS({Field})" },
      { label: "MIN()", snippet: "MIN({A}, {B})" },
      { label: "MAX()", snippet: "MAX({A}, {B})" },
      { label: "POW()", snippet: "POW({Field}, 2)" },
      { label: "SQRT()", snippet: "SQRT({Field})" },
      { label: "CLAMP()", snippet: "CLAMP({Field}, 0, 100)" },
    ],
  },
  {
    category: "Text",
    items: [
      { label: "CONCAT()", snippet: 'CONCAT({Field1}, " ", {Field2})' },
      { label: "SPLIT_GET()", snippet: 'SPLIT_GET({Field}, "@", 1)' },
      { label: "LEFT()", snippet: "LEFT({Field}, 5)" },
      { label: "RIGHT()", snippet: "RIGHT({Field}, 5)" },
      { label: "SUBSTRING()", snippet: "SUBSTRING({Field}, 0, 5)" },
      { label: "REPLACE()", snippet: 'REPLACE({Field}, "old", "new")' },
      { label: "UPPER()", snippet: "UPPER({Field})" },
      { label: "LOWER()", snippet: "LOWER({Field})" },
      { label: "TRIM()", snippet: "TRIM({Field})" },
      { label: "LEN()", snippet: "LEN({Field})" },
      { label: "CONTAINS()", snippet: 'CONTAINS({Field}, "text")' },
      { label: "STARTS_WITH()", snippet: 'STARTS_WITH({Field}, "prefix")' },
      { label: "ENDS_WITH()", snippet: 'ENDS_WITH({Field}, "suffix")' },
      { label: "TEXT()", snippet: "TEXT({Field})" },
    ],
  },
];

const CONDITION_OPS = [
  { value: "==", label: "equals (=)" },
  { value: "!=", label: "does not equal (≠)" },
  { value: ">", label: "greater than (>)" },
  { value: ">=", label: "at least (≥)" },
  { value: "<", label: "less than (<)" },
  { value: "<=", label: "at most (≤)" },
  { value: "contains", label: "contains" },
  { value: "is_empty", label: "is empty" },
  { value: "is_not_empty", label: "is not empty" },
];

function quoteLiteral(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed !== "" && !Number.isNaN(Number(trimmed))) {
    return trimmed;
  }
  const escaped = raw.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${escaped}"`;
}

function buildConditionExpr(fieldName: string, op: string, compare: string): string {
  const ref = fieldName ? `{${fieldName}}` : "{Field}";
  if (op === "is_empty") return `IS_EMPTY(${ref})`;
  if (op === "is_not_empty") return `!IS_EMPTY(${ref})`;
  if (op === "contains") return `CONTAINS(${ref}, ${quoteLiteral(compare)})`;
  return `${ref} ${op} ${quoteLiteral(compare)}`;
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
  const [targetId, setTargetId] = useState<string>("__new");

  const formulaFields = useMemo(
    () => fields.filter(hasFormula),
    [fields]
  );
  const compatibleExistingFields = useMemo(
    () =>
      fields.filter(
        (f) =>
          f.type !== "formula" &&
          !hasFormula(f) &&
          COMPATIBLE_EXISTING_TYPES.has(f.type)
      ),
    [fields]
  );
  const referenceableFields = useMemo(
    () => fields.filter((f) => f.id !== targetId),
    [fields, targetId]
  );
  const dateFields = useMemo(
    () => fields.filter((f) => f.type === "date" || f.type === "datetime"),
    [fields]
  );
  const numberFields = useMemo(
    () => fields.filter((f) => f.type === "number"),
    [fields]
  );
  const listFields = useMemo(
    () =>
      fields.filter(
        (f) => f.type === "multi_select" || f.type === "single_select"
      ),
    [fields]
  );

  const [columnName, setColumnName] = useState("");
  const [mode, setMode] = useState<"guided" | "power">("guided");
  const [powerExpr, setPowerExpr] = useState("");
  const [powerUndoStack, setPowerUndoStack] = useState<
    { value: string; caret: number }[]
  >([]);
  const [powerRedoStack, setPowerRedoStack] = useState<
    { value: string; caret: number }[]
  >([]);
  const lastPowerEditAtRef = useRef<number>(0);
  const powerInputRef = useRef<HTMLInputElement>(null);

  function resetPowerHistory(nextValue: string) {
    setPowerExpr(nextValue);
    setPowerUndoStack([]);
    setPowerRedoStack([]);
    lastPowerEditAtRef.current = 0;
  }

  function restorePowerCaret(caret: number) {
    requestAnimationFrame(() => {
      if (powerInputRef.current) {
        powerInputRef.current.focus();
        const clamped = Math.max(0, Math.min(caret, powerInputRef.current.value.length));
        powerInputRef.current.setSelectionRange(clamped, clamped);
      }
    });
  }

  function commitPowerExpr(
    nextValue: string,
    nextCaret: number,
    forceSnapshot = false
  ) {
    if (nextValue === powerExpr) return;
    const now = Date.now();
    const currentCaret = powerInputRef.current?.selectionStart ?? powerExpr.length;
    const isSmallTypingDelta =
      !forceSnapshot &&
      Math.abs(nextValue.length - powerExpr.length) <= 1 &&
      now - lastPowerEditAtRef.current < 500;

    if (!isSmallTypingDelta) {
      setPowerUndoStack((prev) => [
        ...prev.slice(-99),
        { value: powerExpr, caret: currentCaret },
      ]);
    }
    setPowerRedoStack([]);
    lastPowerEditAtRef.current = now;
    setPowerExpr(nextValue);
    if (forceSnapshot) {
      restorePowerCaret(nextCaret);
    }
  }

  function handlePowerUndo() {
    if (powerUndoStack.length === 0) return;
    const prevEntry = powerUndoStack[powerUndoStack.length - 1];
    const currentCaret = powerInputRef.current?.selectionStart ?? powerExpr.length;
    setPowerUndoStack((prev) => prev.slice(0, -1));
    setPowerRedoStack((prev) => [
      ...prev.slice(-99),
      { value: powerExpr, caret: currentCaret },
    ]);
    lastPowerEditAtRef.current = 0;
    setPowerExpr(prevEntry.value);
    restorePowerCaret(prevEntry.caret);
  }

  function handlePowerRedo() {
    if (powerRedoStack.length === 0) return;
    const nextEntry = powerRedoStack[powerRedoStack.length - 1];
    const currentCaret = powerInputRef.current?.selectionStart ?? powerExpr.length;
    setPowerRedoStack((prev) => prev.slice(0, -1));
    setPowerUndoStack((prev) => [
      ...prev.slice(-99),
      { value: powerExpr, caret: currentCaret },
    ]);
    lastPowerEditAtRef.current = 0;
    setPowerExpr(nextEntry.value);
    restorePowerCaret(nextEntry.caret);
  }

  function insertIntoPowerExpr(snippet: string) {
    const el = powerInputRef.current;
    const isFocused = el !== null && document.activeElement === el;
    const start = isFocused ? (el.selectionStart ?? powerExpr.length) : powerExpr.length;
    const end = isFocused ? (el.selectionEnd ?? powerExpr.length) : powerExpr.length;

    const before = powerExpr.slice(0, start);
    const after = powerExpr.slice(end);
    const needsLeadingSpace =
      start === end &&
      before.length > 0 &&
      !/[\s(,+*/%!=<>|&-]$/.test(before);
    const inserted = needsLeadingSpace ? ` ${snippet}` : snippet;
    const nextValue = `${before}${inserted}${after}`;
    const nextCaret = before.length + inserted.length;

    commitPowerExpr(nextValue, nextCaret, true);
  }

  // Guided recipe state
  const [recipe, setRecipe] = useState<RecipeId>("if_then_else");
  const [fieldA, setFieldA] = useState("");
  const [fieldB, setFieldB] = useState("");

  // Date diff / Age state
  const [diffDir, setDiffDir] = useState<DateDiffDirection>("since");
  const [diffUnit, setDiffUnit] = useState<DateDiffUnit>("days");

  // Date add state
  const [dateAmount, setDateAmount] = useState("7");
  const [dateAddUnit, setDateAddUnit] = useState<DateAddUnit>("days");

  // Multi-branch If / Elif / Else state
  const [branches, setBranches] = useState<IfBranch[]>([
    { id: "b1", field: "", op: "==", compare: "", output: "Yes" },
  ]);
  const [ifElse, setIfElse] = useState("No");

  // Math / Concat / Round / List check state
  const [mathOp, setMathOp] = useState("+");
  const [mathRightMode, setMathRightMode] = useState<"number" | "field">("number");
  const [mathConst, setMathConst] = useState("1");
  const [concatSep, setConcatSep] = useState(" ");
  const [textOp, setTextOp] = useState<TextTransformOp>("split_get");
  const [splitSep, setSplitSep] = useState("@");
  const [splitIndex, setSplitIndex] = useState("1");
  const [sliceCount, setSliceCount] = useState("5");
  const [replaceFind, setReplaceFind] = useState("");
  const [replaceWith, setReplaceWith] = useState("");
  const [roundDigits, setRoundDigits] = useState("2");
  const [listNeedle, setListNeedle] = useState("");
  const [listThen, setListThen] = useState("Yes");
  const [listElse, setListElse] = useState("No");

  const [previewRecordId, setPreviewRecordId] = useState<string>(
    records[0]?.id ?? ""
  );
  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const editingField = fields.find((f) => f.id === targetId) ?? null;

  // Keep sensible field defaults when fields load
  useEffect(() => {
    const nonFormula = fields.filter((f) => !hasFormula(f));
    const first = nonFormula[0]?.name ?? fields[0]?.name ?? "";
    const second = nonFormula[1]?.name ?? first;
    if (!fieldA || !fields.some((f) => f.name === fieldA)) {
      setFieldA(
        recipe === "date_diff" || recipe === "date_add"
          ? dateFields[0]?.name ?? first
          : recipe === "math" || recipe === "round"
            ? numberFields[0]?.name ?? first
            : recipe === "list_check"
              ? listFields[0]?.name ?? first
              : first
      );
    }
    if (!fieldB || !fields.some((f) => f.name === fieldB)) {
      setFieldB(
        recipe === "date_diff"
          ? dateFields[1]?.name ?? dateFields[0]?.name ?? second
          : second
      );
    }
    setBranches((prev) =>
      prev.map((b) =>
        b.field && fields.some((f) => f.name === b.field)
          ? b
          : { ...b, field: first }
      )
    );
  }, [fields, dateFields, numberFields, listFields, recipe]);

  useEffect(() => {
    if (records.length > 0 && !records.some((r) => r.id === previewRecordId)) {
      setPreviewRecordId(records[0].id);
    }
  }, [records, previewRecordId]);

  function handleSelectTarget(nextId: string) {
    setTargetId(nextId);
    if (nextId === "__new") {
      setColumnName("");
      resetPowerHistory("");
      return;
    }
    const found = fields.find((f) => f.id === nextId);
    if (found) {
      setColumnName(found.name);
      const expr = getFormulaExpression(found);
      if (expr.trim()) {
        resetPowerHistory(formatFormulaForDisplay(expr, fields));
        setMode("power");
      } else {
        resetPowerHistory("");
      }
    }
  }

  function handleRecipeChange(next: RecipeId) {
    setRecipe(next);
    const nonFormula = fields.filter((f) => !hasFormula(f));
    const first = nonFormula[0]?.name ?? fields[0]?.name ?? "";
    if ((next === "date_diff" || next === "date_add") && dateFields[0]) {
      setFieldA(dateFields[0].name);
      if (next === "date_diff" && dateFields[1]) {
        setFieldB(dateFields[1].name);
      }
    } else if ((next === "math" || next === "round") && numberFields[0]) {
      setFieldA(numberFields[0].name);
    } else if (next === "list_check" && listFields[0]) {
      setFieldA(listFields[0].name);
    } else if (first) {
      setFieldA(first);
    }
  }

  const guidedExpr = useMemo(() => {
    const refA = fieldA ? `{${fieldA}}` : "{Field}";
    const refB = fieldB ? `{${fieldB}}` : "{Field}";
    switch (recipe) {
      case "date_diff": {
        if (diffDir === "since") {
          if (diffUnit === "years") return `AGE(${refA})`;
          if (diffUnit === "days") return `DAYS_BETWEEN(${refA}, TODAY())`;
          return `DATE_DIFF(${refA}, TODAY(), "${diffUnit}")`;
        }
        if (diffDir === "until") {
          if (diffUnit === "days") return `DAYS_BETWEEN(TODAY(), ${refA})`;
          return `DATE_DIFF(TODAY(), ${refA}, "${diffUnit}")`;
        }
        if (diffUnit === "years") return `AGE(${refA}, ${refB})`;
        if (diffUnit === "days") return `DAYS_BETWEEN(${refA}, ${refB})`;
        return `DATE_DIFF(${refA}, ${refB}, "${diffUnit}")`;
      }
      case "date_add": {
        const amt = Math.round(Number(dateAmount) || 0);
        return dateAddUnit === "days"
          ? `DATE_ADD(${refA}, ${amt})`
          : `DATE_ADD(${refA}, ${amt}, "${dateAddUnit}")`;
      }
      case "if_then_else": {
        if (branches.length === 1) {
          const b = branches[0];
          const cond = buildConditionExpr(b.field, b.op, b.compare);
          return `IF(${cond}, ${quoteLiteral(b.output)}, ${quoteLiteral(ifElse)})`;
        }
        const pairs = branches
          .map(
            (b) =>
              `${buildConditionExpr(b.field, b.op, b.compare)}, ${quoteLiteral(b.output)}`
          )
          .join(", ");
        return `IFS(${pairs}, ${quoteLiteral(ifElse)})`;
      }
      case "math": {
        const rhs =
          mathRightMode === "field" ? refB : String(Number(mathConst) || 0);
        if (mathOp === "^") return `POW(${refA}, ${rhs})`;
        return `${refA} ${mathOp} ${rhs}`;
      }
      case "concat":
        return `CONCAT(${refA}, ${quoteLiteral(concatSep)}, ${refB})`;
      case "text_transform": {
        switch (textOp) {
          case "split_get":
            return `SPLIT_GET(${refA}, ${quoteLiteral(splitSep)}, ${Math.max(0, Math.trunc(Number(splitIndex) || 0))})`;
          case "left":
            return `LEFT(${refA}, ${Math.max(0, Math.trunc(Number(sliceCount) || 0))})`;
          case "right":
            return `RIGHT(${refA}, ${Math.max(0, Math.trunc(Number(sliceCount) || 0))})`;
          case "replace":
            return `REPLACE(${refA}, ${quoteLiteral(replaceFind)}, ${quoteLiteral(replaceWith)})`;
          case "upper":
            return `UPPER(${refA})`;
          case "lower":
            return `LOWER(${refA})`;
          case "trim":
            return `TRIM(${refA})`;
        }
      }
      case "round":
        return `ROUND(${refA}, ${Math.max(0, Math.min(5, Math.round(Number(roundDigits) || 0)))})`;
      case "list_check":
        return `IF(HAS(${refA}, ${quoteLiteral(listNeedle)}), ${quoteLiteral(listThen)}, ${quoteLiteral(listElse)})`;
    }
  }, [
    recipe,
    fieldA,
    fieldB,
    diffDir,
    diffUnit,
    dateAmount,
    dateAddUnit,
    branches,
    ifElse,
    mathOp,
    mathRightMode,
    mathConst,
    concatSep,
    textOp,
    splitSep,
    splitIndex,
    sliceCount,
    replaceFind,
    replaceWith,
    roundDigits,
    listNeedle,
    listThen,
    listElse,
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
      const canonicalExpr = canonicalizeFormulaToKeys(activeExpr.trim(), fields);
      if (editingField) {
        const existingOpts = parseFieldOptions(editingField.options);
        await updateField(editingField.id, {
          name: trimmedName,
          type: editingField.type,
          options: { ...existingOpts, formula: canonicalExpr },
          required: editingField.required === 1,
        });
        notify.success(
          "Formula saved",
          `Formula applied to "${trimmedName}".`
        );
      } else {
        const created = await createField(boardId, {
          name: trimmedName,
          type: "formula",
          options: { formula: canonicalExpr },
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

  async function handleDetachFormula() {
    if (!editingField || editingField.type === "formula") return;
    setSaving(true);
    try {
      const existingOpts = parseFieldOptions(editingField.options);
      const { formula: _removed, ...restOpts } = existingOpts;
      await updateField(editingField.id, {
        name: editingField.name,
        type: editingField.type,
        options: Object.keys(restOpts).length > 0 ? restOpts : null,
        required: editingField.required === 1,
      });
      notify.success(
        "Formula detached",
        `"${editingField.name}" is back to manual editing.`
      );
      handleSelectTarget("__new");
      await onChanged();
    } catch (err) {
      console.error("Failed to detach formula:", err);
      notify.error("Detach failed", String(err));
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

  const fieldOptions = fields
    .filter((f) => f.id !== targetId)
    .map((f) => ({ value: f.name, label: f.name }));

  const previewRecordOptions = records.map((r, i) => {
    const data = parseRecordData(r.data);
    const firstField = fields.find((f) => !hasFormula(f)) ?? fields[0];
    const labelVal = firstField ? data[firstField.key] : undefined;
    const label =
      labelVal !== undefined && labelVal !== null && labelVal !== ""
        ? String(labelVal)
        : `Record ${i + 1}`;
    return { value: r.id, label: `Row ${i + 1}: ${label}` };
  });

  const targetOptions = [
    { value: "__new", label: "+ New formula column" },
    ...formulaFields.map((f) => ({
      value: f.id,
      label:
        f.type === "formula"
          ? `${f.name} (Formula)`
          : `${f.name} (${f.type} · Formula)`,
    })),
    ...compatibleExistingFields.map((f) => ({
      value: f.id,
      label: `${f.name} (${f.type})`,
    })),
  ];

  const isExistingNonFormula =
    editingField !== null && editingField.type !== "formula";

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
                  if (mode === "guided") {
                    commitPowerExpr(guidedExpr, guidedExpr.length, true);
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
            <Label className="text-xs">Target column</Label>
            <div className="flex items-center gap-2">
              <Select
                value={targetId}
                onValueChange={handleSelectTarget}
                className="flex-1"
                options={targetOptions}
              />
              {editingField && editingField.type === "formula" && (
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
              {isExistingNonFormula && hasFormula(editingField) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleDetachFormula()}
                  tooltip="Remove formula and return column to manual editing"
                >
                  <Unlink className="size-3.5" />
                  Detach
                </Button>
              )}
            </div>
            {isExistingNonFormula && (
              <p className="text-[11px] text-muted-foreground">
                Attaching a formula computes this column dynamically; existing
                manual values remain preserved in the database if you detach later.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="formula-col-name" className="text-xs">
              Column name
            </Label>
            <Input
              id="formula-col-name"
              placeholder="e.g. Duration, Follow-up Stage, Total"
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

              {recipe === "date_diff" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Direction</Label>
                    <Select
                      value={diffDir}
                      onValueChange={(v) => setDiffDir(v as DateDiffDirection)}
                      options={[
                        { value: "since", label: "Since date (to today)" },
                        { value: "until", label: "Until date (from today)" },
                        { value: "between", label: "Between two dates" },
                      ]}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">
                      {diffDir === "between" ? "Start date" : "Date field"}
                    </Label>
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
                  {diffDir === "between" && (
                    <div className="space-y-1">
                      <Label className="text-xs">End date</Label>
                      <Select
                        value={fieldB}
                        onValueChange={setFieldB}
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
                  <div className="space-y-1">
                    <Label className="text-xs">Output unit</Label>
                    <Select
                      value={diffUnit}
                      onValueChange={(v) => setDiffUnit(v as DateDiffUnit)}
                      options={[
                        { value: "years", label: "Years" },
                        { value: "months", label: "Months" },
                        { value: "days", label: "Days" },
                        { value: "hours", label: "Hours" },
                      ]}
                    />
                  </div>
                </>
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
                    <Label className="text-xs">Amount to add</Label>
                    <Input
                      type="number"
                      value={dateAmount}
                      onChange={(e) => setDateAmount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Unit</Label>
                    <Select
                      value={dateAddUnit}
                      onValueChange={(v) => setDateAddUnit(v as DateAddUnit)}
                      options={[
                        { value: "days", label: "Days" },
                        { value: "months", label: "Months" },
                        { value: "years", label: "Years" },
                      ]}
                    />
                  </div>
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
                        { value: "^", label: "Power (^)" },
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

              {recipe === "text_transform" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Text field</Label>
                    <Select
                      value={fieldA}
                      onValueChange={setFieldA}
                      options={fieldOptions}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Transform</Label>
                    <Select
                      value={textOp}
                      onValueChange={(v) => setTextOp(v as TextTransformOp)}
                      options={[
                        { value: "split_get", label: "Split & get part" },
                        { value: "left", label: "First N characters" },
                        { value: "right", label: "Last N characters" },
                        { value: "replace", label: "Replace text" },
                        { value: "upper", label: "Uppercase" },
                        { value: "lower", label: "Lowercase" },
                        { value: "trim", label: "Trim leading & trailing spaces" },
                      ]}
                    />
                  </div>
                  {textOp === "split_get" && (
                    <>
                      <div className="space-y-1">
                        <Label className="text-xs">Separator</Label>
                        <Input
                          value={splitSep}
                          onChange={(e) => setSplitSep(e.target.value)}
                          placeholder="e.g. @ or space"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Part index (0 = first)</Label>
                        <Input
                          type="number"
                          min={0}
                          value={splitIndex}
                          onChange={(e) => setSplitIndex(e.target.value)}
                        />
                      </div>
                    </>
                  )}
                  {(textOp === "left" || textOp === "right") && (
                    <div className="space-y-1">
                      <Label className="text-xs">Characters (N)</Label>
                      <Input
                        type="number"
                        min={0}
                        value={sliceCount}
                        onChange={(e) => setSliceCount(e.target.value)}
                      />
                    </div>
                  )}
                  {textOp === "replace" && (
                    <>
                      <div className="space-y-1">
                        <Label className="text-xs">Find</Label>
                        <Input
                          value={replaceFind}
                          onChange={(e) => setReplaceFind(e.target.value)}
                          placeholder="Text to find"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Replace with</Label>
                        <Input
                          value={replaceWith}
                          onChange={(e) => setReplaceWith(e.target.value)}
                          placeholder="Replacement"
                        />
                      </div>
                    </>
                  )}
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
                    <Label className="text-xs">Decimal places (0–5)</Label>
                    <Input
                      type="number"
                      min={0}
                      max={5}
                      value={roundDigits}
                      onChange={(e) => setRoundDigits(e.target.value)}
                    />
                  </div>
                </>
              )}

              {recipe === "list_check" && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs">Tag / Select field</Label>
                    <Select
                      value={fieldA}
                      onValueChange={setFieldA}
                      options={
                        listFields.length > 0
                          ? listFields.map((f) => ({
                              value: f.name,
                              label: f.name,
                            }))
                          : fieldOptions
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Contains item</Label>
                    <Input
                      placeholder="e.g. Urgent"
                      value={listNeedle}
                      onChange={(e) => setListNeedle(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>

            {recipe === "list_check" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Output if present</Label>
                  <Input
                    value={listThen}
                    onChange={(e) => setListThen(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Output if absent</Label>
                  <Input
                    value={listElse}
                    onChange={(e) => setListElse(e.target.value)}
                  />
                </div>
              </div>
            )}

            {recipe === "if_then_else" && (
              <div className="space-y-2.5">
                {branches.map((branch, idx) => (
                  <div
                    key={branch.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-lg border border-border/70 bg-muted/20 p-2.5"
                  >
                    <div className="sm:col-span-3 space-y-1">
                      <Label className="text-[11px]">
                        {idx === 0 ? "If field" : "Else-If field"}
                      </Label>
                      <Select
                        value={branch.field}
                        onValueChange={(v) =>
                          setBranches((prev) =>
                            prev.map((b) =>
                              b.id === branch.id ? { ...b, field: v } : b
                            )
                          )
                        }
                        options={fieldOptions}
                      />
                    </div>
                    <div className="sm:col-span-3 space-y-1">
                      <Label className="text-[11px]">Condition</Label>
                      <Select
                        value={branch.op}
                        onValueChange={(v) =>
                          setBranches((prev) =>
                            prev.map((b) =>
                              b.id === branch.id ? { ...b, op: v } : b
                            )
                          )
                        }
                        options={CONDITION_OPS}
                      />
                    </div>
                    {branch.op !== "is_empty" &&
                      branch.op !== "is_not_empty" && (
                        <div className="sm:col-span-3 space-y-1">
                          <Label className="text-[11px]">Compare value</Label>
                          <Input
                            placeholder="e.g. 90 or Done"
                            value={branch.compare}
                            onChange={(e) =>
                              setBranches((prev) =>
                                prev.map((b) =>
                                  b.id === branch.id
                                    ? { ...b, compare: e.target.value }
                                    : b
                                )
                              )
                            }
                          />
                        </div>
                      )}
                    <div
                      className={`${
                        branch.op === "is_empty" ||
                        branch.op === "is_not_empty"
                          ? "sm:col-span-5"
                          : "sm:col-span-2"
                      } space-y-1`}
                    >
                      <Label className="text-[11px]">Then output</Label>
                      <Input
                        value={branch.output}
                        onChange={(e) =>
                          setBranches((prev) =>
                            prev.map((b) =>
                              b.id === branch.id
                                ? { ...b, output: e.target.value }
                                : b
                            )
                          )
                        }
                        placeholder="Value"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      {branches.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() =>
                            setBranches((prev) =>
                              prev.filter((b) => b.id !== branch.id)
                            )
                          }
                          tooltip="Remove branch"
                        >
                          <X className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}

                <div className="flex flex-wrap items-end justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      setBranches((prev) => [
                        ...prev,
                        {
                          id: `b_${Date.now()}_${prev.length}`,
                          field: prev[0]?.field ?? fieldA,
                          op: "==",
                          compare: "",
                          output: "",
                        },
                      ])
                    }
                  >
                    <Plus className="size-3.5" />
                    Add Else-If branch
                  </Button>

                  <div className="space-y-1 min-w-[200px] flex-1 max-w-xs">
                    <Label className="text-xs">Else (fallback) output</Label>
                    <Input
                      value={ifElse}
                      onChange={(e) => setIfElse(e.target.value)}
                      placeholder="Value when no condition matches"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] font-mono text-muted-foreground break-all">
                Generated: <span className="text-foreground">{guidedExpr}</span>
              </p>
              <button
                type="button"
                onClick={() => {
                  commitPowerExpr(guidedExpr, guidedExpr.length, true);
                  setMode("power");
                }}
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline shrink-0"
              >
                Customize in Power Editor
                <ArrowRight className="size-3" />
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-background/70 p-3.5 space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="power-formula-input" className="text-xs">
                  Formula expression
                </Label>
                <div className="flex items-center gap-0.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={powerUndoStack.length === 0}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handlePowerUndo}
                    tooltip="Undo (Ctrl+Z)"
                    aria-label="Undo formula edit"
                  >
                    <Undo2 className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={powerRedoStack.length === 0}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handlePowerRedo}
                    tooltip="Redo (Ctrl+Y)"
                    aria-label="Redo formula edit"
                  >
                    <Redo2 className="size-3.5" />
                  </Button>
                </div>
              </div>
              <Input
                ref={powerInputRef}
                id="power-formula-input"
                value={powerExpr}
                onChange={(e) =>
                  commitPowerExpr(
                    e.target.value,
                    e.target.selectionStart ?? e.target.value.length
                  )
                }
                onKeyDown={(e) => {
                  const mod = e.ctrlKey || e.metaKey;
                  if (!mod) return;
                  const key = e.key.toLowerCase();
                  if (!e.shiftKey && key === "z") {
                    e.preventDefault();
                    e.stopPropagation();
                    handlePowerUndo();
                  } else if (
                    (!e.shiftKey && key === "y") ||
                    (e.shiftKey && key === "z")
                  ) {
                    e.preventDefault();
                    e.stopPropagation();
                    handlePowerRedo();
                  }
                }}
                placeholder='e.g. AGE({Birth Date}) or IFS({Score} >= 90, "A", "B")'
                className="font-mono text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="text-[11px] text-muted-foreground mr-1">
                Fields:
              </span>
              {referenceableFields.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertIntoPowerExpr(`{${f.name}}`)}
                  className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-mono hover:border-primary/50 hover:bg-accent transition-colors"
                >
                  {`{${f.name}}`}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-muted-foreground block">
                Functions:
              </span>
              <div className="space-y-1.5">
                {FUNCTION_GROUPS.map((group) => (
                  <div
                    key={group.category}
                    className="flex flex-wrap gap-1.5 items-center"
                  >
                    <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground w-10 shrink-0">
                      {group.category}
                    </span>
                    {group.items.map((fn) => (
                      <button
                        key={fn.label}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertIntoPowerExpr(fn.snippet)}
                        className="rounded-md border border-border bg-muted/20 px-2 py-0.5 text-[11px] font-mono text-primary hover:border-primary/50 hover:bg-primary/5 transition-colors"
                      >
                        {fn.label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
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
                ? hasFormula(editingField)
                  ? "Update Formula"
                  : "Apply Formula to Column"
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
