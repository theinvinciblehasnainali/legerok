import { v4 as uuidv4 } from "uuid";
import * as XLSX from "xlsx";
import type {
  Condition,
  ConditionOperator,
  FormatConfig,
  ReminderColor,
} from "@/lib/rules/types";

export interface ImportedFormatRuleDraft {
  name: string;
  colIndex: number;
  config: FormatConfig;
}

export interface ExcelExternalMetadata {
  dropdownsByColIndex: Map<number, string[]>;
  cfRules: ImportedFormatRuleDraft[];
  skippedCfCount: number;
}

const PALETTE_RGB: Record<ReminderColor, [number, number, number]> = {
  red: [239, 68, 68],
  amber: [245, 158, 11],
  blue: [59, 130, 246],
  green: [16, 185, 129],
  purple: [168, 85, 247],
  slate: [100, 116, 139],
};

function argbToRgb(argb: string | undefined): [number, number, number] | null {
  if (!argb) return null;
  const hex = argb.replace(/^#/, "").trim();
  const rgbHex = hex.length === 8 ? hex.slice(2) : hex.length === 6 ? hex : "";
  if (!rgbHex) return null;
  const r = parseInt(rgbHex.slice(0, 2), 16);
  const g = parseInt(rgbHex.slice(2, 4), 16);
  const b = parseInt(rgbHex.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return [r, g, b];
}

function nearestPaletteColor(argb: string | undefined): ReminderColor {
  const rgb = argbToRgb(argb);
  if (!rgb) return "amber";
  let best: ReminderColor = "amber";
  let bestDist = Infinity;
  for (const [name, prgb] of Object.entries(PALETTE_RGB) as [
    ReminderColor,
    [number, number, number],
  ][]) {
    const dr = rgb[0] - prgb[0];
    const dg = rgb[1] - prgb[1];
    const db = rgb[2] - prgb[2];
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = name;
    }
  }
  return best;
}

function colLettersToZeroIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseCellAddrCol(addr: string): number {
  const match = addr.trim().match(/^\$?([A-Za-z]+)/);
  return match ? colLettersToZeroIndex(match[1]) : 0;
}

function parseCellAddrRow(addr: string): number | null {
  const match = addr.trim().match(/\$?[A-Za-z]+\$?(\d+)/);
  return match ? Number(match[1]) : null;
}

function parseRefRangeCols(ref: string): { startCol: number; endCol: number } {
  const ranges = ref
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (ranges.length === 0) return { startCol: 0, endCol: 0 };

  let best = { startCol: 0, endCol: 0 };
  let bestScore = -1;

  for (const r of ranges) {
    const parts = r.split(":");
    const sc = Math.max(0, parseCellAddrCol(parts[0] ?? "A1"));
    const ec = parts[1] ? Math.max(sc, parseCellAddrCol(parts[1])) : sc;
    const sr = parseCellAddrRow(parts[0] ?? "");
    const er = parts[1] ? parseCellAddrRow(parts[1]) : sr;
    const rowSpan = sr !== null && er !== null ? Math.abs(er - sr) + 1 : 1_000_000;
    const score = rowSpan * (ec - sc + 1);
    if (score > bestScore) {
      bestScore = score;
      best = { startCol: sc, endCol: ec };
    }
  }
  return best;
}

function stripQuotes(raw: string): string {
  const s = raw.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1).replace(/""/g, '"');
  }
  return s;
}

function mapCellIsOperator(op: string | undefined): ConditionOperator | null {
  switch (op) {
    case "equal":
      return "equals";
    case "notEqual":
      return "not_equals";
    case "greaterThan":
      return "gt";
    case "greaterThanOrEqual":
      return "gte";
    case "lessThan":
      return "lt";
    case "lessThanOrEqual":
      return "lte";
    default:
      return null;
  }
}

/* --------------------- Minimal ECMA-376 ZIP reader -------------------- */

interface ZipEntry {
  method: number;
  compSize: number;
  localOffset: number;
}

function indexZipEntries(buffer: ArrayBuffer): Map<string, ZipEntry> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const entries = new Map<string, ZipEntry>();

  // Locate End of Central Directory (signature 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65_557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return entries;

  const cdCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");

  let pos = cdOffset;
  for (let i = 0; i < cdCount && pos + 46 <= bytes.length; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);

    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    entries.set(name.replace(/\\/g, "/"), { method, compSize, localOffset });
    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

async function readZipEntryText(
  buffer: ArrayBuffer,
  entry: ZipEntry
): Promise<string | null> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const lfh = entry.localOffset;
  if (lfh + 30 > bytes.length || view.getUint32(lfh, true) !== 0x04034b50) {
    return null;
  }
  const nameLen = view.getUint16(lfh + 26, true);
  const extraLen = view.getUint16(lfh + 28, true);
  const dataStart = lfh + 30 + nameLen + extraLen;
  const compressed = bytes.subarray(dataStart, dataStart + entry.compSize);

  const decoder = new TextDecoder("utf-8");
  if (entry.method === 0) {
    return decoder.decode(compressed);
  }
  if (entry.method === 8) {
    const stream = new Blob([compressed])
      .stream()
      .pipeThrough(new DecompressionStream("deflate-raw"));
    const decompressed = await new Response(stream).arrayBuffer();
    return decoder.decode(decompressed);
  }
  return null;
}

function elementsByLocalName(root: Document | Element, localName: string): Element[] {
  const out: Element[] = [];
  const list = root.getElementsByTagName("*");
  for (let i = 0; i < list.length; i++) {
    if (list[i].localName === localName) out.push(list[i]);
  }
  return out;
}

function directChildrenByLocalName(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].localName === localName) out.push(parent.children[i]);
  }
  return out;
}

function parseDxfColors(stylesXml: string | null): ReminderColor[] {
  if (!stylesXml) return [];
  const doc = new DOMParser().parseFromString(stylesXml, "application/xml");
  const dxfsEl = elementsByLocalName(doc, "dxfs")[0];
  if (!dxfsEl) return [];

  const colors: ReminderColor[] = [];
  for (const dxf of directChildrenByLocalName(dxfsEl, "dxf")) {
    let argb: string | undefined;
    const fillEl = directChildrenByLocalName(dxf, "fill")[0];
    if (fillEl) {
      const patternFill = directChildrenByLocalName(fillEl, "patternFill")[0];
      if (patternFill) {
        const bg = directChildrenByLocalName(patternFill, "bgColor")[0];
        const fg = directChildrenByLocalName(patternFill, "fgColor")[0];
        argb =
          bg?.getAttribute("rgb") ||
          fg?.getAttribute("rgb") ||
          undefined;
      }
    }
    if (!argb) {
      const fontEl = directChildrenByLocalName(dxf, "font")[0];
      const colorEl = fontEl
        ? directChildrenByLocalName(fontEl, "color")[0]
        : undefined;
      argb = colorEl?.getAttribute("rgb") || undefined;
    }
    colors.push(nearestPaletteColor(argb));
  }
  return colors;
}

function resolveSheetXmlPath(
  workbookXml: string | null,
  relsXml: string | null,
  sheetName: string,
  entries: Map<string, ZipEntry>
): string | null {
  if (workbookXml && relsXml) {
    const parser = new DOMParser();
    const wbDoc = parser.parseFromString(workbookXml, "application/xml");
    const relsDoc = parser.parseFromString(relsXml, "application/xml");

    const sheets = elementsByLocalName(wbDoc, "sheet");
    const targetSheet =
      sheets.find((s) => s.getAttribute("name") === sheetName) ?? sheets[0];
    const rId =
      targetSheet?.getAttribute("r:id") ??
      targetSheet?.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "id"
      );

    if (rId) {
      const rels = elementsByLocalName(relsDoc, "Relationship");
      const rel = rels.find((r) => r.getAttribute("Id") === rId);
      const target = rel?.getAttribute("Target");
      if (target) {
        const normalized = target.startsWith("/")
          ? target.slice(1)
          : target.startsWith("xl/")
            ? target
            : `xl/${target}`;
        if (entries.has(normalized)) return normalized;
      }
    }
  }
  return entries.has("xl/worksheets/sheet1.xml")
    ? "xl/worksheets/sheet1.xml"
    : null;
}

function parseDefinedNames(wbXml: string | null): Map<string, string> {
  const names = new Map<string, string>();
  if (!wbXml) return names;
  const doc = new DOMParser().parseFromString(wbXml, "application/xml");
  for (const el of elementsByLocalName(doc, "definedName")) {
    const name = el.getAttribute("name")?.trim();
    const formula = el.textContent?.trim();
    if (name && formula) {
      names.set(name.toLowerCase(), formula);
    }
  }
  return names;
}

function parseListValidationChoices(
  formula: string | undefined,
  sheetJsWorkbook?: XLSX.WorkBook,
  definedNames?: Map<string, string>,
  visited = new Set<string>()
): string[] | null {
  if (!formula) return null;
  const trimmed = formula.trim().replace(/^=/, "").trim();
  if (!trimmed) return null;

  // Inline list: "Opt1,Opt2,Opt3" (with or without leading =)
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    const inner = trimmed.slice(1, -1).replace(/""/g, '"');
    const items = inner
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return items.length > 0 ? items : null;
  }

  // Named range lookup via xl/workbook.xml <definedNames>
  const lower = trimmed.toLowerCase();
  if (definedNames && definedNames.has(lower) && !visited.has(lower)) {
    visited.add(lower);
    return parseListValidationChoices(
      definedNames.get(lower),
      sheetJsWorkbook,
      definedNames,
      visited
    );
  }

  // Range reference resolved using already-parsed SheetJS workbook
  if (!sheetJsWorkbook) return null;
  const rangeMatch = trimmed.match(
    /^(?:'?([^'!]+)'?!)?\$?([A-Za-z]+)\$?(\d+):\$?([A-Za-z]+)\$?(\d+)$/
  );
  if (rangeMatch) {
    const refSheetName = rangeMatch[1] || sheetJsWorkbook.SheetNames[0];
    const sheet = sheetJsWorkbook.Sheets[refSheetName];
    if (!sheet) return null;

    const startCol = colLettersToZeroIndex(rangeMatch[2]);
    const startRow = Number(rangeMatch[3]) - 1;
    const endCol = colLettersToZeroIndex(rangeMatch[4]);
    const endRow = Math.min(Number(rangeMatch[5]) - 1, startRow + 500);

    const items: string[] = [];
    for (let r = startRow; r <= endRow; r++) {
      for (let c = startCol; c <= endCol; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr] as XLSX.CellObject | undefined;
        const text =
          cell?.v === null || cell?.v === undefined
            ? ""
            : String(cell.v).trim();
        if (text && !items.includes(text)) items.push(text);
      }
    }
    return items.length > 0 ? items : null;
  }

  return null;
}

function mergeDropdownChoices(
  target: Map<number, string[]>,
  colIndex: number,
  choices: string[]
) {
  const existing = target.get(colIndex);
  if (!existing) {
    target.set(colIndex, [...choices]);
    return;
  }
  for (const c of choices) {
    if (!existing.includes(c)) existing.push(c);
  }
}

function extractWorksheetXmlnsAttrs(sheetXml: string): string {
  const nsMap = new Map<string, string>();
  const wsOpenMatch = sheetXml.match(/<(?:[a-zA-Z0-9]+:)?worksheet\b([^>]*)>/);
  if (wsOpenMatch) {
    const attrs = wsOpenMatch[1];
    const xmlnsRe = /\bxmlns:([A-Za-z_][\w.-]*)\s*=\s*(["'])([^"']*)\2/g;
    let m: RegExpExecArray | null;
    while ((m = xmlnsRe.exec(attrs)) !== null) {
      nsMap.set(m[1], m[3]);
    }
  }
  // Fallback defaults for nested <ext> blocks where Excel may declare x14/xm locally
  if (!nsMap.has("x14")) {
    nsMap.set("x14", "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main");
  }
  if (!nsMap.has("xm")) {
    nsMap.set("xm", "http://schemas.microsoft.com/office/excel/2006/main");
  }
  return Array.from(nsMap.entries())
    .map(([prefix, uri]) => `xmlns:${prefix}="${uri}"`)
    .join(" ");
}

function parseXmlFragment(
  parser: DOMParser,
  xmlnsAttrs: string,
  fragment: string,
  label: string
): Document {
  const doc = parser.parseFromString(
    `<root ${xmlnsAttrs}>${fragment}</root>`,
    "application/xml"
  );
  const err = doc.getElementsByTagName("parsererror")[0];
  if (err) {
    console.warn(`[excelMetaReader] Failed to parse ${label}:`, err.textContent?.trim());
  }
  return doc;
}

/**
 * Extracts only `<dataValidations>` and `<conditionalFormatting>` (plus `<dxfs>` colors)
 * directly from the `.xlsx` ZIP/XML per ECMA-376, skipping `<sheetData>` completely so
 * large sheets parse in milliseconds without freezing the UI thread.
 */
export async function extractExcelExternalMetadata(
  source: ArrayBuffer | File,
  sheetName: string,
  fileName?: string,
  sheetJsWorkbook?: XLSX.WorkBook
): Promise<ExcelExternalMetadata> {
  const dropdownsByColIndex = new Map<number, string[]>();
  const cfRules: ImportedFormatRuleDraft[] = [];
  let skippedCfCount = 0;

  const name = source instanceof File ? source.name : (fileName ?? "");
  if (!name.toLowerCase().endsWith(".xlsx")) {
    return { dropdownsByColIndex, cfRules, skippedCfCount };
  }

  const buffer = source instanceof File ? await source.arrayBuffer() : source;
  const entries = indexZipEntries(buffer);

  const wbEntry = entries.get("xl/workbook.xml");
  const relsEntry = entries.get("xl/_rels/workbook.xml.rels");
  const stylesEntry = entries.get("xl/styles.xml");

  const [wbXml, relsXml, stylesXml] = await Promise.all([
    wbEntry ? readZipEntryText(buffer, wbEntry) : null,
    relsEntry ? readZipEntryText(buffer, relsEntry) : null,
    stylesEntry ? readZipEntryText(buffer, stylesEntry) : null,
  ]);

  const sheetPath = resolveSheetXmlPath(wbXml, relsXml, sheetName, entries);
  const sheetEntry = sheetPath ? entries.get(sheetPath) : undefined;
  if (!sheetEntry) {
    return { dropdownsByColIndex, cfRules, skippedCfCount };
  }

  const sheetXml = await readZipEntryText(buffer, sheetEntry);
  if (!sheetXml) {
    return { dropdownsByColIndex, cfRules, skippedCfCount };
  }

  // Extract only the lightweight metadata XML blocks (ignoring giant <sheetData>)
  const dvMatches =
    sheetXml.match(
      /<(?:[a-zA-Z0-9]+:)?dataValidations\b[^>]*>[\s\S]*?<\/(?:[a-zA-Z0-9]+:)?dataValidations>/g
    ) ?? [];
  const cfMatches =
    sheetXml.match(
      /<(?:[a-zA-Z0-9]+:)?conditionalFormatting\b[^>]*>[\s\S]*?<\/(?:[a-zA-Z0-9]+:)?conditionalFormatting>/g
    ) ?? [];

  if (dvMatches.length === 0 && cfMatches.length === 0) {
    return { dropdownsByColIndex, cfRules, skippedCfCount };
  }

  const parser = new DOMParser();
  const xmlnsAttrs = extractWorksheetXmlnsAttrs(sheetXml);
  const definedNames = parseDefinedNames(wbXml);

  // 1. Data validation list dropdowns (standard + modern x14:dataValidations)
  if (dvMatches.length > 0) {
    for (const block of dvMatches) {
      const dvDoc = parseXmlFragment(parser, xmlnsAttrs, block, "dataValidations");
      for (const dv of elementsByLocalName(dvDoc, "dataValidation")) {
        if (dv.getAttribute("type") !== "list") continue;
        // Standard uses sqref attribute; x14 uses nested <xm:sqref> element.
        const sqref =
          dv.getAttribute("sqref") ||
          directChildrenByLocalName(dv, "sqref")[0]?.textContent?.trim() ||
          "";
        if (!sqref) continue;
        const { startCol } = parseRefRangeCols(sqref);
        // Standard uses <formula1>text</formula1>; x14 uses <x14:formula1><xm:f>text</xm:f></x14:formula1>.
        const f1El = directChildrenByLocalName(dv, "formula1")[0];
        const formula1 =
          (f1El ? directChildrenByLocalName(f1El, "f")[0]?.textContent : undefined) ??
          f1El?.textContent ??
          undefined;
        const choices = parseListValidationChoices(
          formula1,
          sheetJsWorkbook,
          definedNames
        );
        if (choices && choices.length > 0) {
          mergeDropdownChoices(dropdownsByColIndex, startCol, choices);
        }
      }
    }
  }

  // 2. Conditional formatting rules
  if (cfMatches.length > 0) {
    const dxfColors = parseDxfColors(stylesXml);
    const cfDoc = parseXmlFragment(
      parser,
      xmlnsAttrs,
      cfMatches.join(""),
      "conditionalFormatting"
    );

    for (const cf of elementsByLocalName(cfDoc, "conditionalFormatting")) {
      const sqref = cf.getAttribute("sqref") ?? "";
      const { startCol, endCol } = parseRefRangeCols(sqref);
      const isRowScope = endCol - startCol >= 2;

      for (const rule of directChildrenByLocalName(cf, "cfRule")) {
        const type = rule.getAttribute("type") ?? "";
        const operator = rule.getAttribute("operator") ?? undefined;
        const textAttr = rule.getAttribute("text") ?? "";
        const dxfIdRaw = rule.getAttribute("dxfId");
        const dxfId = dxfIdRaw !== null ? Number(dxfIdRaw) : -1;
        const color: ReminderColor =
          dxfId >= 0 && dxfId < dxfColors.length ? dxfColors[dxfId] : "amber";
        const rawFormulae = directChildrenByLocalName(rule, "formula").map(
          (f) => f.textContent ?? ""
        );

        let targetCol = startCol;
        let conditions: Condition[] = [];
        let label = "";

        if (type === "cellIs") {
          if (operator === "between" && rawFormulae.length >= 2) {
            const v1 = stripQuotes(rawFormulae[0]);
            const v2 = stripQuotes(rawFormulae[1]);
            conditions = [
              { id: uuidv4(), field: "", operator: "gte", value: v1 },
              { id: uuidv4(), field: "", operator: "lte", value: v2 },
            ];
            label = `Between ${v1} and ${v2}`;
          } else {
            const op = mapCellIsOperator(operator);
            if (!op || rawFormulae.length === 0) {
              skippedCfCount++;
              continue;
            }
            const v = stripQuotes(rawFormulae[0]);
            conditions = [{ id: uuidv4(), field: "", operator: op, value: v }];
            label = `${operator} ${v}`;
          }
        } else if (type === "containsText" || type === "notContainsText") {
          if (!textAttr) {
            skippedCfCount++;
            continue;
          }
          const op: ConditionOperator =
            type === "containsText" ? "contains" : "not_contains";
          conditions = [
            { id: uuidv4(), field: "", operator: op, value: textAttr },
          ];
          label = `${type === "containsText" ? "Contains" : "Excludes"} "${textAttr}"`;
        } else if (
          type === "containsBlanks" ||
          type === "notContainsBlanks"
        ) {
          const op: ConditionOperator =
            type === "containsBlanks" ? "is_empty" : "is_not_empty";
          conditions = [{ id: uuidv4(), field: "", operator: op }];
          label = type === "containsBlanks" ? "Is empty" : "Is not empty";
        } else if (type === "expression" && rawFormulae.length > 0) {
          const expr = rawFormulae[0].trim().replace(/^=/, "");
          const simple = expr.match(
            /^\$?([A-Za-z]+)\$?\d+\s*(==|=|<>|!=|>=|<=|>|<)\s*(.+)$/
          );
          if (!simple) {
            skippedCfCount++;
            continue;
          }
          targetCol = colLettersToZeroIndex(simple[1]);
          const sym = simple[2];
          const val = stripQuotes(simple[3]);
          const op: ConditionOperator =
            sym === "=" || sym === "=="
              ? "equals"
              : sym === "<>" || sym === "!="
                ? "not_equals"
                : sym === ">="
                  ? "gte"
                  : sym === "<="
                    ? "lte"
                    : sym === ">"
                      ? "gt"
                      : "lt";
          conditions = [{ id: uuidv4(), field: "", operator: op, value: val }];
          label = `${sym} ${val}`;
        } else {
          skippedCfCount++;
          continue;
        }

        cfRules.push({
          name: `Excel rule: ${label}`,
          colIndex: targetCol,
          config: {
            color,
            scope: isRowScope ? "row" : "cell",
            targetField: null,
            when: { match: "all", conditions },
          },
        });
      }
    }
  }

  return { dropdownsByColIndex, cfRules, skippedCfCount };
}
