import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import type { Board } from "@/types";
import type { LegeRokModule } from "@/sdk/types";
import type { ActiveRoute } from "@/components/layout/Sidebar";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import {
  ArrowRight,
  FileSpreadsheet,
  Home,
  Keyboard,
  LayoutGrid,
  Plug,
  Plus,
  Search,
  Settings,
} from "lucide-react";

interface QuickSwitcherModalProps {
  open: boolean;
  boards: Board[];
  activeModules: LegeRokModule[];
  onClose: () => void;
  onNavigate: (route: ActiveRoute) => void;
  onOpenCreateBoard: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onOpenShortcuts: () => void;
}

interface SwitcherItem {
  id: string;
  label: string;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
  action: () => void;
}

export function QuickSwitcherModal({
  open,
  boards,
  activeModules,
  onClose,
  onNavigate,
  onOpenCreateBoard,
  onOpenImport,
  onOpenSettings,
  onOpenShortcuts,
}: QuickSwitcherModalProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  const items = useMemo<SwitcherItem[]>(() => {
    const list: SwitcherItem[] = [
      ...boards.map((b) => ({
        id: `board:${b.id}`,
        label: b.name,
        subtitle: "Board",
        icon: LayoutGrid,
        action: () => onNavigate({ type: "board", boardId: b.id }),
      })),
      ...activeModules.map((m) => ({
        id: `module:${m.id}`,
        label: m.name,
        subtitle: "Module",
        icon: m.icon ?? Plug,
        action: () => onNavigate({ type: "module", moduleId: m.id }),
      })),
      {
        id: "nav:home",
        label: "Home Dashboard",
        subtitle: "Navigation",
        icon: Home,
        action: () => onNavigate({ type: "home" }),
      },
      {
        id: "nav:modules",
        label: "Modules",
        subtitle: "Navigation",
        icon: Plug,
        action: () => onNavigate({ type: "modules" }),
      },
      {
        id: "action:new-board",
        label: "Create New Board",
        subtitle: "Action",
        icon: Plus,
        action: onOpenCreateBoard,
      },
      {
        id: "action:import",
        label: "Import CSV / Excel",
        subtitle: "Action",
        icon: FileSpreadsheet,
        action: onOpenImport,
      },
      {
        id: "action:settings",
        label: "Open Settings",
        subtitle: "Action",
        icon: Settings,
        action: onOpenSettings,
      },
      {
        id: "action:shortcuts",
        label: "Keyboard Shortcuts",
        subtitle: "Help",
        icon: Keyboard,
        action: onOpenShortcuts,
      },
    ];

    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );
  }, [
    boards,
    activeModules,
    query,
    onNavigate,
    onOpenCreateBoard,
    onOpenImport,
    onOpenSettings,
    onOpenShortcuts,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function activate(item: SwitcherItem | undefined) {
    if (!item) return;
    onClose();
    item.action();
  }

  return (
    <Modal open={open} onClose={onClose} zIndexClass="z-50">
      <Card className="w-full max-w-lg overflow-hidden shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="size-4 text-muted-foreground shrink-0" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIndex((i) =>
                  items.length === 0 ? 0 : (i + 1) % items.length
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIndex((i) =>
                  items.length === 0
                    ? 0
                    : (i - 1 + items.length) % items.length
                );
              } else if (e.key === "Enter") {
                e.preventDefault();
                activate(items[activeIndex]);
              }
            }}
            placeholder="Jump to a board, module, or action..."
            className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 h-8"
          />
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-border bg-muted text-muted-foreground shrink-0">
            Esc
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5 space-y-0.5">
          {items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No matching boards or actions.
            </p>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => activate(item)}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                    active
                      ? "bg-primary/10 text-primary font-medium"
                      : "hover:bg-accent text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="size-4 shrink-0 opacity-75" />
                    <span className="truncate">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-muted-foreground">
                      {item.subtitle}
                    </span>
                    {active && <ArrowRight className="size-3.5" />}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </Card>
    </Modal>
  );
}
