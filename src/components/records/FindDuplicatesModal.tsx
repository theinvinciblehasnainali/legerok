import { useEffect, useMemo, useState } from "react";
import type { Field, RecordItem } from "@/types";
import type { AnyRule } from "@/lib/rules/types";
import { isDuplicate } from "@/lib/rules/formRules";
import {
  buildFillBlanksPatch,
  findDuplicateGroups,
  formatValuePreview,
  getComparableFields,
  type KeeperStrategy,
} from "@/lib/duplicates";
import {
  deleteRecords,
  setRecordsArchived,
  updateRecord,
} from "@/lib/records";
import { notify } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CopyCheck,
  Trash2,
  X,
} from "lucide-react";

const MAX_RENDERED_GROUPS = 50;

interface FindDuplicatesModalProps {
  open: boolean;
  onClose: () => void;
  fields: Field[];
  records: RecordItem[];
  rules: AnyRule[];
  onCleaned: () => Promise<void>;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function FindDuplicatesModal({
  open,
  onClose,
  fields,
  records,
  rules,
  onCleaned,
}: FindDuplicatesModalProps) {
  const comparableFields = useMemo(() => getComparableFields(fields), [fields]);
  const fieldByKey = useMemo(
    () => new Map(comparableFields.map((f) => [f.key, f])),
    [comparableFields]
  );

  const [matchMode, setMatchMode] = useState<"fields" | "exact">("fields");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [strategy, setStrategy] = useState<KeeperStrategy>("most_complete");
  const [groupFilter, setGroupFilter] = useState<"all" | "conflicts" | "identical">("all");
  const [fillBlanks, setFillBlanks] = useState(false);
  const [keeperOverrides, setKeeperOverrides] = useState<Record<string, string>>({});
  const [skippedGroups, setSkippedGroups] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(MAX_RENDERED_GROUPS);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Seed default match fields when opened
  useEffect(() => {
    if (!open) return;
    setKeeperOverrides({});
    setSkippedGroups(new Set());
    setVisibleLimit(MAX_RENDERED_GROUPS);
    setGroupFilter("all");
    setFillBlanks(false);

    const dupRule = rules.find((r) => isDuplicate(r) && r.enabled);
    if (dupRule && isDuplicate(dupRule)) {
      const valid = dupRule.config.fields.filter((k) => fieldByKey.has(k));
      if (valid.length > 0) {
        setMatchMode("fields");
        setSelectedKeys(valid);
        return;
      }
    }

    const emailField = comparableFields.find(
      (f) => f.type === "email" || f.name.toLowerCase().includes("email")
    );
    if (emailField) {
      setMatchMode("fields");
      setSelectedKeys([emailField.key]);
      return;
    }

    setMatchMode("exact");
    setSelectedKeys(comparableFields.map((f) => f.key));
  }, [open, rules, comparableFields, fieldByKey]);

  const effectiveKeys = useMemo(
    () =>
      matchMode === "exact"
        ? comparableFields.map((f) => f.key)
        : selectedKeys,
    [matchMode, comparableFields, selectedKeys]
  );

  const groups = useMemo(() => {
    if (!open || effectiveKeys.length === 0) return [];
    return findDuplicateGroups(records, fields, effectiveKeys, strategy);
  }, [open, records, fields, effectiveKeys, strategy]);

  const conflictCount = useMemo(
    () => groups.filter((g) => g.hasDifferences).length,
    [groups]
  );
  const identicalCount = groups.length - conflictCount;

  const visibleGroups = useMemo(() => {
    if (groupFilter === "conflicts") return groups.filter((g) => g.hasDifferences);
    if (groupFilter === "identical") return groups.filter((g) => !g.hasDifferences);
    return groups;
  }, [groups, groupFilter]);

  const activeGroups = useMemo(
    () => visibleGroups.filter((g) => !skippedGroups.has(g.id)),
    [visibleGroups, skippedGroups]
  );

  const totalToRemove = useMemo(
    () => activeGroups.reduce((sum, g) => sum + (g.records.length - 1), 0),
    [activeGroups]
  );

  function toggleKeyField(key: string) {
    setKeeperOverrides({});
    setSkippedGroups(new Set());
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  function toggleSkipGroup(groupId: string) {
    setSkippedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  async function executeCleanup(mode: "archive" | "delete") {
    if (activeGroups.length === 0 || busy) return;
    setBusy(true);
    try {
      const idsToRemove: string[] = [];
      let mergedKeepers = 0;

      for (const group of activeGroups) {
        const keeperId =
          keeperOverrides[group.id] &&
          group.records.some((r) => r.id === keeperOverrides[group.id])
            ? keeperOverrides[group.id]
            : group.defaultKeeperId;

        const removedRecords = group.records.filter((r) => r.id !== keeperId);
        for (const r of removedRecords) idsToRemove.push(r.id);

        if (fillBlanks) {
          const keeperData = group.dataById.get(keeperId) ?? {};
          const { nextData, filledFieldKeys } = buildFillBlanksPatch(
            keeperData,
            removedRecords,
            group.dataById,
            comparableFields
          );
          if (filledFieldKeys.length > 0) {
            await updateRecord(keeperId, nextData);
            mergedKeepers++;
          }
        }
      }

      if (mode === "archive") {
        await setRecordsArchived(idsToRemove, true);
      } else {
        await deleteRecords(idsToRemove);
      }

      await onCleaned();
      const verb = mode === "archive" ? "Archived" : "Deleted";
      const mergeNote =
        mergedKeepers > 0
          ? ` (filled blanks on ${mergedKeepers} kept ${mergedKeepers === 1 ? "record" : "records"})`
          : "";
      notify.success(
        `${verb} ${idsToRemove.length.toLocaleString()} duplicate ${idsToRemove.length === 1 ? "record" : "records"}`,
        `Cleaned up ${activeGroups.length} duplicate ${activeGroups.length === 1 ? "group" : "groups"}${mergeNote}.`
      );
      setConfirmDeleteOpen(false);
      onClose();
    } catch (err) {
      notify.error(
        mode === "archive" ? "Archive failed" : "Delete failed",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal open={open} onClose={onClose} zIndexClass="z-40">
        <Card className="w-full max-w-3xl max-h-[85vh] flex flex-col shadow-xl">
          <CardHeader className="flex flex-row items-center justify-between border-b pb-4">
            <CardTitle className="flex items-center gap-2">
              <CopyCheck className="size-5 text-primary" />
              Find &amp; Clean Duplicates
            </CardTitle>
            <Button variant="ghost" size="icon-sm" onClick={onClose}>
              <X className="size-4" />
            </Button>
          </CardHeader>

          <CardContent className="flex-1 overflow-y-auto space-y-4 pt-4">
            {/* Matching controls */}
            <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center rounded-lg border border-border bg-background p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setMatchMode("fields");
                      setKeeperOverrides({});
                      setSkippedGroups(new Set());
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      matchMode === "fields"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Selected fields
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMatchMode("exact");
                      setKeeperOverrides({});
                      setSkippedGroups(new Set());
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      matchMode === "exact"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Exact full row
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <Label className="text-xs text-muted-foreground">Auto-keep</Label>
                  <Select
                    value={strategy}
                    onValueChange={(v) => {
                      setStrategy(v as KeeperStrategy);
                      setKeeperOverrides({});
                    }}
                    options={[
                      { value: "most_complete", label: "Most complete" },
                      { value: "oldest", label: "Oldest record" },
                      { value: "newest", label: "Newest record" },
                    ]}
                    className="h-8 w-40 text-xs"
                  />
                </div>
              </div>

              {matchMode === "fields" ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-muted-foreground">
                    Active records are grouped when all checked fields match (case-insensitive, trimmed).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {comparableFields.map((f) => {
                      const checked = selectedKeys.includes(f.key);
                      return (
                        <label
                          key={f.key}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs cursor-pointer select-none transition-colors ${
                            checked
                              ? "border-primary/50 bg-primary/10 text-foreground"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <Checkbox
                            checked={checked}
                            onChange={() => toggleKeyField(f.key)}
                          />
                          <span>{f.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Matching active records where every non-formula field has the exact same value (case-insensitive, trimmed).
                </p>
              )}
            </div>

            {/* Filter tabs & summary */}
            {groups.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGroupFilter("all")}
                    className={`px-2.5 py-1 rounded-full border transition-colors ${
                      groupFilter === "all"
                        ? "border-primary/40 bg-primary/10 text-primary font-medium"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    All ({groups.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupFilter("conflicts")}
                    className={`px-2.5 py-1 rounded-full border transition-colors ${
                      groupFilter === "conflicts"
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-medium"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Has differences ({conflictCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupFilter("identical")}
                    className={`px-2.5 py-1 rounded-full border transition-colors ${
                      groupFilter === "identical"
                        ? "border-primary/40 bg-primary/10 text-primary font-medium"
                        : "border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Identical ({identicalCount})
                  </button>
                </div>
                <span className="text-muted-foreground">
                  {totalToRemove.toLocaleString()} duplicate{" "}
                  {totalToRemove === 1 ? "record" : "records"} will be removed
                </span>
              </div>
            )}

            {/* Empty / results state */}
            {effectiveKeys.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                Select at least one field to scan for duplicates.
              </div>
            ) : groups.length === 0 ? (
              <div className="rounded-xl border border-border bg-muted/15 p-8 text-center space-y-1.5">
                <CheckCircle2 className="size-7 text-primary mx-auto" />
                <p className="text-sm font-medium">No duplicates found</p>
                <p className="text-xs text-muted-foreground">
                  All active records are unique for the selected match criteria.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleGroups.slice(0, visibleLimit).map((group) => {
                  const skipped = skippedGroups.has(group.id);
                  const keeperId =
                    keeperOverrides[group.id] &&
                    group.records.some((r) => r.id === keeperOverrides[group.id])
                      ? keeperOverrides[group.id]
                      : group.defaultKeeperId;

                  const previewFields = group.hasDifferences
                    ? group.differingFieldKeys
                        .slice(0, 4)
                        .map((k) => fieldByKey.get(k))
                        .filter((f): f is Field => Boolean(f))
                    : comparableFields.slice(0, 3);

                  return (
                    <div
                      key={group.id}
                      className={`rounded-xl border border-border overflow-hidden ${
                        skipped ? "bg-muted/15" : "bg-card"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-muted/35 border-b border-border/70">
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer select-none">
                          <Checkbox
                            checked={!skipped}
                            onChange={() => toggleSkipGroup(group.id)}
                          />
                          <span className="text-xs font-medium truncate">
                            {group.keySummary}
                          </span>
                        </label>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {group.hasDifferences ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 text-[10px] font-medium">
                              <AlertTriangle className="size-3" />
                              Has differences
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] font-medium">
                              Identical
                            </span>
                          )}
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {group.records.length} rows
                          </span>
                        </div>
                      </div>

                      <div className="divide-y divide-border/60">
                        {group.records.map((rec) => {
                          const isKeeper = rec.id === keeperId;
                          const data = group.dataById.get(rec.id) ?? {};
                          return (
                            <button
                              key={rec.id}
                              type="button"
                              disabled={skipped}
                              onClick={() =>
                                setKeeperOverrides((prev) => ({
                                  ...prev,
                                  [group.id]: rec.id,
                                }))
                              }
                              className={`w-full text-left px-3.5 py-2 flex items-start gap-3 text-xs transition-colors ${
                                skipped
                                  ? "cursor-not-allowed text-muted-foreground"
                                  : isKeeper
                                    ? "bg-primary/8 hover:bg-primary/12"
                                    : "hover:bg-muted/40"
                              }`}
                            >
                              <span
                                className={`mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                  skipped
                                    ? "bg-muted text-muted-foreground"
                                    : isKeeper
                                      ? "bg-primary text-primary-foreground"
                                      : "bg-muted text-muted-foreground"
                                }`}
                              >
                                {skipped ? "Skip" : isKeeper ? "Keep" : "Remove"}
                              </span>
                              <div className="flex-1 min-w-0 space-y-0.5">
                                <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                                  {previewFields.map((f) => {
                                    const txt = formatValuePreview(data[f.key]);
                                    return (
                                      <span key={f.key} className="truncate max-w-[220px]">
                                        <span className="text-muted-foreground">
                                          {f.name}:
                                        </span>{" "}
                                        <span>{txt || "—"}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                              <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                                {formatShortDate(rec.created_at)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {visibleGroups.length > visibleLimit && (
                  <div className="flex justify-center pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setVisibleLimit((n) => n + MAX_RENDERED_GROUPS)}
                    >
                      Show more ({visibleGroups.length - visibleLimit} remaining)
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <Tooltip
              content="Copies the newest non-empty value from removed duplicates into blank fields on the kept record."
              side="top"
            >
              <label className="flex items-center gap-2 text-xs cursor-pointer select-none text-foreground">
                <Checkbox
                  checked={fillBlanks}
                  onChange={(e) => setFillBlanks(e.target.checked)}
                />
                <span>Fill empty fields on keeper from removed duplicates</span>
              </label>
            </Tooltip>

            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              {totalToRemove > 0 && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void executeCleanup("archive")}
                  >
                    <Archive className="size-4" />
                    Archive {totalToRemove.toLocaleString()}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    <Trash2 className="size-4" />
                    Delete {totalToRemove.toLocaleString()}
                  </Button>
                </>
              )}
            </div>
          </CardFooter>
        </Card>
      </Modal>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title={`Permanently delete ${totalToRemove.toLocaleString()} ${totalToRemove === 1 ? "duplicate" : "duplicates"}?`}
        description="The removed records will be permanently deleted from this board. Use Archive instead if you want to keep them recoverable."
        confirmLabel="Delete permanently"
        destructive
        onConfirm={() => void executeCleanup("delete")}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </>
  );
}
