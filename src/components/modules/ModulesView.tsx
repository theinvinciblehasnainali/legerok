import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LegeRokModule } from "@/sdk/types";
import { AVAILABLE_MODULES } from "@/sdk/registry";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { GripVertical, Plug, Unplug, Sparkles } from "lucide-react";

interface ModulesViewProps {
  enabledModuleIds: string[];
  onToggleModule: (moduleId: string, enabled: boolean) => Promise<void>;
  onOpenModule: (moduleId: string) => void;
  embedded?: boolean;
}

interface PointerDragState {
  moduleId: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
}

function pointInRect(x: number, y: number, rect: DOMRect | undefined): boolean {
  if (!rect) return false;
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export function ModulesView({
  enabledModuleIds,
  onToggleModule,
  onOpenModule,
  embedded = false,
}: ModulesViewProps) {
  const [dragState, setDragState] = useState<PointerDragState | null>(null);
  const [dragOverZone, setDragOverZone] = useState<"available" | "active" | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const availableZoneRef = useRef<HTMLDivElement>(null);
  const activeZoneRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<PointerDragState | null>(null);
  dragStateRef.current = dragState;

  const enabledSet = new Set(enabledModuleIds);
  const availableModules = AVAILABLE_MODULES.filter((m) => !enabledSet.has(m.id));
  const activeModules = AVAILABLE_MODULES.filter((m) => enabledSet.has(m.id));

  const draggingId = dragState?.active ? dragState.moduleId : null;
  const draggedModule = draggingId
    ? AVAILABLE_MODULES.find((m) => m.id === draggingId) ?? null
    : null;

  async function handleSetEnabled(moduleId: string, enabled: boolean) {
    setBusyId(moduleId);
    try {
      await onToggleModule(moduleId, enabled);
    } finally {
      setBusyId(null);
      setDragState(null);
      setDragOverZone(null);
    }
  }

  function detectZone(x: number, y: number): "available" | "active" | null {
    if (pointInRect(x, y, activeZoneRef.current?.getBoundingClientRect())) {
      return "active";
    }
    if (pointInRect(x, y, availableZoneRef.current?.getBoundingClientRect())) {
      return "available";
    }
    return null;
  }

  useEffect(() => {
    if (!dragState) return;

    function onPointerMove(e: PointerEvent) {
      const curr = dragStateRef.current;
      if (!curr) return;
      const dx = e.clientX - curr.startX;
      const dy = e.clientY - curr.startY;
      const active = curr.active || Math.hypot(dx, dy) >= 6;
      const next: PointerDragState = {
        ...curr,
        x: e.clientX,
        y: e.clientY,
        active,
      };
      setDragState(next);
      if (active) {
        setDragOverZone(detectZone(e.clientX, e.clientY));
      }
    }

    function onPointerUp(e: PointerEvent) {
      const curr = dragStateRef.current;
      const zone = curr?.active ? detectZone(e.clientX, e.clientY) : null;
      setDragState(null);
      setDragOverZone(null);

      if (curr?.active && zone) {
        const isCurrentlyEnabled = enabledModuleIds.includes(curr.moduleId);
        if (zone === "active" && !isCurrentlyEnabled) {
          void handleSetEnabled(curr.moduleId, true);
        } else if (zone === "available" && isCurrentlyEnabled) {
          void handleSetEnabled(curr.moduleId, false);
        }
      }
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [Boolean(dragState), enabledModuleIds]);

  function handlePointerDown(e: React.PointerEvent, moduleId: string) {
    if (e.button !== 0 || busyId === moduleId) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea")) return;
    setDragState({
      moduleId,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
    });
  }

  function renderModuleCard(mod: LegeRokModule, isActive: boolean) {
    const isBusy = busyId === mod.id;
    return (
      <Card
        key={mod.id}
        onPointerDown={(e) => handlePointerDown(e, mod.id)}
        className={`select-none cursor-grab active:cursor-grabbing transition-all ${
          draggingId === mod.id ? "opacity-40 scale-[0.98]" : "hover:ring-primary/40"
        }`}
      >
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <GripVertical className="size-4 text-muted-foreground shrink-0" />
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  {mod.name}
                  <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                    v{mod.version}
                  </span>
                </CardTitle>
                <CardDescription className="text-xs mt-0.5">
                  {mod.tagline}
                </CardDescription>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">{mod.description}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {isActive ? (
              <>
                <Button size="sm" onClick={() => onOpenModule(mod.id)}>
                  Open {mod.navLabel}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => void handleSetEnabled(mod.id, false)}
                >
                  <Unplug className="size-3.5" />
                  Unplug
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={() => void handleSetEnabled(mod.id, true)}
              >
                <Plug className="size-3.5" />
                Plug in
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className={embedded ? "space-y-6" : "p-8 max-w-5xl mx-auto space-y-6"}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Modules</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Drag a module into the active dock to plug it into LegeRok, or drag it back out to keep your workspace minimal.
        </p>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="grid grid-cols-1 md:grid-cols-[repeat(2,minmax(290px,1fr))] gap-6 items-start">
          {/* Available Modules */}
          <div
            ref={availableZoneRef}
            className={`rounded-2xl border-2 border-dashed p-5 transition-colors ${
              availableModules.length === 0
                ? "aspect-square max-w-[340px] w-full flex flex-col"
                : "space-y-4 min-h-[260px]"
            } ${
              dragOverZone === "available"
                ? "border-primary bg-primary/5"
                : "border-border bg-muted/20"
            }`}
          >
            <div className="flex items-center justify-between shrink-0">
              <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
                Available Modules
              </h2>
              <span className="text-xs text-muted-foreground">
                {availableModules.length}
              </span>
            </div>

            {availableModules.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-sm text-muted-foreground px-3">
                <Sparkles className="size-6 mb-2 opacity-50" />
                All available modules are plugged in.
              </div>
            ) : (
              <div className="space-y-3">
                {availableModules.map((mod) => renderModuleCard(mod, false))}
              </div>
            )}
          </div>

          {/* Active / Plugged-In Dock */}
          <div
            ref={activeZoneRef}
            className={`rounded-2xl border-2 border-dashed p-5 space-y-4 min-h-[320px] min-w-0 flex flex-col transition-colors ${
              dragOverZone === "active"
                ? "border-primary bg-primary/10"
                : "border-primary/30 bg-card"
            }`}
          >
            <div className="flex items-center justify-between shrink-0">
              <h2 className="text-sm font-medium text-primary uppercase tracking-wider flex items-center gap-1.5">
                <Plug className="size-3.5" />
                Plugged-In Modules
              </h2>
              <span className="text-xs text-muted-foreground">
                {activeModules.length}
              </span>
            </div>

            {activeModules.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center text-sm text-muted-foreground px-3">
                <Plug className="size-6 mb-2 opacity-40" />
                Drag a module here to plug it in and add it to your sidebar.
              </div>
            ) : (
              <div className="space-y-3">
                {activeModules.map((mod) => renderModuleCard(mod, true))}
                {availableModules.length > 0 && (
                  <div
                    className={`rounded-xl border-2 border-dashed px-4 py-6 flex flex-col items-center justify-center text-center text-xs transition-colors ${
                      dragOverZone === "active"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border/80 bg-muted/20 text-muted-foreground"
                    }`}
                  >
                    <Plug className="size-4 mb-1.5 opacity-60" />
                    <span>Drop a module here to plug in</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {dragState?.active &&
        draggedModule &&
        createPortal(
          <div
            style={{
              left: dragState.x + 12,
              top: dragState.y + 12,
            }}
            className="fixed z-[100] pointer-events-none rounded-xl border bg-popover/95 px-3.5 py-2 shadow-lg backdrop-blur-sm flex items-center gap-2 text-sm font-medium text-popover-foreground"
          >
            <GripVertical className="size-3.5 text-muted-foreground" />
            <span>{draggedModule.name}</span>
          </div>,
          document.body
        )}
    </div>
  );
}
