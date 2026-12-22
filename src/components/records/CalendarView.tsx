import { useMemo, useState } from "react";
import type { Field, RecordData, RecordItem } from "@/types";
import { parseRecordData } from "@/lib/records";
import { REMINDER_COLORS } from "@/lib/rules/reminders";
import type { ReminderRule } from "@/lib/rules/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { CalendarDays, ChevronLeft, ChevronRight, Search, X } from "lucide-react";

interface CalendarViewProps {
  fields: Field[];
  records: RecordItem[];
  dateFieldKey: string;
  onChangeDateField: (fieldKey: string) => void;
  onEdit: (record: RecordItem) => void;
  reminders: Map<string, ReminderRule[]>;
}

function toDateKey(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function getRecordLabel(
  fields: Field[],
  data: RecordData,
  dateKey: string
): string {
  const candidate =
    fields.find((f) => f.key !== dateKey && data[f.key]) ??
    fields.find((f) => f.key !== dateKey);
  if (!candidate) return "Record";
  const val = data[candidate.key];
  if (val === undefined || val === null || val === "") return "Record";
  return Array.isArray(val) ? val.join(", ") : String(val);
}

function formatDateKeyLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function getRecordSubLabel(
  fields: Field[],
  data: RecordData,
  dateKey: string
): string | null {
  const primary =
    fields.find((f) => f.key !== dateKey && data[f.key]) ??
    fields.find((f) => f.key !== dateKey);
  const secondary = fields.find(
    (f) => f.key !== dateKey && f.key !== primary?.key && data[f.key]
  );
  if (!secondary) return null;
  const val = data[secondary.key];
  if (val === undefined || val === null || val === "") return null;
  return Array.isArray(val) ? val.join(", ") : String(val);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CalendarView({
  fields,
  records,
  dateFieldKey,
  onChangeDateField,
  onEdit,
  reminders,
}: CalendarViewProps) {
  const dateFields = useMemo(
    () => fields.filter((f) => f.type === "date" || f.type === "datetime"),
    [fields]
  );

  const activeField =
    dateFields.find((f) => f.key === dateFieldKey) ?? dateFields[0] ?? null;

  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [daySearch, setDaySearch] = useState("");

  function openDayModal(dateKey: string) {
    setDaySearch("");
    setSelectedDateKey(dateKey);
  }

  function closeDayModal() {
    setSelectedDateKey(null);
    setDaySearch("");
  }

  const { byDate, undatedCount } = useMemo(() => {
    const map = new Map<string, RecordItem[]>();
    let undated = 0;
    if (!activeField) return { byDate: map, undatedCount: 0 };

    for (const rec of records) {
      const data = parseRecordData(rec.data);
      const dk = toDateKey(data[activeField.key]);
      if (!dk) {
        undated++;
        continue;
      }
      const list = map.get(dk) ?? [];
      list.push(rec);
      map.set(dk, list);
    }
    return { byDate: map, undatedCount: undated };
  }, [activeField, records]);

  if (!activeField) {
    return (
      <Card>
        <CardContent className="py-12 text-center space-y-2">
          <CalendarDays className="size-8 mx-auto text-muted-foreground/50" />
          <p className="font-medium">No Date field for Calendar</p>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Add a Date or Date & Time field in Manage Fields to view records on a monthly calendar.
          </p>
        </CardContent>
      </Card>
    );
  }

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDayOffset = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((firstDayOffset + daysInMonth) / 7) * 7;

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const monthLabel = cursor.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const selectedDayRecords = selectedDateKey
    ? byDate.get(selectedDateKey) ?? []
    : [];
  const filteredDayRecords = useMemo(() => {
    const q = daySearch.trim().toLowerCase();
    if (!q) return selectedDayRecords;
    return selectedDayRecords.filter((rec) => {
      const data = parseRecordData(rec.data);
      return Object.values(data).some((val) => {
        if (val === undefined || val === null) return false;
        const str = Array.isArray(val) ? val.join(" ") : String(val);
        return str.toLowerCase().includes(q);
      });
    });
  }, [selectedDayRecords, daySearch]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            tooltip="Previous month"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const n = new Date();
              setCursor(new Date(n.getFullYear(), n.getMonth(), 1));
            }}
          >
            Today
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            tooltip="Next month"
          >
            <ChevronRight className="size-4" />
          </Button>
          <h2 className="text-base font-semibold ml-2">{monthLabel}</h2>
        </div>

        <div className="flex items-center gap-3">
          {undatedCount > 0 && (
            <span className="text-xs text-muted-foreground">
              {undatedCount} without {activeField.name}
            </span>
          )}
          {dateFields.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Date field
              </span>
              <Select
                className="w-44"
                value={activeField.key}
                onValueChange={onChangeDateField}
                options={dateFields.map((f) => ({
                  value: f.key,
                  label: f.name,
                }))}
              />
            </div>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-border overflow-hidden bg-card">
        <div className="grid grid-cols-7 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
          {WEEKDAYS.map((day) => (
            <div key={day} className="px-3 py-2 text-center">
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y divide-border">
          {Array.from({ length: totalCells }).map((_, idx) => {
            const dayNum = idx - firstDayOffset + 1;
            const inMonth = dayNum >= 1 && dayNum <= daysInMonth;
            const dateKey = inMonth
              ? `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`
              : null;
            const dayRecords = dateKey ? byDate.get(dateKey) ?? [] : [];
            const isToday = dateKey === todayKey;

            return (
              <div
                key={idx}
                className={`min-h-28 p-2 space-y-1.5 ${
                  inMonth ? "bg-card" : "bg-muted/20"
                }`}
              >
                {inMonth && (
                  <div className="flex items-center justify-between">
                    {dayRecords.length > 0 && dateKey ? (
                      <button
                        type="button"
                        onClick={() => openDayModal(dateKey)}
                        title={`View all ${dayRecords.length} record${dayRecords.length === 1 ? "" : "s"}`}
                        className={`text-xs font-medium inline-flex items-center justify-center rounded-full cursor-pointer transition-colors ${
                          isToday
                            ? "size-6 bg-primary text-primary-foreground font-semibold hover:bg-primary/90"
                            : "px-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                        }`}
                      >
                        {dayNum}
                      </button>
                    ) : (
                      <span
                        className={`text-xs font-medium inline-flex items-center justify-center ${
                          isToday
                            ? "size-6 rounded-full bg-primary text-primary-foreground font-semibold"
                            : "text-muted-foreground"
                        }`}
                      >
                        {dayNum}
                      </span>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  {dayRecords.slice(0, 3).map((rec) => {
                    const data = parseRecordData(rec.data);
                    const label = getRecordLabel(fields, data, activeField.key);
                    const active = reminders.get(rec.id) ?? [];
                    const dotColor =
                      active.length > 0
                        ? REMINDER_COLORS[active[0].config.color].dot
                        : "bg-primary";
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => onEdit(rec)}
                        className="w-full flex items-center gap-1.5 rounded-md border border-border/70 bg-background/80 px-1.5 py-1 text-left text-xs hover:border-primary/50 hover:bg-accent/40 transition-colors cursor-pointer"
                      >
                        <span
                          className={`size-1.5 rounded-full shrink-0 ${dotColor}`}
                        />
                        <span className="truncate">{label}</span>
                      </button>
                    );
                  })}
                  {dayRecords.length > 3 && dateKey && (
                    <button
                      type="button"
                      onClick={() => openDayModal(dateKey)}
                      className="w-full text-left text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-accent/40 rounded-md px-1.5 py-0.5 transition-colors cursor-pointer"
                    >
                      +{dayRecords.length - 3} more
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Modal
        open={selectedDateKey !== null}
        onClose={closeDayModal}
      >
        <div className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden flex flex-col max-h-[75vh]">
          <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <h3 className="text-base font-semibold truncate">
                {selectedDateKey ? formatDateKeyLabel(selectedDateKey) : ""}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {daySearch.trim()
                  ? `${filteredDayRecords.length} of ${selectedDayRecords.length} record${selectedDayRecords.length === 1 ? "" : "s"}`
                  : `${selectedDayRecords.length} record${selectedDayRecords.length === 1 ? "" : "s"}`}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={closeDayModal}
              tooltip="Close"
            >
              <X className="size-4" />
            </Button>
          </div>

          <div className="px-3 pt-3 pb-1">
            <div className="relative">
              <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={daySearch}
                onChange={(e) => setDaySearch(e.target.value)}
                placeholder="Search records..."
                disableHistory
                className="pl-8 pr-8 h-9 text-sm"
              />
              {daySearch && (
                <button
                  type="button"
                  onClick={() => setDaySearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="overflow-y-auto p-3 space-y-1.5">
            {filteredDayRecords.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No matching records.
              </p>
            ) : (
              filteredDayRecords.map((rec) => {
                const data = parseRecordData(rec.data);
                const label = getRecordLabel(fields, data, activeField.key);
                const subLabel = getRecordSubLabel(fields, data, activeField.key);
                const active = reminders.get(rec.id) ?? [];
                const dotColor =
                  active.length > 0
                    ? REMINDER_COLORS[active[0].config.color].dot
                    : "bg-primary";
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      closeDayModal();
                      onEdit(rec);
                    }}
                    className="w-full flex items-center gap-2.5 rounded-lg border border-border/70 bg-background/80 px-3 py-2 text-left hover:border-primary/50 hover:bg-accent/40 transition-colors cursor-pointer"
                  >
                    <span
                      className={`size-2 rounded-full shrink-0 ${dotColor}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{label}</p>
                      {subLabel && (
                        <p className="text-xs text-muted-foreground truncate">
                          {subLabel}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
