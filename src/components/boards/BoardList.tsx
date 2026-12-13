import { useEffect, useMemo, useState } from "react";
import type { Board } from "@/types";
import type { LegeRokModule } from "@/sdk/types";
import type { SettingsTab } from "@/components/settings/SettingsModal";
import {
  deleteBoards,
  duplicateBoards,
  getBoardViewState,
  setBoardsPinned,
} from "@/lib/boards";
import { getFields } from "@/lib/fields";
import { notify } from "@/lib/notifications";
import { isEditableEventTarget } from "@/lib/shortcuts";
import { getRecords } from "@/lib/records";
import { getAllRules, getBoardRules } from "@/lib/rules/db";
import { computeActiveReminders, isReminder } from "@/lib/rules/reminders";
import type { ExportBoardBundle } from "@/lib/exportEngine";
import { ExportModal } from "@/components/boards/ExportModal";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tooltip } from "@/components/ui/tooltip";
import {
  ArrowRight,
  BellRing,
  CheckSquare,
  Clock,
  Copy,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Pin,
  PinOff,
  Plug,
  Plus,
  Settings,
  Trash2,
  Zap,
} from "lucide-react";

const RECENT_BOARDS_KEY = "legerok:recent-boards:v1";
const BOARDS_VIEW_KEY = "legerok:home-boards-view:v1";
const MAX_RECENT_BOARDS = 4;

type BoardsViewMode = "block" | "list";

export function recordBoardVisit(boardId: string): void {
  try {
    const raw = localStorage.getItem(RECENT_BOARDS_KEY);
    const prev: string[] = raw ? JSON.parse(raw) : [];
    const next = [
      boardId,
      ...(Array.isArray(prev) ? prev.filter((id) => id !== boardId) : []),
    ].slice(0, MAX_RECENT_BOARDS);
    localStorage.setItem(RECENT_BOARDS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function readRecentBoardIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_BOARDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readViewMode(): BoardsViewMode {
  try {
    return localStorage.getItem(BOARDS_VIEW_KEY) === "list" ? "list" : "block";
  } catch {
    return "block";
  }
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

interface AttentionItem {
  board: Board;
  count: number;
}

interface BoardListProps {
  boards: Board[];
  loading: boolean;
  activeModules: LegeRokModule[];
  onOpenBoard: (boardId: string) => void;
  onOpenCreate: () => void;
  onOpenImport: () => void;
  onOpenModule: (moduleId: string) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onBoardsChanged: () => Promise<void>;
}

export function BoardList({
  boards,
  loading,
  activeModules,
  onOpenBoard,
  onOpenCreate,
  onOpenImport,
  onOpenModule,
  onOpenSettings,
  onBoardsChanged,
}: BoardListProps) {
  const [attentionItems, setAttentionItems] = useState<AttentionItem[]>([]);
  const [viewMode, setViewMode] = useState<BoardsViewMode>(readViewMode);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyAction, setBusyAction] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [exportBundles, setExportBundles] = useState<ExportBoardBundle[] | null>(
    null
  );

  // Home keyboard shortcuts (V = toggle Block/List, N = new board)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableEventTarget(e.target)) return;
      if (confirmDeleteOpen) return;
      const key = e.key.toLowerCase();
      if (key === "v") {
        e.preventDefault();
        setViewMode((prev) => {
          const next = prev === "block" ? "list" : "block";
          try {
            localStorage.setItem(BOARDS_VIEW_KEY, next);
          } catch {
            // ignore
          }
          return next;
        });
      } else if (key === "n") {
        e.preventDefault();
        onOpenCreate();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmDeleteOpen, onOpenCreate]);

  const recentBoards = useMemo(() => {
    const recentIds = readRecentBoardIds();
    const byId = new Map(boards.map((b) => [b.id, b]));
    return recentIds
      .map((id) => byId.get(id))
      .filter((b): b is Board => Boolean(b));
  }, [boards]);

  // Prune selected IDs when boards change
  useEffect(() => {
    const valid = new Set(boards.map((b) => b.id));
    setSelectedIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [boards]);

  useEffect(() => {
    let cancelled = false;
    async function loadAttention() {
      if (boards.length === 0) {
        if (!cancelled) setAttentionItems([]);
        return;
      }
      try {
        const allReminders = await getAllRules("reminder");
        const enabledByBoard = new Map<string, ReturnType<typeof allReminders.filter>>();
        for (const rule of allReminders) {
          if (!isReminder(rule) || !rule.enabled) continue;
          const list = enabledByBoard.get(rule.boardId) ?? [];
          list.push(rule);
          enabledByBoard.set(rule.boardId, list);
        }

        const now = new Date();
        const results: AttentionItem[] = [];
        for (const board of boards) {
          const rules = enabledByBoard.get(board.id);
          if (!rules || rules.length === 0) continue;
          const [fields, records] = await Promise.all([
            getFields(board.id),
            getRecords(board.id),
          ]);
          const activeRecords = records.filter((r) => !r.archived_at);
          const activeMap = computeActiveReminders(
            rules.filter(isReminder),
            fields,
            activeRecords,
            now
          );
          if (activeMap.size > 0) {
            results.push({ board, count: activeMap.size });
          }
        }
        if (!cancelled) setAttentionItems(results);
      } catch (err) {
        console.error("Failed to compute home attention summary:", err);
      }
    }
    loadAttention();
    return () => {
      cancelled = true;
    };
  }, [boards]);

  function handleChangeView(mode: BoardsViewMode) {
    setViewMode(mode);
    try {
      localStorage.setItem(BOARDS_VIEW_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }

  function toggleSelectMode() {
    setSelectMode((prev) => {
      if (prev) setSelectedIds(new Set());
      return !prev;
    });
  }

  function toggleSelected(boardId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(boardId)) next.delete(boardId);
      else next.add(boardId);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selectedIds.size === boards.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(boards.map((b) => b.id)));
    }
  }

  const selectedBoards = useMemo(
    () => boards.filter((b) => selectedIds.has(b.id)),
    [boards, selectedIds]
  );
  const allSelectedPinned =
    selectedBoards.length > 0 && selectedBoards.every((b) => Boolean(b.pinned));

  async function handleBulkPin() {
    if (selectedIds.size === 0) return;
    setBusyAction(true);
    try {
      const nextPinned = !allSelectedPinned;
      await setBoardsPinned(Array.from(selectedIds), nextPinned);
      await onBoardsChanged();
      notify.success(
        nextPinned ? "Boards pinned" : "Boards unpinned",
        `${selectedIds.size} ${selectedIds.size === 1 ? "board" : "boards"} updated.`
      );
    } catch (err) {
      console.error("Failed to update pinned boards:", err);
      notify.error("Pin failed", String(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBulkDuplicate() {
    if (selectedIds.size === 0) return;
    setBusyAction(true);
    try {
      const created = await duplicateBoards(Array.from(selectedIds));
      await onBoardsChanged();
      setSelectedIds(new Set());
      setSelectMode(false);
      notify.success(
        "Boards duplicated",
        `Created ${created.length} ${created.length === 1 ? "copy" : "copies"}.`
      );
    } catch (err) {
      console.error("Failed to duplicate boards:", err);
      notify.error("Duplicate failed", String(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleBulkExport() {
    if (selectedBoards.length === 0) return;
    setBusyAction(true);
    try {
      const items = await Promise.all(
        selectedBoards.map(async (board) => {
          const [fields, records, rules, viewState] = await Promise.all([
            getFields(board.id),
            getRecords(board.id),
            getBoardRules(board.id),
            getBoardViewState(board.id),
          ]);
          return {
            board,
            fields,
            records: records.filter((r) => !r.archived_at),
            rules,
            viewState,
          };
        })
      );
      setExportBundles(items);
    } catch (err) {
      console.error("Failed to prepare export:", err);
      notify.error("Export failed", String(err));
    } finally {
      setBusyAction(false);
    }
  }

  async function handleConfirmBulkDelete() {
    if (selectedIds.size === 0) return;
    setBusyAction(true);
    setConfirmDeleteOpen(false);
    const count = selectedIds.size;
    try {
      await deleteBoards(Array.from(selectedIds));
      await onBoardsChanged();
      setSelectedIds(new Set());
      setSelectMode(false);
      notify.success(
        "Boards deleted",
        `Deleted ${count} ${count === 1 ? "board" : "boards"}.`
      );
    } catch (err) {
      console.error("Failed to delete boards:", err);
      notify.error("Delete failed", String(err));
    } finally {
      setBusyAction(false);
    }
  }

  const totalAttention = attentionItems.reduce((sum, item) => sum + item.count, 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Loading boards...</p>
      </div>
    );
  }

  return (
    <div className="w-full p-6 md:p-8 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Home</h1>
          <p className="text-muted-foreground mt-1">
            Overview of your boards, reminders, and active modules.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onOpenImport}>
            <FileSpreadsheet className="size-4" />
            Import Spreadsheet
          </Button>
          <Button onClick={onOpenCreate}>
            <Plus className="size-4" />
            New Board
          </Button>
        </div>
      </div>

      {/* Needs Attention */}
      {totalAttention > 0 && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="py-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-300">
              <BellRing className="size-4 shrink-0" />
              <span>
                {totalAttention} {totalAttention === 1 ? "record needs" : "records need"} attention
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {attentionItems.map(({ board, count }) => (
                <button
                  key={board.id}
                  type="button"
                  onClick={() => onOpenBoard(board.id)}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-500/30 bg-background/80 px-3 py-1.5 text-xs font-medium hover:bg-background transition-colors cursor-pointer"
                >
                  <span className="truncate max-w-48">{board.name}</span>
                  <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    {count}
                  </span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recently Opened */}
      {recentBoards.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Clock className="size-4" />
            <span>Recently opened</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {recentBoards.map((board) => (
              <Card
                key={board.id}
                className="hover:ring-primary/40 transition-all cursor-pointer"
                onClick={() => onOpenBoard(board.id)}
              >
                <CardContent className="flex items-center justify-between py-3.5">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{board.name}</p>
                    {board.description && (
                      <p className="text-xs text-muted-foreground truncate mt-0.5">
                        {board.description}
                      </p>
                    )}
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground shrink-0" />
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* All Boards */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <LayoutGrid className="size-4" />
            <span>All boards ({boards.length})</span>
          </div>

          {boards.length > 0 && (
            <div className="flex items-center gap-2">
              {/* Block / List View Toggle */}
              <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
                <Tooltip content="Block view" side="top">
                  <button
                    type="button"
                    aria-label="Block view"
                    onClick={() => handleChangeView("block")}
                    className={`p-1.5 rounded-md transition-colors ${
                      viewMode === "block"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <LayoutGrid className="size-3.5" />
                  </button>
                </Tooltip>
                <Tooltip content="List view" side="top">
                  <button
                    type="button"
                    aria-label="List view"
                    onClick={() => handleChangeView("list")}
                    className={`p-1.5 rounded-md transition-colors ${
                      viewMode === "list"
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <List className="size-3.5" />
                  </button>
                </Tooltip>
              </div>

              {/* Multiselect Toggle */}
              <Button
                type="button"
                variant={selectMode ? "default" : "outline"}
                size="sm"
                onClick={toggleSelectMode}
              >
                <CheckSquare className="size-3.5" />
                {selectMode ? "Done" : "Select"}
              </Button>
            </div>
          )}
        </div>

        {/* Bulk Action Bar */}
        {selectMode && boards.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-2.5">
            <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer select-none">
              <Checkbox
                checked={selectedIds.size === boards.length && boards.length > 0}
                onChange={toggleSelectAll}
              />
              <span>
                {selectedIds.size > 0
                  ? `${selectedIds.size} selected`
                  : "Select all"}
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectedIds.size === 0 || busyAction}
                onClick={() => void handleBulkPin()}
              >
                {allSelectedPinned ? (
                  <>
                    <PinOff className="size-3.5" />
                    Unpin
                  </>
                ) : (
                  <>
                    <Pin className="size-3.5" />
                    Pin
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectedIds.size === 0 || busyAction}
                onClick={() => void handleBulkDuplicate()}
              >
                <Copy className="size-3.5" />
                Duplicate
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={selectedIds.size === 0 || busyAction}
                onClick={() => void handleBulkExport()}
              >
                <FileSpreadsheet className="size-3.5" />
                Export Excel
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={selectedIds.size === 0 || busyAction}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 className="size-3.5" />
                Delete
              </Button>
            </div>
          </div>
        )}

        {boards.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center space-y-3">
              <p className="text-muted-foreground">
                No boards yet. Create your first one or import a spreadsheet.
              </p>
              <div className="flex justify-center gap-2">
                <Button variant="outline" onClick={onOpenImport}>
                  <FileSpreadsheet className="size-4" />
                  Import Spreadsheet
                </Button>
                <Button onClick={onOpenCreate}>
                  <Plus className="size-4" />
                  New Board
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : viewMode === "block" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {boards.map((board) => {
              const selected = selectedIds.has(board.id);
              const isPinned = Boolean(board.pinned);
              return (
                <Card
                  key={board.id}
                  className={`transition-all cursor-pointer ${
                    selectMode && selected
                      ? "border-primary/60 bg-primary/5 ring-1 ring-primary/40"
                      : "hover:ring-primary/40"
                  }`}
                  onClick={() =>
                    selectMode ? toggleSelected(board.id) : onOpenBoard(board.id)
                  }
                >
                  <CardContent className="flex items-center justify-between gap-3 py-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {selectMode && (
                        <span onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={selected}
                            onChange={() => toggleSelected(board.id)}
                          />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="font-medium truncate flex items-center gap-1.5">
                          <span className="truncate">{board.name}</span>
                          {isPinned && (
                            <Pin className="size-3 text-primary shrink-0" />
                          )}
                        </p>
                        {board.description && (
                          <p className="text-sm text-muted-foreground truncate">
                            {board.description}
                          </p>
                        )}
                      </div>
                    </div>
                    {!selectMode && (
                      <ArrowRight className="size-4 text-muted-foreground shrink-0" />
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
            {boards.map((board) => {
              const selected = selectedIds.has(board.id);
              const isPinned = Boolean(board.pinned);
              return (
                <div
                  key={board.id}
                  onClick={() =>
                    selectMode ? toggleSelected(board.id) : onOpenBoard(board.id)
                  }
                  className={`flex items-center justify-between gap-4 px-4 py-3 transition-colors cursor-pointer ${
                    selectMode && selected
                      ? "bg-primary/5"
                      : "hover:bg-accent/40"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {selectMode && (
                      <span onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={selected}
                          onChange={() => toggleSelected(board.id)}
                        />
                      </span>
                    )}
                    <div className="min-w-0 flex-1 flex items-baseline gap-3">
                      <span className="font-medium text-sm truncate flex items-center gap-1.5 shrink-0 max-w-64">
                        <span className="truncate">{board.name}</span>
                        {isPinned && (
                          <Pin className="size-3 text-primary shrink-0" />
                        )}
                      </span>
                      {board.description && (
                        <span className="text-xs text-muted-foreground truncate">
                          {board.description}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 text-xs text-muted-foreground">
                    <span className="hidden sm:inline">
                      {formatShortDate(board.updated_at)}
                    </span>
                    {!selectMode && <ArrowRight className="size-4" />}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Shortcuts */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Zap className="size-4" />
          <span>Quick shortcuts</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {activeModules.map((mod) => {
            const Icon = mod.icon ?? Plug;
            return (
              <Card
                key={mod.id}
                className="hover:ring-primary/40 transition-all cursor-pointer"
                onClick={() => onOpenModule(mod.id)}
              >
                <CardContent className="flex items-center gap-2.5 py-3 px-4">
                  <Icon className="size-4 text-primary shrink-0" />
                  <span className="text-sm font-medium truncate">{mod.name}</span>
                </CardContent>
              </Card>
            );
          })}
          <Card
            className="hover:ring-primary/40 transition-all cursor-pointer"
            onClick={() => onOpenSettings("modules")}
          >
            <CardContent className="flex items-center gap-2.5 py-3 px-4">
              <Plug className="size-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-medium truncate">Manage Modules</span>
            </CardContent>
          </Card>
          <Card
            className="hover:ring-primary/40 transition-all cursor-pointer"
            onClick={() => onOpenSettings("appearance")}
          >
            <CardContent className="flex items-center gap-2.5 py-3 px-4">
              <Settings className="size-4 text-muted-foreground shrink-0" />
              <span className="text-sm font-medium truncate">Settings</span>
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title={`Delete ${selectedIds.size} ${selectedIds.size === 1 ? "board" : "boards"}?`}
        description="This permanently deletes the selected boards along with all of their fields, records, and rules. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleConfirmBulkDelete()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      <ExportModal
        open={exportBundles !== null}
        onClose={() => setExportBundles(null)}
        defaultFileName={
          exportBundles?.length === 1
            ? exportBundles[0].board.name
            : "legerok-boards-export"
        }
        bundles={exportBundles ?? []}
        scopeLabel={
          exportBundles
            ? `${exportBundles.length} ${exportBundles.length === 1 ? "board" : "boards"}`
            : undefined
        }
      />
    </div>
  );
}
