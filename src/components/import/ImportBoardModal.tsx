import { useEffect, useMemo, useRef, useState } from "react";
import type { Board, Field, FieldType, RecordData } from "@/types";
import { createBoard, getBoards, saveBoardViewState } from "@/lib/boards";
import { createField, getFields, parseFieldOptions } from "@/lib/fields";
import { notify } from "@/lib/notifications";
import {
  bulkCreateRecords,
  bulkRestoreRecords,
  createRecord,
  getRecords,
} from "@/lib/records";
import {
  extractExcelExternalMetadata,
  type ExcelExternalMetadata,
} from "@/lib/excelMetaReader";
import { createFormatRule, getBoardRules, restoreBoardRule } from "@/lib/rules/db";
import {
  computeDuplicateViolations,
  computeFormLogic,
  computeViolations,
} from "@/lib/rules/formRules";
import {
  coerceCellValue,
  findRoundTripWarnings,
  parseSpreadsheetFile,
  parseWorkbookSheet,
  summarizeImportValidation,
  type DetectedColumn,
  type ParsedSpreadsheet,
} from "@/lib/spreadsheet";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import {
  AlertTriangle,
  Calendar,
  FileSpreadsheet,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  X,
} from "lucide-react";

const AUTO_SCAN_ROW_LIMIT = 2000;

const IMPORT_TYPES: { value: FieldType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "long_text", label: "Long Text" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "number", label: "Number" },
  { value: "date", label: "Date" },
  { value: "datetime", label: "Date & Time" },
  { value: "single_select", label: "Single Select" },
  { value: "multi_select", label: "Multi Select" },
  { value: "checkbox", label: "Checkbox" },
  { value: "url", label: "URL" },
  { value: "formula", label: "Formula (computed)" },
];

interface ImportBoardModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (boardId: string) => Promise<void>;
}

interface SheetImportDraft {
  boardName: string;
  headerRowIndex: number;
  columns: DetectedColumn[];
  externalMeta: ExcelExternalMetadata | null;
  importExternalCfRules: boolean;
  restoreMetaRules: boolean;
  scanSkippedForSize: boolean;
  invalidCellMode: "clear" | "skip";
  assumedYear: number;
}

export function ImportBoardModal({
  open,
  onClose,
  onImported,
}: ImportBoardModalProps) {
  const [fileName, setFileName] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedSpreadsheet | null>(null);
  const [boardName, setBoardName] = useState("");
  const [columns, setColumns] = useState<DetectedColumn[]>([]);
  const [restoreMetaRules, setRestoreMetaRules] = useState(true);
  const [externalMeta, setExternalMeta] =
    useState<ExcelExternalMetadata | null>(null);
  const [importExternalCfRules, setImportExternalCfRules] = useState(true);
  const [scanningExternal, setScanningExternal] = useState(false);
  const [scanSkippedForSize, setScanSkippedForSize] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const scanSeqRef = useRef(0);
  const sheetDraftsRef = useRef<Map<string, SheetImportDraft>>(new Map());

  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [existingBoards, setExistingBoards] = useState<Board[]>([]);
  const [targetBoardId, setTargetBoardId] = useState("");
  const [targetFields, setTargetFields] = useState<Field[]>([]);
  const [checkRulesOnAppend, setCheckRulesOnAppend] = useState(true);
  const [invalidCellMode, setInvalidCellMode] = useState<"clear" | "skip">("clear");
  const [assumedYear, setAssumedYear] = useState<number>(() =>
    new Date().getFullYear()
  );
  const [batchSelected, setBatchSelected] = useState<Record<string, boolean>>({});
  const [batchNames, setBatchNames] = useState<Record<string, string>>({});
  const [batchStatusLabel, setBatchStatusLabel] = useState<string | null>(null);
  const [newChoiceDrafts, setNewChoiceDrafts] = useState<Record<number, string>>({});
  const [isDragging, setIsDragging] = useState(false);

  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    void getBoards().then((list) => {
      setExistingBoards(list);
      if (list.length > 0 && !targetBoardId) {
        setTargetBoardId(list[0].id);
      }
    });
  }, [open]);

  useEffect(() => {
    if (!open || targetMode !== "existing" || !targetBoardId) return;
    void getFields(targetBoardId).then((fields) => {
      setTargetFields(fields);
      setColumns((prev) =>
        prev.map((col) => {
          const match = fields.find(
            (f) => f.name.toLowerCase() === col.header.toLowerCase()
          );
          return {
            ...col,
            targetFieldId: match?.id ?? "__skip",
            include: Boolean(match),
          };
        })
      );
    });
  }, [open, targetMode, targetBoardId]);

  function reset() {
    scanSeqRef.current++;
    sheetDraftsRef.current.clear();
    setFileName("");
    setSelectedFile(null);
    setParsed(null);
    setBoardName("");
    setColumns([]);
    setRestoreMetaRules(true);
    setExternalMeta(null);
    setImportExternalCfRules(true);
    setScanningExternal(false);
    setScanSkippedForSize(false);
    setImportProgress(null);
    setTargetMode("new");
    setInvalidCellMode("clear");
    setAssumedYear(new Date().getFullYear());
    setBatchSelected({});
    setBatchNames({});
    setBatchStatusLabel(null);
    setNewChoiceDrafts({});
    setIsDragging(false);
  }

  function applyExternalDropdowns(
    cols: DetectedColumn[],
    ext: ExcelExternalMetadata | null,
    rawRows: unknown[][] = []
  ): DetectedColumn[] {
    if (!ext) return cols;

    // Group candidate choice values referenced by CF rules per column index.
    const inferredByCol = new Map<number, string[]>();
    for (const draft of ext.cfRules) {
      for (const cond of draft.config.when.conditions) {
        if (
          (cond.operator === "equals" || cond.operator === "not_equals") &&
          typeof cond.value === "string"
        ) {
          const v = cond.value.trim();
          if (!v) continue;
          const list = inferredByCol.get(draft.colIndex) ?? [];
          if (!list.includes(v)) list.push(v);
          inferredByCol.set(draft.colIndex, list);
        }
      }
    }

    return cols.map((col) => {
      const colKey = col.excelColIndex ?? col.index;
      const defined = ext.dropdownsByColIndex.get(colKey) ?? [];
      const inferred = inferredByCol.get(colKey) ?? [];

      // If Excel defines a strict Yes/No dropdown, keep mapping it to Checkbox.
      if (defined.length === 2) {
        const lower = defined.map((c) => c.toLowerCase());
        if (lower.includes("yes") && lower.includes("no")) {
          return {
            ...col,
            fieldType: "checkbox",
            options: undefined,
            choiceSources: undefined,
          };
        }
      }

      const isSelect =
        defined.length > 0 ||
        col.fieldType === "single_select" ||
        col.fieldType === "multi_select";
      if (!isSelect) return col;

      // Observe all unique cell values (not just the first 50 rows).
      const observedSet = new Set<string>();
      for (const row of rawRows) {
        const v = String(row?.[col.index] ?? "").trim();
        if (v) observedSet.add(v);
        if (observedSet.size >= 50) break;
      }
      const observed = Array.from(observedSet);

      // Combine in strict authority order: Defined -> Inferred -> Observed.
      const combined: string[] = [];
      const addUnique = (items: string[]) => {
        for (const item of items) {
          if (!combined.includes(item)) combined.push(item);
        }
      };
      addUnique(defined);
      addUnique(inferred);
      addUnique(observed);

      const finalChoices = combined.length > 0 ? combined : (col.options?.choices ?? []);
      return {
        ...col,
        fieldType:
          defined.length > 0 && col.fieldType !== "multi_select"
            ? "single_select"
            : col.fieldType,
        options: { ...col.options, choices: finalChoices },
        choiceSources: {
          defined: defined.length > 0 ? defined : undefined,
          inferred: inferred.length > 0 ? inferred : undefined,
          observed: observed.length > 0 ? observed : undefined,
        },
      };
    });
  }

  function startExternalScan(
    source: ArrayBuffer | File,
    name: string,
    sheetName: string,
    sheetJsWorkbook?: typeof parsed extends null ? undefined : NonNullable<typeof parsed>["workbook"],
    rowsForObserved: unknown[][] = []
  ) {
    const seq = ++scanSeqRef.current;
    setScanningExternal(true);
    setScanSkippedForSize(false);
    void extractExcelExternalMetadata(source, sheetName, name, sheetJsWorkbook)
      .then((extMeta) => {
        if (scanSeqRef.current !== seq) return;
        setExternalMeta(extMeta);
        setImportExternalCfRules(extMeta.cfRules.length > 0);
        setColumns((prev) =>
          applyExternalDropdowns(prev, extMeta, rowsForObserved)
        );
      })
      .catch((err) => {
        if (scanSeqRef.current !== seq) return;
        console.warn("Could not inspect Excel styling/CF metadata:", err);
      })
      .finally(() => {
        if (scanSeqRef.current === seq) {
          setScanningExternal(false);
        }
      });
  }

  async function loadSelectedFile(file: File) {
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    if (!["xlsx", "xls", "csv", "json"].includes(ext)) {
      notify.error(
        "Unsupported file type",
        "Please choose a single .xlsx, .xls, .csv, or .json file."
      );
      return;
    }
    try {
      scanSeqRef.current++;
      sheetDraftsRef.current.clear();
      const result = await parseSpreadsheetFile(file);
      setFileName(file.name);
      setSelectedFile(file);
      setParsed(result);
      setBoardName(result.suggestedBoardName);
      setExternalMeta(null);
      setImportExternalCfRules(false);
      setScanningExternal(false);
      setColumns(result.columns);
      setRestoreMetaRules(Boolean(result.matchedMeta));
      setTargetMode("new");

      if (
        result.kind === "spreadsheet" &&
        !result.matchedMeta &&
        file.name.toLowerCase().endsWith(".xlsx")
      ) {
        if (result.rawRows.length > AUTO_SCAN_ROW_LIMIT) {
          setScanSkippedForSize(true);
        } else {
          setScanSkippedForSize(false);
          startExternalScan(
            result.rawBuffer ?? file,
            file.name,
            result.selectedSheet,
            result.workbook,
            result.rawRows
          );
        }
      } else {
        setScanSkippedForSize(false);
      }
    } catch (err) {
      notify.error(
        "Failed to read file",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadSelectedFile(file);
  }

  async function handleFileDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;
    if (files.length > 1) {
      notify.warning(
        "One file at a time",
        "Please drop only a single file to import."
      );
      return;
    }
    await loadSelectedFile(files[0]);
  }

  function saveCurrentSheetDraft() {
    if (!parsed || parsed.kind !== "spreadsheet" || !parsed.selectedSheet) return;
    sheetDraftsRef.current.set(parsed.selectedSheet, {
      boardName,
      headerRowIndex: parsed.headerRowIndex,
      columns,
      externalMeta,
      importExternalCfRules,
      restoreMetaRules,
      scanSkippedForSize,
      invalidCellMode,
      assumedYear,
    });
  }

  function handleSheetChange(nextSheet: string) {
    if (!parsed?.workbook || nextSheet === parsed.selectedSheet) return;
    try {
      scanSeqRef.current++;
      saveCurrentSheetDraft();

      const saved = sheetDraftsRef.current.get(nextSheet);
      const next = parseWorkbookSheet(
        parsed.workbook,
        fileName,
        nextSheet,
        parsed.metaBundles,
        saved?.headerRowIndex ?? 0
      );
      const nextWithBuf = { ...next, rawBuffer: parsed.rawBuffer };
      setParsed(nextWithBuf);
      setScanningExternal(false);

      if (saved) {
        setBoardName(batchNames[nextSheet] ?? saved.boardName);
        setColumns(saved.columns);
        setExternalMeta(saved.externalMeta);
        setImportExternalCfRules(saved.importExternalCfRules);
        setRestoreMetaRules(saved.restoreMetaRules);
        setScanSkippedForSize(saved.scanSkippedForSize);
        setInvalidCellMode(saved.invalidCellMode);
        setAssumedYear(saved.assumedYear);
        return;
      }

      const nextBoardName = batchNames[nextSheet] ?? next.suggestedBoardName;
      setBoardName(nextBoardName);
      setExternalMeta(null);
      setImportExternalCfRules(false);
      setColumns(next.columns);
      setRestoreMetaRules(Boolean(next.matchedMeta));
      setInvalidCellMode("clear");

      if (!next.matchedMeta && fileName.toLowerCase().endsWith(".xlsx")) {
        if (next.rawRows.length > AUTO_SCAN_ROW_LIMIT) {
          setScanSkippedForSize(true);
        } else if (parsed.rawBuffer ?? selectedFile) {
          setScanSkippedForSize(false);
          startExternalScan(
            (parsed.rawBuffer ?? selectedFile)!,
            fileName,
            next.selectedSheet,
            next.workbook,
            next.rawRows
          );
        }
      } else {
        setScanSkippedForSize(false);
      }
    } catch (err) {
      notify.error(
        "Failed to switch sheet",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function handleHeaderRowChange(nextIndex: number) {
    if (!parsed?.workbook) return;
    try {
      const next = parseWorkbookSheet(
        parsed.workbook,
        fileName,
        parsed.selectedSheet,
        parsed.metaBundles,
        nextIndex
      );
      setParsed(next);
      setColumns(applyExternalDropdowns(next.columns, externalMeta, next.rawRows));
      setRestoreMetaRules(Boolean(next.matchedMeta));
    } catch (err) {
      notify.error(
        "Failed to update header row",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function updateColumn(index: number, patch: Partial<DetectedColumn>) {
    setColumns((prev) =>
      prev.map((col, idx) => (idx === index ? { ...col, ...patch } : col))
    );
  }

  async function handleJsonRestore() {
    if (!parsed?.jsonBundles || parsed.jsonBundles.length === 0) return;
    setImporting(true);
    try {
      let lastBoardId = "";
      let totalRecords = 0;
      let totalRules = 0;

      for (let i = 0; i < parsed.jsonBundles.length; i++) {
        const bundle = parsed.jsonBundles[i];
        const name =
          i === 0 && parsed.jsonBundles.length === 1 && boardName.trim()
            ? boardName.trim()
            : bundle.board.name;
        const board = await createBoard(
          name,
          bundle.board.description ?? undefined
        );
        lastBoardId = board.id;

        for (const f of bundle.fields) {
          await createField(board.id, {
            name: f.name,
            key: f.key,
            type: f.type,
            options: parseFieldOptions(f.options),
            required: f.required === 1,
          });
        }

        if (bundle.records.length > 0) {
          await bulkRestoreRecords(board.id, bundle.records);
          totalRecords += bundle.records.length;
        }

        for (const rule of bundle.rules) {
          await restoreBoardRule(board.id, rule);
          totalRules++;
        }

        if (bundle.viewState) {
          await saveBoardViewState(board.id, bundle.viewState);
        }
      }

      notify.success(
        "Backup restored",
        `Restored ${parsed.jsonBundles.length} ${parsed.jsonBundles.length === 1 ? "board" : "boards"}, ${totalRecords} records, and ${totalRules} rules.`
      );
      reset();
      await onImported(lastBoardId);
    } catch (err) {
      notify.error(
        "Restore failed",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setImporting(false);
    }
  }

  const effectiveAssumedYear =
    Number.isInteger(assumedYear) && assumedYear >= 1000 && assumedYear <= 9999
      ? assumedYear
      : new Date().getFullYear();

  const batchSheetPreviews = useMemo(() => {
    if (!parsed || parsed.kind !== "spreadsheet" || !parsed.workbook || parsed.sheetNames.length < 2) {
      return [];
    }
    return parsed.sheetNames.map((sheetName) => {
      try {
        const sheetParsed = parseWorkbookSheet(
          parsed.workbook!,
          fileName,
          sheetName,
          parsed.metaBundles,
          0
        );
        const mappings = sheetParsed.columns
          .filter((c) => c.include && c.fieldName.trim())
          .map((c) => ({
            colIndex: c.index,
            label: c.fieldName.trim(),
            type: c.fieldType,
            options: c.options,
          }));
        const validation = summarizeImportValidation(
          sheetParsed.rawRows,
          mappings,
          effectiveAssumedYear
        );
        return {
          sheetName,
          parsed: sheetParsed,
          validation,
          error: null as string | null,
        };
      } catch (err) {
        return {
          sheetName,
          parsed: null as ParsedSpreadsheet | null,
          validation: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    });
  }, [parsed, fileName, effectiveAssumedYear]);

  useEffect(() => {
    if (batchSheetPreviews.length === 0) return;
    setBatchSelected((prev) => {
      const next: Record<string, boolean> = {};
      for (const item of batchSheetPreviews) {
        next[item.sheetName] =
          item.sheetName in prev ? prev[item.sheetName] : Boolean(item.parsed);
      }
      return next;
    });
    setBatchNames((prev) => {
      const next: Record<string, string> = {};
      for (const item of batchSheetPreviews) {
        next[item.sheetName] =
          item.sheetName in prev
            ? prev[item.sheetName]
            : item.parsed?.suggestedBoardName ?? item.sheetName;
      }
      return next;
    });
  }, [batchSheetPreviews]);

  const selectedBatchSheets = useMemo(
    () =>
      batchSheetPreviews.filter(
        (item) => item.parsed && batchSelected[item.sheetName]
      ),
    [batchSheetPreviews, batchSelected]
  );

  async function handleBatchImport() {
    if (!parsed?.workbook || selectedBatchSheets.length === 0) return;
    saveCurrentSheetDraft();
    setImporting(true);
    try {
      let lastBoardId = "";
      let totalBoards = 0;
      let totalFields = 0;
      let totalRecords = 0;
      let totalRules = 0;
      let skippedLargeScans = 0;

      for (let s = 0; s < selectedBatchSheets.length; s++) {
        const item = selectedBatchSheets[s];
        const draft = sheetDraftsRef.current.get(item.sheetName);
        const sheetParsed =
          draft && draft.headerRowIndex !== 0
            ? parseWorkbookSheet(
                parsed.workbook,
                fileName,
                item.sheetName,
                parsed.metaBundles,
                draft.headerRowIndex
              )
            : item.parsed!;
        const desiredName =
          (batchNames[item.sheetName] ?? draft?.boardName ?? "").trim() ||
          sheetParsed.suggestedBoardName ||
          item.sheetName;

        setBatchStatusLabel(
          `Importing sheet ${s + 1} of ${selectedBatchSheets.length}: "${desiredName}"...`
        );

        let cols = draft ? draft.columns : sheetParsed.columns;
        let extMeta: ExcelExternalMetadata | null = draft?.externalMeta ?? null;
        if (
          !extMeta &&
          !sheetParsed.matchedMeta &&
          fileName.toLowerCase().endsWith(".xlsx")
        ) {
          if (sheetParsed.rawRows.length > AUTO_SCAN_ROW_LIMIT) {
            skippedLargeScans++;
          } else {
            try {
              extMeta = await extractExcelExternalMetadata(
                parsed.rawBuffer ?? selectedFile!,
                sheetParsed.selectedSheet,
                fileName,
                parsed.workbook
              );
              cols = applyExternalDropdowns(cols, extMeta, sheetParsed.rawRows);
            } catch (err) {
              console.warn(
                `Could not scan Excel metadata for sheet "${sheetParsed.selectedSheet}":`,
                err
              );
            }
          }
        }

        const sheetInvalidMode = draft?.invalidCellMode ?? invalidCellMode;
        const sheetAssumedYear = draft
          ? Number.isInteger(draft.assumedYear) &&
            draft.assumedYear >= 1000 &&
            draft.assumedYear <= 9999
            ? draft.assumedYear
            : effectiveAssumedYear
          : effectiveAssumedYear;
        const sheetRestoreMetaRules = draft?.restoreMetaRules ?? restoreMetaRules;
        const sheetImportCfRules = draft?.importExternalCfRules ?? true;

        const included = cols.filter((c) => c.include && c.fieldName.trim());
        if (included.length === 0) continue;

        const board = await createBoard(
          desiredName,
          sheetParsed.matchedMeta?.board.description ?? undefined
        );
        lastBoardId = board.id;
        totalBoards++;

        const createdFields: { col: DetectedColumn; field: Field }[] = [];
        for (const col of included) {
          let options = col.options ? { ...col.options } : null;
          if (
            col.fieldType === "single_select" ||
            col.fieldType === "multi_select"
          ) {
            if (!options?.choices || options.choices.length === 0) {
              const unique = Array.from(
                new Set(
                  sheetParsed.rawRows
                    .map((r) => String(r[col.index] ?? "").trim())
                    .filter(Boolean)
                )
              ).slice(0, 50);
              options = { ...options, choices: unique };
            }
          } else if (options && "choices" in options) {
            const { choices: _removedChoices, ...restOptions } = options;
            options = Object.keys(restOptions).length > 0 ? restOptions : null;
          }

          const field = await createField(board.id, {
            name: col.fieldName.trim(),
            key: col.preservedKey,
            type: col.fieldType,
            options,
            required: col.required,
          });
          createdFields.push({ col, field });
        }
        totalFields += createdFields.length;

        const validation = summarizeImportValidation(
          sheetParsed.rawRows,
          createdFields.map(({ col, field }) => ({
            colIndex: col.index,
            label: field.name,
            type: field.type,
            options: parseFieldOptions(field.options),
          })),
          sheetAssumedYear
        );
        const skipIndices =
          sheetInvalidMode === "skip"
            ? validation.invalidRowIndices
            : new Set<number>();

        const recordsToInsert: RecordData[] = [];
        for (let r = 0; r < sheetParsed.rawRows.length; r++) {
          if (skipIndices.has(r)) continue;
          const row = sheetParsed.rawRows[r];
          const data: RecordData = {};
          for (const { col, field } of createdFields) {
            if (field.type === "formula" || col.options?.formula) continue;
            data[field.key] = coerceCellValue(
              row[col.index],
              field.type,
              parseFieldOptions(field.options),
              sheetAssumedYear
            );
          }
          recordsToInsert.push(data);
        }

        if (recordsToInsert.length > 0) {
          await bulkCreateRecords(board.id, recordsToInsert);
          totalRecords += recordsToInsert.length;
        }

        if (sheetParsed.matchedMeta && sheetRestoreMetaRules) {
          for (const rule of sheetParsed.matchedMeta.rules) {
            await restoreBoardRule(board.id, rule);
            totalRules++;
          }
          if (sheetParsed.matchedMeta.viewState) {
            await saveBoardViewState(board.id, sheetParsed.matchedMeta.viewState);
          }
        } else if (extMeta && sheetImportCfRules && extMeta.cfRules.length > 0) {
          const fieldByColIndex = new Map(
            createdFields.map(({ col, field }) => [
              col.excelColIndex ?? col.index,
              field,
            ])
          );
          for (const draft of extMeta.cfRules) {
            const targetField = fieldByColIndex.get(draft.colIndex);
            if (!targetField) continue;
            const mappedConditions = draft.config.when.conditions.map((c) => ({
              ...c,
              field: targetField.key,
            }));
            await createFormatRule(board.id, {
              name: draft.name,
              enabled: true,
              config: {
                ...draft.config,
                targetField:
                  draft.config.scope === "cell" ? targetField.key : null,
                when: { ...draft.config.when, conditions: mappedConditions },
              },
            });
            totalRules++;
          }
        }
      }

      if (totalBoards === 0) {
        notify.warning("Nothing imported", "No valid sheets were selected.");
        return;
      }

      const rulesPart = totalRules > 0 ? `, and ${totalRules} rules` : "";
      const scanPart =
        skippedLargeScans > 0
          ? ` Skipped formatting scan on ${skippedLargeScans} large ${skippedLargeScans === 1 ? "sheet" : "sheets"}.`
          : "";
      notify.success(
        "Batch import complete",
        `Created ${totalBoards} ${totalBoards === 1 ? "board" : "boards"}, ${totalFields} fields, ${totalRecords.toLocaleString()} records${rulesPart}.${scanPart}`
      );
      reset();
      await onImported(lastBoardId);
    } catch (err) {
      notify.error(
        "Batch import failed",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBatchStatusLabel(null);
      setImporting(false);
    }
  }

  async function handleImport() {
    if (!parsed) return;
    if (parsed.kind === "json") {
      await handleJsonRestore();
      return;
    }

    if (targetMode === "new" && parsed.sheetNames.length > 1) {
      await handleBatchImport();
      return;
    }

    if (targetMode === "existing") {
      if (!targetBoardId) return;
      const mapped = columns.filter(
        (c) => c.targetFieldId && c.targetFieldId !== "__skip"
      );
      if (mapped.length === 0) {
        notify.warning(
          "No columns mapped",
          "Map at least one column to an existing field."
        );
        return;
      }

      setImporting(true);
      try {
        const fieldById = new Map(targetFields.map((f) => [f.id, f]));
        const skipIndices =
          invalidCellMode === "skip"
            ? importValidation.invalidRowIndices
            : new Set<number>();
        const recordsToInsert: RecordData[] = [];
        for (let r = 0; r < parsed.rawRows.length; r++) {
          if (skipIndices.has(r)) continue;
          const row = parsed.rawRows[r];
          const data: RecordData = {};
          for (const col of mapped) {
            const target = fieldById.get(col.targetFieldId!);
            if (!target || target.type === "formula") continue;
            data[target.key] = coerceCellValue(
              row[col.index],
              target.type,
              parseFieldOptions(target.options),
              effectiveAssumedYear
            );
          }
          recordsToInsert.push(data);
        }

        if (checkRulesOnAppend) {
          const [existingRecords, boardRules] = await Promise.all([
            getRecords(targetBoardId),
            getBoardRules(targetBoardId),
          ]);
          const pool = [...existingRecords];
          let added = 0;
          let skipped = 0;

          for (const data of recordsToInsert) {
            const logic = computeFormLogic(boardRules, targetFields, data, null);
            const violations = [
              ...computeViolations(boardRules, targetFields, data, null, logic.hidden),
              ...computeDuplicateViolations(
                boardRules,
                targetFields,
                data,
                pool,
                null,
                logic.hidden
              ),
            ];
            if (violations.some((v) => v.severity === "error")) {
              skipped++;
              continue;
            }
            const created = await createRecord(targetBoardId, data);
            pool.push(created);
            added++;
          }

          if (skipped === 0) {
            notify.success(
              "Rows imported",
              `Added ${added} ${added === 1 ? "record" : "records"} to the selected board.`
            );
          } else if (added > 0) {
            notify.warning(
              "Partially imported",
              `Added ${added}; skipped ${skipped} blocked by validation or duplicate rules.`
            );
          } else {
            notify.error(
              "Import blocked",
              `All ${skipped} rows were blocked by validation or duplicate rules.`
            );
          }
        } else {
          await bulkCreateRecords(targetBoardId, recordsToInsert);
          notify.success(
            "Rows imported",
            `Added ${recordsToInsert.length} records to the selected board.`
          );
        }
        reset();
        await onImported(targetBoardId);
      } catch (err) {
        notify.error(
          "Import failed",
          err instanceof Error ? err.message : String(err)
        );
      } finally {
        setImporting(false);
      }
      return;
    }

    if (!boardName.trim()) return;
    const included = columns.filter((c) => c.include && c.fieldName.trim());
    if (included.length === 0) {
      notify.warning(
        "No columns selected",
        "Select at least one column to import."
      );
      return;
    }

    setImporting(true);
    try {
      const board = await createBoard(
        boardName.trim(),
        parsed.matchedMeta?.board.description ?? undefined
      );

      const createdFields: { col: DetectedColumn; field: Field }[] = [];
      for (const col of included) {
        let options = col.options ? { ...col.options } : null;
        if (
          col.fieldType === "single_select" ||
          col.fieldType === "multi_select"
        ) {
          if (!options?.choices || options.choices.length === 0) {
            const unique = Array.from(
              new Set(
                parsed.rawRows
                  .map((r) => String(r[col.index] ?? "").trim())
                  .filter(Boolean)
              )
            ).slice(0, 50);
            options = { ...options, choices: unique };
          }
        } else if (options && "choices" in options) {
          // Strip leftover select choices only on save when final type isn't a select.
          const { choices: _removedChoices, ...restOptions } = options;
          options = Object.keys(restOptions).length > 0 ? restOptions : null;
        }

        const field = await createField(board.id, {
          name: col.fieldName.trim(),
          key: col.preservedKey,
          type: col.fieldType,
          options,
          required: col.required,
        });
        createdFields.push({ col, field });
      }

      const skipIndices =
        invalidCellMode === "skip"
          ? importValidation.invalidRowIndices
          : new Set<number>();
      const recordsToInsert: RecordData[] = [];
      for (let r = 0; r < parsed.rawRows.length; r++) {
        if (skipIndices.has(r)) continue;
        const row = parsed.rawRows[r];
        const data: RecordData = {};
        for (const { col, field } of createdFields) {
          if (field.type === "formula" || col.options?.formula) continue;
          data[field.key] = coerceCellValue(
            row[col.index],
            field.type,
            parseFieldOptions(field.options),
            effectiveAssumedYear
          );
        }
        recordsToInsert.push(data);
      }

      if (recordsToInsert.length > 0) {
        await bulkCreateRecords(board.id, recordsToInsert, (done, total) => {
          if (total > 100) setImportProgress({ done, total });
        });
      }
      setImportProgress(null);

      let restoredRulesCount = 0;
      if (parsed.matchedMeta && restoreMetaRules) {
        for (const rule of parsed.matchedMeta.rules) {
          await restoreBoardRule(board.id, rule);
          restoredRulesCount++;
        }
        if (parsed.matchedMeta.viewState) {
          await saveBoardViewState(board.id, parsed.matchedMeta.viewState);
        }
      } else if (
        !parsed.matchedMeta &&
        externalMeta &&
        importExternalCfRules &&
        externalMeta.cfRules.length > 0
      ) {
        const fieldByColIndex = new Map(
          createdFields.map(({ col, field }) => [
            col.excelColIndex ?? col.index,
            field,
          ])
        );
        for (const draft of externalMeta.cfRules) {
          const targetField = fieldByColIndex.get(draft.colIndex);
          if (!targetField) continue;
          const mappedConditions = draft.config.when.conditions.map((c) => ({
            ...c,
            field: targetField.key,
          }));
          await createFormatRule(board.id, {
            name: draft.name,
            enabled: true,
            config: {
              ...draft.config,
              targetField:
                draft.config.scope === "cell" ? targetField.key : null,
              when: { ...draft.config.when, conditions: mappedConditions },
            },
          });
          restoredRulesCount++;
        }
      }

      notify.success(
        "Spreadsheet imported",
        restoredRulesCount > 0
          ? `Created "${board.name}" with ${createdFields.length} fields, ${recordsToInsert.length} records, and ${restoredRulesCount} rules.`
          : `Created "${board.name}" with ${createdFields.length} fields and ${recordsToInsert.length} records.`
      );
      reset();
      await onImported(board.id);
    } catch (err) {
      notify.error(
        "Import failed",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setImporting(false);
    }
  }

  const allSelected =
    columns.length > 0 && columns.every((c) => c.include);
  const roundTripWarnings =
    parsed?.kind === "spreadsheet" && targetMode === "new"
      ? findRoundTripWarnings(parsed.matchedMeta, columns)
      : { missingColumns: [], affectedRules: [] };

  const importValidation = useMemo(() => {
    if (!parsed || parsed.kind !== "spreadsheet") {
      return {
        totalInvalidRows: 0,
        invalidRowIndices: new Set<number>(),
        byColumn: [],
        yearInferredCount: 0,
        yearInferredColumns: [],
      };
    }
    if (targetMode === "existing") {
      const fieldById = new Map(targetFields.map((f) => [f.id, f]));
      const mappings = columns
        .filter((c) => c.targetFieldId && c.targetFieldId !== "__skip")
        .flatMap((c) => {
          const target = fieldById.get(c.targetFieldId!);
          if (!target) return [];
          return [
            {
              colIndex: c.index,
              label: target.name,
              type: target.type,
              options: parseFieldOptions(target.options),
            },
          ];
        });
      return summarizeImportValidation(
        parsed.rawRows,
        mappings,
        effectiveAssumedYear
      );
    }
    const mappings = columns
      .filter((c) => c.include && c.fieldName.trim())
      .map((c) => ({
        colIndex: c.index,
        label: c.fieldName.trim(),
        type: c.fieldType,
        options: c.options,
      }));
    return summarizeImportValidation(
      parsed.rawRows,
      mappings,
      effectiveAssumedYear
    );
  }, [parsed, targetMode, targetFields, columns, effectiveAssumedYear]);

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      zIndexClass="z-40"
    >
      <Card className="w-full max-w-2xl max-h-[85vh] flex flex-col shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between border-b pb-4">
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5 text-primary" />
            Import Data
          </CardTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            <X className="size-4" />
          </Button>
        </CardHeader>

        <CardContent className="flex-1 overflow-y-auto space-y-5 pt-4">
          {!parsed ? (
            <label
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!isDragging) setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragging(false);
              }}
              onDrop={(e) => void handleFileDrop(e)}
              className={`flex flex-col items-center justify-center border-2 border-dashed rounded-2xl p-10 cursor-pointer transition-colors text-center space-y-2 ${
                isDragging
                  ? "border-primary bg-primary/10"
                  : "hover:bg-muted/30"
              }`}
            >
              <Upload className="size-8 text-muted-foreground" />
              <p className="text-sm font-medium">
                Drag &amp; drop or choose an Excel (.xlsx, .xls), CSV (.csv), or LegeRok Backup (.json) file
              </p>
              <p className="text-xs text-muted-foreground">
                LegeRok exports with board settings or .json backups restore field types, formulas, and rules automatically.
              </p>
              <input
                type="file"
                accept=".xlsx,.xls,.csv,.json"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
            </label>
          ) : parsed.kind === "json" ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 flex items-start gap-2.5 text-xs">
                <Sparkles className="size-4 text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-foreground">
                    LegeRok Backup Detected ({parsed.jsonBundles?.length ?? 0}{" "}
                    {parsed.jsonBundles?.length === 1 ? "board" : "boards"})
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    All fields, formulas, choices, decimal precision, records, rules, and view settings will be restored.
                  </p>
                </div>
              </div>

              {parsed.jsonBundles?.length === 1 && (
                <div className="space-y-1.5">
                  <Label htmlFor="import-json-board-name">Board Name</Label>
                  <Input
                    id="import-json-board-name"
                    value={boardName}
                    onChange={(e) => setBoardName(e.target.value)}
                  />
                </div>
              )}

              <div className="border rounded-xl divide-y max-h-60 overflow-y-auto">
                {parsed.jsonBundles?.map((b, idx) => (
                  <div
                    key={`${b.board.id}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <span className="font-medium truncate">{b.board.name}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {b.fields.length} fields · {b.records.length} records ·{" "}
                      {b.rules.length} rules
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              {parsed.matchedMeta && (
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2 text-xs">
                  <div className="flex items-start gap-2.5">
                    <Sparkles className="size-4 text-primary shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-foreground">
                        LegeRok board settings detected
                      </p>
                      <p className="text-muted-foreground mt-0.5">
                        Exact field types, formulas, choices, and decimals are pre-mapped while using the sheet for live row data.
                      </p>
                    </div>
                  </div>
                  {targetMode === "new" && parsed.matchedMeta.rules.length > 0 && (
                    <label className="flex items-center gap-2 pl-6 cursor-pointer select-none text-foreground">
                      <Checkbox
                        checked={restoreMetaRules}
                        onChange={(e) => setRestoreMetaRules(e.target.checked)}
                      />
                      <span>
                        Restore {parsed.matchedMeta.rules.length}{" "}
                        {parsed.matchedMeta.rules.length === 1 ? "rule" : "rules"}{" "}
                        (formatting, reminders, validation) &amp; view state
                      </span>
                    </label>
                  )}
                </div>
              )}

              {!parsed.matchedMeta && scanningExternal && (
                <div className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin shrink-0 text-primary" />
                  <span>Scanning Excel dropdowns &amp; formatting rules...</span>
                </div>
              )}

              {!parsed.matchedMeta &&
                !scanningExternal &&
                scanSkippedForSize &&
                !externalMeta && (
                  <div className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">
                      Large sheet ({parsed.rawRows.length.toLocaleString()} rows) — formatting &amp; dropdown scan was skipped to keep things fast.
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        const source = parsed.rawBuffer ?? selectedFile;
                        if (source) {
                          startExternalScan(
                            source,
                            fileName,
                            parsed.selectedSheet,
                            parsed.workbook,
                            parsed.rawRows
                          );
                        }
                      }}
                    >
                      Scan Formatting
                    </Button>
                  </div>
                )}

              {!parsed.matchedMeta &&
                !scanningExternal &&
                externalMeta &&
                (externalMeta.cfRules.length > 0 ||
                  externalMeta.skippedCfCount > 0 ||
                  externalMeta.dropdownsByColIndex.size > 0) && (
                  <div className="rounded-xl border border-border bg-muted/25 p-3 space-y-2 text-xs">
                    {externalMeta.dropdownsByColIndex.size > 0 && (
                      <p className="text-foreground">
                        Detected{" "}
                        <span className="font-medium">
                          {externalMeta.dropdownsByColIndex.size}
                        </span>{" "}
                        Excel dropdown{" "}
                        {externalMeta.dropdownsByColIndex.size === 1
                          ? "column"
                          : "columns"}{" "}
                        (pre-configured as Single Select / Checkbox).
                      </p>
                    )}
                    {targetMode === "new" && externalMeta.cfRules.length > 0 && (
                      <label className="flex items-center gap-2 cursor-pointer select-none text-foreground">
                        <Checkbox
                          checked={importExternalCfRules}
                          onChange={(e) =>
                            setImportExternalCfRules(e.target.checked)
                          }
                        />
                        <span>
                          Import {externalMeta.cfRules.length} conditional
                          formatting{" "}
                          {externalMeta.cfRules.length === 1 ? "rule" : "rules"}{" "}
                          (nearest LegeRok color)
                        </span>
                      </label>
                    )}
                    {externalMeta.skippedCfCount > 0 && (
                      <p className="text-muted-foreground">
                        {externalMeta.skippedCfCount} unsupported Excel
                        conditional formatting{" "}
                        {externalMeta.skippedCfCount === 1 ? "rule" : "rules"}{" "}
                        (complex formula or style) will be skipped.
                      </p>
                    )}
                  </div>
                )}

              {roundTripWarnings.missingColumns.length > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-medium">
                      Missing or renamed columns:{" "}
                      {roundTripWarnings.missingColumns.join(", ")}
                    </p>
                    {roundTripWarnings.affectedRules.length > 0 && (
                      <p className="opacity-90">
                        Rules referencing these columns may need review after import:{" "}
                        {roundTripWarnings.affectedRules.join(", ")}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {targetMode === "new" && parsed.sheetNames.length > 1 && (
                <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">
                      Worksheets to import ({selectedBatchSheets.length} of{" "}
                      {batchSheetPreviews.filter((s) => s.parsed).length} selected)
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-muted-foreground hidden sm:inline">
                        Click a sheet name to preview &amp; edit
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const valid = batchSheetPreviews.filter((s) => s.parsed);
                          const allChecked = valid.every(
                            (s) => batchSelected[s.sheetName]
                          );
                          setBatchSelected((prev) => {
                            const next = { ...prev };
                            for (const s of valid) {
                              next[s.sheetName] = !allChecked;
                            }
                            return next;
                          });
                        }}
                        className="text-primary hover:underline font-medium"
                      >
                        {batchSheetPreviews
                          .filter((s) => s.parsed)
                          .every((s) => batchSelected[s.sheetName])
                          ? "Select none"
                          : "Select all"}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {batchSheetPreviews.map((item) => {
                      const disabled = !item.parsed;
                      const checked = !disabled && Boolean(batchSelected[item.sheetName]);
                      const isActive = parsed.selectedSheet === item.sheetName;
                      const customName = (batchNames[item.sheetName] ?? "").trim();
                      const showCustom =
                        customName && customName !== item.sheetName;
                      const tip = disabled
                        ? `Skipped: ${item.error ?? "Empty sheet"}`
                        : `${item.parsed!.rawRows.length.toLocaleString()} rows · ${item.parsed!.columns.length} cols${
                            item.validation && item.validation.totalInvalidRows > 0
                              ? ` · ${item.validation.totalInvalidRows} invalid`
                              : ""
                          }`;
                      return (
                        <Tooltip key={item.sheetName} content={tip} side="top">
                          <div
                            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                              disabled
                                ? "border-border bg-muted/30 text-muted-foreground opacity-60"
                                : isActive
                                  ? "border-primary bg-primary/10 text-foreground"
                                  : "border-border bg-background text-foreground hover:bg-muted/40"
                            }`}
                          >
                            <Checkbox
                              checked={checked}
                              disabled={disabled}
                              onChange={(e) =>
                                setBatchSelected((prev) => ({
                                  ...prev,
                                  [item.sheetName]: e.target.checked,
                                }))
                              }
                            />
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => handleSheetChange(item.sheetName)}
                              className="inline-flex items-center gap-1 max-w-[200px] truncate font-medium"
                            >
                              <span className="truncate">{item.sheetName}</span>
                              {showCustom && (
                                <span className="text-muted-foreground font-normal truncate">
                                  · {customName}
                                </span>
                              )}
                            </button>
                          </div>
                        </Tooltip>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {existingBoards.length > 0 && (
                  <div className="space-y-1.5">
                    <Label>Import destination</Label>
                    <Select
                      value={targetMode}
                      onValueChange={(v) => setTargetMode(v as "new" | "existing")}
                      options={[
                        {
                          value: "new",
                          label:
                            parsed.sheetNames.length > 1
                              ? "Create new board(s)"
                              : "Create a new board",
                        },
                        {
                          value: "existing",
                          label: "Add rows to existing board",
                        },
                      ]}
                    />
                  </div>
                )}

                {targetMode === "existing" && parsed.sheetNames.length > 1 && (
                  <div className="space-y-1.5">
                    <Label>Worksheet</Label>
                    <Select
                      value={parsed.selectedSheet}
                      onValueChange={handleSheetChange}
                      options={parsed.sheetNames.map((s) => ({
                        value: s,
                        label: s,
                      }))}
                    />
                  </div>
                )}

                {parsed.headerRowLabels.length > 1 && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Header row</Label>
                    <Select
                      value={String(parsed.headerRowIndex)}
                      onValueChange={(v) => handleHeaderRowChange(Number(v))}
                      options={parsed.headerRowLabels.map((label, idx) => ({
                        value: String(idx),
                        label,
                      }))}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Choose the row containing your column names (rows above it are skipped).
                    </p>
                  </div>
                )}

                {targetMode === "new" ? (
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="import-board-name">
                      {parsed.sheetNames.length > 1
                        ? `Board Name for "${parsed.selectedSheet}"`
                        : "New Board Name"}
                    </Label>
                    <Input
                      id="import-board-name"
                      value={boardName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBoardName(val);
                        if (parsed.selectedSheet) {
                          setBatchNames((prev) => ({
                            ...prev,
                            [parsed.selectedSheet]: val,
                          }));
                        }
                      }}
                    />
                  </div>
                ) : (
                  <div className="space-y-2 sm:col-span-2">
                    <div className="space-y-1.5">
                      <Label>Target Board</Label>
                      <Select
                        value={targetBoardId}
                        onValueChange={setTargetBoardId}
                        options={existingBoards.map((b) => ({
                          value: b.id,
                          label: b.name,
                        }))}
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs cursor-pointer select-none text-muted-foreground">
                      <Checkbox
                        checked={checkRulesOnAppend}
                        onChange={(e) => setCheckRulesOnAppend(e.target.checked)}
                      />
                      <span>
                        Check validation &amp; duplicate rules (skip blocked rows)
                      </span>
                    </label>
                  </div>
                )}
              </div>

              {importValidation.yearInferredCount > 0 && (
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <Calendar className="size-4 text-primary shrink-0 mt-0.5" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-medium text-foreground">
                        {importValidation.yearInferredCount.toLocaleString()}{" "}
                        {importValidation.yearInferredCount === 1
                          ? "date is"
                          : "dates are"}{" "}
                        missing a year
                      </p>
                      <p className="text-muted-foreground truncate">
                        In {importValidation.yearInferredColumns.join(", ")} (e.g.
                        &ldquo;23-Jul&rdquo;, &ldquo;2-Sep&rdquo;). Confirm the
                        year to assign.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Label
                      htmlFor="import-assumed-year"
                      className="text-xs text-muted-foreground"
                    >
                      Assumed year
                    </Label>
                    <Input
                      id="import-assumed-year"
                      type="number"
                      min={1000}
                      max={9999}
                      value={String(assumedYear)}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) setAssumedYear(Math.trunc(n));
                      }}
                      className="h-8 w-24 text-xs"
                    />
                  </div>
                </div>
              )}

              {importValidation.byColumn.length > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs text-amber-800 dark:text-amber-300">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1 min-w-0">
                      <p className="font-medium">
                        Type mismatches found in{" "}
                        {importValidation.totalInvalidRows.toLocaleString()}{" "}
                        {importValidation.totalInvalidRows === 1 ? "row" : "rows"}
                      </p>
                      <ul className="space-y-0.5 opacity-90">
                        {importValidation.byColumn.map((item) => (
                          <li key={`${item.label}-${item.type}`} className="truncate">
                            <span className="font-medium">{item.label}</span> (
                            {item.type}): {item.count.toLocaleString()} invalid
                            {item.samples.length > 0
                              ? ` — e.g. ${item.samples.map((s) => `"${s}"`).join(", ")}`
                              : ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1 pl-6">
                    <span className="opacity-80">On invalid value:</span>
                    <Select
                      value={invalidCellMode}
                      onValueChange={(v) =>
                        setInvalidCellMode(v as "clear" | "skip")
                      }
                      options={[
                        {
                          value: "clear",
                          label: "Clear invalid cells (keep rows)",
                        },
                        {
                          value: "skip",
                          label: `Skip ${importValidation.totalInvalidRows.toLocaleString()} invalid ${importValidation.totalInvalidRows === 1 ? "row" : "rows"}`,
                        },
                      ]}
                      className="h-8 text-xs w-64"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <div className="flex items-center gap-2">
                    <span>
                      Map Columns (
                      {targetMode === "existing"
                        ? columns.filter(
                            (c) => c.targetFieldId && c.targetFieldId !== "__skip"
                          ).length
                        : columns.filter((c) => c.include).length}{" "}
                      selected)
                    </span>
                    {targetMode === "new" && (
                      <button
                        type="button"
                        onClick={() =>
                          setColumns((prev) =>
                            prev.map((c) => ({ ...c, include: !allSelected }))
                          )
                        }
                        className="text-primary hover:underline"
                      >
                        {allSelected ? "Deselect all" : "Select all"}
                      </button>
                    )}
                  </div>
                  <span>{parsed.rawRows.length} rows detected</span>
                </div>

                <div className="border rounded-xl divide-y max-h-72 overflow-y-auto">
                  {columns.map((col, idx) => {
                    const sampleStr = col.sampleValue ?? "";
                    const isSelectCol =
                      targetMode === "new" &&
                      col.include &&
                      (col.fieldType === "single_select" ||
                        col.fieldType === "multi_select");
                    const colChoices = col.options?.choices ?? [];
                    const definedSet = new Set(col.choiceSources?.defined ?? []);
                    const inferredSet = new Set(col.choiceSources?.inferred ?? []);
                    const draftChoice = newChoiceDrafts[col.index] ?? "";

                    return (
                      <div key={col.index} className="p-2.5 text-sm space-y-2">
                        <div className="flex items-center gap-3">
                          {targetMode === "new" && (
                            <Checkbox
                              checked={col.include}
                              onChange={(e) =>
                                updateColumn(idx, { include: e.target.checked })
                              }
                            />
                          )}
                          <div className="flex-1 min-w-0">
                            {targetMode === "new" ? (
                              <Input
                                value={col.fieldName}
                                disabled={!col.include}
                                onChange={(e) =>
                                  updateColumn(idx, { fieldName: e.target.value })
                                }
                                className="h-8"
                              />
                            ) : (
                              <p className="font-medium truncate text-sm">
                                {col.header}
                              </p>
                            )}
                            {sampleStr && (
                              <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                                Sample: {sampleStr}
                              </p>
                            )}
                          </div>
                          {targetMode === "new" ? (
                            <Select
                              className="w-44 shrink-0"
                              value={col.fieldType}
                              disabled={!col.include}
                              onValueChange={(next) =>
                                updateColumn(idx, { fieldType: next as FieldType })
                              }
                              options={IMPORT_TYPES}
                            />
                          ) : (
                            <Select
                              className="w-48 shrink-0"
                              value={col.targetFieldId ?? "__skip"}
                              onValueChange={(next) =>
                                updateColumn(idx, {
                                  targetFieldId: next,
                                  include: next !== "__skip",
                                })
                              }
                              options={[
                                { value: "__skip", label: "— Skip column —" },
                                ...targetFields
                                  .filter((f) => f.type !== "formula")
                                  .map((f) => ({
                                    value: f.id,
                                    label: `${f.name} (${f.type})`,
                                  })),
                              ]}
                            />
                          )}
                        </div>

                        {isSelectCol && (
                          <div className="pl-7 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {colChoices.map((choice) => {
                                const origin = definedSet.has(choice)
                                  ? "Defined in Excel dropdown"
                                  : inferredSet.has(choice)
                                    ? "Inferred from Excel formatting rule"
                                    : col.choiceSources?.observed?.includes(choice)
                                      ? "Observed in sheet cells"
                                      : "Added manually";
                                const isInferredOnly =
                                  !definedSet.has(choice) && inferredSet.has(choice);
                                return (
                                  <Tooltip key={choice} content={origin} side="top">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] border ${
                                        isInferredOnly
                                          ? "border-dashed border-amber-500/50 bg-amber-500/10 text-foreground"
                                          : "border-border bg-muted/50 text-foreground"
                                      }`}
                                    >
                                      <span>{choice}</span>
                                      <button
                                        type="button"
                                        aria-label={`Remove choice ${choice}`}
                                        onClick={() =>
                                          updateColumn(idx, {
                                            options: {
                                              ...col.options,
                                              choices: colChoices.filter(
                                                (c) => c !== choice
                                              ),
                                            },
                                          })
                                        }
                                        className="text-muted-foreground hover:text-foreground"
                                      >
                                        <X className="size-2.5" />
                                      </button>
                                    </span>
                                  </Tooltip>
                                );
                              })}
                              <div className="inline-flex items-center gap-1">
                                <Input
                                  placeholder="Add choice..."
                                  value={draftChoice}
                                  onChange={(e) =>
                                    setNewChoiceDrafts((prev) => ({
                                      ...prev,
                                      [col.index]: e.target.value,
                                    }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key !== "Enter") return;
                                    e.preventDefault();
                                    const val = draftChoice.trim();
                                    if (!val || colChoices.includes(val)) return;
                                    updateColumn(idx, {
                                      options: {
                                        ...col.options,
                                        choices: [...colChoices, val],
                                      },
                                    });
                                    setNewChoiceDrafts((prev) => ({
                                      ...prev,
                                      [col.index]: "",
                                    }));
                                  }}
                                  className="h-6 w-28 text-[11px] px-2"
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  tooltip="Add choice"
                                  disabled={!draftChoice.trim()}
                                  onClick={() => {
                                    const val = draftChoice.trim();
                                    if (!val || colChoices.includes(val)) return;
                                    updateColumn(idx, {
                                      options: {
                                        ...col.options,
                                        choices: [...colChoices, val],
                                      },
                                    });
                                    setNewChoiceDrafts((prev) => ({
                                      ...prev,
                                      [col.index]: "",
                                    }));
                                  }}
                                >
                                  <Plus className="size-3" />
                                </Button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </CardContent>

        <CardFooter className="flex justify-end gap-2 border-t pt-4">
          <Button
            variant="outline"
            onClick={() => {
              reset();
              onClose();
            }}
            disabled={importing}
          >
            Cancel
          </Button>
          {parsed && (
            <Button
              onClick={() => void handleImport()}
              disabled={
                importing ||
                (parsed.kind === "spreadsheet" &&
                  targetMode === "new" &&
                  parsed.sheetNames.length <= 1 &&
                  !boardName.trim()) ||
                (parsed.kind === "spreadsheet" &&
                  targetMode === "new" &&
                  parsed.sheetNames.length > 1 &&
                  selectedBatchSheets.length === 0)
              }
            >
              {importing
                ? batchStatusLabel
                  ? batchStatusLabel
                  : importProgress
                    ? `Importing ${importProgress.done.toLocaleString()} / ${importProgress.total.toLocaleString()}...`
                    : "Importing..."
                : parsed.kind === "json"
                  ? "Restore Backup"
                  : targetMode === "existing"
                    ? `Import ${parsed.rawRows.length} Rows`
                    : parsed.sheetNames.length > 1
                      ? selectedBatchSheets.length === 1
                        ? `Create "${(batchNames[selectedBatchSheets[0].sheetName] ?? selectedBatchSheets[0].parsed?.suggestedBoardName ?? selectedBatchSheets[0].sheetName).trim()}" (${selectedBatchSheets[0].parsed?.rawRows.length.toLocaleString() ?? 0} rows)`
                        : `Import ${selectedBatchSheets.length} Sheets as Boards`
                      : `Create Board & Import ${parsed.rawRows.length} Rows`}
            </Button>
          )}
        </CardFooter>
      </Card>
    </Modal>
  );
}
