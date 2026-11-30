import { NotificationBell } from "@/components/notifications/NotificationBell";

interface TopBarProps {
  sectionLabel: string;
}

export function TopBar({ sectionLabel }: TopBarProps) {
  return (
    <header className="relative z-30 h-12 shrink-0 border-b border-border bg-background/80 backdrop-blur-sm px-6 flex items-center justify-between">
      <span className="text-xs font-medium text-muted-foreground truncate">
        {sectionLabel}
      </span>
      <NotificationBell />
    </header>
  );
}
