import { useEffect, useState } from "react";
import {
  Check,
  Database,
  Download,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  Plug,
  RotateCcw,
  Sun,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { ExportModal } from "@/components/boards/ExportModal";
import { ModulesView } from "@/components/modules/ModulesView";
import { getBoards, getBoardViewState } from "@/lib/boards";
import { getDb } from "@/lib/db";
import type { ExportBoardBundle } from "@/lib/exportEngine";
import { getFields } from "@/lib/fields";
import { clearAllNotifications, notify } from "@/lib/notifications";
import { getRecords } from "@/lib/records";
import { getBoardRules } from "@/lib/rules/db";
import {
  getThemeMode,
  setThemeMode,
  subscribeTheme,
  type ThemeMode,
} from "@/lib/theme";

export type SettingsTab = "appearance" | "modules" | "general";

interface WorkspaceStats {
  boards: number;
  fields: number;
  records: number;
  archived: number;
  rules: number;
}

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  enabledModuleIds: string[];
  onToggleModule: (moduleId: string, enabled: boolean) => Promise<void>;
  onOpenModule: (moduleId: string) => void;
  onOpenImport?: () => void;
  onOpenShortcuts?: () => void;
  onClose: () => void;
}

const THEME_OPTIONS: {
  mode: ThemeMode;
  label: string;
  description: string;
  icon: typeof Sun;
}[] = [
  {
    mode: "system",
    label: "System",
    description: "Follow your Windows light or dark setting automatically.",
    icon: Monitor,
  },
  {
    mode: "light",
    label: "Light",
    description: "Clean bright surfaces for daytime work.",
    icon: Sun,
  },
  {
    mode: "dark",
    label: "Dark",
    description: "Low-glare dark surfaces for night or dim rooms.",
    icon: Moon,
  },
];

export function SettingsModal({
  open,
  initialTab = "appearance",
  enabledModuleIds,
  onToggleModule,
  onOpenModule,
  onOpenImport,
  onOpenShortcuts,
  onClose,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode);
  const [stats, setStats] = useState<WorkspaceStats | null>(null);
  const [preparingExport, setPreparingExport] = useState(false);
  const [workspaceExportBundles, setWorkspaceExportBundles] = useState<
    ExportBoardBundle[] | null
  >(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    return subscribeTheme(setTheme);
  }, []);

  useEffect(() => {
    if (!open || tab !== "general") return;
    let cancelled = false;
    async function loadStats() {
      try {
        const db = await getDb();
        const [bRows, fRows, rRows, ruRows] = await Promise.all([
          db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM boards"),
          db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM fields"),
          db.select<{ total: number; archived: number | null }[]>(
            "SELECT COUNT(*) as total, SUM(CASE WHEN archived_at IS NOT NULL THEN 1 ELSE 0 END) as archived FROM records"
          ),
          db.select<{ c: number }[]>("SELECT COUNT(*) as c FROM board_rules"),
        ]);
        if (cancelled) return;
        setStats({
          boards: bRows[0]?.c ?? 0,
          fields: fRows[0]?.c ?? 0,
          records: rRows[0]?.total ?? 0,
          archived: rRows[0]?.archived ?? 0,
          rules: ruRows[0]?.c ?? 0,
        });
      } catch (err) {
        console.error("Failed to load workspace stats:", err);
      }
    }
    void loadStats();
    return () => {
      cancelled = true;
    };
  }, [open, tab]);

  async function handleExportWorkspace() {
    setPreparingExport(true);
    try {
      const boards = await getBoards();
      if (boards.length === 0) {
        notify.info("Nothing to export", "Create at least one board first.");
        return;
      }
      const bundles = await Promise.all(
        boards.map(async (board) => {
          const [fields, records, rules, viewState] = await Promise.all([
            getFields(board.id),
            getRecords(board.id),
            getBoardRules(board.id),
            getBoardViewState(board.id),
          ]);
          return { board, fields, records, rules, viewState };
        })
      );
      setWorkspaceExportBundles(bundles);
    } catch (err) {
      notify.error(
        "Failed to prepare workspace export",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setPreparingExport(false);
    }
  }

  function handleResetUiCache() {
    try {
      const prefixes = [
        "legerok:nav-history:",
        "legerok:scroll:",
        "legerok:board-ui:",
        "legerok:col-widths:",
        "legerok:recent-boards:",
        "legerok:app-ui:",
      ];
      const toRemove = Object.keys(window.localStorage).filter((k) =>
        prefixes.some((p) => k.startsWith(p))
      );
      for (const k of toRemove) {
        window.localStorage.removeItem(k);
      }
      notify.success(
        "UI cache cleared",
        "Reset saved scroll, panel, column-width, and navigation history."
      );
    } catch {
      // ignore storage errors
    }
  }

  const navItems: {
    id: SettingsTab;
    label: string;
    icon: typeof Palette;
    badge?: number;
  }[] = [
    { id: "appearance", label: "Appearance", icon: Palette },
    {
      id: "modules",
      label: "Modules",
      icon: Plug,
      badge: enabledModuleIds.length,
    },
    { id: "general", label: "General & Data", icon: Database },
  ];

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!workspaceExportBundles) onClose();
      }}
      zIndexClass="z-50"
    >
      <Card className="w-[min(92vw,1060px)] h-[min(88vh,760px)] flex flex-col overflow-hidden shadow-xl p-0 gap-0">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b px-5 py-3.5 shrink-0">
          <h2 className="text-base font-semibold tracking-tight">Settings</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Two-Pane Body */}
        <div className="flex-1 min-h-0 flex">
          {/* Left Settings Nav */}
          <nav className="w-52 shrink-0 border-r bg-muted/25 p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
                    active
                      ? "bg-accent text-accent-foreground font-medium"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="size-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-primary/15 text-primary">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Settings Content */}
          <div className="flex-1 min-w-0 overflow-y-auto p-6">
            {tab === "appearance" && (
              <div className="space-y-6 max-w-xl">
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    Appearance
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Choose how LegeRok looks on this device.
                  </p>
                </div>

                <div className="space-y-3">
                  <p className="text-sm font-medium">Theme</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {THEME_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const selected = theme === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => setThemeMode(opt.mode)}
                          className={`relative text-left rounded-2xl border p-3.5 transition-all ${
                            selected
                              ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                              : "border-border hover:bg-muted/40"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2.5">
                            <span
                              className={`flex size-8 items-center justify-center rounded-xl ${
                                selected
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              <Icon className="size-4" />
                            </span>
                            {selected && (
                              <Check className="size-4 text-primary" />
                            )}
                          </div>
                          <p className="text-sm font-medium">{opt.label}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                            {opt.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {tab === "modules" && (
              <ModulesView
                embedded
                enabledModuleIds={enabledModuleIds}
                onToggleModule={onToggleModule}
                onOpenModule={(moduleId) => {
                  onOpenModule(moduleId);
                  onClose();
                }}
              />
            )}

            {tab === "general" && (
              <div className="space-y-6 max-w-2xl">
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    General &amp; Data
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Inspect workspace stats, back up or restore your data, and manage local caches.
                  </p>
                </div>

                {/* Live Workspace Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: "Boards", value: stats?.boards ?? "—" },
                    { label: "Fields", value: stats?.fields ?? "—" },
                    {
                      label: "Records",
                      value: stats
                        ? stats.archived > 0
                          ? `${stats.records} (${stats.archived} arch.)`
                          : stats.records
                        : "—",
                    },
                    { label: "Rules", value: stats?.rules ?? "—" },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-2xl border bg-muted/20 px-4 py-3"
                    >
                      <p className="text-xs text-muted-foreground">
                        {item.label}
                      </p>
                      <p className="text-lg font-semibold tracking-tight mt-0.5 tabular-nums">
                        {item.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Backup & Restore */}
                <div className="divide-y rounded-2xl border">
                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="text-sm font-medium">
                        Export full workspace
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Save all boards, fields, formulas, records, and rules as a portable .json backup or multi-sheet .xlsx workbook.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={preparingExport}
                      onClick={() => void handleExportWorkspace()}
                    >
                      <Download className="size-3.5" />
                      {preparingExport ? "Preparing..." : "Export"}
                    </Button>
                  </div>

                  {onOpenImport && (
                    <div className="flex items-center justify-between gap-4 p-4">
                      <div>
                        <p className="text-sm font-medium">
                          Import or restore backup
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Restore boards from a .json backup or import a spreadsheet (.xlsx, .csv).
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          onClose();
                          onOpenImport();
                        }}
                      >
                        <Upload className="size-3.5" />
                        Import
                      </Button>
                    </div>
                  )}
                </div>

                {/* Caches */}
                <div className="divide-y rounded-2xl border">
                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="text-sm font-medium">
                        Recently used input history
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Clear saved field suggestions shown in text inputs.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        try {
                          window.localStorage.removeItem(
                            "legerok:input-history:v1"
                          );
                          notify.success(
                            "Input history cleared",
                            "Removed all saved input suggestions."
                          );
                        } catch {
                          // ignore
                        }
                      }}
                    >
                      Clear
                    </Button>
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="text-sm font-medium">
                        Notification history
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Remove all stored notifications from the Notification
                        Bell.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void clearAllNotifications().then(() =>
                          notify.info(
                            "Notifications cleared",
                            "Your notification history is now empty."
                          )
                        );
                      }}
                    >
                      Clear
                    </Button>
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="text-sm font-medium">
                        UI &amp; navigation cache
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Reset saved scroll positions, column widths, open panels, and Back/Forward history (keeps theme and SQLite data).
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleResetUiCache}
                    >
                      <RotateCcw className="size-3.5" />
                      Reset
                    </Button>
                  </div>
                </div>

                <div className="rounded-2xl border bg-muted/20 p-4 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-sm font-medium">LegeRok</p>
                    <p className="text-xs text-muted-foreground">
                      Version 0.1.0 · Local-first data stored in SQLite on this
                      device.
                    </p>
                  </div>
                  {onOpenShortcuts && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        onClose();
                        onOpenShortcuts();
                      }}
                    >
                      <Keyboard className="size-3.5" />
                      Shortcuts
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>

      <ExportModal
        open={workspaceExportBundles !== null}
        onClose={() => setWorkspaceExportBundles(null)}
        defaultFileName="legerok-workspace-backup"
        defaultFormat="json"
        bundles={workspaceExportBundles ?? []}
        scopeLabel={
          workspaceExportBundles
            ? `Full workspace (${workspaceExportBundles.length} ${workspaceExportBundles.length === 1 ? "board" : "boards"})`
            : undefined
        }
      />
    </Modal>
  );
}
