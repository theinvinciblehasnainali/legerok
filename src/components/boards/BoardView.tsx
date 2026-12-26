import { useEffect, useMemo, useRef, useState } from "react";
import type { Board, Field, FieldValue, RecordData, RecordItem } from "@/types";
import {
  type BoardViewMode,
  type SummaryOp,
  EMPTY_FILTER_GROUP,
  getBoard,
  getBoardViewState,
  saveBoardViewState,
  updateBoard,
} from "@/lib/boards";
import { getFields } from "@/lib/fields";
import { enrichRecordDataWithFormulas, hasFormula } from "@/lib/formula";
import { notify } from "@/lib/notifications";
import { isEditableEventTarget } from "@/lib/shortcuts";
import {
  createRecord,
  deleteRecord,
  deleteRecords,
  getRecords,
  parseRecordData,
  restoreRecordSnapshot,
  setRecordArchived,
  setRecordsArchived,
  updateRecord,
} from "@/lib/records";
import {
  computeDuplicateViolations,
  computeFormLogic,
  computeViolations,
} from "@/lib/rules/formRules";
import { ExportModal } from "@/components/boards/ExportModal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { FieldManagerModal } from "@/components/fields/FieldManagerModal";
import { RecordFormModal } from "@/components/records/RecordFormModal";
import { RecordInspectorDrawer } from "@/components/records/RecordInspectorDrawer";
import { RecordsTable, type SortState } from "@/components/records/RecordsTable";
import { KanbanView } from "@/components/records/KanbanView";
import { CalendarView } from "@/components/records/CalendarView";
import { FormulaBuilderPanel } from "@/components/records/FormulaBuilderPanel";
import { FindDuplicatesModal } from "@/components/records/FindDuplicatesModal";
import { ConditionBuilder } from "@/components/rules/ConditionBuilder";
import { RulesModal } from "@/components/rules/RulesModal";
import { evaluateGroup, getConditionFields } from "@/lib/rules/conditions";
import { getBoardRules } from "@/lib/rules/db";
import { buildFieldMap, computeActiveReminders, isReminder } from "@/lib/rules/reminders";
import { computeFormatting, isFormat } from "@/lib/rules/formatting";
import {
  runLifecycleCheck,
  runReminderCheck,
  runScheduledAutomations,
} from "@/lib/rules/runner";
import type { AnyRule, ConditionGroup } from "@/lib/rules/types";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  BellRing,
  CalendarDays,
  Check,
  Columns3,
  Copy,
  CopyCheck,
  Download,
  Filter,
  FunctionSquare,
  Pencil,
  Plus,
  Redo2,
  Search,
  Table2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";

interface UndoEntry {
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

interface BoardSessionUIState {
  search?: string;
  searchFieldKey?: string;
  filterBuilderOpen?: boolean;
  formulaBuilderOpen?: boolean;
  rulesModalOpen?: boolean;
  fieldModalOpen?: boolean;
  recordModalOpen?: boolean;
  editingRecordId?: string | null;
  inspectedRecordId?: string | null;
  needsAttentionOnly?: boolean;
  showArchived?: boolean;
}

const BOARD_UI_STORAGE_PREFIX = "legerok:board-ui:v1:";

function loadBoardSessionUI(boardId: string): BoardSessionUIState {
  try {
    const raw = localStorage.getItem(`${BOARD_UI_STORAGE_PREFIX}${boardId}`);
    return raw ? (JSON.parse(raw) as BoardSessionUIState) : {};
  } catch {
    return {};
  }
}

function saveBoardSessionUI(boardId: string, state: BoardSessionUIState): void {
  try {
    localStorage.setItem(
      `${BOARD_UI_STORAGE_PREFIX}${boardId}`,
      JSON.stringify(state)
    );
  } catch {
    // ignore storage quota errors
  }
}

interface BoardViewProps {
  boardId: string;
  onBoardsChanged: () => Promise<void>;
}

export function BoardView({ boardId, onBoardsChanged }: BoardViewProps) {
  const initialSessionUi = useMemo(() => loadBoardSessionUI(boardId), [boardId]);
  const [board, setBoard] = useState<Board | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [rules, setRules] = useState<AnyRule[]>([]);
  const [rulesModalOpen, setRulesModalOpen] = useState(Boolean(initialSessionUi.rulesModalOpen));
  const [needsAttentionOnly, setNeedsAttentionOnly] = useState(Boolean(initialSessionUi.needsAttentionOnly));
  const [showArchived, setShowArchived] = useState(Boolean(initialSessionUi.showArchived));
  const [now, setNow] = useState(() => new Date());
  const [loading, setLoading] = useState(true);

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const [search, setSearch] = useState(initialSessionUi.search ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(
    initialSessionUi.search ?? ""
  );
  const [searchFieldKey, setSearchFieldKey] = useState(
    initialSessionUi.searchFieldKey ?? ""
  );
  const [filterGroup, setFilterGroup] =
    useState<ConditionGroup>(EMPTY_FILTER_GROUP);
  const [filterBuilderOpen, setFilterBuilderOpen] = useState(Boolean(initialSessionUi.filterBuilderOpen));
  const [formulaBuilderOpen, setFormulaBuilderOpen] = useState(Boolean(initialSessionUi.formulaBuilderOpen));
  const [viewMode, setViewMode] = useState<BoardViewMode>("table");
  const [columnSummaries, setColumnSummaries] = useState<
    Record<string, SummaryOp>
  >({});
  const [kanbanFieldKey, setKanbanFieldKey] = useState("");
  const [calendarFieldKey, setCalendarFieldKey] = useState("");
  const [sort, setSort] = useState<SortState | null>(null);
  const hydratedBoardRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [fieldModalOpen, setFieldModalOpen] = useState(Boolean(initialSessionUi.fieldModalOpen));
  const [recordModalOpen, setRecordModalOpen] = useState(Boolean(initialSessionUi.recordModalOpen));
  const [editingRecord, setEditingRecord] = useState<RecordItem | null>(null);
  const [inspectedRecordId, setInspectedRecordId] = useState<string | null>(
    initialSessionUi.inspectedRecordId ?? null
  );
  const [focusedRecordId, setFocusedRecordId] = useState<string | null>(null);
  const pendingEditingRecordIdRef = useRef<string | null>(
    initialSessionUi.editingRecordId ?? null
  );
  const [duplicateDraftData, setDuplicateDraftData] =
    useState<RecordData | null>(null);
  const [confirmDeleteRecord, setConfirmDeleteRecord] = useState<RecordItem | null>(
    null
  );
  const [selectedRecordIds, setSelectedRecordIds] = useState<Set<string>>(
    new Set()
  );
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmClearFilters, setConfirmClearFilters] = useState(false);
  const [findDuplicatesOpen, setFindDuplicatesOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [redoStack, setRedoStack] = useState<UndoEntry[]>([]);
  const [undoBusy, setUndoBusy] = useState(false);
  const [exportTarget, setExportTarget] = useState<"board" | "selected" | null>(
    null
  );

  async function loadAll(showLoading = false) {
    if (showLoading) setLoading(true);
    try {
      await Promise.all([runLifecycleCheck(), runScheduledAutomations()]);
      const [b, f, r, ru, viewState] = await Promise.all([
        getBoard(boardId),
        getFields(boardId),
        getRecords(boardId),
        getBoardRules(boardId),
        showLoading ? getBoardViewState(boardId) : Promise.resolve(null),
      ]);
      setBoard(b);
      setFields(f);
      setRecords(r);
      setRules(ru);
      if (viewState) {
        setSort(viewState.sort);
        setFilterGroup(viewState.filterGroup);
        setViewMode(viewState.viewMode);
        setColumnSummaries(viewState.columnSummaries ?? {});
        setKanbanFieldKey(viewState.kanbanFieldKey ?? "");
        setCalendarFieldKey(viewState.calendarFieldKey ?? "");
        if (pendingEditingRecordIdRef.current) {
          const match = r.find((rec) => rec.id === pendingEditingRecordIdRef.current);
          if (match) {
            setEditingRecord(match);
          } else {
            setRecordModalOpen(false);
          }
          pendingEditingRecordIdRef.current = null;
        }
        hydratedBoardRef.current = boardId;
      }
      setNow(new Date());
    } finally {
      setLoading(false);
    }
    // Keep bell notifications in sync with the latest data.
    void runReminderCheck();
  }

  useEffect(() => {
    hydratedBoardRef.current = null;
    const savedUi = loadBoardSessionUI(boardId);
    setSearch(savedUi.search ?? "");
    setDebouncedSearch(savedUi.search ?? "");
    setSearchFieldKey(savedUi.searchFieldKey ?? "");
    setFilterGroup(EMPTY_FILTER_GROUP);
    setFilterBuilderOpen(Boolean(savedUi.filterBuilderOpen));
    setFormulaBuilderOpen(Boolean(savedUi.formulaBuilderOpen));
    setRulesModalOpen(Boolean(savedUi.rulesModalOpen));
    setFieldModalOpen(Boolean(savedUi.fieldModalOpen));
    setRecordModalOpen(Boolean(savedUi.recordModalOpen));
    setEditingRecord(null);
    setInspectedRecordId(savedUi.inspectedRecordId ?? null);
    pendingEditingRecordIdRef.current = savedUi.editingRecordId ?? null;
    setViewMode("table");
    setColumnSummaries({});
    setKanbanFieldKey("");
    setCalendarFieldKey("");
    setSort(null);
    setIsRenaming(false);
    setNeedsAttentionOnly(Boolean(savedUi.needsAttentionOnly));
    setShowArchived(Boolean(savedUi.showArchived));
    setSelectedRecordIds(new Set());
    setUndoStack([]);
    setRedoStack([]);
    void loadAll(true);
  }, [boardId]);

  // Debounce search input so typing stays responsive on large boards.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 150);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (hydratedBoardRef.current !== boardId) return;
    saveBoardSessionUI(boardId, {
      search: debouncedSearch,
      searchFieldKey: searchFieldKey || undefined,
      filterBuilderOpen,
      formulaBuilderOpen,
      rulesModalOpen,
      fieldModalOpen,
      recordModalOpen,
      editingRecordId: editingRecord?.id ?? null,
      inspectedRecordId,
      needsAttentionOnly,
      showArchived,
    });
  }, [
    boardId,
    debouncedSearch,
    searchFieldKey,
    filterBuilderOpen,
    formulaBuilderOpen,
    rulesModalOpen,
    fieldModalOpen,
    recordModalOpen,
    editingRecord,
    inspectedRecordId,
    needsAttentionOnly,
    showArchived,
  ]);

  // Board & Table keyboard shortcuts
  useEffect(() => {
    const anyModalOrDrawerOpen =
      rulesModalOpen ||
      fieldModalOpen ||
      recordModalOpen ||
      inspectedRecordId !== null ||
      exportTarget !== null ||
      confirmDeleteRecord !== null ||
      confirmBulkDelete;

    function onKeyDown(e: KeyboardEvent) {
      if (anyModalOrDrawerOpen) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const inInput = isEditableEventTarget(e.target);

      // Search focus
      if (
        (mod && key === "k") ||
        (!mod && !e.altKey && e.key === "/" && !inInput)
      ) {
        if (searchInputRef.current) {
          e.preventDefault();
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
        return;
      }

      // Modifier shortcuts
      if (mod && !e.shiftKey && key === "z" && !inInput) {
        e.preventDefault();
        void handleUndo();
        return;
      }
      if (
        mod &&
        ((!e.shiftKey && key === "y") || (e.shiftKey && key === "z")) &&
        !inInput
      ) {
        e.preventDefault();
        void handleRedo();
        return;
      }
      if (mod && !e.shiftKey && key === "n" && fields.length > 0) {
        e.preventDefault();
        setEditingRecord(null);
        setDuplicateDraftData(null);
        setRecordModalOpen(true);
        return;
      }
      if (mod && e.shiftKey && key === "f" && fields.length > 0 && records.length > 0) {
        e.preventDefault();
        setFilterBuilderOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && key === "e" && fields.length > 0) {
        e.preventDefault();
        setFormulaBuilderOpen((v) => !v);
        return;
      }
      if (
        mod &&
        !e.shiftKey &&
        key === "a" &&
        !inInput &&
        viewMode === "table" &&
        filteredAndSortedRecords.length > 0
      ) {
        e.preventDefault();
        handleToggleSelectAllVisible();
        return;
      }

      // Single-key shortcuts (outside inputs)
      if (mod || e.altKey || inInput) return;

      if (key === "n" && fields.length > 0) {
        e.preventDefault();
        setEditingRecord(null);
        setDuplicateDraftData(null);
        setRecordModalOpen(true);
        return;
      }
      if (e.key === "1") {
        e.preventDefault();
        setViewMode("table");
        return;
      }
      if (e.key === "2") {
        e.preventDefault();
        setViewMode("kanban");
        return;
      }
      if (e.key === "3") {
        e.preventDefault();
        setViewMode("calendar");
        return;
      }
      if (key === "v") {
        e.preventDefault();
        setViewMode((prev) =>
          prev === "table" ? "kanban" : prev === "kanban" ? "calendar" : "table"
        );
        return;
      }
      if (key === "f" && fields.length > 0 && records.length > 0) {
        e.preventDefault();
        setFilterBuilderOpen((v) => !v);
        return;
      }
      if (e.key === "=" && fields.length > 0) {
        e.preventDefault();
        setFormulaBuilderOpen((v) => !v);
        return;
      }
      if (key === "m") {
        e.preventDefault();
        setFieldModalOpen(true);
        return;
      }
      if (key === "r") {
        e.preventDefault();
        setRulesModalOpen(true);
        return;
      }
      if (key === "a") {
        e.preventDefault();
        setShowArchived((v) => !v);
        return;
      }
      if (e.key === "!" && hasEnabledReminders && !showArchived) {
        e.preventDefault();
        setNeedsAttentionOnly((v) => !v);
        return;
      }

      // Table row navigation & bulk actions
      if (viewMode === "table" && filteredAndSortedRecords.length > 0) {
        if (e.key === "ArrowDown" || key === "j") {
          e.preventDefault();
          const idx = filteredAndSortedRecords.findIndex(
            (r) => r.id === focusedRecordId
          );
          const nextIdx =
            idx < 0
              ? 0
              : Math.min(filteredAndSortedRecords.length - 1, idx + 1);
          setFocusedRecordId(filteredAndSortedRecords[nextIdx].id);
          return;
        }
        if (e.key === "ArrowUp" || key === "k") {
          e.preventDefault();
          const idx = filteredAndSortedRecords.findIndex(
            (r) => r.id === focusedRecordId
          );
          const prevIdx = idx <= 0 ? 0 : idx - 1;
          setFocusedRecordId(filteredAndSortedRecords[prevIdx].id);
          return;
        }
        if (
          (e.key === "Delete" || e.key === "Backspace") &&
          selectedRecordIds.size > 0
        ) {
          e.preventDefault();
          setConfirmBulkDelete(true);
          return;
        }

        const focusedRec = focusedRecordId
          ? filteredAndSortedRecords.find((r) => r.id === focusedRecordId) ??
            null
          : null;
        if (!focusedRec) return;

        if (e.key === "Enter") {
          e.preventDefault();
          setInspectedRecordId(focusedRec.id);
        } else if (key === "e") {
          e.preventDefault();
          setEditingRecord(focusedRec);
          setRecordModalOpen(true);
        } else if (key === "d") {
          e.preventDefault();
          void handleDuplicateRecord(focusedRec);
        } else if (key === "x") {
          e.preventDefault();
          handleToggleSelectRecord(focusedRec.id);
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    rulesModalOpen,
    fieldModalOpen,
    recordModalOpen,
    inspectedRecordId,
    confirmDeleteRecord,
    confirmBulkDelete,
    exportTarget,
    fields.length,
    records.length,
    viewMode,
    focusedRecordId,
    selectedRecordIds.size,
    showArchived,
    undoStack,
    redoStack,
    undoBusy,
  ]);

  useEffect(() => {
    if (hydratedBoardRef.current !== boardId) return;
    void saveBoardViewState(boardId, {
      sort,
      filterGroup,
      viewMode,
      columnSummaries,
      kanbanFieldKey: kanbanFieldKey || undefined,
      calendarFieldKey: calendarFieldKey || undefined,
    });
  }, [
    boardId,
    sort,
    filterGroup,
    viewMode,
    columnSummaries,
    kanbanFieldKey,
    calendarFieldKey,
  ]);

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

  const conditionFields = useMemo(() => getConditionFields(fields), [fields]);
  const conditionFieldMap = useMemo(() => buildFieldMap(fields), [fields]);

  const rowCacheRef = useRef<{
    fields: Field[];
    now: Date;
    entries: Map<
      string,
      { rawData: string; data: RecordData; searchText: string }
    >;
  }>({ fields, now, entries: new Map() });

  const { enrichedDataById, searchTextById } = useMemo(() => {
    const prev = rowCacheRef.current;
    const sameContext = prev.fields === fields && prev.now === now;
    const prevEntries = sameContext ? prev.entries : new Map();
    const nextEntries = new Map<
      string,
      { rawData: string; data: RecordData; searchText: string }
    >();
    const dataMap = new Map<string, RecordData>();
    const searchMap = new Map<string, string>();

    for (const rec of records) {
      const cached = prevEntries.get(rec.id);
      if (cached && cached.rawData === rec.data) {
        nextEntries.set(rec.id, cached);
        dataMap.set(rec.id, cached.data);
        searchMap.set(rec.id, cached.searchText);
        continue;
      }
      const data = enrichRecordDataWithFormulas(
        fields,
        parseRecordData(rec.data),
        now
      );
      const parts: string[] = [];
      for (const f of fields) {
        const val = data[f.key];
        if (val === undefined || val === null) continue;
        parts.push(Array.isArray(val) ? val.join(" ") : String(val));
      }
      const entry = {
        rawData: rec.data,
        data,
        searchText: parts.join("\n").toLowerCase(),
      };
      nextEntries.set(rec.id, entry);
      dataMap.set(rec.id, entry.data);
      searchMap.set(rec.id, entry.searchText);
    }

    rowCacheRef.current = { fields, now, entries: nextEntries };
    return { enrichedDataById: dataMap, searchTextById: searchMap };
  }, [records, fields, now]);

  const activeSearchField = useMemo(
    () =>
      searchFieldKey
        ? fields.find((f) => f.key === searchFieldKey) ?? null
        : null,
    [fields, searchFieldKey]
  );
  const activeSearchFieldKey = activeSearchField?.key ?? "";

  const activeFilterCount = useMemo(
    () => filterGroup.conditions.filter((c) => c.enabled !== false).length,
    [filterGroup.conditions]
  );

  const filteredAndSortedRecords = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const hasFilterRules = activeFilterCount > 0;

    const filtered = records.filter((rec) => {
      if (showArchived ? !rec.archived_at : Boolean(rec.archived_at)) {
        return false;
      }
      if (needsAttentionOnly && !activeReminders.has(rec.id)) return false;

      if (q) {
        if (activeSearchFieldKey) {
          const val = enrichedDataById.get(rec.id)?.[activeSearchFieldKey];
          if (val === undefined || val === null) return false;
          const str = Array.isArray(val) ? val.join(" ") : String(val);
          if (!str.toLowerCase().includes(q)) return false;
        } else {
          const hay = searchTextById.get(rec.id) ?? "";
          if (!hay.includes(q)) return false;
        }
      }

      if (hasFilterRules) {
        const data = enrichedDataById.get(rec.id) ?? {};
        const passes = evaluateGroup(filterGroup, {
          record: rec,
          data,
          fields: conditionFieldMap,
          now,
        });
        if (!passes) return false;
      }

      return true;
    });

    if (!sort) return filtered;

    const decorated = filtered.map((rec) => {
      const val = enrichedDataById.get(rec.id)?.[sort.fieldKey];
      const str = Array.isArray(val) ? val.join(", ") : String(val ?? "");
      return { rec, str };
    });
    decorated.sort((a, b) => {
      const cmp = a.str.localeCompare(b.str, undefined, { numeric: true });
      return sort.direction === "asc" ? cmp : -cmp;
    });
    return decorated.map((item) => item.rec);
  }, [
    records,
    enrichedDataById,
    searchTextById,
    debouncedSearch,
    activeSearchFieldKey,
    filterGroup,
    activeFilterCount,
    conditionFieldMap,
    now,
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

  function pushUndo(entry: UndoEntry) {
    setUndoStack((prev) => [...prev.slice(-39), entry]);
    setRedoStack([]);
  }

  async function handleUndo() {
    if (undoBusy || undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoBusy(true);
    try {
      await entry.undo();
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev.slice(-39), entry]);
      await loadAll();
      notify.info(`Undid: ${entry.label}`);
    } catch (err) {
      console.error("Undo failed:", err);
      notify.error("Undo failed", String(err));
    } finally {
      setUndoBusy(false);
    }
  }

  async function handleRedo() {
    if (undoBusy || redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    setUndoBusy(true);
    try {
      await entry.redo();
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev.slice(-39), entry]);
      await loadAll();
      notify.info(`Redid: ${entry.label}`);
    } catch (err) {
      console.error("Redo failed:", err);
      notify.error("Redo failed", String(err));
    } finally {
      setUndoBusy(false);
    }
  }

  async function handleDeleteRecordConfirmed() {
    if (!confirmDeleteRecord) return;
    const snapshot = confirmDeleteRecord;
    await deleteRecord(snapshot.id);
    setConfirmDeleteRecord(null);
    pushUndo({
      label: "Delete record",
      undo: async () => {
        await restoreRecordSnapshot(snapshot);
      },
      redo: async () => {
        await deleteRecord(snapshot.id);
      },
    });
    await loadAll();
  }

  async function handleToggleArchive(rec: RecordItem) {
    const wasArchived = Boolean(rec.archived_at);
    await setRecordArchived(rec.id, !wasArchived);
    pushUndo({
      label: wasArchived ? "Restore record" : "Archive record",
      undo: async () => {
        await setRecordArchived(rec.id, wasArchived);
      },
      redo: async () => {
        await setRecordArchived(rec.id, !wasArchived);
      },
    });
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
    const created = await createRecord(board.id, clonedData);
    pushUndo({
      label: "Duplicate record",
      undo: async () => {
        await deleteRecord(created.id);
      },
      redo: async () => {
        await restoreRecordSnapshot(created);
      },
    });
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
      const createdItems: RecordItem[] = [];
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
        createdItems.push(created);
      }

      const createdCount = createdItems.length;
      if (createdCount > 0) {
        pushUndo({
          label: `Duplicate ${createdCount} ${createdCount === 1 ? "record" : "records"}`,
          undo: async () => {
            await deleteRecords(createdItems.map((c) => c.id));
          },
          redo: async () => {
            for (const c of createdItems) {
              await restoreRecordSnapshot(c);
            }
          },
        });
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
      const targetArchived = !showArchived;
      const snapshots = records
        .filter((r) => selectedRecordIds.has(r.id))
        .map((r) => ({ id: r.id, archived: Boolean(r.archived_at) }));
      await setRecordsArchived(ids, targetArchived);
      pushUndo({
        label: `${targetArchived ? "Archive" : "Restore"} ${ids.length} ${ids.length === 1 ? "record" : "records"}`,
        undo: async () => {
          const toArchive = snapshots.filter((s) => s.archived).map((s) => s.id);
          const toRestore = snapshots.filter((s) => !s.archived).map((s) => s.id);
          if (toArchive.length > 0) await setRecordsArchived(toArchive, true);
          if (toRestore.length > 0) await setRecordsArchived(toRestore, false);
        },
        redo: async () => {
          await setRecordsArchived(ids, targetArchived);
        },
      });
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

  function getExportBundles() {
    if (!board) return { bundles: [], allRecordsBundles: undefined, scopeLabel: undefined, defaultFileName: "board" };
    const viewState = {
      sort,
      filterGroup,
      viewMode,
      columnSummaries,
      kanbanFieldKey: kanbanFieldKey || undefined,
      calendarFieldKey: calendarFieldKey || undefined,
    };
    if (exportTarget === "selected") {
      const selected = filteredAndSortedRecords.filter((r) =>
        selectedRecordIds.has(r.id)
      );
      return {
        bundles: [{ board, fields, records: selected, rules, viewState }],
        allRecordsBundles: undefined,
        scopeLabel: `${selected.length} selected ${selected.length === 1 ? "row" : "rows"}`,
        defaultFileName: `${board.name}-selected`,
      };
    }
    return {
      bundles: [{ board, fields, records: filteredAndSortedRecords, rules, viewState }],
      allRecordsBundles: [{ board, fields, records, rules, viewState }],
      scopeLabel: "Current filtered view",
      defaultFileName: board.name,
    };
  }

  async function handleBulkDeleteConfirmed() {
    if (selectedRecordIds.size === 0) return;
    setBulkBusy(true);
    setConfirmBulkDelete(false);
    const snapshots = records.filter((r) => selectedRecordIds.has(r.id));
    const count = snapshots.length;
    try {
      await deleteRecords(snapshots.map((s) => s.id));
      pushUndo({
        label: `Delete ${count} ${count === 1 ? "record" : "records"}`,
        undo: async () => {
          for (const s of snapshots) {
            await restoreRecordSnapshot(s);
          }
        },
        redo: async () => {
          await deleteRecords(snapshots.map((s) => s.id));
        },
      });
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
    const beforeData = parseRecordData(record.data);
    await updateRecord(record.id, nextData);
    const fieldLabel =
      fields.find((f) => f.key === fieldKey)?.name ?? fieldKey;
    pushUndo({
      label: `Edit ${fieldLabel}`,
      undo: async () => {
        await updateRecord(record.id, beforeData);
      },
      redo: async () => {
        await updateRecord(record.id, nextData);
      },
    });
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
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={undoStack.length === 0 || undoBusy}
              onClick={() => void handleUndo()}
              tooltip={
                undoStack.length > 0
                  ? `Undo: ${undoStack[undoStack.length - 1].label} (Ctrl+Z)`
                  : "Nothing to undo (Ctrl+Z)"
              }
            >
              <Undo2 className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              disabled={redoStack.length === 0 || undoBusy}
              onClick={() => void handleRedo()}
              tooltip={
                redoStack.length > 0
                  ? `Redo: ${redoStack[redoStack.length - 1].label} (Ctrl+Y)`
                  : "Nothing to redo (Ctrl+Y)"
              }
            >
              <Redo2 className="size-4" />
            </Button>
          </div>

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

          {fields.length > 0 && activeRecordsList.length > 1 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setFindDuplicatesOpen(true)}
            >
              <CopyCheck className="size-4" />
              Duplicates
            </Button>
          )}

          {fields.length > 0 && records.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExportTarget("board")}
            >
              <Download className="size-4" />
              Export
            </Button>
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
          <div className="flex items-center gap-1.5 flex-1 min-w-[280px] max-w-md">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                ref={searchInputRef}
                placeholder={
                  activeSearchField
                    ? `Search in ${activeSearchField.name}...`
                    : "Search records..."
                }
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={search ? "pl-9 pr-8" : "pl-9"}
              />
              {search && (
                <Tooltip
                  content="Clear search"
                  side="top"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearch("");
                      setDebouncedSearch("");
                      searchInputRef.current?.focus();
                    }}
                    className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                    <X className="size-3.5" />
                  </button>
                </Tooltip>
              )}
            </div>
            <Tooltip content="Search scope" side="top" className="shrink-0">
              <Select
                aria-label="Search field scope"
                value={activeSearchFieldKey}
                onValueChange={setSearchFieldKey}
                options={[
                  { value: "", label: "All fields" },
                  ...fields.map((f) => ({ value: f.key, label: f.name })),
                ]}
                className="w-36 h-9 text-xs"
              />
            </Tooltip>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={
                activeFilterCount > 0 || filterBuilderOpen
                  ? "default"
                  : "outline"
              }
              size="sm"
              onClick={() => setFilterBuilderOpen((v) => !v)}
            >
              <Filter className="size-3.5" />
              Filter
              {filterGroup.conditions.length > 0 && (
                <span className="ml-0.5 rounded-full bg-background/20 px-1.5 py-0.2 text-xs font-semibold">
                  {activeFilterCount === filterGroup.conditions.length
                    ? activeFilterCount
                    : `${activeFilterCount}/${filterGroup.conditions.length}`}
                </span>
              )}
            </Button>

            <Button
              type="button"
              variant={formulaBuilderOpen ? "default" : "outline"}
              size="sm"
              onClick={() => setFormulaBuilderOpen((v) => !v)}
            >
              <FunctionSquare className="size-3.5" />
              Formulas
              {fields.some(hasFormula) && (
                <span className="ml-0.5 rounded-full bg-background/20 px-1.5 py-0.2 text-xs font-semibold">
                  {fields.filter(hasFormula).length}
                </span>
              )}
            </Button>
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

          {/* View Mode Switcher */}
          <div className="ml-auto inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
            <Tooltip content="Table view" side="top">
              <button
                type="button"
                aria-label="Table view"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  viewMode === "table"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Table2 className="size-3.5" />
                <span className="hidden sm:inline">Table</span>
              </button>
            </Tooltip>
            <Tooltip content="Kanban view" side="top">
              <button
                type="button"
                aria-label="Kanban view"
                onClick={() => setViewMode("kanban")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  viewMode === "kanban"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Columns3 className="size-3.5" />
                <span className="hidden sm:inline">Kanban</span>
              </button>
            </Tooltip>
            <Tooltip content="Calendar view" side="top">
              <button
                type="button"
                aria-label="Calendar view"
                onClick={() => setViewMode("calendar")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  viewMode === "calendar"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <CalendarDays className="size-3.5" />
                <span className="hidden sm:inline">Calendar</span>
              </button>
            </Tooltip>
          </div>
        </div>
      )}

      {fields.length > 0 &&
        records.length > 0 &&
        (debouncedSearch.trim().length > 0 ||
          activeFilterCount > 0 ||
          needsAttentionOnly) && (() => {
          const scopeTotal = showArchived
            ? archivedCount
            : activeRecordsList.length;
          const shown = filteredAndSortedRecords.length;
          return (
            <p className="-mt-3 text-xs text-muted-foreground tabular-nums">
              Showing {shown.toLocaleString()} of {scopeTotal.toLocaleString()}{" "}
              {showArchived ? "archived " : ""}
              {scopeTotal === 1 ? "record" : "records"}
            </p>
          );
        })()}

      {/* Multi-Field Filter Builder */}
      {fields.length > 0 && records.length > 0 && filterBuilderOpen && (
        <Card className="border-border/80 bg-muted/20">
          <CardContent className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Filter records
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setFilterBuilderOpen(false)}
                tooltip="Close filter builder"
              >
                <X className="size-3.5" />
              </Button>
            </div>
            <ConditionBuilder
              group={filterGroup}
              fields={conditionFields}
              onChange={setFilterGroup}
              addLabel="Add filter"
              emptyHint="No filters active — showing all records."
              allowToggle
              footerActions={
                filterGroup.conditions.length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive hover:bg-destructive/10"
                    onClick={() => setConfirmClearFilters(true)}
                  >
                    Clear all
                  </Button>
                ) : undefined
              }
            />
          </CardContent>
        </Card>
      )}

      {/* Formula Builder */}
      {fields.length > 0 && formulaBuilderOpen && (
        <FormulaBuilderPanel
          boardId={board.id}
          fields={fields}
          records={records}
          onClose={() => setFormulaBuilderOpen(false)}
          onChanged={async () => {
            await loadAll();
          }}
        />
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
      ) : viewMode === "kanban" ? (
        <KanbanView
          fields={fields}
          records={filteredAndSortedRecords}
          groupFieldKey={kanbanFieldKey}
          onChangeGroupField={setKanbanFieldKey}
          onEdit={(rec) => {
            setEditingRecord(rec);
            setRecordModalOpen(true);
          }}
          onMoveRecord={handleInlineSave}
          reminders={activeReminders}
          formatting={formatting}
        />
      ) : viewMode === "calendar" ? (
        <CalendarView
          fields={fields}
          records={filteredAndSortedRecords}
          dateFieldKey={calendarFieldKey}
          onChangeDateField={setCalendarFieldKey}
          onEdit={(rec) => {
            setEditingRecord(rec);
            setRecordModalOpen(true);
          }}
          reminders={activeReminders}
        />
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
                  onClick={() => setExportTarget("selected")}
                >
                  <Download className="size-3.5" />
                  Export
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
            onInspect={(rec) => setInspectedRecordId(rec.id)}
            inspectedRecordId={inspectedRecordId}
            focusedRecordId={focusedRecordId}
            onDelete={(rec) => setConfirmDeleteRecord(rec)}
            onDuplicate={(rec) => void handleDuplicateRecord(rec)}
            onToggleArchive={(rec) => void handleToggleArchive(rec)}
            onInlineSave={handleInlineSave}
            selectedIds={selectedRecordIds}
            onToggleSelect={handleToggleSelectRecord}
            onToggleSelectAll={handleToggleSelectAllVisible}
            columnSummaries={columnSummaries}
            onChangeColumnSummary={(fieldKey, op) =>
              setColumnSummaries((prev) => ({ ...prev, [fieldKey]: op }))
            }
            reminders={activeReminders}
            formatting={formatting}
            enrichedDataById={enrichedDataById}
            searchQuery={debouncedSearch}
            searchFieldKey={activeSearchFieldKey}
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
        onSaved={async (saved, prev) => {
          if (prev) {
            const beforeData = parseRecordData(prev.data);
            const afterData = parseRecordData(saved.data);
            pushUndo({
              label: "Edit record",
              undo: async () => {
                await updateRecord(saved.id, beforeData);
              },
              redo: async () => {
                await updateRecord(saved.id, afterData);
              },
            });
          } else {
            pushUndo({
              label: "Add record",
              undo: async () => {
                await deleteRecord(saved.id);
              },
              redo: async () => {
                await restoreRecordSnapshot(saved);
              },
            });
          }
          await loadAll();
        }}
      />

      <RecordInspectorDrawer
        record={
          inspectedRecordId
            ? filteredAndSortedRecords.find((r) => r.id === inspectedRecordId) ??
              records.find((r) => r.id === inspectedRecordId) ??
              null
            : null
        }
        fields={fields}
        records={records}
        rules={rules}
        activeReminders={
          inspectedRecordId ? activeReminders.get(inspectedRecordId) ?? [] : []
        }
        positionIndex={
          inspectedRecordId
            ? filteredAndSortedRecords.findIndex(
                (r) => r.id === inspectedRecordId
              )
            : -1
        }
        totalCount={filteredAndSortedRecords.length}
        onPrev={(() => {
          if (!inspectedRecordId) return undefined;
          const idx = filteredAndSortedRecords.findIndex(
            (r) => r.id === inspectedRecordId
          );
          if (idx > 0) {
            return () =>
              setInspectedRecordId(filteredAndSortedRecords[idx - 1].id);
          }
          return undefined;
        })()}
        onNext={(() => {
          if (!inspectedRecordId) return undefined;
          const idx = filteredAndSortedRecords.findIndex(
            (r) => r.id === inspectedRecordId
          );
          if (idx >= 0 && idx < filteredAndSortedRecords.length - 1) {
            return () =>
              setInspectedRecordId(filteredAndSortedRecords[idx + 1].id);
          }
          return undefined;
        })()}
        onDuplicate={(rec) => void handleDuplicateRecord(rec)}
        onToggleArchive={(rec) => void handleToggleArchive(rec)}
        onDelete={(rec) => setConfirmDeleteRecord(rec)}
        onClose={() => setInspectedRecordId(null)}
        onSaved={async (saved, prev) => {
          const beforeData = parseRecordData(prev.data);
          const afterData = parseRecordData(saved.data);
          pushUndo({
            label: "Edit record",
            undo: async () => {
              await updateRecord(saved.id, beforeData);
            },
            redo: async () => {
              await updateRecord(saved.id, afterData);
            },
          });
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

      <RecordInspectorDrawer
        record={
          inspectedRecordId
            ? filteredAndSortedRecords.find((r) => r.id === inspectedRecordId) ??
              records.find((r) => r.id === inspectedRecordId) ??
              null
            : null
        }
        fields={fields}
        records={records}
        rules={rules}
        activeReminders={
          inspectedRecordId ? activeReminders.get(inspectedRecordId) ?? [] : []
        }
        positionIndex={
          inspectedRecordId
            ? filteredAndSortedRecords.findIndex(
                (r) => r.id === inspectedRecordId
              )
            : -1
        }
        totalCount={filteredAndSortedRecords.length}
        onPrev={(() => {
          if (!inspectedRecordId) return undefined;
          const idx = filteredAndSortedRecords.findIndex(
            (r) => r.id === inspectedRecordId
          );
          if (idx > 0) {
            return () =>
              setInspectedRecordId(filteredAndSortedRecords[idx - 1].id);
          }
          return undefined;
        })()}
        onNext={(() => {
          if (!inspectedRecordId) return undefined;
          const idx = filteredAndSortedRecords.findIndex(
            (r) => r.id === inspectedRecordId
          );
          if (idx >= 0 && idx < filteredAndSortedRecords.length - 1) {
            return () =>
              setInspectedRecordId(filteredAndSortedRecords[idx + 1].id);
          }
          return undefined;
        })()}
        onDuplicate={(rec) => void handleDuplicateRecord(rec)}
        onToggleArchive={(rec) => void handleToggleArchive(rec)}
        onDelete={(rec) => setConfirmDeleteRecord(rec)}
        onClose={() => setInspectedRecordId(null)}
        onSaved={async (saved, prev) => {
          const beforeData = parseRecordData(prev.data);
          const afterData = parseRecordData(saved.data);
          pushUndo({
            label: "Edit record",
            undo: async () => {
              await updateRecord(saved.id, beforeData);
            },
            redo: async () => {
              await updateRecord(saved.id, afterData);
            },
          });
          await loadAll();
        }}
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

      <ConfirmDialog
        open={confirmClearFilters}
        title="Clear all filters?"
        description={`This will remove all ${filterGroup.conditions.length} filter ${filterGroup.conditions.length === 1 ? "condition" : "conditions"} from this board.`}
        confirmLabel="Clear all"
        destructive
        onConfirm={() => {
          setFilterGroup(EMPTY_FILTER_GROUP);
          setConfirmClearFilters(false);
        }}
        onCancel={() => setConfirmClearFilters(false)}
      />

      <FindDuplicatesModal
        open={findDuplicatesOpen}
        onClose={() => setFindDuplicatesOpen(false)}
        fields={fields}
        records={records}
        rules={rules}
        onCleaned={async () => {
          setSelectedRecordIds(new Set());
          await loadAll();
        }}
      />

      {(() => {
        const exportData = getExportBundles();
        return (
          <ExportModal
            open={exportTarget !== null}
            onClose={() => setExportTarget(null)}
            defaultFileName={exportData.defaultFileName}
            bundles={exportData.bundles}
            allRecordsBundles={exportData.allRecordsBundles}
            scopeLabel={exportData.scopeLabel}
          />
        );
      })()}
    </div>
  );
}
