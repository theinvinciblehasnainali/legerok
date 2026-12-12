import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, Keyboard } from "lucide-react";

interface TopBarProps {
  sectionLabel: string;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
  onOpenShortcuts?: () => void;
}

export function TopBar({
  sectionLabel,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  onOpenShortcuts,
}: TopBarProps) {
  return (
    <header className="relative z-30 h-12 shrink-0 border-b border-border bg-background/80 backdrop-blur-sm px-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        {(onGoBack || onGoForward) && (
          <div className="flex items-center gap-0.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={!canGoBack}
              onClick={onGoBack}
              tooltip="Back"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={!canGoForward}
              onClick={onGoForward}
              tooltip="Forward"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
        <span className="text-xs font-medium text-muted-foreground truncate">
          {sectionLabel}
        </span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {onOpenShortcuts && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onOpenShortcuts}
            tooltip="Keyboard shortcuts (?)"
          >
            <Keyboard className="size-4" />
          </Button>
        )}
        <NotificationBell />
      </div>
    </header>
  );
}
