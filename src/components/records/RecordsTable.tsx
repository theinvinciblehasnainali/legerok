import type { Field, RecordData, RecordItem } from "@/types";
import { parseRecordData } from "@/lib/records";
import { REMINDER_COLORS, reminderBadgeText } from "@/lib/rules/reminders";
import type { ReminderRule } from "@/lib/rules/types";
import type { RecordFormat } from "@/lib/rules/formatting";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Pencil,
  Trash2,
} from "lucide-react";

export interface SortState {
  fieldKey: string;
  direction: "asc" | "desc";
}

interface RecordsTableProps {
  fields: Field[];
  records: RecordItem[];
  sort: SortState | null;
  onToggleSort: (fieldKey: string) => void;
  onEdit: (record: RecordItem) => void;
  onDelete: (record: RecordItem) => void;
  onToggleArchive?: (record: RecordItem) => void;
  /** record id -> reminders currently active for that record. */
  reminders: Map<string, ReminderRule[]>;
  /** record id -> conditional formatting for that record. */
  formatting: Map<string, RecordFormat>;
}

function ReminderBadges({ rules }: { rules: ReminderRule[] }) {
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {rules.map((rule) => (
        <Tooltip key={rule.id} content={rule.name} side="top" className="inline-flex">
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

function renderCell(field: Field, data: RecordData) {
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
        {String(val)}
      </span>
    );
  }

  if (field.type === "multi_select") {
    const arr = Array.isArray(val) ? val : [String(val)];
    if (arr.length === 0) return <span className="text-muted-foreground/50">—</span>;
    return (
      <div className="flex flex-wrap gap-1">
        {arr.map((tag) => (
          <span
            key={tag}
            className="inline-flex px-2 py-0.5 rounded-full text-xs bg-secondary text-secondary-foreground"
          >
            {tag}
          </span>
        ))}
      </div>
    );
  }

  if (field.type === "email") {
    return (
      <a
        href={`mailto:${String(val)}`}
        className="text-primary underline underline-offset-2 truncate max-w-[220px] inline-block"
      >
        {String(val)}
      </a>
    );
  }

  if (field.type === "url") {
    return (
      <a
        href={String(val)}
        target="_blank"
        rel="noreferrer"
        className="text-primary underline underline-offset-2 truncate max-w-[220px] inline-block"
      >
        {String(val)}
      </a>
    );
  }

  return (
    <span className="line-clamp-2 max-w-[260px] break-words">
      {String(val)}
    </span>
  );
}

export function RecordsTable({
  fields,
  records,
  sort,
  onToggleSort,
  onEdit,
  onDelete,
  onToggleArchive,
  reminders,
  formatting,
}: RecordsTableProps) {
  return (
    <div className="border rounded-2xl overflow-hidden bg-card">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-muted/40 border-b text-xs uppercase text-muted-foreground">
            <tr>
              {fields.map((field) => {
                const isSorted = sort?.fieldKey === field.key;
                return (
                  <th key={field.id} className="px-4 py-3 font-medium whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onToggleSort(field.key)}
                      className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                    >
                      <span>{field.name}</span>
                      {isSorted ? (
                        sort.direction === "asc" ? (
                          <ArrowUp className="size-3.5 text-primary" />
                        ) : (
                          <ArrowDown className="size-3.5 text-primary" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3.5 opacity-40" />
                      )}
                    </button>
                  </th>
                );
              })}
              <th className="px-4 py-3 text-right font-medium w-24">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {records.map((record) => {
              const data = parseRecordData(record.data);
              const active = reminders.get(record.id) ?? [];
              const format = formatting.get(record.id);
              // Reminders take visual priority over plain row formatting.
              const rowTint =
                active.length > 0
                  ? REMINDER_COLORS[active[0].config.color].row
                  : format?.row
                    ? REMINDER_COLORS[format.row].row
                    : "";
              const firstKey = fields[0]?.key;
              return (
                <tr
                  key={record.id}
                  className={`hover:bg-muted/30 transition-colors ${rowTint}`}
                >
                  {fields.map((field) => {
                    const badges = active.filter(
                      (r) =>
                        (r.config.targetField ?? firstKey) === field.key ||
                        // Target field was deleted: fall back to first column.
                        (field.key === firstKey &&
                          r.config.targetField !== null &&
                          !fields.some((f) => f.key === r.config.targetField))
                    );
                    const cellColor = format?.cells.get(field.key);
                    return (
                      <td
                        key={field.id}
                        className={`px-4 py-3 align-top ${
                          cellColor ? REMINDER_COLORS[cellColor].badge : ""
                        }`}
                      >
                        {renderCell(field, data)}
                        {badges.length > 0 && <ReminderBadges rules={badges} />}
                      </td>
                    );
                  })}
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => onEdit(record)}
                        tooltip="Edit record"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      {onToggleArchive && (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => onToggleArchive(record)}
                          tooltip={
                            record.archived_at
                              ? "Unarchive record"
                              : "Archive record"
                          }
                        >
                          {record.archived_at ? (
                            <ArchiveRestore className="size-3.5" />
                          ) : (
                            <Archive className="size-3.5" />
                          )}
                        </Button>
                      )}
                      <Button
                        variant="destructive-ghost"
                        size="icon-xs"
                        onClick={() => onDelete(record)}
                        tooltip="Delete record"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
