import * as XLSX from "xlsx";
import type {
  Field,
  FieldOptions,
  FieldType,
  RecordData,
  RecordItem,
} from "@/types";
import type { ExportBoardBundle } from "./exportEngine";
import { parseFieldOptions } from "./fields";
import { enrichRecordDataWithFormulas } from "./formula";
import { parseRecordData } from "./records";

const META_SHEET_NAME = "_LegeRok_Meta";

export function exportBoard(
  boardName: string,
  fields: Field[],
  records: RecordItem[],
  format: "xlsx" | "csv"
): void {
  const headers = fields.map((f) => f.name);
  const rows = records.map((rec) => {
    const data = enrichRecordDataWithFormulas(fields, parseRecordData(rec.data));
    return fields.map((field) => {
      const val = data[field.key];
      if (val === undefined || val === null) return "";
      if (Array.isArray(val)) return val.join(", ");
      if (field.type === "checkbox") return val ? "Yes" : "No";
      if (field.type === "number" && typeof val === "number") return val;
      return val;
    });
  });

  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const workbook = XLSX.utils.book_new();
  const safeSheetName =
    boardName.slice(0, 31).replace(/[\\/?*[\]]/g, "_") || "Board";
  XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName);

  const safeFileName =
    boardName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "board";
  XLSX.writeFile(workbook, `${safeFileName}.${format}`, {
    bookType: format,
  });
}

export function exportBoardsWorkbook(
  items: { boardName: string; fields: Field[]; records: RecordItem[] }[]
): void {
  const workbook = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const item of items) {
    const headers = item.fields.map((f) => f.name);
    const rows = item.records.map((rec) => {
      const data = enrichRecordDataWithFormulas(
        item.fields,
        parseRecordData(rec.data)
      );
      return item.fields.map((field) => {
        const val = data[field.key];
        if (val === undefined || val === null) return "";
        if (Array.isArray(val)) return val.join(", ");
        if (field.type === "checkbox") return val ? "Yes" : "No";
        if (field.type === "number" && typeof val === "number") return val;
        return val;
      });
    });

    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const baseName =
      item.boardName.slice(0, 31).replace(/[\\/?*[\]]/g, "_") || "Board";
    let sheetName = baseName;
    let suffix = 2;
    while (usedNames.has(sheetName.toLowerCase())) {
      const tag = ` (${suffix++})`;
      sheetName = `${baseName.slice(0, 31 - tag.length)}${tag}`;
    }
    usedNames.add(sheetName.toLowerCase());
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  }

  XLSX.writeFile(workbook, "legerok-boards-export.xlsx", {
    bookType: "xlsx",
  });
}

export interface DetectedColumn {
  index: number;
  header: string;
  include: boolean;
  fieldName: string;
  fieldType: FieldType;
  options?: FieldOptions;
  required?: boolean;
  preservedKey?: string;
  targetFieldId?: string;
}

export interface ParsedSpreadsheet {
  kind: "spreadsheet" | "json";
  suggestedBoardName: string;
  sheetNames: string[];
  selectedSheet: string;
  columns: DetectedColumn[];
  rawRows: unknown[][];
  workbook?: XLSX.WorkBook;
  metaBundles?: ExportBoardBundle[];
  matchedMeta?: ExportBoardBundle;
  jsonBundles?: ExportBoardBundle[];
}

function detectColumnType(values: unknown[]): {
  type: FieldType;
  options?: FieldOptions;
} {
  const nonEmpty = values
    .map((v) => (v === null || v === undefined ? "" : String(v).trim()))
    .filter((v) => v.length > 0);

  if (nonEmpty.length === 0) return { type: "text" };

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (nonEmpty.every((v) => emailRegex.test(v))) return { type: "email" };

  const urlRegex = /^https?:\/\/.+/i;
  if (nonEmpty.every((v) => urlRegex.test(v))) return { type: "url" };

  const boolWords = new Set(["true", "false", "yes", "no", "0", "1"]);
  if (nonEmpty.every((v) => boolWords.has(v.toLowerCase()))) {
    return { type: "checkbox" };
  }

  if (nonEmpty.every((v) => !Number.isNaN(Number(v)))) {
    return { type: "number" };
  }

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (nonEmpty.every((v) => dateRegex.test(v))) {
    return { type: "date" };
  }

  const dateTimeRegex = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;
  if (nonEmpty.every((v) => dateTimeRegex.test(v))) {
    return { type: "datetime" };
  }

  const unique = Array.from(new Set(nonEmpty));
  if (
    nonEmpty.length >= 8 &&
    unique.length <= 6 &&
    unique.length <= nonEmpty.length * 0.35 &&
    unique.every((u) => u.length <= 32)
  ) {
    return { type: "single_select", options: { choices: unique } };
  }

  if (nonEmpty.some((v) => v.length > 100)) {
    return { type: "long_text" };
  }

  return { type: "text" };
}

function extractMetaBundles(workbook: XLSX.WorkBook): ExportBoardBundle[] | undefined {
  if (!workbook.SheetNames.includes(META_SHEET_NAME)) return undefined;
  const metaSheet = workbook.Sheets[META_SHEET_NAME];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(metaSheet, {
    header: 1,
    defval: "",
  });
  const jsonText = rows
    .map((r) => (Array.isArray(r) ? String(r[0] ?? "") : ""))
    .join("");
  if (!jsonText.trim()) return undefined;
  try {
    const parsed = JSON.parse(jsonText) as {
      app?: string;
      boards?: ExportBoardBundle[];
    };
    if (parsed.app === "LegeRok" && Array.isArray(parsed.boards)) {
      return parsed.boards;
    }
  } catch {
    // ignore malformed meta sheet
  }
  return undefined;
}

function matchMetaBoardForSheet(
  metaBundles: ExportBoardBundle[] | undefined,
  sheetName: string,
  sheetIndex: number
): ExportBoardBundle | undefined {
  if (!metaBundles || metaBundles.length === 0) return undefined;
  if (metaBundles.length === 1) return metaBundles[0];
  const lower = sheetName.toLowerCase();
  const byName = metaBundles.find((b) => {
    const safe =
      b.board.name
        .slice(0, 31)
        .replace(/[\\/?*[\]:]/g, "_")
        .trim()
        .toLowerCase() || "board";
    return safe === lower;
  });
  return byName ?? metaBundles[sheetIndex];
}

export function parseWorkbookSheet(
  workbook: XLSX.WorkBook,
  fileName: string,
  requestedSheet?: string,
  metaBundles?: ExportBoardBundle[]
): ParsedSpreadsheet {
  const dataSheetNames = workbook.SheetNames.filter(
    (n) => n !== META_SHEET_NAME
  );
  if (dataSheetNames.length === 0) {
    throw new Error("The selected spreadsheet has no data sheets.");
  }

  const selectedSheet =
    requestedSheet && dataSheetNames.includes(requestedSheet)
      ? requestedSheet
      : dataSheetNames[0];
  const sheetIdx = dataSheetNames.indexOf(selectedSheet);
  const matchedMeta = matchMetaBoardForSheet(
    metaBundles,
    selectedSheet,
    sheetIdx
  );

  const sheet = workbook.Sheets[selectedSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
  });

  const nonEmptyRows = matrix.filter(
    (row) =>
      Array.isArray(row) &&
      row.some((cell) => String(cell ?? "").trim() !== "")
  );

  if (nonEmptyRows.length === 0) {
    throw new Error(`Sheet "${selectedSheet}" is empty.`);
  }

  const headerRow = nonEmptyRows[0];
  const dataRows = nonEmptyRows.slice(1);

  const columns: DetectedColumn[] = headerRow.map((cell, index) => {
    const header = String(cell ?? "").trim() || `Column ${index + 1}`;
    const metaField = matchedMeta?.fields.find(
      (f) => f.name.toLowerCase() === header.toLowerCase()
    );

    if (metaField) {
      return {
        index,
        header,
        include: true,
        fieldName: metaField.name,
        fieldType: metaField.type,
        options: parseFieldOptions(metaField.options),
        required: metaField.required === 1,
        preservedKey: metaField.key,
      };
    }

    const sampleValues = dataRows.slice(0, 50).map((r) => r[index]);
    const detected = detectColumnType(sampleValues);

    return {
      index,
      header,
      include: true,
      fieldName: header,
      fieldType: detected.type,
      options: detected.options,
    };
  });

  const baseName =
    matchedMeta?.board.name ||
    (dataSheetNames.length > 1 ? selectedSheet : "") ||
    fileName.replace(/\.[^.]+$/, "").trim() ||
    "Imported Board";

  return {
    kind: "spreadsheet",
    suggestedBoardName: baseName,
    sheetNames: dataSheetNames,
    selectedSheet,
    columns,
    rawRows: dataRows,
    workbook,
    metaBundles,
    matchedMeta,
  };
}

export async function parseSpreadsheetFile(
  file: File
): Promise<ParsedSpreadsheet> {
  if (file.name.toLowerCase().endsWith(".json")) {
    const text = await file.text();
    let parsed: { app?: string; boards?: ExportBoardBundle[] };
    try {
      parsed = JSON.parse(text) as {
        app?: string;
        boards?: ExportBoardBundle[];
      };
    } catch {
      throw new Error("Invalid JSON file.");
    }
    if (parsed.app !== "LegeRok" || !Array.isArray(parsed.boards) || parsed.boards.length === 0) {
      throw new Error("This JSON file is not a valid LegeRok backup.");
    }
    const first = parsed.boards[0];
    return {
      kind: "json",
      suggestedBoardName: first.board.name,
      sheetNames: [],
      selectedSheet: "",
      columns: [],
      rawRows: [],
      jsonBundles: parsed.boards,
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array", cellDates: false });
  const metaBundles = extractMetaBundles(workbook);
  return parseWorkbookSheet(workbook, file.name, undefined, metaBundles);
}

export function coerceCellValue(
  raw: unknown,
  type: FieldType,
  options?: FieldOptions
): RecordData[string] {
  if (type === "formula") return "";
  if (raw === null || raw === undefined) {
    return type === "multi_select" ? [] : type === "checkbox" ? false : "";
  }
  const str = String(raw).trim();
  if (str === "") {
    return type === "multi_select" ? [] : type === "checkbox" ? false : "";
  }

  switch (type) {
    case "number": {
      const n = Number(str);
      if (Number.isNaN(n)) return null;
      return options?.decimals !== undefined
        ? Number(n.toFixed(options.decimals))
        : n;
    }
    case "checkbox":
      return ["true", "yes", "1"].includes(str.toLowerCase());
    case "multi_select": {
      const known = options?.choices ?? [];
      if (known.some((c) => c.includes(","))) {
        const matched: string[] = [];
        let remaining = str;
        for (const choice of [...known].sort((a, b) => b.length - a.length)) {
          if (remaining.includes(choice)) {
            matched.push(choice);
            remaining = remaining.replace(choice, "");
          }
        }
        const extras = remaining
          .split(/[;,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        return Array.from(new Set([...matched, ...extras]));
      }
      return str
        .split(/[;,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    default:
      return str;
  }
}
