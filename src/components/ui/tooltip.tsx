import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";

interface TooltipProps {
  content: string | null | undefined;
  children: ReactNode;
  /** Controlled mode (e.g. validation callout). If omitted, opens on hover/focus. */
  open?: boolean;
  variant?: "default" | "error" | "warning";
  side?: "top" | "bottom" | "right";
  /** Auto-hide duration in ms for controlled callouts (pauses while hovered). */
  autoHideMs?: number;
  onAutoHide?: () => void;
  className?: string;
}

export function Tooltip({
  content,
  children,
  open: controlledOpen,
  variant = "default",
  side = "top",
  autoHideMs = 12000,
  onAutoHide,
  className,
}: TooltipProps) {
  const isControlled = controlledOpen !== undefined;
  const [hoverOpen, setHoverOpen] = useState(false);
  const [isTooltipHovered, setIsTooltipHovered] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    actualSide: "top" | "bottom" | "right";
  } | null>(null);

  const triggerRef = useRef<HTMLDivElement>(null);
  const isOpen = Boolean(content) && (isControlled ? controlledOpen : hoverOpen);

  useEffect(() => {
    if (!isOpen) return;

    function updatePosition() {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      if (side === "right") {
        setCoords({
          top: rect.top + rect.height / 2,
          left: rect.right + 10,
          actualSide: "right",
        });
        return;
      }
      const useBottom =
        side === "bottom" || (side === "top" && rect.top < 64);
      setCoords({
        top: useBottom ? rect.bottom + 8 : rect.top - 8,
        left: rect.left + rect.width / 2,
        actualSide: useBottom ? "bottom" : "top",
      });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, side, content]);

  // Timed auto-hide for controlled callouts (pauses while hovering the tooltip)
  useEffect(() => {
    if (!isControlled || !isOpen || !autoHideMs || !onAutoHide) return;
    if (isTooltipHovered) return;

    const timer = setTimeout(() => {
      onAutoHide();
    }, autoHideMs);

    return () => clearTimeout(timer);
  }, [isControlled, isOpen, autoHideMs, onAutoHide, isTooltipHovered, content]);

  return (
    <div
      ref={triggerRef}
      className={cn("relative", className)}
      onMouseEnter={() => {
        if (!isControlled) setHoverOpen(true);
      }}
      onMouseLeave={() => {
        if (!isControlled) setHoverOpen(false);
      }}
      onFocus={() => {
        if (!isControlled) setHoverOpen(true);
      }}
      onBlur={() => {
        if (!isControlled) setHoverOpen(false);
      }}
    >
      {children}

      {isOpen &&
        coords &&
        createPortal(
          <div
            role="tooltip"
            onMouseEnter={() => setIsTooltipHovered(true)}
            onMouseLeave={() => setIsTooltipHovered(false)}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              transform:
                coords.actualSide === "right"
                  ? "translate(0, -50%)"
                  : coords.actualSide === "top"
                    ? "translate(-50%, -100%)"
                    : "translate(-50%, 0)",
            }}
            className={cn(
              "z-[120] w-max max-w-xs rounded-xl px-3 py-1.5 text-xs font-medium shadow-lg pointer-events-auto",
              variant === "error"
                ? "bg-destructive text-white"
                : variant === "warning"
                  ? "bg-amber-500 text-white"
                  : "bg-foreground text-background"
            )}
          >
            <span>{content}</span>
            {/* Pointed caret */}
            <span
              className={cn(
                "absolute size-2.5 rotate-45",
                variant === "error"
                  ? "bg-destructive"
                  : variant === "warning"
                    ? "bg-amber-500"
                    : "bg-foreground",
                coords.actualSide === "right"
                  ? "top-1/2 -translate-y-1/2 -left-1"
                  : coords.actualSide === "top"
                    ? "left-1/2 -translate-x-1/2 -bottom-1"
                    : "left-1/2 -translate-x-1/2 -top-1"
              )}
            />
          </div>,
          document.body
        )}
    </div>
  );
}
