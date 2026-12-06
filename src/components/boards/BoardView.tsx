import { useEffect, useMemo, useState } from "react";
import type { Board, Field, FieldValue, RecordData, RecordItem } from "@/types";
import { getBoard, updateBoard } from "@/lib/boards";
import { getFields } from "@/lib/fields";
import { notify } from "@/lib/notifications";
import {
  createRecord,
  deleteRecord,
  deleteRecords,
  getRecords,
  parseRecordData,
  setRecordArchived,
  setRecordsArchived,
  updateRecord,
} from "@/lib/records";
import {
  computeDuplicateViolations,
  computeFormLogic,
  computeViolations,
} from "@/lib/rules/formRules";
import { exportBoard } from "@/lib/spreadsheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldManagerModal } from "@/components/fields/FieldManagerModal";
import { RecordFormModal } from "@/components/records/RecordFormModal";
import { RecordsTable, type SortState } from "@/components/records/RecordsTable";
import { RulesModal } from "@/components/rules/RulesModal";
import { getBoardRules } from "@/lib/rules/db";
import { computeActiveReminders, isReminder } from "@/lib/rules/reminders";
import { computeFormatting, isFormat } from "@/lib/rules/formatting";
import {
  runLifecycleCheck,
  runReminderCheck,
  runScheduledAutomations,
} from "@/lib/rules/runner";
import type { AnyRule } from "@/lib/rules/types";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  BellRing,
  Check,
  Columns3,
  Copy,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

interface BoardViewProps {
  boardId: string;
  onBoardsChanged: () => Promise<void>;
}

export function BoardView({ boardId, onBoardsChanged }: BoardViewProps) {
  const [board, setBoard] = useState<Board | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [rules, setRules] = useState<AnyRule[]>([]);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [needsAttentionOnly, setNeedsAttentionOnly] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const [search, setSearch] = useState("");
  const [filterFieldKey, setFilterFieldKey] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const [sort, setSort] = useState<SortState | null>(null);

  const [fieldModalOpen, setFieldModalOpen] = useState(false);
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordItem | null>(null);
  const [duplicateDraftData, setDuplicateDraftData] =
    useState<RecordData | null>(null);
  const [confirmDeleteRecord, setConfirmDeleteRecord] = useState<RecordItem | null>(
    null
  );
  const [selectedRecordIds, setSelectedRecordIds] = useState<Set<string>>(
    new Set()
  );
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  async function loadAll(showLoading = false) {
    if (showLoading) setLoading(true);
    try {
      await Promise.all([runLifecycleCheck(), runScheduledAutomations()]);
      const [b, f, r, ru] = await Promise.all([
        getBoard(boardId),
        getFields(boardId),
        getRecords(boardId),
        getBoardRules(boardId),
      ]);
      setBoard(b);
      setFields(f);
      setRecords(r);
      setRules(ru);
      setNow(new Date());
    } finally {
      setLoading(false);
    }
    // Keep bell notifications in sync with the latest data.
    void runReminderCheck();
  }

  useEffect(() => {
    setSearch("");
    setFilterFieldKey("");
    setFilterValue("");
    setSort(null);
    setIsRenaming(false);
    setNeedsAttentionOnly(false);
    setShowArchived(false);
    setSelectedRecordIds(new Set());
    void loadAll(true);
  }, [boardId]);

  useEffect(() => {
    const valid = new Set(records.map((r) => r.id));
    setSelectedRecordIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [records]);

  // Time-based reminders & lifecycle: re-evaluate every minute.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
      void Promise.all([runLifecycleCheck(), runScheduledAutomations()]).then(
        ([archived, autoChanged]) => {
          if (archived || autoChanged) void loadAll();
        }
      );
    }, 60_000);
    return () => clearInterval(timer);
  }, [boardId]);

  const activeRecordsList = useMemo(
    () => records.filter((r) => !r.archived_at),
    [records]
  );
  const archivedCount = records.length - activeRecordsList.length;

  const reminderRules = useMemo(() => rules.filter(isReminder), [rules]);
  const hasEnabledReminders = reminderRules.some((r) => r.enabled);

  const activeReminders = useMemo(
    () => computeActiveReminders(reminderRules, fields, activeRecordsList, now),
    [reminderRules, fields, activeRecordsList, now]
  );

  const formatting = useMemo(
    () =>
      computeFormatting(rules.filter(isFormat), fields, records, now),
    [rules, fields, records, now]
  );

  const filteredAndSortedRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fv = filterValue.trim().toLowerCase();

    const filtered = records.filter((rec) => {
      if (showArchived ? !rec.archived_at : Boolean(rec.archived_at)) {
        return false;
      }
      const data = parseRecordData(rec.data);

      if (needsAttentionOnly && !activeReminders.has(rec.id)) return false;

      if (q) {
        const matchesSearch = fields.some((f) => {
          const val = data[f.key];
          if (val === undefined || val === null) return false;
          const str = Array.isArray(val) ? val.join(" ") : String(val);
          return str.toLowerCase().includes(q);
        });
        if (!matchesSearch) return false;
      }

      if (filterFieldKey && fv) {
        const val = data[filterFieldKey];
        if (val === undefined || val === null) return false;
        const str = Array.isArray(val) ? val.join(" ") : String(val);
        if (!str.toLowerCase().includes(fv)) return false;
      }

      return true;
    });

    if (!sort) return filtered;

    return [...filtered].sort((a, b) => {
      const da = parseRecordData(a.data)[sort.fieldKey];
      const db = parseRecordData(b.data)[sort.fieldKey];
      const sa = Array.isArray(da) ? da.join(", ") : String(da ?? "");
      const sb = Array.isArray(db) ? db.join(", ") : String(db ?? "");
      const cmp = sa.localeCompare(sb, undefined, { numeric: true });
      return sort.direction === "asc" ? cmp : -cmp;
    });
  }, [
    records,
    fields,
    search,
    filterFieldKey,
    filterValue,
    sort,
    needsAttentionOnly,
    showArchived,
    activeReminders,
  ]);

  function handleToggleSort(fieldKey: string) {
    setSort((prev) => {
      if (!prev || prev.fieldKey !== fieldKey) {
        return { fieldKey, direction: "asc" };
      }
      if (prev.direction === "asc") {
        return { fieldKey, direction: "desc" };
      }
      return null;
    });
  }

  async function handleSaveRename() {
    if (!board || !renameValue.trim()) {
      setIsRenaming(false);
      return;
    }
    await updateBoard(board.id, { name: renameValue.trim() });
    setIsRenaming(false);
    await loadAll();
    await onBoardsChanged();
  }

  async function handleDeleteRecordConfirmed() {
    if (!confirmDeleteRecord) return;
    await deleteRecord(confirmDeleteRecord.id);
    setConfirmDeleteRecord(null);
    await loadAll();
  }

  async function handleToggleArchive(rec: RecordItem) {
    await setRecordArchived(rec.id, !rec.archived_at);
    await loadAll();
  }

  async function handleDuplicateRecord(rec: RecordItem) {
    if (!board) return;
    const clonedData = parseRecordData(rec.data);
    const logic = computeFormLogic(rules, fields, clonedData, null);
    const violations = [
      ...computeViolations(rules, fields, clonedData, null, logic.hidden),
      ...computeDuplicateViolations(
        rules,
        fields,
        clonedData,
        records,
        null,
        logic.hidden
      ),
    ];
    const errors = violations.filter((v) => v.severity === "error");
    if (errors.length > 0) {
      setEditingRecord(null);
      setDuplicateDraftData(clonedData);
      setRecordModalOpen(true);
      notify.warning("Adjust before saving duplicate", errors[0].message);
      return;
    }

    const warnings = violations.filter((v) => v.severity === "warning");
    await createRecord(board.id, clonedData);
    await loadAll();
    if (warnings.length > 0) {
      notify.warning("Duplicated with warning", warnings[0].message);
    } else {
      notify.success("Record duplicated");
    }
  }

  async function handleBulkDuplicate() {
    if (!board || selectedRecordIds.size === 0) return;
    setBulkBusy(true);
    try {
      const selected = filteredAndSortedRecords.filter((r) =>
        selectedRecordIds.has(r.id)
      );
      const pool = [...records];
      let createdCount = 0;
      let skippedCount = 0;

      for (const rec of selected) {
        const clonedData = parseRecordData(rec.data);
        const logic = computeFormLogic(rules, fields, clonedData, null);
        const violations = [
          ...computeViolations(rules, fields, clonedData, null, logic.hidden),
          ...computeDuplicateViolations(
            rules,
            fields,
            clonedData,
            pool,
            null,
            logic.hidden
          ),
        ];
        if (violations.some((v) => v.severity === "error")) {
          skippedCount++;
          continue;
        }
        const created = await createRecord(board.id, clonedData);
        pool.push(created);
        createdCount++;
      }

      setSelectedRecordIds(new Set());
      await loadAll();

      if (createdCount > 0 && skippedCount === 0) {
        notify.success(
          "Records duplicated",
          `Created ${createdCount} ${createdCount === 1 ? "copy" : "copies"}.`
        );
      } else if (createdCount > 0 && skippedCount > 0) {
        notify.warning(
          "Partially duplicated",
          `Created ${createdCount}; skipped ${skippedCount} blocked by duplicate or validation rules.`
        );
      } else {
        notify.error(
          "Duplicate blocked",
          `All ${skippedCount} selected ${skippedCount === 1 ? "record is" : "records are"} blocked by duplicate or validation rules.`
        );
      }
    } catch (err) {
      console.error("Failed to duplicate records:", err);
      notify.error("Duplicate failed", String(err));
    } finally {
      setBulkBusy(false);
    }
  }

  function handleToggleSelectRecord(recordId: string) {
    setSelectedRecordIds((prev) => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      return next;
    });
  }

  function handleToggleSelectAllVisible() {
    const visibleIds = filteredAndSortedRecords.map((r) => r.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedRecordIds.has(id));
    setSelectedRecordIds(allSelected ? new Set() : new Set(visibleIds));
  }

  async function handleBulkArchive() {
    if (selectedRecordIds.size === 0) return;
    setBulkBusy(true);
    try {
      const ids = Array.from(selectedRecordIds);
      await setRecordsArchived(ids, !showArchived);
      setSelectedRecordIds(new Set());
      await loadAll();
      notify.success(
        showArchived ? "Records restored" : "Records archived",
        `Updated ${ids.length} ${ids.length === 1 ? "record" : "records"}.`
      );
    } catch (err) {
      console.error("Failed to update records:", err);
      notify.error("Action failed", String(err));
    } finally {
      setBulkBusy(false);
    }
  }

  function handleBulkExport(format: "xlsx" | "csv") {
    if (!board || selectedRecordIds.size === 0) return;
    const selected = filteredAndSortedRecords.filter((r) =>
      selectedRecordIds.has(r.id)
    );
    exportBoard(`${board.name}-selected`, fields, selected, format);
  }

  async function handleBulkDeleteConfirmed() {
    if (selectedRecordIds.size === 0) return;
    setBulkBusy(true);
    setConfirmBulkDelete(false);
    const count = selectedRecordIds.size;
    try {
      await deleteRecords(Array.from(selectedRecordIds));
      setSelectedRecordIds(new Set());
      await loadAll();
      notify.success(
        "Records deleted",
        `Deleted ${count} ${count === 1 ? "record" : "records"}.`
      );
    } catch (err) {
      console.error("Failed to delete records:", err);
      notify.error("Delete failed", String(err));
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleInlineSave(
    record: RecordItem,
    fieldKey: string,
    value: FieldValue
  ): Promise<boolean> {
    const nextData = {
      ...parseRecordData(record.data),
      [fieldKey]: value,
    };
    const logic = computeFormLogic(rules, fields, nextData, record);
    const scopedDupRules = rules.filter(
      (r) => r.kind === "duplicate" && r.config.fields.includes(fieldKey)
    );
    const violations = [
      ...computeViolations(rules, fields, nextData, record, logic.hidden),
      ...computeDuplicateViolations(
        scopedDupRules,
        fields,
        nextData,
        records,
        record,
        logic.hidden
      ),
    ];
    const errors = violations.filter((v) => v.severity === "error");
    if (errors.length > 0) {
      notify.error("Cannot save cell", errors[0].message);
      return false;
    }
    const warnings = violations.filter((v) => v.severity === "warning");
    if (warnings.length > 0) {
      notify.warning("Saved with warning", warnings[0].message);
    }
    await updateRecord(record.id, nextData);
    await loadAll();
    return true;
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground">
        Loading board...
      </div>
    );
  }

  if (!board) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground">
        Board not found.
      </div>
    );
  }

  return (
    <div className="w-full p-6 md:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          {isRenaming ? (
            <div className="flex items-center gap-1.5">
              <Input
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSaveRename();
                  if (e.key === "Escape") setIsRenaming(false);
                }}
                className="h-9 w-64"
                autoFocus
              />
              <Button size="icon-sm" onClick={() => void handleSaveRename()}>
                <Check className="size-4" />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => setIsRenaming(false)}
              >
                <X className="size-4" />
              </Button>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-semibold tracking-tight">
                {board.name}
              </h1>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => {
                  setRenameValue(board.name);
                  setIsRenaming(true);
                }}
                tooltip="Rename board"
              >
                <Pencil className="size-3.5 text-muted-foreground" />
              </Button>
              <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                {records.length} {records.length === 1 ? "record" : "records"}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setFieldModalOpen(true)}
          >
            <Columns3 className="size-4" />
            Manage Fields
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setRulesModalOpen(true)}
          >
            <BellRing className="size-4" />
            Reminders &amp; Rules
            {rules.length > 0 && (
              <span className="text-xs px-1.5 rounded-full bg-primary/15 text-primary">
                {rules.length}
              </span>
            )}
          </Button>

          {fields.length > 0 && records.length > 0 && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  exportBoard(
                    board.name,
                    fields,
                    filteredAndSortedRecords,
                    "xlsx"
                  )
                }
              >
                <Download className="size-4" />
                Export Excel
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  exportBoard(
                    board.name,
                    fields,
                    filteredAndSortedRecords,
                    "csv"
                  )
                }
              >
                CSV
              </Button>
            </>
          )}

          {fields.length > 0 && (
            <Button
              size="sm"
              onClick={() => {
                setEditingRecord(null);
                setRecordModalOpen(true);
              }}
            >
              <Plus className="size-4" />
              Add Record
            </Button>
          )}
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      {fields.length > 0 && records.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              placeholder="Search records..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-2">
            <Select
              className="w-48"
              value={filterFieldKey}
              onValueChange={(val) => {
                setFilterFieldKey(val);
                setFilterValue("");
              }}
              placeholder="Filter by field..."
              options={[
                { value: "", label: "All fields (no filter)" },
                ...fields.map((f) => ({ value: f.key, label: f.name })),
              ]}
            />

            {filterFieldKey && (
              <Input
                placeholder="Filter value..."
                value={filterValue}
                onChange={(e) => setFilterValue(e.target.value)}
                className="w-44"
              />
            )}
          </div>

          {hasEnabledReminders && !showArchived && (
            <button
              type="button"
              onClick={() => setNeedsAttentionOnly((v) => !v)}
              aria-pressed={needsAttentionOnly}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-4xl border text-sm transition-colors ${
                needsAttentionOnly
                  ? "bg-primary/15 border-primary/40 text-primary font-medium"
                  : activeReminders.size > 0
                    ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-300"
                    : "bg-background border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <AlertCircle className="size-4" />
              Needs attention
              <span className="text-xs px-1.5 rounded-full bg-background/70">
                {activeReminders.size}
              </span>
            </button>
          )}

          {(archivedCount > 0 || showArchived) && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              aria-pressed={showArchived}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-4xl border text-sm transition-colors ${
                showArchived
                  ? "bg-primary/15 border-primary/40 text-primary font-medium"
                  : "bg-background border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Archive className="size-4" />
              Archived
              <span className="text-xs px-1.5 rounded-full bg-background/70">
                {archivedCount}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Main Content / Empty States */}
      {fields.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="font-medium">This board has no fields yet</p>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Fields are the columns of your board (such as Name, Status, Date, or Notes). Add your first field to start entering records.
            </p>
            <Button onClick={() => setFieldModalOpen(true)}>
              <Plus className="size-4" />
              Add Fields
            </Button>
          </CardContent>
        </Card>
      ) : records.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-3">
            <p className="font-medium">No records yet</p>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              Your {fields.length} {fields.length === 1 ? "field is" : "fields are"} ready. Add your first record now.
            </p>
            <Button
              onClick={() => {
                setEditingRecord(null);
                setRecordModalOpen(true);
              }}
            >
              <Plus className="size-4" />
              Add First Record
            </Button>
          </CardContent>
        </Card>
      ) : filteredAndSortedRecords.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No records match your current search or filter.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {selectedRecordIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-2.5">
              <div className="flex items-center gap-3 text-sm font-medium">
                <span>{selectedRecordIds.size} selected</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedRecordIds(new Set())}
                >
                  Clear
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkDuplicate()}
                >
                  <Copy className="size-3.5" />
                  Duplicate
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkArchive()}
                >
                  {showArchived ? (
                    <>
                      <ArchiveRestore className="size-3.5" />
                      Restore
                    </>
                  ) : (
                    <>
                      <Archive className="size-3.5" />
                      Archive
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => handleBulkExport("xlsx")}
                >
                  <Download className="size-3.5" />
                  Export Excel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => handleBulkExport("csv")}
                >
                  CSV
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(true)}
                >
                  <Trash2 className="size-3.5" />
                  Delete
                </Button>
              </div>
            </div>
          )}
          <RecordsTable
            boardId={board.id}
            fields={fields}
            records={filteredAndSortedRecords}
            rules={rules}
            sort={sort}
            onToggleSort={handleToggleSort}
            onEdit={(rec) => {
              setEditingRecord(rec);
              setRecordModalOpen(true);
            }}
            onDelete={(rec) => setConfirmDeleteRecord(rec)}
            onDuplicate={(rec) => void handleDuplicateRecord(rec)}
            onToggleArchive={(rec) => void handleToggleArchive(rec)}
            onInlineSave={handleInlineSave}
            selectedIds={selectedRecordIds}
            onToggleSelect={handleToggleSelectRecord}
            onToggleSelectAll={handleToggleSelectAllVisible}
            reminders={activeReminders}
            formatting={formatting}
          />
        </div>
      )}

      <RulesModal
        open={rulesModalOpen}
        boardId={board.id}
        fields={fields}
        records={records}
        rules={rules}
        onClose={() => setRulesModalOpen(false)}
        onChanged={async () => {
          await loadAll();
        }}
      />

      <FieldManagerModal
        open={fieldModalOpen}
        boardId={board.id}
        fields={fields}
        onClose={() => setFieldModalOpen(false)}
        onChanged={async () => {
          await loadAll();
        }}
      />

      <RecordFormModal
        open={recordModalOpen}
        boardId={board.id}
        fields={fields}
        records={records}
        rules={rules}
        editingRecord={editingRecord}
        initialData={duplicateDraftData}
        onClose={() => {
          setRecordModalOpen(false);
          setEditingRecord(null);
          setDuplicateDraftData(null);
        }}
        onSaved={async () => {
          await loadAll();
        }}
      />

      <ConfirmDialog
        open={!!confirmDeleteRecord}
        title="Delete record?"
        description="This record will be permanently removed from this board."
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteRecordConfirmed()}
        onCancel={() => setConfirmDeleteRecord(null)}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        title={`Delete ${selectedRecordIds.size} ${selectedRecordIds.size === 1 ? "record" : "records"}?`}
        description="The selected records will be permanently removed from this board. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleBulkDeleteConfirmed()}
        onCancel={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
