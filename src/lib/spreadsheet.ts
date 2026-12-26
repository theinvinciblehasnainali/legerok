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
import type { AnyRule, ConditionGroup } from "./rules/types";

const META_SHEET_NAME = "_LegeRok_Meta";

function collectGroupFieldKeys(group: ConditionGroup | undefined, out: Set<string>) {
  if (!group || !Array.isArray(group.conditions)) return;
  for (const cond of group.conditions) {
    if (cond && typeof cond.field === "string" && cond.field) {
      out.add(cond.field);
    }
  }
}

function collectRuleReferencedKeys(rule: AnyRule): Set<string> {
  const keys = new Set<string>();
  const cfg = rule.config as unknown as Record<string, unknown>;
  if (!cfg || typeof cfg !== "object") return keys;

  if (typeof cfg.targetField === "string" && cfg.targetField) {
    keys.add(cfg.targetField);
  }
  collectGroupFieldKeys(cfg.when as ConditionGroup | undefined, keys);
  collectGroupFieldKeys(cfg.unless as ConditionGroup | undefined, keys);
  if (Array.isArray(cfg.fields)) {
    for (const f of cfg.fields) {
      if (typeof f === "string" && f) keys.add(f);
    }
  }
  if (Array.isArray(cfg.actions)) {
    for (const a of cfg.actions) {
      if (a && typeof a === "object" && typeof (a as Record<string, unknown>).field === "string") {
        keys.add((a as Record<string, unknown>).field as string);
      }
    }
  }
  return keys;
}

export function findRoundTripWarnings(
  matchedMeta: ExportBoardBundle | undefined,
  columns: DetectedColumn[]
): { missingColumns: string[]; affectedRules: string[] } {
  if (!matchedMeta) return { missingColumns: [], affectedRules: [] };

  const presentKeys = new Set(
    columns
      .filter((c) => c.include && c.preservedKey)
      .map((c) => c.preservedKey!)
  );
  const missingColumns = matchedMeta.fields
    .filter((f) => !presentKeys.has(f.key))
    .map((f) => f.name);
  const missingKeySet = new Set(
    matchedMeta.fields
      .filter((f) => !presentKeys.has(f.key))
      .map((f) => f.key)
  );

  const affectedRules: string[] = [];
  if (missingKeySet.size > 0) {
    for (const rule of matchedMeta.rules) {
      const refs = collectRuleReferencedKeys(rule);
      if (Array.from(refs).some((k) => missingKeySet.has(k))) {
        affectedRules.push(rule.name);
      }
    }
  }

  return { missingColumns, affectedRules };
}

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

export interface DetectedColumnChoiceSources {
  defined?: string[];
  inferred?: string[];
  observed?: string[];
}

export interface DetectedColumn {
  index: number;
  excelColIndex?: number;
  header: string;
  include: boolean;
  fieldName: string;
  fieldType: FieldType;
  options?: FieldOptions;
  choiceSources?: DetectedColumnChoiceSources;
  required?: boolean;
  preservedKey?: string;
  targetFieldId?: string;
  sampleValue?: string;
}

export interface ParsedSpreadsheet {
  kind: "spreadsheet" | "json";
  suggestedBoardName: string;
  sheetNames: string[];
  selectedSheet: string;
  headerRowIndex: number;
  headerRowLabels: string[];
  columns: DetectedColumn[];
  rawRows: unknown[][];
  rawBuffer?: ArrayBuffer;
  workbook?: XLSX.WorkBook;
  metaBundles?: ExportBoardBundle[];
  matchedMeta?: ExportBoardBundle;
  jsonBundles?: ExportBoardBundle[];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseFormattedNumber(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;

  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1).trim();
  }

  // Strip common currency symbols, percent sign, and whitespace/commas
  s = s.replace(/^(Rs\.?|PKR|USD|EUR|GBP|INR|[$€£¥₹])\s*/i, "");
  s = s.replace(/\s*%$/, "");
  s = s.replace(/,/g, "").trim();

  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (Number.isNaN(n) || !Number.isFinite(n)) return null;
  return negative ? -n : n;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const MONTH_NAME_PATTERN =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const NAMED_DAY_FIRST_YEAR = new RegExp(
  `^(\\d{1,2})[\\s/-]+${MONTH_NAME_PATTERN},?[\\s/-]+(\\d{2}|\\d{4})$`,
  "i"
);
const NAMED_MONTH_FIRST_YEAR = new RegExp(
  `^${MONTH_NAME_PATTERN}[\\s/-]+(\\d{1,2}),?[\\s/-]+(\\d{2}|\\d{4})$`,
  "i"
);
const NAMED_DAY_FIRST_NO_YEAR = new RegExp(
  `^(\\d{1,2})[\\s/-]+${MONTH_NAME_PATTERN}$`,
  "i"
);
const NAMED_MONTH_FIRST_NO_YEAR = new RegExp(
  `^${MONTH_NAME_PATTERN}[\\s/-]+(\\d{1,2})$`,
  "i"
);

function buildValidIsoDate(
  year: number,
  monthIndex: number,
  day: number
): string | null {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  if (year < 1000 || year > 9999) return null;
  const d = new Date(year, monthIndex, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== monthIndex ||
    d.getDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function normalizeYearToken(token: string): number {
  const n = Number(token);
  if (token.length === 2) {
    return n >= 70 ? 1900 + n : 2000 + n;
  }
  return n;
}

function parseFlexibleDate(
  raw: string,
  defaultYear = new Date().getFullYear()
): { iso: string; kind: "date" | "datetime"; yearInferred?: boolean } | null {
  const s = raw.trim();
  if (!s) return null;

  // ISO date: YYYY-MM-DD
  const isoDate = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) {
    const iso = buildValidIsoDate(
      Number(isoDate[1]),
      Number(isoDate[2]) - 1,
      Number(isoDate[3])
    );
    return iso ? { iso, kind: "date" } : null;
  }

  // ISO datetime: YYYY-MM-DDTHH:mm... or YYYY-MM-DD HH:mm...
  const isoDt = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (isoDt) {
    const datePart = buildValidIsoDate(
      Number(isoDt[1]),
      Number(isoDt[2]) - 1,
      Number(isoDt[3])
    );
    const h = Number(isoDt[4]);
    const m = Number(isoDt[5]);
    if (datePart && h <= 23 && m <= 59) {
      return { iso: `${datePart}T${isoDt[4]}:${isoDt[5]}`, kind: "datetime" };
    }
    return null;
  }

  // Slash/dot/dash numeric dates: M/D/YYYY or D/M/YYYY
  const slash = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const y = Number(slash[3]);
    let month = a;
    let day = b;
    if (a > 12 && b <= 12) {
      day = a;
      month = b;
    }
    const iso = buildValidIsoDate(y, month - 1, day);
    if (iso) return { iso, kind: "date" };
  }

  // Named month with year: "12 Dec 2026", "23-Jul-2026", "23-Jul-26", "Dec 12, 2026", "Jul-23-26"
  const dayFirstYear = s.match(NAMED_DAY_FIRST_YEAR);
  if (dayFirstYear) {
    const monthIndex = MONTH_INDEX[dayFirstYear[2].toLowerCase()];
    const iso =
      monthIndex !== undefined
        ? buildValidIsoDate(
            normalizeYearToken(dayFirstYear[3]),
            monthIndex,
            Number(dayFirstYear[1])
          )
        : null;
    return iso ? { iso, kind: "date" } : null;
  }

  const monthFirstYear = s.match(NAMED_MONTH_FIRST_YEAR);
  if (monthFirstYear) {
    const monthIndex = MONTH_INDEX[monthFirstYear[1].toLowerCase()];
    const iso =
      monthIndex !== undefined
        ? buildValidIsoDate(
            normalizeYearToken(monthFirstYear[3]),
            monthIndex,
            Number(monthFirstYear[2])
          )
        : null;
    return iso ? { iso, kind: "date" } : null;
  }

  // Year-less named month: "23-Jul", "2-Sep", "23 Jul", "Jul 23", "Jul-23"
  const dayFirstNoYear = s.match(NAMED_DAY_FIRST_NO_YEAR);
  if (dayFirstNoYear) {
    const monthIndex = MONTH_INDEX[dayFirstNoYear[2].toLowerCase()];
    const iso =
      monthIndex !== undefined
        ? buildValidIsoDate(defaultYear, monthIndex, Number(dayFirstNoYear[1]))
        : null;
    return iso ? { iso, kind: "date", yearInferred: true } : null;
  }

  const monthFirstNoYear = s.match(NAMED_MONTH_FIRST_NO_YEAR);
  if (monthFirstNoYear) {
    const monthIndex = MONTH_INDEX[monthFirstNoYear[1].toLowerCase()];
    const iso =
      monthIndex !== undefined
        ? buildValidIsoDate(defaultYear, monthIndex, Number(monthFirstNoYear[2]))
        : null;
    return iso ? { iso, kind: "date", yearInferred: true } : null;
  }

  return null;
}

function excelSerialToIso(
  serial: number
): { iso: string; kind: "date" | "datetime" } | null {
  const parsed = XLSX.SSF.parse_date_code(serial);
  if (!parsed || !parsed.y || !parsed.m || !parsed.d) return null;
  const datePart = `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}`;
  if (parsed.H || parsed.M || parsed.S) {
    return {
      iso: `${datePart}T${pad2(parsed.H)}:${pad2(parsed.M)}`,
      kind: "datetime",
    };
  }
  return { iso: datePart, kind: "date" };
}

function isValidEmailValue(raw: string): boolean {
  const s = raw.trim();
  if (!s || /\s/.test(s) || s.endsWith(".")) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

function isValidUrlValue(raw: string): boolean {
  const s = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(s)) return false;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function tryParseExcelSerial(
  raw: unknown
): { iso: string; kind: "date" | "datetime" } | null {
  let num: number | null = null;
  if (typeof raw === "number") {
    num = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^\d{4,5}(\.\d+)?$/.test(trimmed)) {
      num = Number(trimmed);
    }
  }
  if (num === null || !Number.isFinite(num) || num <= 1000 || num >= 100000) {
    return null;
  }
  return excelSerialToIso(num);
}

function detectColumnType(values: unknown[]): {
  type: FieldType;
  options?: FieldOptions;
} {
  const nonEmpty = values
    .map((v) => (v === null || v === undefined ? "" : String(v).trim()))
    .filter((v) => v.length > 0);

  if (nonEmpty.length === 0) return { type: "text" };

  if (nonEmpty.every((v) => isValidEmailValue(v))) return { type: "email" };

  if (nonEmpty.every((v) => isValidUrlValue(v))) return { type: "url" };

  const boolWords = new Set(["true", "false", "yes", "no", "0", "1"]);
  if (nonEmpty.every((v) => boolWords.has(v.toLowerCase()))) {
    return { type: "checkbox" };
  }

  const parsedDates = nonEmpty.map((v) => parseFlexibleDate(v));
  if (parsedDates.every((d) => d !== null)) {
    const hasTime = parsedDates.some((d) => d!.kind === "datetime");
    return { type: hasTime ? "datetime" : "date" };
  }

  if (nonEmpty.every((v) => parseFormattedNumber(v) !== null)) {
    return { type: "number" };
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
  metaBundles?: ExportBoardBundle[],
  headerRowIndex = 0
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
  const ref = sheet["!ref"];
  const decodedRange = ref ? XLSX.utils.decode_range(ref) : null;

  // Convert native Excel date cells (numeric serials with date numFmt) to ISO strings
  if (decodedRange) {
    for (let R = decodedRange.s.r; R <= decodedRange.e.r; R++) {
      for (let C = decodedRange.s.c; C <= decodedRange.e.c; C++) {
        const addr = XLSX.utils.encode_cell({ r: R, c: C });
        const cell = sheet[addr] as XLSX.CellObject | undefined;
        if (!cell) continue;
        if (
          cell.t === "n" &&
          typeof cell.v === "number" &&
          cell.z &&
          XLSX.SSF.is_date(String(cell.z))
        ) {
          const converted = excelSerialToIso(cell.v);
          if (converted) {
            cell.t = "s";
            cell.v = converted.iso;
            cell.w = converted.iso;
          }
        }
      }
    }
  }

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

  const safeHeaderIndex = Math.max(
    0,
    Math.min(headerRowIndex, nonEmptyRows.length - 1)
  );
  const headerRow = nonEmptyRows[safeHeaderIndex];
  const dataRows = nonEmptyRows.slice(safeHeaderIndex + 1);
  const headerRowLabels = nonEmptyRows.slice(0, 10).map((row, idx) => {
    const preview = row
      .map((cell) => String(cell ?? "").trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(", ");
    const truncated = preview.length > 48 ? `${preview.slice(0, 48)}…` : preview;
    return truncated ? `Row ${idx + 1}: ${truncated}` : `Row ${idx + 1}`;
  });

  const columns: DetectedColumn[] = headerRow.reduce<DetectedColumn[]>(
    (acc, cell, index) => {
      const rawHeader = String(cell ?? "").trim();
      const firstNonEmpty = dataRows
        .map((r) => r[index])
        .find((v) => v !== undefined && v !== null && String(v).trim() !== "");

      // Skip completely empty columns (blank header and no data in any row)
      if (!rawHeader && firstNonEmpty === undefined) {
        return acc;
      }

      const header = rawHeader || `Column ${index + 1}`;
      const sampleValue =
        firstNonEmpty !== undefined ? String(firstNonEmpty).trim() : undefined;

      const metaField = matchedMeta?.fields.find(
        (f) => f.name.toLowerCase() === header.toLowerCase()
      );

      if (metaField) {
        acc.push({
          index,
          excelColIndex: (decodedRange?.s.c ?? 0) + index,
          header,
          include: true,
          fieldName: metaField.name,
          fieldType: metaField.type,
          options: parseFieldOptions(metaField.options),
          required: metaField.required === 1,
          preservedKey: metaField.key,
          sampleValue,
        });
        return acc;
      }

      const sampleValues = dataRows.slice(0, 50).map((r) => r[index]);
      const detected = detectColumnType(sampleValues);

      acc.push({
        index,
        excelColIndex: (decodedRange?.s.c ?? 0) + index,
        header,
        include: true,
        fieldName: header,
        fieldType: detected.type,
        options: detected.options,
        choiceSources: detected.options?.choices
          ? { observed: detected.options.choices }
          : undefined,
        sampleValue,
      });
      return acc;
    },
    []
  );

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
    headerRowIndex: safeHeaderIndex,
    headerRowLabels,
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
      headerRowIndex: 0,
      headerRowLabels: [],
      columns: [],
      rawRows: [],
      jsonBundles: parsed.boards,
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: "array",
    cellDates: false,
    cellNF: true,
  });
  const metaBundles = extractMetaBundles(workbook);
  const parsed = parseWorkbookSheet(workbook, file.name, undefined, metaBundles);
  return { ...parsed, rawBuffer: buffer };
}

export interface ImportValidationColumnSummary {
  label: string;
  type: FieldType;
  count: number;
  samples: string[];
}

export interface ImportValidationSummary {
  totalInvalidRows: number;
  invalidRowIndices: Set<number>;
  byColumn: ImportValidationColumnSummary[];
  yearInferredCount: number;
  yearInferredColumns: string[];
}

const VALID_BOOL_WORDS = new Set(["true", "false", "yes", "no", "0", "1"]);

export function validateAndCoerceCell(
  raw: unknown,
  type: FieldType,
  options?: FieldOptions,
  defaultYear = new Date().getFullYear()
): { value: RecordData[string]; invalid: boolean; yearInferred?: boolean } {
  if (type === "formula") return { value: "", invalid: false };
  if (raw === null || raw === undefined) {
    return {
      value: type === "multi_select" ? [] : type === "checkbox" ? false : "",
      invalid: false,
    };
  }
  const str = String(raw).trim();
  if (str === "") {
    return {
      value: type === "multi_select" ? [] : type === "checkbox" ? false : "",
      invalid: false,
    };
  }

  switch (type) {
    case "number": {
      const n = typeof raw === "number" ? raw : parseFormattedNumber(str);
      if (n === null || Number.isNaN(n)) return { value: null, invalid: true };
      return {
        value:
          options?.decimals !== undefined
            ? Number(n.toFixed(options.decimals))
            : n,
        invalid: false,
      };
    }
    case "date": {
      const serial = tryParseExcelSerial(raw);
      if (serial) return { value: serial.iso.slice(0, 10), invalid: false };
      const parsed = parseFlexibleDate(str, defaultYear);
      if (parsed) {
        return {
          value: parsed.iso.slice(0, 10),
          invalid: false,
          yearInferred: parsed.yearInferred,
        };
      }
      return { value: "", invalid: true };
    }
    case "datetime": {
      const serial = tryParseExcelSerial(raw);
      if (serial) return { value: serial.iso, invalid: false };
      const parsed = parseFlexibleDate(str, defaultYear);
      if (parsed) {
        return {
          value: parsed.iso,
          invalid: false,
          yearInferred: parsed.yearInferred,
        };
      }
      return { value: "", invalid: true };
    }
    case "email":
      return isValidEmailValue(str)
        ? { value: str, invalid: false }
        : { value: "", invalid: true };
    case "url":
      return isValidUrlValue(str)
        ? { value: str, invalid: false }
        : { value: "", invalid: true };
    case "single_select": {
      const choices = options?.choices ?? [];
      if (choices.length > 0 && !choices.includes(str)) {
        return { value: "", invalid: true };
      }
      return { value: str, invalid: false };
    }
    case "checkbox": {
      const lower = str.toLowerCase();
      if (!VALID_BOOL_WORDS.has(lower)) {
        return { value: false, invalid: true };
      }
      return {
        value: lower === "true" || lower === "yes" || lower === "1",
        invalid: false,
      };
    }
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
        return {
          value: Array.from(new Set([...matched, ...extras])),
          invalid: false,
        };
      }
      return {
        value: str
          .split(/[;,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        invalid: false,
      };
    }
    default:
      return { value: str, invalid: false };
  }
}

export function coerceCellValue(
  raw: unknown,
  type: FieldType,
  options?: FieldOptions,
  defaultYear = new Date().getFullYear()
): RecordData[string] {
  return validateAndCoerceCell(raw, type, options, defaultYear).value;
}

export function summarizeImportValidation(
  rows: unknown[][],
  mappings: {
    colIndex: number;
    label: string;
    type: FieldType;
    options?: FieldOptions;
  }[],
  defaultYear = new Date().getFullYear()
): ImportValidationSummary {
  const invalidRowIndices = new Set<number>();
  const byColumn: ImportValidationColumnSummary[] = [];
  let yearInferredCount = 0;
  const yearInferredColumns: string[] = [];

  for (const m of mappings) {
    if (m.type === "formula" || m.type === "text" || m.type === "long_text" || m.type === "phone" || m.type === "multi_select") {
      continue;
    }
    let count = 0;
    let colYearInferred = 0;
    const samples: string[] = [];
    for (let r = 0; r < rows.length; r++) {
      const raw = rows[r]?.[m.colIndex];
      const res = validateAndCoerceCell(raw, m.type, m.options, defaultYear);
      if (res.yearInferred) {
        colYearInferred++;
        yearInferredCount++;
      }
      if (res.invalid) {
        count++;
        invalidRowIndices.add(r);
        const s = String(raw ?? "").trim();
        if (samples.length < 3 && s && !samples.includes(s)) {
          samples.push(s.length > 32 ? `${s.slice(0, 32)}…` : s);
        }
      }
    }
    if (colYearInferred > 0) {
      yearInferredColumns.push(m.label);
    }
    if (count > 0) {
      byColumn.push({ label: m.label, type: m.type, count, samples });
    }
  }

  return {
    totalInvalidRows: invalidRowIndices.size,
    invalidRowIndices,
    byColumn,
    yearInferredCount,
    yearInferredColumns,
  };
}
