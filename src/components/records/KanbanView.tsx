import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Field, RecordData, RecordItem } from "@/types";
import { parseFieldOptions } from "@/lib/fields";
import { parseRecordData } from "@/lib/records";
import { REMINDER_COLORS, reminderBadgeText } from "@/lib/rules/reminders";
import type { ReminderRule } from "@/lib/rules/types";
import type { RecordFormat } from "@/lib/rules/formatting";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Columns3, GripVertical } from "lucide-react";

interface KanbanViewProps {
  fields: Field[];
  records: RecordItem[];
  groupFieldKey: string;
  onChangeGroupField: (fieldKey: string) => void;
  onEdit: (record: RecordItem) => void;
  onMoveRecord: (
    record: RecordItem,
    fieldKey: string,
    nextValue: string
  ) => Promise<boolean>;
  reminders: Map<string, ReminderRule[]>;
  formatting: Map<string, RecordFormat>;
}

interface DragState {
  record: RecordItem;
  sourceCol: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
}

function getCardTitle(
  fields: Field[],
  data: RecordData,
  groupKey: string
): string {
  const candidate =
    fields.find((f) => f.key !== groupKey && data[f.key]) ??
    fields.find((f) => f.key !== groupKey);
  if (!candidate) return "Untitled record";
  const val = data[candidate.key];
  if (val === undefined || val === null || val === "") return "Untitled record";
  return Array.isArray(val) ? val.join(", ") : String(val);
}

function getPreviewFields(
  fields: Field[],
  data: RecordData,
  groupKey: string
): { label: string; value: string }[] {
  const primary =
    fields.find((f) => f.key !== groupKey && data[f.key]) ??
    fields.find((f) => f.key !== groupKey);
  const out: { label: string; value: string }[] = [];
  for (const f of fields) {
    if (f.key === groupKey || f.key === primary?.key) continue;
    const val = data[f.key];
    if (val === undefined || val === null || val === "") continue;
    const text =
      f.type === "checkbox"
        ? val
          ? "Yes"
          : "No"
        : Array.isArray(val)
          ? val.join(", ")
          : String(val);
    if (!text) continue;
    out.push({ label: f.name, value: text });
    if (out.length >= 3) break;
  }
  return out;
}

export function KanbanView({
  fields,
  records,
  groupFieldKey,
  onChangeGroupField,
  onEdit,
  onMoveRecord,
  reminders,
  formatting,
}: KanbanViewProps) {
  const selectFields = useMemo(
    () => fields.filter((f) => f.type === "single_select"),
    [fields]
  );

  const activeField =
    selectFields.find((f) => f.key === groupFieldKey) ?? selectFields[0] ?? null;

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const boardScrollRef = useRef<HTMLDivElement | null>(null);
  const stickyBarRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef(false);
  const [scrollDims, setScrollDims] = useState({ scrollWidth: 0, clientWidth: 0 });
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = dragState;

  const columns = useMemo(() => {
    if (!activeField) return [];
    const choices = parseFieldOptions(activeField.options).choices ?? [];
    const grouped = new Map<string, RecordItem[]>();
    for (const c of choices) grouped.set(c, []);
    grouped.set("", []);

    for (const rec of records) {
      const val = parseRecordData(rec.data)[activeField.key];
      const key = typeof val === "string" && grouped.has(val) ? val : "";
      grouped.get(key)!.push(rec);
    }

    const cols = choices.map((c) => ({
      key: c,
      label: c,
      items: grouped.get(c) ?? [],
    }));
    const uncategorized = grouped.get("") ?? [];
    if (uncategorized.length > 0 || choices.length === 0) {
      cols.push({
        key: "",
        label: "Uncategorized",
        items: uncategorized,
      });
    }
    return cols;
  }, [activeField, records]);

  function detectColumn(x: number, y: number): string | null {
    for (const [key, el] of Object.entries(colRefs.current)) {
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return key;
      }
    }
    return null;
  }

  useEffect(() => {
    if (!dragState || !activeField) return;
    const fieldKey = activeField.key;

    function onPointerMove(e: PointerEvent) {
      const curr = dragRef.current;
      if (!curr) return;
      const active =
        curr.active ||
        Math.hypot(e.clientX - curr.startX, e.clientY - curr.startY) >= 6;
      setDragState({ ...curr, x: e.clientX, y: e.clientY, active });
      if (active) {
        setDragOverCol(detectColumn(e.clientX, e.clientY));
      }
    }

    function onPointerUp(e: PointerEvent) {
      const curr = dragRef.current;
      const targetCol = curr?.active ? detectColumn(e.clientX, e.clientY) : null;
      setDragState(null);
      setDragOverCol(null);

      if (!curr) return;
      if (!curr.active) {
        onEdit(curr.record);
        return;
      }
      if (targetCol !== null && targetCol !== curr.sourceCol) {
        void onMoveRecord(curr.record, fieldKey, targetCol);
      }
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [Boolean(dragState), activeField?.key]);

  useEffect(() => {
    const el = boardScrollRef.current;
    if (!el) return;

    function measure() {
      if (!el) return;
      setScrollDims((prev) =>
        prev.scrollWidth === el.scrollWidth &&
        prev.clientWidth === el.clientWidth
          ? prev
          : { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }
      );
      if (stickyBarRef.current) {
        stickyBarRef.current.scrollLeft = el.scrollLeft;
      }
    }

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [columns.length, activeField?.key]);

  if (!activeField) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-2">
          <Columns3 className="size-8 mx-auto text-muted-foreground/50" />
          <p className="font-medium">No Single Select field for Kanban</p>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Add a Single Select field (such as Status or Stage) in Manage Fields to organize records into Kanban columns.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {selectFields.length > 1 && (
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Group by
          </span>
          <Select
            className="w-48"
            value={activeField.key}
            onValueChange={onChangeGroupField}
            options={selectFields.map((f) => ({ value: f.key, label: f.name }))}
          />
        </div>
      )}

      <div
        ref={boardScrollRef}
        onScroll={() => {
          if (syncingScrollRef.current) return;
          if (boardScrollRef.current && stickyBarRef.current) {
            syncingScrollRef.current = true;
            stickyBarRef.current.scrollLeft = boardScrollRef.current.scrollLeft;
            requestAnimationFrame(() => {
              syncingScrollRef.current = false;
            });
          }
        }}
        className="flex gap-4 overflow-x-auto pb-2 items-start [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {columns.map((col) => {
          const isOver = dragOverCol === col.key;
          return (
            <div
              key={col.key || "__uncategorized"}
              ref={(el) => {
                colRefs.current[col.key] = el;
              }}
              className={`w-72 shrink-0 rounded-2xl border p-3 space-y-3 min-h-[260px] transition-colors ${
                isOver
                  ? "border-primary bg-primary/5"
                  : "border-border bg-muted/25"
              }`}
            >
              <div className="flex items-center justify-between px-1">
                <span className="text-sm font-semibold truncate">
                  {col.label}
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                  {col.items.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {col.items.map((record) => {
                  const data = parseRecordData(record.data);
                  const title = getCardTitle(fields, data, activeField.key);
                  const preview = getPreviewFields(
                    fields,
                    data,
                    activeField.key
                  );
                  const active = reminders.get(record.id) ?? [];
                  const format = formatting.get(record.id);
                  const tint =
                    active.length > 0
                      ? REMINDER_COLORS[active[0].config.color].row
                      : format?.row
                        ? REMINDER_COLORS[format.row].row
                        : "";
                  const isDragging =
                    dragState?.active && dragState.record.id === record.id;

                  return (
                    <Card
                      key={record.id}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        setDragState({
                          record,
                          sourceCol: col.key,
                          startX: e.clientX,
                          startY: e.clientY,
                          x: e.clientX,
                          y: e.clientY,
                          active: false,
                        });
                      }}
                      className={`select-none cursor-grab active:cursor-grabbing transition-all ${tint} ${
                        isDragging
                          ? "opacity-40 scale-[0.98]"
                          : "hover:ring-primary/40"
                      }`}
                    >
                      <CardContent className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium leading-snug line-clamp-2">
                            {title}
                          </p>
                          <GripVertical className="size-3.5 text-muted-foreground/60 shrink-0 mt-0.5" />
                        </div>

                        {preview.length > 0 && (
                          <div className="space-y-1">
                            {preview.map((item) => (
                              <p
                                key={item.label}
                                className="text-xs text-muted-foreground truncate"
                              >
                                <span className="opacity-70">{item.label}: </span>
                                {item.value}
                              </p>
                            ))}
                          </div>
                        )}

                        {active.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {active.map((rule) => (
                              <span
                                key={rule.id}
                                className={`text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded ${REMINDER_COLORS[rule.config.color].badge}`}
                              >
                                {reminderBadgeText(rule)}
                              </span>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {scrollDims.scrollWidth > scrollDims.clientWidth && (
        <div
          ref={stickyBarRef}
          onScroll={() => {
            if (syncingScrollRef.current) return;
            if (stickyBarRef.current && boardScrollRef.current) {
              syncingScrollRef.current = true;
              boardScrollRef.current.scrollLeft = stickyBarRef.current.scrollLeft;
              requestAnimationFrame(() => {
                syncingScrollRef.current = false;
              });
            }
          }}
          className="sticky bottom-0 z-20 -mb-6 md:-mb-8 overflow-x-auto bg-background/90 backdrop-blur-xs py-1"
        >
          <div style={{ width: scrollDims.scrollWidth, height: 1 }} />
        </div>
      )}

      {dragState?.active &&
        createPortal(
          <div
            style={{ left: dragState.x + 12, top: dragState.y + 12 }}
            className="fixed z-[100] pointer-events-none rounded-xl border bg-popover/95 px-3 py-2 shadow-lg backdrop-blur-sm text-sm font-medium text-popover-foreground max-w-60 truncate"
          >
            {getCardTitle(
              fields,
              parseRecordData(dragState.record.data),
              activeField.key
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
