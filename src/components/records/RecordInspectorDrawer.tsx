import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Field, FieldValue, RecordData, RecordItem } from "@/types";
import { parseFieldOptions } from "@/lib/fields";
import { evaluateFormula, getFormulaExpression, hasFormula } from "@/lib/formula";
import { notify } from "@/lib/notifications";
import { parseRecordData, updateRecord } from "@/lib/records";
import {
  normalizeRecordFormData,
  validateRecordForm,
} from "@/lib/recordForm";
import { computeFormLogic } from "@/lib/rules/formRules";
import { REMINDER_COLORS, reminderBadgeText } from "@/lib/rules/reminders";
import type { AnyRule, ReminderRule } from "@/lib/rules/types";
import { cn } from "cn";
import { isEditableEventTarget } from "@/lib/shortcuts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Archive,
  ArchiveRestore,
  BellRing,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FunctionSquare,
  Mail,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";

interface RecordInspectorDrawerProps {
  record: RecordItem | null;
  fields: Field[];
  records: RecordItem[];
  rules: AnyRule[];
  activeReminders: ReminderRule[];
  positionIndex: number;
  totalCount: number;
  onPrev?: () => void;
  onNext?: () => void;
  onDuplicate?: (record: RecordItem) => void;
  onToggleArchive?: (record: RecordItem) => void;
  onDelete?: (record: RecordItem) => void;
  onClose: () => void;
  onSaved: (savedRecord: RecordItem, previousRecord: RecordItem) => Promise<void>;
}

const EXIT_DURATION_MS = 210;

export function RecordInspectorDrawer({
  record,
  fields,
  records,
  rules,
  activeReminders,
  positionIndex,
  totalCount,
  onPrev,
  onNext,
  onDuplicate,
  onToggleArchive,
  onDelete,
  onClose,
  onSaved,
}: RecordInspectorDrawerProps) {
  const open = record !== null;
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const lastRecordRef = useRef<RecordItem | null>(record);
  if (record) {
    lastRecordRef.current = record;
  }
  const activeRecord = record ?? lastRecordRef.current;

  const [formData, setFormData] = useState<RecordData>({});
  const [baselineJson, setBaselineJson] = useState("{}");
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [warnings, setWarnings] = useState<{ [key: string]: string }>({});
  const [pendingWarningMessages, setPendingWarningMessages] = useState<
    string[] | null
  >(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else {
      setVisible(false);
      const timer = window.setTimeout(() => {
        setMounted(false);
      }, EXIT_DURATION_MS);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!record) return;
    const parsed = parseRecordData(record.data);
    setFormData(parsed);
    setBaselineJson(JSON.stringify(parsed));
    setErrors({});
    setWarnings({});
    setPendingWarningMessages(null);
  }, [record?.id, record?.updated_at]);

  const formLogic = useMemo(
    () => computeFormLogic(rules, fields, formData, activeRecord),
    [rules, fields, formData, activeRecord]
  );

  const isDirty = useMemo(
    () => JSON.stringify(formData) !== baselineJson,
    [formData, baselineJson]
  );

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key.toLowerCase() === "s" || e.key === "Enter")) {
        e.preventDefault();
        if (isDirty && !saving) {
          void handleSave(false);
        }
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "d") {
        if (onDuplicate && activeRecord) {
          e.preventDefault();
          onDuplicate(activeRecord);
        }
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "a") {
        if (onToggleArchive && activeRecord) {
          e.preventDefault();
          onToggleArchive(activeRecord);
        }
        return;
      }
      const inInput = isEditableEventTarget(e.target);
      if (
        (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowUp")) ||
        (!inInput && !mod && (e.key === "ArrowLeft" || e.key === "["))
      ) {
        if (onPrev) {
          e.preventDefault();
          onPrev();
        }
        return;
      }
      if (
        (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowDown")) ||
        (!inInput && !mod && (e.key === "ArrowRight" || e.key === "]"))
      ) {
        if (onNext) {
          e.preventDefault();
          onNext();
        }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose, onPrev, onNext, isDirty, saving, formData]);

  if (!mounted || !activeRecord) return null;

  const titleField = fields.find((f) => !hasFormula(f)) ?? fields[0];
  const rawTitle = titleField ? formData[titleField.key] : undefined;
  const recordTitle =
    rawTitle !== undefined && rawTitle !== null && rawTitle !== ""
      ? String(rawTitle)
      : "Record Details";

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

  function handleReset() {
    if (!activeRecord) return;
    const parsed = parseRecordData(activeRecord.data);
    setFormData(parsed);
    setErrors({});
    setWarnings({});
    setPendingWarningMessages(null);
  }

  async function handleSave(ignoreWarnings = false) {
    if (!activeRecord) return;
    const result = validateRecordForm({
      fields,
      records,
      rules,
      formData,
      editingRecord: activeRecord,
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
    if (hasHardErrors) return;

    if (!ignoreWarnings && result.warningMessages.length > 0) {
      setPendingWarningMessages(result.warningMessages);
      return;
    }

    setPendingWarningMessages(null);
    setSaving(true);
    try {
      const normalized = normalizeRecordFormData({
        fields,
        formData,
        editingRecord: activeRecord,
      });
      const updated = await updateRecord(activeRecord.id, normalized);
      setBaselineJson(JSON.stringify(formData));
      notify.success("Record updated");
      await onSaved(updated, activeRecord);
    } catch (err) {
      console.error("Failed to update record:", err);
      notify.error("Failed to save record", String(err));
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
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 font-mono text-xs text-foreground">
            <span className="break-words">{display}</span>
            <FunctionSquare className="size-3.5 shrink-0 text-primary" />
          </div>
          {expr && (
            <p className="text-[11px] font-mono text-muted-foreground truncate">
              {expr}
            </p>
          )}
        </div>
      );
    }

    switch (field.type) {
      case "long_text":
        return (
          <textarea
            id={`insp-${field.key}`}
            rows={4}
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
            className="w-full rounded-xl border border-input bg-input/30 px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        );
      case "number":
        return (
          <Input
            id={`insp-${field.key}`}
            type="number"
            step={opts.decimals === 0 ? "1" : "any"}
            value={val === null || val === undefined ? "" : String(val)}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "date":
        return (
          <Input
            id={`insp-${field.key}`}
            type="date"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "datetime":
        return (
          <Input
            id={`insp-${field.key}`}
            type="datetime-local"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      case "checkbox":
        return (
          <label className="flex items-center gap-2 text-sm cursor-pointer select-none pt-0.5">
            <Checkbox
              id={`insp-${field.key}`}
              checked={Boolean(val)}
              onChange={(e) => setValue(field.key, e.target.checked)}
            />
            <span>Yes</span>
          </label>
        );
      case "single_select":
        return (
          <Select
            id={`insp-${field.key}`}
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
          <div className="flex flex-wrap gap-1.5 pt-0.5">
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
      case "email": {
        const str = typeof val === "string" ? val : "";
        return (
          <div className="flex items-center gap-2">
            <Input
              id={`insp-${field.key}`}
              type="email"
              value={str}
              onChange={(e) => setValue(field.key, e.target.value)}
              className="flex-1"
            />
            {str.trim() && (
              <a
                href={`mailto:${str.trim()}`}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                title={`Email ${str.trim()}`}
              >
                <Mail className="size-4" />
              </a>
            )}
          </div>
        );
      }
      case "url": {
        const str = typeof val === "string" ? val : "";
        return (
          <div className="flex items-center gap-2">
            <Input
              id={`insp-${field.key}`}
              type="url"
              placeholder="https://"
              value={str}
              onChange={(e) => setValue(field.key, e.target.value)}
              className="flex-1"
            />
            {str.trim() && (
              <a
                href={str.trim()}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                title="Open URL"
              >
                <ExternalLink className="size-4" />
              </a>
            )}
          </div>
        );
      }
      case "phone":
        return (
          <Input
            id={`insp-${field.key}`}
            type="tel"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
      default:
        return (
          <Input
            id={`insp-${field.key}`}
            type="text"
            value={typeof val === "string" ? val : ""}
            onChange={(e) => setValue(field.key, e.target.value)}
          />
        );
    }
  }

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 z-40 flex justify-end p-3 bg-black/40 backdrop-blur-[1px] transition-opacity",
        visible
          ? "opacity-100 duration-200 ease-in"
          : "opacity-0 duration-200 ease-out"
      )}
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "h-full w-full max-w-lg rounded-2xl border border-border bg-card text-card-foreground shadow-2xl flex flex-col overflow-hidden transition-transform",
          visible
            ? "translate-x-0 duration-200 ease-out"
            : "translate-x-[calc(100%+1rem)] duration-200 ease-in"
        )}
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-border space-y-2.5 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {positionIndex >= 0 && totalCount > 0 && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground shrink-0">
                    {positionIndex + 1} of {totalCount}
                  </span>
                )}
                {activeRecord.archived_at && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                    Archived
                  </span>
                )}
              </div>
              <h2 className="text-lg font-semibold tracking-tight truncate mt-1">
                {recordTitle}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Created {new Date(activeRecord.created_at).toLocaleString()} ·
                Updated {new Date(activeRecord.updated_at).toLocaleString()}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {(onPrev || onNext) && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={!onPrev}
                    onClick={onPrev}
                    tooltip="Previous record"
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={!onNext}
                    onClick={onNext}
                    tooltip="Next record"
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </>
              )}
              {onDuplicate && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onDuplicate(activeRecord)}
                  tooltip="Duplicate record"
                >
                  <Copy className="size-3.5" />
                </Button>
              )}
              {onToggleArchive && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onToggleArchive(activeRecord)}
                  tooltip={
                    activeRecord.archived_at
                      ? "Restore record"
                      : "Archive record"
                  }
                >
                  {activeRecord.archived_at ? (
                    <ArchiveRestore className="size-3.5" />
                  ) : (
                    <Archive className="size-3.5" />
                  )}
                </Button>
              )}
              {onDelete && (
                <Button
                  type="button"
                  variant="destructive-ghost"
                  size="icon-xs"
                  onClick={() => onDelete(activeRecord)}
                  tooltip="Delete record"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={onClose}
                tooltip="Close inspector"
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>

          {activeReminders.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <BellRing className="size-3.5 text-muted-foreground shrink-0" />
              {activeReminders.map((rule) => (
                <span
                  key={rule.id}
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${REMINDER_COLORS[rule.config.color].badge}`}
                >
                  {reminderBadgeText(rule)}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Drawer Body */}
        <form
          id="record-inspector-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave(false);
          }}
          className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
        >
          {fields.map((field) => {
            if (formLogic.hidden.has(field.key)) return null;
            const isRequired =
              field.required === 1 || formLogic.required.has(field.key);
            return (
              <div key={field.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`insp-${field.key}`} className="text-xs">
                    {field.name}
                    {isRequired && (
                      <span className="text-destructive ml-1">*</span>
                    )}
                  </Label>
                  {field.type === "number" &&
                    !hasFormula(field) &&
                    parseFieldOptions(field.options).decimals !== undefined && (
                      <span className="text-[10px] text-muted-foreground">
                        {parseFieldOptions(field.options).decimals === 0
                          ? "Integer"
                          : `${parseFieldOptions(field.options).decimals} decimals`}
                      </span>
                    )}
                </div>
                {renderFieldInput(field)}
                {errors[field.key] && (
                  <p className="text-xs text-destructive">{errors[field.key]}</p>
                )}
                {!errors[field.key] && warnings[field.key] && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {warnings[field.key]}
                  </p>
                )}
              </div>
            );
          })}
        </form>

        {/* Drawer Footer */}
        <div className="px-5 py-3 border-t border-border bg-muted/20 flex items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-muted-foreground">
            {isDirty ? "Unsaved changes" : "All changes saved"}
          </span>
          <div className="flex items-center gap-2">
            {isDirty && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={handleReset}
              >
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            )}
            <Button
              type="submit"
              form="record-inspector-form"
              size="sm"
              disabled={saving || !isDirty}
            >
              <Save className="size-3.5" />
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </div>
      </aside>

      <ConfirmDialog
        open={pendingWarningMessages !== null}
        title="Save with warnings?"
        description={
          pendingWarningMessages
            ? pendingWarningMessages.join(" • ")
            : "This record triggered a warning rule."
        }
        confirmLabel="Save Anyway"
        onConfirm={() => void handleSave(true)}
        onCancel={() => setPendingWarningMessages(null)}
      />
    </div>,
    document.body
  );
}
