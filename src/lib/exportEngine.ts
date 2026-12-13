import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import ExcelJS from "exceljs";
import type { Board, Field, RecordItem } from "@/types";
import type { BoardViewState } from "./boards";
import { parseFieldOptions } from "./fields";
import { enrichRecordDataWithFormulas } from "./formula";
import { parseRecordData } from "./records";
import { computeFormatting, isFormat } from "./rules/formatting";
import { computeActiveReminders, isReminder } from "./rules/reminders";
import type { AnyRule, ReminderColor } from "./rules/types";

export type ExportFormat = "xlsx" | "csv" | "json";

export interface ExportBoardBundle {
  board: Board;
  fields: Field[];
  records: RecordItem[];
  rules: AnyRule[];
  viewState?: BoardViewState | null;
}

export interface RunExportParams {
  bundles: ExportBoardBundle[];
  dir: string;
  fileName: string;
  format: ExportFormat;
  applyColors: boolean;
  includeMetaSheet: boolean;
}

const LAST_EXPORT_DIR_KEY = "legerok:last-export-dir:v1";
const META_SHEET_NAME = "_LegeRok_Meta";
const EXCEL_CELL_CHUNK_SIZE = 28_000;

const EXCEL_COLOR_MAP: Record<ReminderColor, { fill: string; font: string }> = {
  red: { fill: "FFFEE2E2", font: "FF991B1B" },
  amber: { fill: "FFFEF3C7", font: "FF92400E" },
  blue: { fill: "FFDBEAFE", font: "FF1E40AF" },
  green: { fill: "FFD1FAE5", font: "FF065F46" },
  purple: { fill: "FFF3E8FF", font: "FF6B21A8" },
  slate: { fill: "FFF1F5F9", font: "FF334155" },
};

export function readLastExportDir(): string {
  try {
    return localStorage.getItem(LAST_EXPORT_DIR_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveLastExportDir(dir: string): void {
  try {
    localStorage.setItem(LAST_EXPORT_DIR_KEY, dir);
  } catch {
    // ignore storage errors
  }
}

export async function resolveInitialExportDir(): Promise<string> {
  const saved = readLastExportDir();
  if (saved.trim()) return saved;
  try {
    return await invoke<string>("get_default_export_dir");
  } catch {
    return "";
  }
}

export async function pickExportFolder(
  defaultPath?: string
): Promise<string | null> {
  const result = await open({
    directory: true,
    multiple: false,
    defaultPath: defaultPath?.trim() || undefined,
    title: "Select export folder",
  });
  return typeof result === "string" ? result : null;
}

export function sanitizeFileBaseName(raw: string, fallback = "legerok-export"): string {
  const cleaned = raw
    .trim()
    .replace(/\.(xlsx|csv|json)$/i, "")
    .replace(/[\\/:*?"<>|]+/g, "-");
  return cleaned || fallback;
}

function uniqueSheetName(raw: string, used: Set<string>): string {
  const base =
    raw
      .slice(0, 31)
      .replace(/[\\/?*[\]:]/g, "_")
      .trim() || "Board";
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${suffix++})`;
    candidate = `${base.slice(0, 31 - tag.length)}${tag}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function formatCellValueForExport(val: unknown, field: Field): string | number | boolean {
  if (val === undefined || val === null) return "";
  if (Array.isArray(val)) return val.join(", ");
  if (field.type === "checkbox") return val ? "Yes" : "No";
  if (typeof val === "number" && !Number.isNaN(val)) return val;
  return String(val);
}

async function buildXlsxBytes(
  bundles: ExportBoardBundle[],
  options: { applyColors: boolean; includeMetaSheet: boolean }
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "LegeRok";
  workbook.created = new Date();

  const usedSheetNames = new Set<string>();
  if (options.includeMetaSheet) {
    usedSheetNames.add(META_SHEET_NAME.toLowerCase());
  }
  const now = new Date();

  for (const bundle of bundles) {
    const { board, fields, records, rules } = bundle;
    const sheetName = uniqueSheetName(board.name, usedSheetNames);
    const sheet = workbook.addWorksheet(sheetName, {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    const activeReminders = options.applyColors
      ? computeActiveReminders(rules.filter(isReminder), fields, records, now)
      : new Map();
    const formatting = options.applyColors
      ? computeFormatting(rules.filter(isFormat), fields, records, now)
      : new Map();

    // Header row
    const headerRow = sheet.addRow(fields.map((f) => f.name));
    headerRow.font = { bold: true, color: { argb: "FF0F172A" } };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE2E8F0" },
      };
      cell.border = {
        bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      };
    });

    const colWidths = fields.map((f) => Math.max(12, f.name.length + 3));

    for (const rec of records) {
      const data = enrichRecordDataWithFormulas(
        fields,
        parseRecordData(rec.data),
        now
      );
      const rowValues = fields.map((f, idx) => {
        const formatted = formatCellValueForExport(data[f.key], f);
        const len = String(formatted).length + 2;
        if (len > colWidths[idx]) {
          colWidths[idx] = Math.min(48, len);
        }
        return formatted;
      });

      const excelRow = sheet.addRow(rowValues);
      const rowReminders = activeReminders.get(rec.id) ?? [];
      const rowFormat = formatting.get(rec.id);
      const rowColor: ReminderColor | undefined =
        rowReminders.length > 0
          ? rowReminders[0].config.color
          : rowFormat?.row ?? undefined;

      fields.forEach((field, idx) => {
        const cell = excelRow.getCell(idx + 1);
        const decimals = parseFieldOptions(field.options).decimals;
        if (
          typeof rowValues[idx] === "number" &&
          decimals !== undefined
        ) {
          cell.numFmt =
            decimals === 0 ? "0" : `0.${"0".repeat(Math.min(5, decimals))}`;
        }

        // Native Excel dropdowns for single_select & checkbox, plus input hint for multi_select
        const fieldOpts = parseFieldOptions(field.options);
        if (field.type === "checkbox") {
          cell.dataValidation = {
            type: "list",
            allowBlank: field.required !== 1,
            formulae: ['"Yes,No"'],
          };
        } else if (
          field.type === "single_select" &&
          fieldOpts.choices &&
          fieldOpts.choices.length > 0
        ) {
          const safeChoices = fieldOpts.choices.filter(
            (c) => c.trim() !== "" && !c.includes(",") && !c.includes('"')
          );
          const joined = safeChoices.join(",");
          if (safeChoices.length > 0 && joined.length <= 250) {
            cell.dataValidation = {
              type: "list",
              allowBlank: field.required !== 1,
              formulae: [`"${joined}"`],
            };
          }
        } else if (
          field.type === "multi_select" &&
          fieldOpts.choices &&
          fieldOpts.choices.length > 0
        ) {
          const hint = `Comma-separated: ${fieldOpts.choices.join(", ")}`.slice(
            0,
            250
          );
          cell.dataValidation = {
            type: "custom",
            allowBlank: true,
            formulae: ["TRUE"],
            showInputMessage: true,
            promptTitle: field.name,
            prompt: hint,
          };
        }

        if (options.applyColors) {
          const cellColor: ReminderColor | undefined =
            rowFormat?.cells.get(field.key) ?? rowColor;
          if (cellColor) {
            const palette = EXCEL_COLOR_MAP[cellColor];
            cell.fill = {
              type: "pattern",
              pattern: "solid",
              fgColor: { argb: palette.fill },
            };
            cell.font = { color: { argb: palette.font } };
          }
        }
      });
    }

    sheet.columns.forEach((col, idx) => {
      col.width = colWidths[idx] ?? 16;
    });
  }

  if (options.includeMetaSheet) {
    const metaSheet = workbook.addWorksheet(META_SHEET_NAME);
    const payload = JSON.stringify({
      app: "LegeRok",
      version: 1,
      exportedAt: now.toISOString(),
      boards: bundles,
    });
    for (let i = 0; i < payload.length; i += EXCEL_CELL_CHUNK_SIZE) {
      metaSheet.addRow([payload.slice(i, i + EXCEL_CELL_CHUNK_SIZE)]);
    }
    metaSheet.getColumn(1).width = 80;
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

function escapeCsvCell(raw: string): string {
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function buildCsvBytes(bundle: ExportBoardBundle): Uint8Array {
  const { fields, records } = bundle;
  const now = new Date();
  const lines: string[] = [
    fields.map((f) => escapeCsvCell(f.name)).join(","),
  ];

  for (const rec of records) {
    const data = enrichRecordDataWithFormulas(
      fields,
      parseRecordData(rec.data),
      now
    );
    const row = fields.map((f) =>
      escapeCsvCell(String(formatCellValueForExport(data[f.key], f)))
    );
    lines.push(row.join(","));
  }

  // UTF-8 BOM ensures Excel opens Unicode CSVs cleanly
  const content = `\uFEFF${lines.join("\r\n")}`;
  return new TextEncoder().encode(content);
}

function buildJsonBackupBytes(bundles: ExportBoardBundle[]): Uint8Array {
  const payload = JSON.stringify(
    {
      app: "LegeRok",
      version: 1,
      exportedAt: new Date().toISOString(),
      boards: bundles,
    },
    null,
    2
  );
  return new TextEncoder().encode(payload);
}

export async function runExport(params: RunExportParams): Promise<string> {
  const { bundles, dir, fileName, format, applyColors, includeMetaSheet } =
    params;

  if (bundles.length === 0) {
    throw new Error("Nothing to export.");
  }

  const baseName = sanitizeFileBaseName(fileName);
  const fullFileName = `${baseName}.${format}`;

  let bytes: Uint8Array;
  if (format === "xlsx") {
    bytes = await buildXlsxBytes(bundles, { applyColors, includeMetaSheet });
  } else if (format === "csv") {
    bytes = buildCsvBytes(bundles[0]);
  } else {
    bytes = buildJsonBackupBytes(bundles);
  }

  const savedPath = await invoke<string>("save_export_file", {
    dir: dir.trim(),
    fileName: fullFileName,
    bytes: Array.from(bytes),
  });
  saveLastExportDir(dir.trim());
  return savedPath;
}
