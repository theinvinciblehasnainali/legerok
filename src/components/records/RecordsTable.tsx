import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Field, FieldValue, RecordData, RecordItem } from "@/types";
import type { SummaryOp } from "@/lib/boards";
import { parseFieldOptions } from "@/lib/fields";
import { enrichRecordDataWithFormulas, hasFormula } from "@/lib/formula";
import { parseRecordData } from "@/lib/records";
import { computeFormLogic } from "@/lib/rules/formRules";
import { REMINDER_COLORS, reminderBadgeText } from "@/lib/rules/reminders";
import type { AnyRule, ReminderRule } from "@/lib/rules/types";
import type { RecordFormat } from "@/lib/rules/formatting";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  MoreHorizontal,
  PanelRightOpen,
  Pencil,
  Trash2,
  X,
} from "lucide-react";

export interface SortState {
  fieldKey: string;
  direction: "asc" | "desc";
}

interface RecordsTableProps {
  boardId: string;
  fields: Field[];
  records: RecordItem[];
  rules?: AnyRule[];
  sort: SortState | null;
  onToggleSort: (fieldKey: string) => void;
  onEdit: (record: RecordItem) => void;
  onInspect?: (record: RecordItem) => void;
  inspectedRecordId?: string | null;
  focusedRecordId?: string | null;
  onDelete: (record: RecordItem) => void;
  onDuplicate?: (record: RecordItem) => void;
  onToggleArchive?: (record: RecordItem) => void;
  onInlineSave?: (
    record: RecordItem,
    fieldKey: string,
    value: FieldValue
  ) => Promise<boolean>;
  selectedIds?: Set<string>;
  onToggleSelect?: (recordId: string) => void;
  onToggleSelectAll?: () => void;
  columnSummaries?: Record<string, SummaryOp>;
  onChangeColumnSummary?: (fieldKey: string, op: SummaryOp) => void;
  /** record id -> reminders currently active for that record. */
  reminders: Map<string, ReminderRule[]>;
  /** record id -> conditional formatting for that record. */
  formatting: Map<string, RecordFormat>;
  /** Optional pre-parsed & formula-enriched row data keyed by record id. */
  enrichedDataById?: Map<string, RecordData>;
  /** Active search query used to highlight matched substrings in visible cells. */
  searchQuery?: string;
  /** Optional field key limiting highlight (and search) to a single column. */
  searchFieldKey?: string;
}

const VIRTUALIZE_THRESHOLD = 100;
const ROW_HEIGHT_ESTIMATE = 48;
const VIRTUALIZE_OVERSCAN = 10;

const COL_WIDTHS_PREFIX = "legerok:col-widths:v1:";

function readColWidths(boardId: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(`${COL_WIDTHS_PREFIX}${boardId}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveColWidths(boardId: string, widths: Record<string, number>): void {
  try {
    localStorage.setItem(
      `${COL_WIDTHS_PREFIX}${boardId}`,
      JSON.stringify(widths)
    );
  } catch {
    // ignore storage errors
  }
}

function ReminderBadges({ rules }: { rules: ReminderRule[] }) {
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {rules.map((rule) => (
        <Tooltip
          key={rule.id}
          content={rule.name}
          side="top"
          className="inline-flex"
        >
          <span
            className={`text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded ${REMINDER_COLORS[rule.config.color].badge}`}
          >
            {reminderBadgeText(rule)}
          </span>
        </Tooltip>
      ))}
    </div>
  );
}

function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query) return text;
  const lowerText = text.toLowerCase();
  let matchIdx = lowerText.indexOf(query);
  if (matchIdx === -1) return text;

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  while (matchIdx !== -1) {
    if (matchIdx > cursor) {
      parts.push(text.slice(cursor, matchIdx));
    }
    parts.push(
      <mark
        key={key++}
        className="rounded-xs bg-primary/25 text-foreground px-0.5"
      >
        {text.slice(matchIdx, matchIdx + query.length)}
      </mark>
    );
    cursor = matchIdx + query.length;
    matchIdx = lowerText.indexOf(query, cursor);
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return parts;
}

function renderReadOnlyCell(field: Field, data: RecordData, query: string) {
  const val = data[field.key];
  if (val === undefined || val === null || val === "") {
    return <span className="text-muted-foreground/50">—</span>;
  }

  if (field.type === "checkbox") {
    return (
      <span
        className={`inline-flex px-2 py-0.5 rounded-full text-xs ${
          val ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
        }`}
      >
        {val ? "Yes" : "No"}
      </span>
    );
  }

  if (field.type === "single_select") {
    return (
      <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs bg-secondary text-secondary-foreground font-medium">
        {highlightMatch(String(val), query)}
      </span>
    );
  }

  if (field.type === "multi_select") {
    const arr = Array.isArray(val) ? val : [String(val)];
    if (arr.length === 0)
      return <span className="text-muted-foreground/50">—</span>;
    return (
      <div className="flex flex-wrap gap-1">
        {arr.map((tag) => (
          <span
            key={tag}
            className="inline-flex px-2 py-0.5 rounded-full text-xs bg-secondary text-secondary-foreground"
          >
            {highlightMatch(tag, query)}
          </span>
        ))}
      </div>
    );
  }

  if (field.type === "email") {
    return (
      <a
        href={`mailto:${String(val)}`}
        onClick={(e) => e.stopPropagation()}
        className="text-primary underline underline-offset-2 truncate max-w-[220px] inline-block"
      >
        {highlightMatch(String(val), query)}
      </a>
    );
  }

  if (field.type === "url") {
    return (
      <a
        href={String(val)}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="text-primary underline underline-offset-2 truncate max-w-[220px] inline-block"
      >
        {highlightMatch(String(val), query)}
      </a>
    );
  }

  if (hasFormula(field)) {
    if (typeof val === "boolean") {
      return (
        <span
          className={`inline-flex px-2 py-0.5 rounded-full text-xs ${
            val ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
          }`}
        >
          {val ? "Yes" : "No"}
        </span>
      );
    }
    if (typeof val === "string" && val.startsWith("#ERR:")) {
      return (
        <span className="text-xs font-mono text-destructive">
          {highlightMatch(val, query)}
        </span>
      );
    }
    if (typeof val === "number" && !Number.isNaN(val)) {
      const decimals = parseFieldOptions(field.options).decimals;
      const formatted =
        decimals !== undefined
          ? val.toLocaleString(undefined, {
              minimumFractionDigits: decimals,
              maximumFractionDigits: decimals,
            })
          : val.toLocaleString(undefined, { maximumFractionDigits: 5 });
      return (
        <span className="line-clamp-2 max-w-[260px] break-words font-mono text-xs tabular-nums">
          {highlightMatch(formatted, query)}
        </span>
      );
    }
    return (
      <span className="line-clamp-2 max-w-[260px] break-words font-mono text-xs">
        {highlightMatch(String(val), query)}
      </span>
    );
  }

  if (field.type === "number" && typeof val === "number" && !Number.isNaN(val)) {
    const decimals = parseFieldOptions(field.options).decimals;
    const formatted =
      decimals !== undefined
        ? val.toLocaleString(undefined, {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : val.toLocaleString(undefined, { maximumFractionDigits: 5 });
    return (
      <span className="line-clamp-2 max-w-[260px] break-words tabular-nums">
        {highlightMatch(formatted, query)}
      </span>
    );
  }

  return (
    <span className="line-clamp-2 max-w-[260px] break-words">
      {highlightMatch(String(val), query)}
    </span>
  );
}

function formatSummaryNumber(n: number, decimals?: number): string {
  const maxDigits = decimals ?? 5;
  return Number.isInteger(n) && decimals === undefined
    ? n.toLocaleString()
    : n.toLocaleString(undefined, { maximumFractionDigits: maxDigits });
}

function computeSummaryValue(
  fields: Field[],
  field: Field,
  records: RecordItem[],
  op: SummaryOp,
  enrichedDataById?: Map<string, RecordData>
): string {
  if (op === "none") return "";
  if (op === "count") return `${records.length}`;

  let filled = 0;
  const nums: number[] = [];
  for (const r of records) {
    const rowData =
      enrichedDataById?.get(r.id) ??
      enrichRecordDataWithFormulas(fields, parseRecordData(r.data));
    const val = rowData[field.key];
    const isEmpty =
      val === undefined ||
      val === null ||
      val === "" ||
      (Array.isArray(val) && val.length === 0);
    if (!isEmpty) {
      filled++;
      if (typeof val === "number" && !Number.isNaN(val)) {
        nums.push(val);
      }
    }
  }

  if (op === "filled") return `${filled}`;
  if (op === "empty") return `${records.length - filled}`;
  if (nums.length === 0) return "—";
  const decimals = parseFieldOptions(field.options).decimals;
  if (op === "sum") return formatSummaryNumber(nums.reduce((a, b) => a + b, 0), decimals);
  if (op === "avg")
    return formatSummaryNumber(nums.reduce((a, b) => a + b, 0) / nums.length, decimals);
  if (op === "min") return formatSummaryNumber(Math.min(...nums), decimals);
  if (op === "max") return formatSummaryNumber(Math.max(...nums), decimals);
  return "";
}

export function RecordsTable({
  boardId,
  fields,
  records,
  rules = [],
  sort,
  onToggleSort,
  onEdit,
  onInspect,
  inspectedRecordId,
  focusedRecordId,
  onDelete,
  onDuplicate,
  onToggleArchive,
  onInlineSave,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  columnSummaries = {},
  onChangeColumnSummary,
  reminders,
  formatting,
  enrichedDataById,
  searchQuery = "",
  searchFieldKey = "",
}: RecordsTableProps) {
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const [colWidths, setColWidths] = useState<Record<string, number>>(() =>
    readColWidths(boardId)
  );
  const [editingCell, setEditingCell] = useState<{
    recordId: string;
    fieldKey: string;
  } | null>(null);
  const [draftValue, setDraftValue] = useState<FieldValue>("");
  const [savingCell, setSavingCell] = useState(false);
  const [rowMenu, setRowMenu] = useState<{
    record: RecordItem;
    x: number;
    y: number;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const resizingRef = useRef<{
    fieldKey: string;
    startX: number;
    startWidth: number;
  } | null>(null);
  const skipBlurCommitRef = useRef(false);
  const [visibleRange, setVisibleRange] = useState<{
    start: number;
    end: number;
  }>({ start: 0, end: 60 });

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    function updateRange() {
      const el = scrollContainerRef.current;
      if (!el) return;
      const height = el.clientHeight || 600;
      const top = el.scrollTop;
      const nextStart = Math.max(
        0,
        Math.floor(top / ROW_HEIGHT_ESTIMATE) - VIRTUALIZE_OVERSCAN
      );
      const nextEnd = Math.min(
        records.length,
        Math.ceil((top + height) / ROW_HEIGHT_ESTIMATE) + VIRTUALIZE_OVERSCAN
      );
      setVisibleRange((prev) =>
        prev.start === nextStart && prev.end === nextEnd
          ? prev
          : { start: nextStart, end: nextEnd }
      );
    }

    updateRange();
    container.addEventListener("scroll", updateRange, { passive: true });
    const ro = new ResizeObserver(updateRange);
    ro.observe(container);
    return () => {
      container.removeEventListener("scroll", updateRange);
      ro.disconnect();
    };
  }, [records.length]);

  useEffect(() => {
    if (!focusedRecordId || records.length <= VIRTUALIZE_THRESHOLD) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const idx = records.findIndex((r) => r.id === focusedRecordId);
    if (idx < 0) return;
    const rowTop = idx * ROW_HEIGHT_ESTIMATE;
    const rowBottom = rowTop + ROW_HEIGHT_ESTIMATE;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight - 88;
    if (rowTop < viewTop) {
      container.scrollTop = Math.max(0, rowTop - 40);
    } else if (rowBottom > viewBottom) {
      container.scrollTop = Math.max(0, rowBottom - container.clientHeight + 88);
    }
  }, [focusedRecordId, records]);

  const computedSummaries = useMemo(() => {
    const result: Record<string, string> = {};
    if (!onChangeColumnSummary || records.length === 0) return result;
    for (const field of fields) {
      const op: SummaryOp = columnSummaries[field.key] ?? "none";
      if (op === "none") continue;
      result[field.key] = computeSummaryValue(
        fields,
        field,
        records,
        op,
        enrichedDataById
      );
    }
    return result;
  }, [fields, records, columnSummaries, onChangeColumnSummary, enrichedDataById]);

  useEffect(() => {
    setColWidths(readColWidths(boardId));
    setEditingCell(null);
    setRowMenu(null);
  }, [boardId]);

  useEffect(() => {
    if (!rowMenu) return;
    function onPointerDown(e: MouseEvent) {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setRowMenu(null);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setRowMenu(null);
    }
    function onScroll() {
      setRowMenu(null);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [rowMenu]);

  function openMenuAt(record: RecordItem, clientX: number, clientY: number) {
    const menuW = 192;
    const menuH = 176;
    const x = Math.min(clientX, window.innerWidth - menuW - 8);
    const y = Math.min(clientY, window.innerHeight - menuH - 8);
    setRowMenu({ record, x: Math.max(8, x), y: Math.max(8, y) });
  }

  function startResize(
    e: React.PointerEvent<HTMLDivElement>,
    fieldKey: string
  ) {
    e.preventDefault();
    e.stopPropagation();
    const th = e.currentTarget.closest("th");
    const startWidth = colWidths[fieldKey] ?? th?.getBoundingClientRect().width ?? 160;
    resizingRef.current = { fieldKey, startX: e.clientX, startWidth };

    function onMove(ev: PointerEvent) {
      const curr = resizingRef.current;
      if (!curr) return;
      const nextWidth = Math.max(
        100,
        Math.min(600, Math.round(curr.startWidth + (ev.clientX - curr.startX)))
      );
      setColWidths((prev) => ({ ...prev, [curr.fieldKey]: nextWidth }));
    }

    function onUp() {
      resizingRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setColWidths((latest) => {
        saveColWidths(boardId, latest);
        return latest;
      });
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function beginEdit(record: RecordItem, field: Field, currentVal: FieldValue) {
    if (!onInlineSave || savingCell) return;
    if (field.type === "checkbox") return;
    setEditingCell({ recordId: record.id, fieldKey: field.key });
    if (field.type === "multi_select") {
      setDraftValue(Array.isArray(currentVal) ? currentVal : []);
    } else if (currentVal === null || currentVal === undefined) {
      setDraftValue("");
    } else {
      setDraftValue(currentVal);
    }
  }

  function cancelEdit() {
    skipBlurCommitRef.current = true;
    setEditingCell(null);
  }

  async function commitEdit(
    record: RecordItem,
    field: Field,
    valueOverride?: FieldValue,
    advanceDir?: 1 | -1
  ) {
    if (!onInlineSave || savingCell) return;
    const raw = valueOverride !== undefined ? valueOverride : draftValue;
    let normalized: FieldValue = raw;
    if (field.type === "number") {
      if (raw === "" || raw === null || raw === undefined) {
        normalized = null;
      } else {
        const num = Number(raw);
        if (Number.isNaN(num)) {
          normalized = null;
        } else {
          const decimals = parseFieldOptions(field.options).decimals;
          normalized =
            decimals !== undefined ? Number(num.toFixed(decimals)) : num;
        }
      }
    }

    setSavingCell(true);
    try {
      const ok = await onInlineSave(record, field.key, normalized);
      if (ok) {
        setEditingCell(null);
        if (advanceDir) {
          const data = parseRecordData(record.data);
          const logic = computeFormLogic(rules, fields, data, record);
          const editable = fields.filter(
            (f) =>
              f.type !== "checkbox" &&
              !hasFormula(f) &&
              !logic.hidden.has(f.key)
          );
          const idx = editable.findIndex((f) => f.key === field.key);
          const nextField = editable[idx + advanceDir];
          if (nextField) {
            beginEdit(record, nextField, data[nextField.key] ?? "");
          }
        }
      }
    } finally {
      setSavingCell(false);
    }
  }

  function renderInlineEditor(record: RecordItem, field: Field) {
    const options = parseFieldOptions(field.options);

    if (field.type === "long_text") {
      return (
        <textarea
          autoFocus
          rows={3}
          value={String(draftValue ?? "")}
          onChange={(e) => setDraftValue(e.target.value)}
          onBlur={() => {
            if (skipBlurCommitRef.current) {
              skipBlurCommitRef.current = false;
              return;
            }
            void commitEdit(record, field);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              cancelEdit();
            } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void commitEdit(record, field);
            }
          }}
          className="w-full min-w-[180px] rounded-md border border-primary bg-background px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
        />
      );
    }

    if (field.type === "single_select") {
      const selectOptions = [
        { value: "", label: "—" },
        ...(options.choices ?? []).map((choice) => ({
          value: choice,
          label: choice,
        })),
      ];
      return (
        <div
          className="flex items-center gap-1 min-w-[160px]"
          onClick={(e) => e.stopPropagation()}
        >
          <Select
            value={String(draftValue ?? "")}
            onValueChange={(val) => {
              setDraftValue(val);
              void commitEdit(record, field, val);
            }}
            options={selectOptions}
            className="h-8 text-xs flex-1"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={cancelEdit}
            tooltip="Cancel"
          >
            <X className="size-3" />
          </Button>
        </div>
      );
    }

    if (field.type === "multi_select") {
      const selectedList = Array.isArray(draftValue) ? draftValue : [];
      const choices = options.choices ?? [];
      return (
        <div
          className="min-w-[180px] rounded-lg border border-primary/50 bg-popover p-2 shadow-md space-y-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          {choices.length === 0 ? (
            <p className="text-xs text-muted-foreground">No choices defined</p>
          ) : (
            <div className="max-h-36 overflow-y-auto space-y-1">
              {choices.map((choice) => {
                const checked = selectedList.includes(choice);
                return (
                  <label
                    key={choice}
                    className="flex items-center gap-2 text-xs cursor-pointer hover:bg-accent/50 rounded px-1 py-0.5"
                  >
                    <Checkbox
                      size="sm"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? selectedList.filter((c) => c !== choice)
                          : [...selectedList, choice];
                        setDraftValue(next);
                      }}
                    />
                    <span className="truncate">{choice}</span>
                  </label>
                );
              })}
            </div>
          )}
          <div className="flex items-center justify-end gap-1 pt-1 border-t border-border">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={cancelEdit}
              tooltip="Cancel"
            >
              <X className="size-3" />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              disabled={savingCell}
              onClick={() => void commitEdit(record, field, selectedList)}
              tooltip="Save"
            >
              <Check className="size-3" />
            </Button>
          </div>
        </div>
      );
    }

    const inputType =
      field.type === "number"
        ? "number"
        : field.type === "date"
          ? "date"
          : field.type === "datetime"
            ? "datetime-local"
            : field.type === "email"
              ? "email"
              : field.type === "url"
                ? "url"
                : "text";

    return (
      <Input
        autoFocus
        type={inputType}
        step={
          field.type === "number"
            ? options.decimals === 0
              ? "1"
              : "any"
            : undefined
        }
        value={String(draftValue ?? "")}
        onChange={(e) => setDraftValue(e.target.value)}
        onBlur={() => {
          if (skipBlurCommitRef.current) {
            skipBlurCommitRef.current = false;
            return;
          }
          void commitEdit(record, field);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            cancelEdit();
          } else if (e.key === "Enter") {
            e.preventDefault();
            skipBlurCommitRef.current = true;
            void commitEdit(record, field);
          } else if (e.key === "Tab") {
            e.preventDefault();
            skipBlurCommitRef.current = true;
            void commitEdit(
              record,
              field,
              undefined,
              e.shiftKey ? -1 : 1
            );
          }
        }}
        className="h-8 text-xs min-w-[120px]"
      />
    );
  }

  const hasSelection = Boolean(selectedIds && onToggleSelect && onToggleSelectAll);
  const allVisibleSelected =
    hasSelection &&
    records.length > 0 &&
    records.every((r) => selectedIds!.has(r.id));

  const isVirtualized = records.length > VIRTUALIZE_THRESHOLD;
  const startIdx = isVirtualized
    ? Math.min(visibleRange.start, Math.max(0, records.length - 1))
    : 0;
  const endIdx = isVirtualized
    ? Math.min(records.length, Math.max(visibleRange.end, startIdx + 1))
    : records.length;
  const renderedRecords = isVirtualized
    ? records.slice(startIdx, endIdx)
    : records;
  const topSpacerHeight = isVirtualized ? startIdx * ROW_HEIGHT_ESTIMATE : 0;
  const bottomSpacerHeight = isVirtualized
    ? Math.max(0, records.length - endIdx) * ROW_HEIGHT_ESTIMATE
    : 0;
  const totalColSpan = fields.length + (hasSelection ? 1 : 0) + 1;

  return (
    <div className="border rounded-2xl overflow-hidden bg-card">
      <div
        ref={scrollContainerRef}
        className="overflow-auto max-h-[calc(100vh-280px)]"
      >
        <table className="w-full text-sm text-left border-collapse">
          <thead className="sticky top-0 z-20 bg-muted border-b text-xs uppercase text-muted-foreground">
            <tr>
              {hasSelection && (
                <th className="w-11 px-3 py-3 text-center">
                  <Checkbox
                    aria-label="Select all visible records"
                    checked={allVisibleSelected}
                    onChange={onToggleSelectAll}
                  />
                </th>
              )}
              {fields.map((field) => {
                const isSorted = sort?.fieldKey === field.key;
                const width = colWidths[field.key];
                return (
                  <th
                    key={field.id}
                    style={
                      width
                        ? { width, minWidth: width, maxWidth: width }
                        : undefined
                    }
                    className="relative px-4 py-3 font-medium whitespace-nowrap select-none group"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleSort(field.key)}
                      className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors max-w-full"
                    >
                      <span className="truncate">{field.name}</span>
                      {isSorted ? (
                        sort.direction === "asc" ? (
                          <ArrowUp className="size-3.5 text-primary shrink-0" />
                        ) : (
                          <ArrowDown className="size-3.5 text-primary shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3.5 opacity-40 shrink-0" />
                      )}
                    </button>
                    <div
                      onPointerDown={(e) => startResize(e, field.key)}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute top-1.5 bottom-1.5 right-0 w-1.5 cursor-col-resize rounded-full hover:bg-primary/50 active:bg-primary transition-colors"
                    />
                  </th>
                );
              })}
              <th className="sticky right-0 z-30 bg-muted border-l border-border/60 px-3 py-3 text-center font-medium w-12">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {topSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={totalColSpan}
                  style={{ height: topSpacerHeight, padding: 0, border: 0 }}
                />
              </tr>
            )}
            {renderedRecords.map((record) => {
              const data =
                enrichedDataById?.get(record.id) ??
                enrichRecordDataWithFormulas(
                  fields,
                  parseRecordData(record.data)
                );
              const formLogic = computeFormLogic(rules, fields, data, record);
              const active = reminders.get(record.id) ?? [];
              const format = formatting.get(record.id);
              const isSelected = Boolean(selectedIds?.has(record.id));
              const isInspected = inspectedRecordId === record.id;
              const isFocused = focusedRecordId === record.id;
              // Reminders take visual priority over plain row formatting.
              const rowTint =
                isSelected || isInspected || isFocused
                  ? "bg-primary/5"
                : active.length > 0
                  ? REMINDER_COLORS[active[0].config.color].row
                  : format?.row
                    ? REMINDER_COLORS[format.row].row
                    : "";
              const firstKey = fields[0]?.key;
              return (
                <tr
                  key={record.id}
                  onContextMenu={(e) => {
                    const target = e.target as HTMLElement | null;
                    if (target?.closest("input, textarea, select, a")) return;
                    e.preventDefault();
                    openMenuAt(record, e.clientX, e.clientY);
                  }}
                  className={`hover:bg-muted/30 transition-colors ${rowTint} ${
                    isFocused ? "ring-1 ring-inset ring-primary/40" : ""
                  }`}
                >
                  {hasSelection && (
                    <td className="w-11 px-3 py-3 align-top text-center">
                      <Checkbox
                        aria-label="Select record"
                        checked={isSelected}
                        onChange={() => onToggleSelect!(record.id)}
                      />
                    </td>
                  )}
                  {fields.map((field) => {
                    const isHidden = formLogic.hidden.has(field.key);
                    const isEditing =
                      editingCell?.recordId === record.id &&
                      editingCell.fieldKey === field.key;
                    const width = colWidths[field.key];
                    const badges = active.filter(
                      (r) =>
                        (r.config.targetField ?? firstKey) === field.key ||
                        // Target field was deleted: fall back to first column.
                        (field.key === firstKey &&
                          r.config.targetField !== null &&
                          !fields.some((f) => f.key === r.config.targetField))
                    );
                    const cellColor = format?.cells.get(field.key);
                    const canInlineEdit =
                      Boolean(onInlineSave) &&
                      !isHidden &&
                      !hasFormula(field);

                    return (
                      <td
                        key={field.id}
                        tabIndex={
                          canInlineEdit && field.type !== "checkbox"
                            ? 0
                            : undefined
                        }
                        style={
                          width
                            ? { width, minWidth: width, maxWidth: width }
                            : undefined
                        }
                        onDoubleClick={() => {
                          if (canInlineEdit) {
                            beginEdit(record, field, data[field.key]);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (
                            !isEditing &&
                            canInlineEdit &&
                            field.type !== "checkbox" &&
                            e.key === "Enter" &&
                            e.target === e.currentTarget
                          ) {
                            e.preventDefault();
                            beginEdit(record, field, data[field.key]);
                          }
                        }}
                        className={`px-4 py-3 align-top focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/60 ${
                          canInlineEdit && field.type !== "checkbox"
                            ? "cursor-text"
                            : ""
                        } ${cellColor ? REMINDER_COLORS[cellColor].badge : ""}`}
                      >
                        {isHidden ? (
                          <span className="text-xs italic text-muted-foreground/50">
                            Hidden
                          </span>
                        ) : isEditing ? (
                          renderInlineEditor(record, field)
                        ) : field.type === "checkbox" && canInlineEdit ? (
                          <div className="pt-0.5">
                            <Checkbox
                              checked={Boolean(data[field.key])}
                              onChange={(e) =>
                                void onInlineSave?.(
                                  record,
                                  field.key,
                                  e.target.checked
                                )
                              }
                            />
                          </div>
                        ) : (
                          renderReadOnlyCell(
                            field,
                            data,
                            normalizedSearch &&
                              (!searchFieldKey || searchFieldKey === field.key)
                              ? normalizedSearch
                              : ""
                          )
                        )}
                        {badges.length > 0 && <ReminderBadges rules={badges} />}
                      </td>
                    );
                  })}
                  <td className="sticky right-0 z-10 bg-card border-l border-border/60 px-2 py-2.5 text-center whitespace-nowrap">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Row actions"
                      aria-expanded={rowMenu?.record.id === record.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (rowMenu?.record.id === record.id) {
                          setRowMenu(null);
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        openMenuAt(record, rect.right - 192, rect.bottom + 4);
                      }}
                      tooltip="Actions"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </td>
                </tr>
              );
            })}
            {bottomSpacerHeight > 0 && (
              <tr aria-hidden="true">
                <td
                  colSpan={totalColSpan}
                  style={{ height: bottomSpacerHeight, padding: 0, border: 0 }}
                />
              </tr>
            )}
          </tbody>
          {onChangeColumnSummary && records.length > 0 && (
            <tfoot className="sticky bottom-0 z-20 bg-muted border-t text-xs">
              <tr>
                {hasSelection && (
                  <td className="w-11 px-2 py-2 text-center text-muted-foreground font-semibold">
                    <Tooltip
                      content={`Summary (${records.length} visible ${records.length === 1 ? "row" : "rows"})`}
                      side="top"
                    >
                      <span className="cursor-help">Σ</span>
                    </Tooltip>
                  </td>
                )}
                {fields.map((field) => {
                  const op: SummaryOp = columnSummaries[field.key] ?? "none";
                  const summaryOptions: { value: SummaryOp; label: string }[] = [
                    { value: "none", label: "None" },
                    { value: "count", label: "Count" },
                    { value: "filled", label: "Filled" },
                    { value: "empty", label: "Empty" },
                    ...(field.type === "number" || hasFormula(field)
                      ? ([
                          { value: "sum", label: "Sum" },
                          { value: "avg", label: "Avg" },
                          { value: "min", label: "Min" },
                          { value: "max", label: "Max" },
                        ] as { value: SummaryOp; label: string }[])
                      : []),
                  ];
                  const computed = computedSummaries[field.key] ?? "";
                  return (
                    <td key={field.id} className="px-4 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <Select
                          value={op}
                          onValueChange={(next) =>
                            onChangeColumnSummary(field.key, next as SummaryOp)
                          }
                          options={summaryOptions}
                          className="h-7 text-[11px] w-24"
                        />
                        {op !== "none" && (
                          <span className="font-semibold text-foreground">
                            {computed}
                          </span>
                        )}
                      </div>
                    </td>
                  );
                })}
                <td className="sticky right-0 z-30 bg-muted border-l border-border/60 px-2 py-2" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {rowMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={{ left: rowMenu.x, top: rowMenu.y }}
            className="fixed z-50 w-48 rounded-xl border border-border bg-popover p-1.5 shadow-lg text-sm text-popover-foreground"
          >
            {onInspect && (
              <button
                type="button"
                onClick={() => {
                  const rec = rowMenu.record;
                  setRowMenu(null);
                  onInspect(rec);
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-accent hover:text-accent-foreground transition-colors"
              >
                <PanelRightOpen className="size-3.5 text-muted-foreground" />
                <span>Inspect record</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const rec = rowMenu.record;
                setRowMenu(null);
                onEdit(rec);
              }}
              className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-accent hover:text-accent-foreground transition-colors"
            >
              <Pencil className="size-3.5 text-muted-foreground" />
              <span>Edit record</span>
            </button>
            {onDuplicate && (
              <button
                type="button"
                onClick={() => {
                  const rec = rowMenu.record;
                  setRowMenu(null);
                  onDuplicate(rec);
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-accent hover:text-accent-foreground transition-colors"
              >
                <Copy className="size-3.5 text-muted-foreground" />
                <span>Duplicate</span>
              </button>
            )}
            {onToggleArchive && (
              <button
                type="button"
                onClick={() => {
                  const rec = rowMenu.record;
                  setRowMenu(null);
                  onToggleArchive(rec);
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-accent hover:text-accent-foreground transition-colors"
              >
                {rowMenu.record.archived_at ? (
                  <>
                    <ArchiveRestore className="size-3.5 text-muted-foreground" />
                    <span>Unarchive</span>
                  </>
                ) : (
                  <>
                    <Archive className="size-3.5 text-muted-foreground" />
                    <span>Archive</span>
                  </>
                )}
              </button>
            )}
            <div className="my-1 border-t border-border" />
            <button
              type="button"
              onClick={() => {
                const rec = rowMenu.record;
                setRowMenu(null);
                onDelete(rec);
              }}
              className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Trash2 className="size-3.5" />
              <span>Delete</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
}
