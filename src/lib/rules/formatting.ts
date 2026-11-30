import type { Field, RecordItem } from "@/types";
import { parseRecordData } from "@/lib/records";
import { evaluateGroup, type EvalContext } from "./conditions";
import { buildFieldMap } from "./reminders";
import type { AnyRule, FormatRule, RuleColor } from "./types";

export function isFormat(rule: AnyRule): rule is FormatRule {
  return rule.kind === "format";
}

/** What formatting applies to one record. */
export interface RecordFormat {
  row?: RuleColor;
  /** field key -> cell color */
  cells: Map<string, RuleColor>;
}

function contextFor(
  record: RecordItem,
  fieldMap: ReturnType<typeof buildFieldMap>,
  now: Date
): EvalContext {
  return { record, data: parseRecordData(record.data), fields: fieldMap, now };
}

/**
 * record id -> formatting. Rules are ordered by priority: for each target
 * (the row, or a given cell) the FIRST matching rule wins.
 */
export function computeFormatting(
  rules: FormatRule[],
  fields: Field[],
  records: RecordItem[],
  now: Date
): Map<string, RecordFormat> {
  const result = new Map<string, RecordFormat>();
  const enabled = rules.filter((r) => r.enabled);
  if (enabled.length === 0) return result;

  const fieldMap = buildFieldMap(fields);
  const realKeys = new Set(fields.map((f) => f.key));

  for (const record of records) {
    const ctx = contextFor(record, fieldMap, now);
    let format: RecordFormat | undefined;

    for (const rule of enabled) {
      const { scope, targetField, color, when } = rule.config;
      if (scope === "cell" && (!targetField || !realKeys.has(targetField))) {
        continue;
      }
      if (!evaluateGroup(when, ctx)) continue;

      format ??= { cells: new Map() };
      if (scope === "row") {
        format.row ??= color;
      } else if (targetField && !format.cells.has(targetField)) {
        format.cells.set(targetField, color);
      }
    }
    if (format) result.set(record.id, format);
  }
  return result;
}

/** How many records satisfy a condition group right now (for previews). */
export function countMatches(
  group: FormatRule["config"]["when"],
  fields: Field[],
  records: RecordItem[],
  now: Date
): number {
  if (group.conditions.length === 0) return 0;
  const fieldMap = buildFieldMap(fields);
  return records.filter((r) =>
    evaluateGroup(group, contextFor(r, fieldMap, now))
  ).length;
}
