import { useEffect, useState } from "react";
import {
  pickExportFolder,
  resolveInitialExportDir,
  runExport,
  sanitizeFileBaseName,
  type ExportBoardBundle,
  type ExportFormat,
} from "@/lib/exportEngine";
import { notify } from "@/lib/notifications";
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
import { Download, FolderOpen, X } from "lucide-react";

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  defaultFileName: string;
  bundles: ExportBoardBundle[];
  allRecordsBundles?: ExportBoardBundle[];
  scopeLabel?: string;
  defaultFormat?: ExportFormat;
}

export function ExportModal({
  open,
  onClose,
  defaultFileName,
  bundles,
  allRecordsBundles,
  scopeLabel,
  defaultFormat = "xlsx",
}: ExportModalProps) {
  const [fileName, setFileName] = useState(defaultFileName);
  const [dir, setDir] = useState("");
  const [format, setFormat] = useState<ExportFormat>(defaultFormat);
  const [scope, setScope] = useState<"current" | "all">("current");
  const [applyColors, setApplyColors] = useState(true);
  const [includeMetaSheet, setIncludeMetaSheet] = useState(true);
  const [exporting, setExporting] = useState(false);

  const activeBundles =
    scope === "all" && allRecordsBundles ? allRecordsBundles : bundles;
  const canExportCsv = activeBundles.length === 1;

  useEffect(() => {
    if (!open) return;
    setFileName(sanitizeFileBaseName(defaultFileName));
    setFormat(defaultFormat);
    setScope("current");
    void resolveInitialExportDir().then((resolved) => {
      if (resolved) setDir(resolved);
    });
  }, [open, defaultFileName, defaultFormat]);

  useEffect(() => {
    if (format === "csv" && !canExportCsv) {
      setFormat("xlsx");
    }
  }, [format, canExportCsv]);

  async function handleBrowse() {
    try {
      const picked = await pickExportFolder(dir);
      if (picked) setDir(picked);
    } catch (err) {
      notify.error("Could not open folder picker", String(err));
    }
  }

  async function handleExport(e: React.FormEvent) {
    e.preventDefault();
    if (!dir.trim() || !fileName.trim()) return;
    setExporting(true);
    try {
      const savedPath = await runExport({
        bundles: activeBundles,
        dir,
        fileName,
        format,
        applyColors,
        includeMetaSheet,
      });
      notify.success("Export complete", `Saved to ${savedPath}`);
      onClose();
    } catch (err) {
      console.error("Export failed:", err);
      notify.error(
        "Export failed",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setExporting(false);
    }
  }

  const formatOptions: { value: ExportFormat; label: string }[] = [
    { value: "xlsx", label: "Excel Workbook (.xlsx)" },
    ...(canExportCsv
      ? [{ value: "csv" as const, label: "CSV (.csv)" }]
      : []),
    { value: "json", label: "LegeRok Backup (.json)" },
  ];

  const hasAllScopeOption =
    Boolean(allRecordsBundles) &&
    allRecordsBundles!.length === 1 &&
    bundles.length === 1 &&
    allRecordsBundles![0].records.length !== bundles[0].records.length;

  return (
    <Modal open={open} onClose={onClose} zIndexClass="z-50">
      <Card className="w-full max-w-lg shadow-xl">
        <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Download className="size-4 text-primary" />
            Export Data
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            tooltip="Close"
          >
            <X className="size-4" />
          </Button>
        </CardHeader>

        <form onSubmit={(e) => void handleExport(e)}>
          <CardContent className="space-y-4 py-4">
            {/* File name */}
            <div className="space-y-1.5">
              <Label htmlFor="export-filename">File name</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="export-filename"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="legerok-export"
                  className="flex-1"
                  disabled={exporting}
                />
                <span className="text-xs font-mono text-muted-foreground px-2.5 py-2 rounded-xl border bg-muted/40 shrink-0">
                  .{format}
                </span>
              </div>
            </div>

            {/* Location */}
            <div className="space-y-1.5">
              <Label htmlFor="export-location">Save location</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="export-location"
                  value={dir}
                  onChange={(e) => setDir(e.target.value)}
                  placeholder="C:\Users\...\Downloads"
                  className="flex-1 font-mono text-xs"
                  disabled={exporting}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={exporting}
                  onClick={() => void handleBrowse()}
                >
                  <FolderOpen className="size-4" />
                  Browse
                </Button>
              </div>
            </div>

            {/* Format */}
            <div className="space-y-1.5">
              <Label htmlFor="export-format">Format</Label>
              <Select
                id="export-format"
                value={format}
                onValueChange={(v) => setFormat(v as ExportFormat)}
                disabled={exporting}
                options={formatOptions}
              />
              <p className="text-xs text-muted-foreground">
                {format === "xlsx"
                  ? "Formatted Excel sheets with evaluated formula values."
                  : format === "csv"
                    ? "Plain UTF-8 comma-separated values (data only)."
                    : "Lossless JSON backup of fields, formulas, records, rules, and view state."}
              </p>
            </div>

            {/* Scope */}
            {hasAllScopeOption ? (
              <div className="space-y-1.5">
                <Label htmlFor="export-scope">Records to include</Label>
                <Select
                  id="export-scope"
                  value={scope}
                  onValueChange={(v) => setScope(v as "current" | "all")}
                  disabled={exporting}
                  options={[
                    {
                      value: "current",
                      label: `${scopeLabel ?? "Current view"} (${bundles[0].records.length} ${bundles[0].records.length === 1 ? "row" : "rows"})`,
                    },
                    {
                      value: "all",
                      label: `All board records (${allRecordsBundles![0].records.length} ${allRecordsBundles![0].records.length === 1 ? "row" : "rows"})`,
                    },
                  ]}
                />
              </div>
            ) : (
              scopeLabel && (
                <p className="text-xs text-muted-foreground">
                  Scope: <span className="font-medium text-foreground">{scopeLabel}</span>
                </p>
              )
            )}

            {/* Excel options */}
            {format === "xlsx" && (
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3">
                <label className="flex items-center gap-2.5 text-sm cursor-pointer select-none">
                  <Checkbox
                    checked={applyColors}
                    onChange={(e) => setApplyColors(e.target.checked)}
                  />
                  <span>Apply rule &amp; reminder colors to cells</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer select-none">
                  <Checkbox
                    checked={includeMetaSheet}
                    onChange={(e) => setIncludeMetaSheet(e.target.checked)}
                  />
                  <span>
                    Include <code className="text-xs font-mono">_LegeRok_Meta</code>{" "}
                    schema &amp; rules sheet (lossless re-import)
                  </span>
                </label>
              </div>
            )}
          </CardContent>

          <CardFooter className="flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exporting}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={exporting || !dir.trim() || !fileName.trim()}
            >
              <Download className="size-4" />
              {exporting ? "Exporting..." : "Export"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </Modal>
  );
}
