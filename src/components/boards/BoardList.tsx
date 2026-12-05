import { useEffect, useMemo, useState } from "react";
import type { Board } from "@/types";
import type { LegeRokModule } from "@/sdk/types";
import type { SettingsTab } from "@/components/settings/SettingsModal";
import { getFields } from "@/lib/fields";
import { getRecords } from "@/lib/records";
import { getAllRules } from "@/lib/rules/db";
import { computeActiveReminders, isReminder } from "@/lib/rules/reminders";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  ArrowRight,
  BellRing,
  Clock,
  FileSpreadsheet,
  LayoutGrid,
  Plug,
  Plus,
  Settings,
} from "lucide-react";

const RECENT_BOARDS_KEY = "legerok:recent-boards:v1";
const MAX_RECENT_BOARDS = 4;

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
}: BoardListProps) {
  const [attentionItems, setAttentionItems] = useState<AttentionItem[]>([]);

  const recentBoards = useMemo(() => {
    const recentIds = readRecentBoardIds();
    const byId = new Map(boards.map((b) => [b.id, b]));
    return recentIds
      .map((id) => byId.get(id))
      .filter((b): b is Board => Boolean(b));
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

  const totalAttention = attentionItems.reduce((sum, item) => sum + item.count, 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Loading boards...</p>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-4xl mx-auto space-y-8">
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <LayoutGrid className="size-4" />
          <span>All boards ({boards.length})</span>
        </div>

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
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {boards.map((board) => (
              <Card
                key={board.id}
                className="hover:ring-primary/40 transition-all cursor-pointer"
                onClick={() => onOpenBoard(board.id)}
              >
                <CardContent className="flex items-center justify-between py-4">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{board.name}</p>
                    {board.description && (
                      <p className="text-sm text-muted-foreground truncate">
                        {board.description}
                      </p>
                    )}
                  </div>
                  <ArrowRight className="size-4 text-muted-foreground shrink-0" />
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Quick Shortcuts */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
          <Plug className="size-4" />
          <span>Quick shortcuts</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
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
    </div>
  );
}
