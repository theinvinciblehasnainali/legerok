import { useEffect, useMemo, useState } from "react";
import type { Field, FieldValue, RecordData, RecordItem } from "@/types";
import { parseFieldOptions } from "@/lib/fields";
import { evaluateFormula, getFormulaExpression, hasFormula } from "@/lib/formula";
import { notify } from "@/lib/notifications";
import { createRecord, parseRecordData, updateRecord } from "@/lib/records";
import {
  applyDefaultRules,
  computeFormLogic,
} from "@/lib/rules/formRules";
import {
  normalizeRecordFormData,
  validateRecordForm,
} from "@/lib/recordForm";
import type { AnyRule } from "@/lib/rules/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { Modal } from "@/components/ui/modal";
import { X } from "lucide-react";

interface RecordFormModalProps {
  open: boolean;
  boardId: string;
  fields: Field[];
  records?: RecordItem[];
  rules?: AnyRule[];
  editingRecord: RecordItem | null;
  initialData?: RecordData | null;
  onClose: () => void;
  onSaved: (savedRecord: RecordItem, previousRecord: RecordItem | null) => Promise<void>;
}

export function RecordFormModal({
  open,
  boardId,
  fields,
  records = [],
  rules = [],
  editingRecord,
  initialData = null,
  onClose,
  onSaved,
}: RecordFormModalProps) {
  const [formData, setFormData] = useState<RecordData>({});
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [warnings, setWarnings] = useState<{ [key: string]: string }>({});
  const [pendingWarningSave, setPendingWarningSave] = useState<{
    addAnother: boolean;
    messages: string[];
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingRecord) {
      setFormData(parseRecordData(editingRecord.data));
    } else if (initialData) {
      const prefilled: RecordData = {};
      for (const f of fields) {
        if (initialData[f.key] !== undefined) {
          prefilled[f.key] = initialData[f.key];
        } else if (f.type === "checkbox") prefilled[f.key] = false;
        else if (f.type === "multi_select") prefilled[f.key] = [];
        else prefilled[f.key] = "";
      }
      setFormData(prefilled);
    } else {
      const initial: RecordData = {};
      for (const f of fields) {
        if (f.type === "checkbox") initial[f.key] = false;
        else if (f.type === "multi_select") initial[f.key] = [];
        else initial[f.key] = "";
      }
      setFormData(applyDefaultRules(rules, fields, initial));
    }
    setErrors({});
    setWarnings({});
    setPendingWarningSave(null);
  }, [open, editingRecord, initialData, fields]);

  const formLogic = useMemo(
    () => computeFormLogic(rules, fields, formData, editingRecord),
    [rules, fields, formData, editingRecord]
  );

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (pendingWarningSave !== null || saving) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "s") {
        e.preventDefault();
        void handleSave(false);
      } else if (e.key === "Enter" && e.shiftKey && !editingRecord) {
        e.preventDefault();
        void handleSave(true);
      } else if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void handleSave(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, pendingWarningSave, saving, editingRecord, formData, formLogic]);

  function setValue(key: string, value: FieldValue) {
    setFormData((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (warnings[key]) {
      setWarnings((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  async function handleSave(addAnother: boolean, ignoreWarnings = false) {
    const result = validateRecordForm({
      fields,
      records,
      rules,
      formData,
      editingRecord,
      hiddenFields: formLogic.hidden,
      requiredFields: formLogic.required,
    });
    setErrors(result.errors);
    setWarnings(result.warnings);

    if (result.generalErrors.length > 0) {
      notify.error("Cannot save record", result.generalErrors[0]);
    }

    const hasHardErrors =
      Object.keys(result.errors).length > 0 || result.generalErrors.length > 0;
    if (hasHardErrors) {
      return;
    }

    if (!ignoreWarnings && result.warningMessages.length > 0) {
      setPendingWarningSave({ addAnother, messages: result.warningMessages });
      return;
    }

    setPendingWarningSave(null);
    setSaving(true);
    try {
      const normalized = normalizeRecordFormData({
        fields,
        formData,
        editingRecord,
      });

      const saved = editingRecord
        ? await updateRecord(editingRecord.id, normalized)
        : await createRecord(boardId, normalized);
      await onSaved(saved, editingRecord);

      if (addAnother && !editingRecord) {
        const fresh: RecordData = {};
        for (const f of fields) {
          if (f.type === "checkbox") fresh[f.key] = false;
          else if (f.type === "multi_select") fresh[f.key] = [];
          else fresh[f.key] = "";
        }
        setFormData(applyDefaultRules(rules, fields, fresh));
        setErrors({});
      } else {
        onClose();
      }
    } catch (err) {
      console.error("Failed to save record:", err);
    } finally {
      setSaving(false);
    }
  }

  function renderFieldInput(field: Field) {
    const val = formData[field.key];
    const opts = parseFieldOptions(field.options);

    if (hasFormula(field)) {
      const expr = getFormulaExpression(field);
      const res = evaluateFormula(expr, fields, formData);
      const display = res.error
        ? `#ERR: ${res.error}`
        : res.value === null || res.value === undefined || res.value === ""
          ? "—"
          : typeof res.value === "boolean"
            ? res.value
              ? "Yes"
              : "No"
            : typeof res.value === "number" && opts.decimals !== undefined
              ? res.value.toFixed(opts.decimals)
              : String(res.value);
      return (
        <div className="rounded-xl border border-border bg-muted/30 px-3 py-2 font-mono text-xs text-muted-foreground">
          {display}
        </div>
      );
    }

    switch (field.type) {
      case "long_text":
        return (
          <textarea
            id={`rec-${field.key}`}
            rows={3}
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
            className="w-full rounded-xl border border-input bg-input/30 px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        );
      case "number":
        return (
          <Input
            id={`rec-${field.key}`}
            type="number"
            step={opts.decimals === 0 ? "1" : "any"}
            value={val === null || val === undefined ? "" : String(val)}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "date":
        return (
          <Input
            id={`rec-${field.key}`}
            type="date"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "datetime":
        return (
          <Input
            id={`rec-${field.key}`}
            type="datetime-local"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "checkbox":
        return (
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none pt-1">
            <Checkbox
              id={`rec-${field.key}`}
              checked={Boolean(val)}
              onChange={(e) => setValue(field.key, e.target.checked)}
            />
            <span>Yes</span>
          </label>
        );
      case "single_select":
        return (
          <Select
            id={`rec-${field.key}`}
            value={typeof val === "string" ? val : ""}
            onValueChange={(next) => setValue(field.key, next)}
            placeholder="Select an option..."
            options={[
              { value: "", label: "None" },
              ...(opts.choices ?? []).map((choice) => ({
                value: choice,
                label: choice,
              })),
            ]}
          />
        );
      case "multi_select": {
        const selected = Array.isArray(val) ? val : [];
        const choices = opts.choices ?? [];
        return (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {choices.length === 0 ? (
              <span className="text-xs text-muted-foreground">
                No choices configured for this field.
              </span>
            ) : (
              choices.map((choice) => {
                const active = selected.includes(choice);
                return (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? selected.filter((c) => c !== choice)
                        : [...selected, choice];
                      setValue(field.key, next);
                    }}
                    className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/40 text-foreground border-border hover:bg-muted"
                    }`}
                  >
                    {choice}
                  </button>
                );
              })
            )}
          </div>
        );
      }
      case "formula": {
        const expr = opts.formula ?? "";
        const res = evaluateFormula(expr, fields, formData);
        const display = res.error
          ? `#ERR: ${res.error}`
          : res.value === null || res.value === undefined || res.value === ""
            ? "—"
            : typeof res.value === "boolean"
              ? res.value
                ? "Yes"
                : "No"
              : String(res.value);
        return (
          <div className="rounded-xl border border-border bg-muted/30 px-3 py-2 font-mono text-xs text-muted-foreground">
            {display}
          </div>
        );
      }
      case "email":
        return (
          <Input
            id={`rec-${field.key}`}
            type="email"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "url":
        return (
          <Input
            id={`rec-${field.key}`}
            type="url"
            placeholder="https://"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "phone":
        return (
          <Input
            id={`rec-${field.key}`}
            type="tel"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      default:
        return (
          <Input
            id={`rec-${field.key}`}
            type="text"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
    }
  }

  return (
    <Modal open={open} onClose={onClose} zIndexClass="z-40">
      <Card className="w-full max-w-xl max-h-[85vh] flex flex-col shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between border-b pb-4">
          <CardTitle>{editingRecord ? "Edit Record" : "Add Record"}</CardTitle>
          <Button variant="ghost" size="icon-sm" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </CardHeader>

        <CardContent className="flex-1 overflow-y-auto space-y-4 pt-4">
          {fields
            .filter((field) => !formLogic.hidden.has(field.key))
            .map((field) => {
              const isRequired =
                field.required === 1 || formLogic.required.has(field.key);
              const tooltipText = errors[field.key] ?? warnings[field.key];
              const tooltipVariant = errors[field.key] ? "error" : "warning";
              return (
                <div key={field.id} className="space-y-1.5">
                  <Label htmlFor={`rec-${field.key}`}>
                    {field.name}
                    {isRequired && <span className="text-destructive">*</span>}
                  </Label>
                  <Tooltip
                    open={Boolean(tooltipText)}
                    content={tooltipText}
                    variant={tooltipVariant}
                    autoHideMs={12000}
                    onAutoHide={() => {
                      setErrors((prev) => {
                        if (!prev[field.key]) return prev;
                        const next = { ...prev };
                        delete next[field.key];
                        return next;
                      });
                      setWarnings((prev) => {
                        if (!prev[field.key]) return prev;
                        const next = { ...prev };
                        delete next[field.key];
                        return next;
                      });
                    }}
                  >
                    {renderFieldInput(field)}
                  </Tooltip>
                </div>
              );
            })}
        </CardContent>

        <CardFooter className="flex justify-end gap-2 border-t pt-4">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          {!editingRecord && (
            <Button
              variant="secondary"
              disabled={saving}
              onClick={() => void handleSave(true)}
            >
              Save &amp; Add Another
            </Button>
          )}
          <Button disabled={saving} onClick={() => void handleSave(false)}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </CardFooter>
      </Card>

      <ConfirmDialog
        open={!!pendingWarningSave}
        title="Save with warnings?"
        description={
          pendingWarningSave
            ? pendingWarningSave.messages.join(" ")
            : ""
        }
        confirmLabel="Save anyway"
        onConfirm={() => {
          if (pendingWarningSave) {
            void handleSave(pendingWarningSave.addAnother, true);
          }
        }}
        onCancel={() => setPendingWarningSave(null)}
      />
    </Modal>
  );
}
