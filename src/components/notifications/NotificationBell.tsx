import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  clearAllNotifications,
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotifications,
  type AppNotification,
  type NotificationType,
} from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  Trash2,
  X,
} from "lucide-react";

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(
    0,
    Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  );
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function TypeIcon({ type }: { type: NotificationType }) {
  switch (type) {
    case "success":
      return <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />;
    case "warning":
      return <AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" />;
    case "error":
      return <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />;
    default:
      return <Info className="size-4 text-primary shrink-0 mt-0.5" />;
  }
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<AppNotification[]>([]);
  const [panelPos, setPanelPos] = useState<{ top: number; right: number } | null>(
    null
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return subscribeNotifications((s) => setHistory(s.history));
  }, []);

  useEffect(() => {
    if (!open) return;

    function updatePosition() {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      setPanelPos({
        top: rect.bottom + 8,
        right: window.innerWidth - rect.right,
      });
    }

    updatePosition();

    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", updatePosition);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open]);

  const unreadCount = history.filter((n) => n.read === 0).length;

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        aria-expanded={open}
        className={`relative flex size-8 items-center justify-center rounded-full transition-colors ${
          open
            ? "bg-primary/15 text-primary ring-1 ring-primary/30"
            : "hover:bg-muted text-muted-foreground hover:text-foreground"
        }`}
      >
        <Bell className="size-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold flex items-center justify-center">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open &&
        panelPos &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              position: "fixed",
              top: panelPos.top,
              right: panelPos.right,
            }}
            className="z-[110] w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl overflow-hidden"
          >
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">Notifications</span>
              {history.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  ({history.length})
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {unreadCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void markAllNotificationsRead()}
                  tooltip="Mark all as read"
                >
                  <CheckCheck className="size-3.5" />
                  Read all
                </Button>
              )}
              {history.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void clearAllNotifications()}
                  tooltip="Clear all notifications"
                >
                  <Trash2 className="size-3.5 text-muted-foreground" />
                  Clear
                </Button>
              )}
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto overflow-x-hidden divide-y [scrollbar-width:thin]">
            {history.length === 0 ? (
              <div className="py-12 px-4 text-center text-sm text-muted-foreground space-y-1">
                <Bell className="size-6 mx-auto opacity-30" />
                <p>No notifications yet.</p>
              </div>
            ) : (
              history.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    if (item.read === 0) void markNotificationRead(item.id);
                  }}
                  className={`flex items-start gap-3 px-4 py-3 text-sm transition-colors cursor-pointer ${
                    item.read === 0
                      ? "bg-primary/5 hover:bg-primary/10"
                      : "hover:bg-muted/40"
                  }`}
                >
                  <TypeIcon type={item.type} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <p className="font-medium text-xs leading-snug truncate">
                        {item.title}
                      </p>
                      {item.read === 0 && (
                        <span className="size-1.5 rounded-full bg-primary shrink-0" />
                      )}
                    </div>
                    {item.message && (
                      <p className="text-xs text-muted-foreground leading-relaxed break-words">
                        {item.message}
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground/70">
                      {formatRelativeTime(item.created_at)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove notification"
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteNotification(item.id);
                    }}
                    className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>,
          document.body
        )}
    </div>
  );
}
