import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Board } from "@/types";
import type { LegeRokModule } from "@/sdk/types";
import { deleteBoard, updateBoard } from "@/lib/boards";
import { notify } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tooltip } from "@/components/ui/tooltip";
import type { SettingsTab } from "@/components/settings/SettingsModal";
import {
  FileSpreadsheet,
  Home,
  LayoutGrid,
  MoreVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plug,
  Plus,
  Settings as SettingsIcon,
  Table2,
  Trash2,
  X,
} from "lucide-react";

const SIDEBAR_COLLAPSED_KEY = "legerok:sidebar-collapsed:v1";

export type ActiveRoute =
  | { type: "home" }
  | { type: "board"; boardId: string }
  | { type: "modules" }
  | { type: "module"; moduleId: string };

interface SidebarProps {
  boards: Board[];
  activeModules: LegeRokModule[];
  route: ActiveRoute;
  onNavigate: (route: ActiveRoute) => void;
  onOpenCreateBoard: () => void;
  onOpenImport: () => void;
  onOpenSettings: (tab?: SettingsTab) => void;
  onBoardsChanged: () => Promise<void>;
}

export function Sidebar({
  boards,
  activeModules,
  route,
  onNavigate,
  onOpenCreateBoard,
  onOpenImport,
  onOpenSettings,
  onBoardsChanged,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [menuBoard, setMenuBoard] = useState<{
    board: Board;
    top: number;
    left: number;
  } | null>(null);
  const [renameBoard, setRenameBoard] = useState<Board | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Board | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    setMenuBoard(null);
  }

  useEffect(() => {
    if (!menuBoard) return;
    function handleClose(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuBoard(null);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuBoard(null);
    }
    document.addEventListener("mousedown", handleClose);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleClose);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [menuBoard]);

  async function handleRenameSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!renameBoard || !renameValue.trim()) return;
    setRenaming(true);
    try {
      await updateBoard(renameBoard.id, { name: renameValue.trim() });
      notify.success("Board renamed", `Renamed to "${renameValue.trim()}".`);
      setRenameBoard(null);
      await onBoardsChanged();
    } catch (err) {
      notify.error(
        "Failed to rename board",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setRenaming(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    try {
      const deletedName = confirmDelete.name;
      const deletedId = confirmDelete.id;
      await deleteBoard(deletedId);
      setConfirmDelete(null);
      if (route.type === "board" && route.boardId === deletedId) {
        onNavigate({ type: "home" });
      }
      notify.success("Board deleted", `Deleted "${deletedName}".`);
      await onBoardsChanged();
    } catch (err) {
      notify.error(
        "Failed to delete board",
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  return (
    <div className="p-3 pr-0 h-screen shrink-0">
      <aside
        className={`h-full rounded-2xl border border-sidebar-border bg-sidebar text-sidebar-foreground shadow-sm flex flex-col select-none transition-[width] duration-200 ease-out overflow-hidden ${
          collapsed ? "w-16" : "w-60"
        }`}
      >
        {/* Brand Header */}
        <div
          className={`border-b border-sidebar-border flex items-center ${
            collapsed ? "justify-center px-2 py-3.5" : "justify-between px-4 py-3.5"
          }`}
        >
          {!collapsed && (
            <button
              type="button"
              onClick={() => onNavigate({ type: "home" })}
              className="text-left min-w-0 group"
            >
              <span className="text-lg font-semibold tracking-tight group-hover:text-primary transition-colors block truncate">
                LegeRok
              </span>
              <p className="text-xs text-muted-foreground truncate">
                Local-first data tracker
              </p>
            </button>
          )}
          <Tooltip
            content={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            side={collapsed ? "right" : "bottom"}
          >
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-4" />
              ) : (
                <PanelLeftClose className="size-4" />
              )}
            </button>
          </Tooltip>
        </div>

        {/* Navigation */}
        <div
          className={`flex-1 overflow-y-auto overflow-x-hidden space-y-5 ${
            collapsed ? "p-2" : "p-3"
          }`}
        >
          {/* Home */}
          <Tooltip content={collapsed ? "Home" : null} side="right">
            <button
              type="button"
              onClick={() => onNavigate({ type: "home" })}
              aria-label="Home"
              className={`w-full flex items-center ${
                collapsed ? "justify-center px-0 py-2" : "gap-2 px-2.5 py-1.5"
              } rounded-lg text-sm transition-colors ${
                route.type === "home"
                  ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                  : "hover:bg-sidebar-accent/60 text-muted-foreground hover:text-foreground"
              }`}
            >
              <Home className="size-4 shrink-0" />
              {!collapsed && <span className="truncate">Home</span>}
            </button>
          </Tooltip>

          {/* Boards */}
          <div className="space-y-1.5">
            {collapsed ? (
              <div className="flex justify-center pt-2 border-t border-sidebar-border/70">
                <Tooltip content="Create new board" side="right">
                  <button
                    type="button"
                    onClick={onOpenCreateBoard}
                    aria-label="Create new board"
                    className="group/sec p-2 rounded-lg hover:bg-sidebar-accent text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <LayoutGrid className="size-4 group-hover/sec:hidden" />
                    <Plus className="size-4 hidden group-hover/sec:block" />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <div className="flex items-center justify-between px-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  <LayoutGrid className="size-3.5 text-muted-foreground shrink-0" />
                  Boards
                </span>
                <Tooltip content="Create new board" side="bottom">
                  <button
                    type="button"
                    onClick={onOpenCreateBoard}
                    aria-label="Create new board"
                    className="p-1 rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </Tooltip>
              </div>
            )}

            {boards.map((board) => {
              const isActive =
                route.type === "board" && route.boardId === board.id;
              const isMenuOpen = menuBoard?.board.id === board.id;

              if (collapsed) {
                return (
                  <Tooltip key={board.id} content={board.name} side="right">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate({ type: "board", boardId: board.id })
                      }
                      aria-label={board.name}
                      className={`w-full flex items-center justify-center py-2 rounded-lg text-sm transition-colors ${
                        isActive
                          ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                          : "hover:bg-sidebar-accent/60 text-sidebar-foreground"
                      }`}
                    >
                      <Table2 className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </Tooltip>
                );
              }

              return (
                <div
                  key={board.id}
                  className={`group flex items-center gap-1 rounded-lg transition-colors ${
                    isActive
                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                      : "hover:bg-sidebar-accent/60 text-sidebar-foreground"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate({ type: "board", boardId: board.id })
                    }
                    className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 text-sm text-left"
                  >
                    <Table2 className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{board.name}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Options for ${board.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      setMenuBoard(
                        isMenuOpen
                          ? null
                          : {
                              board,
                              top: rect.bottom + 4,
                              left: rect.left,
                            }
                      );
                    }}
                    className={`p-1 mr-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-background/60 transition-opacity ${
                      isMenuOpen
                        ? "opacity-100 bg-background/60 text-foreground"
                        : "opacity-0 group-hover:opacity-100"
                    }`}
                  >
                    <MoreVertical className="size-3.5" />
                  </button>
                </div>
              );
            })}

            <Tooltip
              content={collapsed ? "Import Spreadsheet" : null}
              side="right"
            >
              <Button
                variant="outline"
                size="sm"
                className={`w-full mt-2 ${
                  collapsed ? "justify-center px-0" : "justify-start"
                }`}
                onClick={onOpenImport}
                aria-label="Import Spreadsheet"
              >
                <FileSpreadsheet className="size-3.5 shrink-0" />
                {!collapsed && <span>Import Spreadsheet</span>}
              </Button>
            </Tooltip>
          </div>

          {/* Active Modules */}
          <div className="space-y-1.5">
            {collapsed ? (
              <div className="flex justify-center pt-2 border-t border-sidebar-border/70">
                <Tooltip content="Manage modules" side="right">
                  <button
                    type="button"
                    onClick={() => onOpenSettings("modules")}
                    aria-label="Manage modules"
                    className="group/sec p-2 rounded-lg hover:bg-sidebar-accent text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <Plug className="size-4 group-hover/sec:hidden" />
                    <Plus className="size-4 hidden group-hover/sec:block" />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <div className="flex items-center justify-between px-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  <Plug className="size-3.5 text-muted-foreground shrink-0" />
                  Modules
                </span>
                <Tooltip content="Manage modules" side="bottom">
                  <button
                    type="button"
                    onClick={() => onOpenSettings("modules")}
                    aria-label="Manage modules"
                    className="p-1 rounded-md hover:bg-sidebar-accent text-muted-foreground hover:text-foreground"
                  >
                    <Plus className="size-3.5" />
                  </button>
                </Tooltip>
              </div>
            )}

            {activeModules.map((mod) => {
              const isActive =
                route.type === "module" && route.moduleId === mod.id;
              const ModIcon = mod.icon ?? Plug;
              return (
                <Tooltip
                  key={mod.id}
                  content={collapsed ? mod.navLabel : null}
                  side="right"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate({ type: "module", moduleId: mod.id })
                    }
                    aria-label={mod.navLabel}
                    className={`w-full flex items-center ${
                      collapsed
                        ? "justify-center px-0 py-2"
                        : "gap-2 px-2.5 py-1.5"
                    } rounded-lg text-sm transition-colors ${
                      isActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                        : "hover:bg-sidebar-accent/60 text-sidebar-foreground"
                    }`}
                  >
                    <ModIcon className="size-4 shrink-0 text-primary" />
                    {!collapsed && (
                      <span className="truncate">{mod.navLabel}</span>
                    )}
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </div>

        {/* Footer: Settings */}
        <div
          className={`border-t border-sidebar-border ${
            collapsed ? "p-2" : "p-3"
          }`}
        >
          <Tooltip content={collapsed ? "Settings" : null} side="right">
            <button
              type="button"
              onClick={() => onOpenSettings("appearance")}
              aria-label="Settings"
              className={`w-full flex items-center ${
                collapsed ? "justify-center px-0 py-2" : "gap-2 px-2.5 py-2"
              } rounded-lg text-sm transition-colors hover:bg-sidebar-accent/60 text-muted-foreground hover:text-foreground`}
            >
              <SettingsIcon className="size-4 shrink-0" />
              {!collapsed && <span>Settings</span>}
            </button>
          </Tooltip>
        </div>
      </aside>

      {/* Board Context Menu */}
      {menuBoard &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: menuBoard.top,
              left: menuBoard.left,
            }}
            className="z-[110] w-40 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            <button
              type="button"
              onClick={() => {
                setRenameBoard(menuBoard.board);
                setRenameValue(menuBoard.board.name);
                setMenuBoard(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground transition-colors"
            >
              <Pencil className="size-3.5" />
              Rename
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDelete(menuBoard.board);
                setMenuBoard(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Trash2 className="size-3.5" />
              Delete
            </button>
          </div>,
          document.body
        )}

      {/* Rename Board Modal */}
      {renameBoard &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
            onClick={() => setRenameBoard(null)}
          >
            <Card
              className="w-full max-w-sm shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <CardHeader className="flex flex-row items-center justify-between border-b pb-3">
                <CardTitle className="text-base">Rename Board</CardTitle>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setRenameBoard(null)}
                >
                  <X className="size-4" />
                </Button>
              </CardHeader>
              <form onSubmit={handleRenameSubmit}>
                <CardContent className="pt-4 space-y-2">
                  <Label htmlFor="rename-board-input">Board name</Label>
                  <Input
                    id="rename-board-input"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    autoFocus
                    required
                  />
                </CardContent>
                <CardFooter className="flex justify-end gap-2 border-t pt-3 mt-4">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRenameBoard(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={renaming || !renameValue.trim()}
                  >
                    {renaming ? "Saving..." : "Save"}
                  </Button>
                </CardFooter>
              </form>
            </Card>
          </div>,
          document.body
        )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Delete board?"
        description={`Delete "${confirmDelete?.name}" and all of its fields and records? This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
