import { useEffect, useState } from "react";
import {
  dismissToast,
  subscribeNotifications,
  type NotificationType,
  type ToastItem,
} from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";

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

export function ToastContainer() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    return subscribeNotifications((s) => setToasts(s.toasts));
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[130] flex flex-col gap-2 w-88 max-w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-border bg-card p-3.5 text-card-foreground shadow-lg animate-in fade-in-0 slide-in-from-bottom-2 duration-150"
        >
          <TypeIcon type={toast.type} />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-medium leading-snug">{toast.title}</p>
            {toast.message && (
              <p className="text-xs text-muted-foreground leading-relaxed break-words">
                {toast.message}
              </p>
            )}
            {toast.action && (
              <div className="pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    toast.action!.onClick();
                    dismissToast(toast.id);
                  }}
                >
                  {toast.action.label}
                </Button>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="p-0.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
