import { useEffect, useMemo, useState } from "react";
import type { Field, FieldType } from "@/types";
import {
  createField,
  deleteField,
  parseFieldOptions,
  reorderFields,
  updateField,
} from "@/lib/fields";
import { hasFormula } from "@/lib/formula";
import { notify } from "@/lib/notifications";
import {
  auditOrphanedKeys,
  humanizeFieldKey,
  remapOrphanedKeyInBoard,
  stripKeyFromBoardRecords,
  type OrphanedKeyInfo,
} from "@/lib/orphanedKeys";
import { getRecords } from "@/lib/records";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";

const FIELD_TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text (single line)" },
  { value: "long_text", label: "Long text / Notes" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "datetime", label: "Date & Time" },
  { value: "single_select", label: "Single Select" },
  { value: "multi_select", label: "Multi Select" },
  { value: "checkbox", label: "Checkbox" },
  { value: "url", label: "URL" },
];

interface FieldManagerModalProps {
  open: boolean;
  boardId: string;
  fields: Field[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

export function FieldManagerModal({
  open,
  boardId,
  fields,
  onClose,
  onChanged,
}: FieldManagerModalProps) {
  const [editingField, setEditingField] = useState<Field | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [choicesText, setChoicesText] = useState("");
  const [decimalsOption, setDecimalsOption] = useState<string>("auto");
  const [required, setRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Field | null>(null);
  const [orphanedKeys, setOrphanedKeys] = useState<OrphanedKeyInfo[]>([]);
  const [orphansOpen, setOrphansOpen] = useState(false);
  const [orphanTargets, setOrphanTargets] = useState<Record<string, string>>({});
  const [remapMode, setRemapMode] = useState<"fill_blanks" | "overwrite">("fill_blanks");
  const [orphanBusyKey, setOrphanBusyKey] = useState<string | null>(null);
  const [confirmStripKey, setConfirmStripKey] = useState<OrphanedKeyInfo | null>(null);

  const nonFormulaFields = useMemo(
    () => fields.filter((f) => f.type !== "formula"),
    [fields]
  );

  async function refreshOrphanedKeys() {
    if (!boardId) return;
    try {
      const records = await getRecords(boardId);
      const found = auditOrphanedKeys(records, fields);
      setOrphanedKeys(found);
      setOrphanTargets((prev) => {
        const next = { ...prev };
        for (const item of found) {
          if (!next[item.key]) {
            next[item.key] = item.suggestedFieldKey ?? nonFormulaFields[0]?.key ?? "";
          }
        }
        return next;
      });
    } catch (err) {
      console.error("Failed to audit orphaned record keys:", err);
    }
  }

  useEffect(() => {
    if (!open) return;
    void refreshOrphanedKeys();
  }, [open, boardId, fields]);

  function resetForm() {
    setEditingField(null);
    setName("");
    setType("text");
    setChoicesText("");
    setDecimalsOption("auto");
    setRequired(false);
  }

  function startEdit(field: Field) {
    setEditingField(field);
    setName(field.name);
    setType(field.type);
    const opts = parseFieldOptions(field.options);
    setChoicesText((opts.choices ?? []).join("\n"));
    setDecimalsOption(
      opts.decimals !== undefined ? String(opts.decimals) : "auto"
    );
    setRequired(field.required === 1);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;

    setSaving(true);
    try {
      const existingOpts = editingField
        ? parseFieldOptions(editingField.options)
        : {};
      const isSelect = type === "single_select" || type === "multi_select";
      const choices = isSelect
        ? choicesText
            .split(/[\n,]+/)
            .map((c) => c.trim())
            .filter(Boolean)
        : [];
      const nextOpts: Record<string, unknown> = {};
      if (existingOpts.formula) nextOpts.formula = existingOpts.formula;
      if (isSelect) nextOpts.choices = choices;
      if (type === "number" && decimalsOption !== "auto") {
        nextOpts.decimals = Number(decimalsOption);
      }
      const options = Object.keys(nextOpts).length > 0 ? nextOpts : null;

      if (editingField) {
        await updateField(editingField.id, {
          name: name.trim(),
          type,
          options,
          required,
        });
      } else {
        await createField(boardId, {
          name: name.trim(),
          type,
          options,
          required,
        });
      }
      resetForm();
      await onChanged();
    } catch (err) {
      console.error("Failed to save field:", err);
    } finally {
      setSaving(false);
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= fields.length) return;
    const ordered = [...fields];
    const [moved] = ordered.splice(index, 1);
    ordered.splice(targetIndex, 0, moved);
    await reorderFields(
      boardId,
      ordered.map((f) => f.id)
    );
    await onChanged();
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    await deleteField(confirmDelete.id);
    if (editingField?.id === confirmDelete.id) resetForm();
    setConfirmDelete(null);
    await onChanged();
  }

  async function handleRemapOrphan(item: OrphanedKeyInfo) {
    const targetKey = orphanTargets[item.key];
    if (!targetKey || orphanBusyKey) return;
    setOrphanBusyKey(item.key);
    try {
      const res = await remapOrphanedKeyInBoard(
        boardId,
        item.key,
        targetKey,
        remapMode
      );
      const targetName =
        fields.find((f) => f.key === targetKey)?.name ?? targetKey;
      notify.success(
        "Key remapped",
        `Moved ${res.movedCount} value(s) from "${item.key}" to "${targetName}" and cleaned ${res.strippedCount} record(s).`
      );
      await onChanged();
    } catch (err) {
      notify.error("Remap failed", err instanceof Error ? err.message : String(err));
    } finally {
      setOrphanBusyKey(null);
    }
  }

  async function handleRestoreOrphan(item: OrphanedKeyInfo) {
    if (orphanBusyKey) return;
    setOrphanBusyKey(item.key);
    try {
      await createField(boardId, {
        name: humanizeFieldKey(item.key),
        key: item.key,
        type: "text",
      });
      notify.success(
        "Column restored",
        `Restored "${humanizeFieldKey(item.key)}" showing ${item.nonEmptyCount} saved value(s).`
      );
      await onChanged();
    } catch (err) {
      notify.error("Restore failed", err instanceof Error ? err.message : String(err));
    } finally {
      setOrphanBusyKey(null);
    }
  }

  async function handleStripOrphanConfirmed() {
    if (!confirmStripKey || orphanBusyKey) return;
    const item = confirmStripKey;
    setOrphanBusyKey(item.key);
    try {
      const count = await stripKeyFromBoardRecords(boardId, item.key);
      setConfirmStripKey(null);
      notify.success(
        "Unused key removed",
        `Removed "${item.key}" from ${count} record(s).`
      );
      await onChanged();
    } catch (err) {
      notify.error("Cleanup failed", err instanceof Error ? err.message : String(err));
    } finally {
      setOrphanBusyKey(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose} zIndexClass="z-40">
      <Card className="w-full max-w-3xl max-h-[85vh] flex flex-col shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between border-b pb-4">
          <CardTitle>Manage Fields</CardTitle>
          <Button variant="ghost" size="icon-sm" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </CardHeader>

        <CardContent className="flex-1 overflow-y-auto space-y-5 pt-4">
          {orphanedKeys.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 overflow-hidden text-xs">
              <button
                type="button"
                onClick={() => setOrphansOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-amber-800 dark:text-amber-300 hover:bg-amber-500/10 transition-colors"
              >
                <span className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="size-4 shrink-0" />
                  {orphanedKeys.length} unused{" "}
                  {orphanedKeys.length === 1 ? "key" : "keys"} found in records
                </span>
                {orphansOpen ? (
                  <ChevronDown className="size-4 shrink-0" />
                ) : (
                  <ChevronRight className="size-4 shrink-0" />
                )}
              </button>

              {orphansOpen && (
                <div className="border-t border-amber-500/30 bg-background/80 p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span>
                      These keys exist inside stored records (active &amp; archived) but have no matching column. Fixes update SQLite directly without triggering automations or Relay hooks.
                    </span>
                    {nonFormulaFields.length > 0 && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span>When moving:</span>
                        <Select
                          value={remapMode}
                          onValueChange={(v) =>
                            setRemapMode(v as "fill_blanks" | "overwrite")
                          }
                          options={[
                            { value: "fill_blanks", label: "Only fill blanks" },
                            { value: "overwrite", label: "Overwrite existing" },
                          ]}
                          className="h-7 text-[11px] w-40"
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    {orphanedKeys.map((item) => {
                      const busy = orphanBusyKey === item.key;
                      return (
                        <div
                          key={item.key}
                          className="rounded-lg border border-border bg-card p-2.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-mono font-medium text-foreground">
                                {item.key}
                              </span>
                              <span className="text-muted-foreground ml-2">
                                {item.nonEmptyCount} of {item.totalRecords}{" "}
                                {item.totalRecords === 1 ? "record" : "records"} with data
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={busy}
                                onClick={() => void handleRestoreOrphan(item)}
                              >
                                <RotateCcw className="size-3" />
                                Restore column
                              </Button>
                              <Button
                                type="button"
                                variant="destructive-ghost"
                                size="icon-xs"
                                disabled={busy}
                                onClick={() => setConfirmStripKey(item)}
                                tooltip="Remove key permanently"
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          </div>

                          {item.samples.length > 0 && (
                            <p className="text-[11px] text-muted-foreground truncate">
                              Samples: {item.samples.map((s) => `"${s}"`).join(", ")}
                            </p>
                          )}

                          {nonFormulaFields.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <span className="text-[11px] text-muted-foreground">
                                Move to:
                              </span>
                              <Select
                                value={orphanTargets[item.key] ?? ""}
                                onValueChange={(v) =>
                                  setOrphanTargets((prev) => ({
                                    ...prev,
                                    [item.key]: v,
                                  }))
                                }
                                options={nonFormulaFields.map((f) => ({
                                  value: f.key,
                                  label: `${f.name} (${f.key})`,
                                }))}
                                className="h-7 text-[11px] w-52"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={busy || !orphanTargets[item.key]}
                                onClick={() => void handleRemapOrphan(item)}
                              >
                                Remap
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Existing Fields List */}
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-muted-foreground">
              Columns ({fields.length})
            </h3>
            {fields.length === 0 ? (
              <p className="text-sm text-muted-foreground py-6 text-center border rounded-xl">
                No fields yet. Add your first field on the right.
              </p>
            ) : (
              <div className="space-y-2">
                {fields.map((field, idx) => (
                  <div
                    key={field.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl border bg-card"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">
                        {field.name}
                        {field.required === 1 && (
                          <span className="text-destructive ml-1">*</span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {field.type === "formula"
                          ? "Formula (managed via Formula Builder)"
                          : `${FIELD_TYPES.find((t) => t.value === field.type)?.label ?? field.type}${
                              field.type === "number" &&
                              parseFieldOptions(field.options).decimals !== undefined
                                ? parseFieldOptions(field.options).decimals === 0
                                  ? " · Integer"
                                  : ` · ${parseFieldOptions(field.options).decimals} decimals`
                                : ""
                            }${hasFormula(field) ? " · Formula" : ""}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={idx === 0}
                        onClick={() => void handleMove(idx, -1)}
                        tooltip="Move up"
                      >
                        <ArrowUp className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={idx === fields.length - 1}
                        onClick={() => void handleMove(idx, 1)}
                        tooltip="Move down"
                      >
                        <ArrowDown className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => startEdit(field)}
                        tooltip="Edit field"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="destructive-ghost"
                        size="icon-xs"
                        onClick={() => setConfirmDelete(field)}
                        tooltip="Delete field"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Add / Edit Field Form */}
          <form onSubmit={handleSubmit} className="space-y-4 border rounded-xl p-4 bg-muted/20 h-fit">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">
                {editingField ? `Edit "${editingField.name}"` : "Add a new field"}
              </h3>
              {editingField && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={resetForm}
                >
                  Cancel edit
                </Button>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="field-name">Field name</Label>
              <Input
                id="field-name"
                placeholder="e.g. Title, Category, Due Date"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="field-type">Field type</Label>
              <Select
                id="field-type"
                value={type}
                onValueChange={setType}
                disabled={saving}
                options={FIELD_TYPES}
              />
            </div>

            {type === "number" && (
              <div className="space-y-1.5">
                <Label htmlFor="field-decimals">Decimal precision</Label>
                <Select
                  id="field-decimals"
                  value={decimalsOption}
                  onValueChange={setDecimalsOption}
                  disabled={saving}
                  options={[
                    { value: "auto", label: "Auto (any decimal)" },
                    { value: "0", label: "0 (Integer only)" },
                    { value: "1", label: "1 decimal place (0.0)" },
                    { value: "2", label: "2 decimal places (0.00)" },
                    { value: "3", label: "3 decimal places (0.000)" },
                    { value: "4", label: "4 decimal places (0.0000)" },
                    { value: "5", label: "5 decimal places (0.00000)" },
                  ]}
                />
              </div>
            )}

            {(type === "single_select" || type === "multi_select") && (
              <div className="space-y-1.5">
                <Label htmlFor="field-choices">
                  Allowed choices (one per line or comma-separated)
                </Label>
                <textarea
                  id="field-choices"
                  rows={4}
                  placeholder={"Option 1\nOption 2\nOption 3"}
                  value={choicesText}
                  onChange={(e) => setChoicesText(e.target.value)}
                  disabled={saving}
                  className="w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                />
              </div>
            )}

            <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
              <Checkbox
                checked={required}
                onChange={(e) => setRequired(e.target.checked)}
              />
              Required field
            </label>

            <Button
              type="submit"
              className="w-full"
              disabled={saving || !name.trim()}
            >
              <Plus className="size-4" />
              {saving
                ? "Saving..."
                : editingField
                  ? "Save Changes"
                  : "Add Field"}
            </Button>
          </form>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete field?"
        description={`Delete "${confirmDelete?.name}"? Its stored values will be permanently removed from all records on this board.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />

      <ConfirmDialog
        open={!!confirmStripKey}
        title={`Remove "${confirmStripKey?.key}" permanently?`}
        description={`This will permanently remove the unused key "${confirmStripKey?.key}" and its stored values from ${confirmStripKey?.presentCount ?? 0} record(s) without triggering automations or Relay hooks.`}
        confirmLabel="Remove key"
        destructive
        onConfirm={() => void handleStripOrphanConfirmed()}
        onCancel={() => setConfirmStripKey(null)}
      />
    </Modal>
  );
}
