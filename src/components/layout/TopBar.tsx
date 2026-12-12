import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Button } from "@/components/ui/button";
import { Keyboard } from "lucide-react";

interface TopBarProps {
  sectionLabel: string;
  onOpenShortcuts?: () => void;
}

export function TopBar({ sectionLabel, onOpenShortcuts }: TopBarProps) {
  return (
    <header className="relative z-30 h-12 shrink-0 border-b border-border bg-background/80 backdrop-blur-sm px-6 flex items-center justify-between">
      <span className="text-xs font-medium text-muted-foreground truncate">
        {sectionLabel}
      </span>
      <div className="flex items-center gap-1.5">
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
