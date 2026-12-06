import { useMemo, useState } from "react";
import type { Field, RecordData, RecordItem } from "@/types";
import { parseRecordData } from "@/lib/records";
import { REMINDER_COLORS } from "@/lib/rules/reminders";
import type { ReminderRule } from "@/lib/rules/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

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
                    <span
                      className={`text-xs font-medium inline-flex items-center justify-center ${
                        isToday
                          ? "size-6 rounded-full bg-primary text-primary-foreground font-semibold"
                          : "text-muted-foreground"
                      }`}
                    >
                      {dayNum}
                    </span>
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
                  {dayRecords.length > 3 && (
                    <p className="text-[11px] text-muted-foreground px-1">
                      +{dayRecords.length - 3} more
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
