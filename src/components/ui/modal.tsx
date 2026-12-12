import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";

interface ModalProps {
  open: boolean;
  onClose?: () => void;
  children: ReactNode;
  zIndexClass?: string;
  backdropClassName?: string;
  closeOnBackdrop?: boolean;
}

const EXIT_DURATION_MS = 210;

export function Modal({
  open,
  onClose,
  children,
  zIndexClass = "z-50",
  backdropClassName,
  closeOnBackdrop = true,
}: ModalProps) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const lastChildrenRef = useRef<ReactNode>(children);

  if (open) {
    lastChildrenRef.current = children;
  }

  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    } else {
      setVisible(false);
      const timer = window.setTimeout(() => {
        setMounted(false);
      }, EXIT_DURATION_MS);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !onClose) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose?.();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      className={cn(
        "fixed inset-0 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px] transition-opacity",
        visible ? "opacity-100 duration-200 ease-in" : "opacity-0 duration-200 ease-out",
        zIndexClass,
        backdropClassName
      )}
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        className={cn(
          "w-full flex items-center justify-center transition-[opacity,scale,transform]",
          visible
            ? "opacity-100 scale-100 duration-200 ease-in"
            : "opacity-0 scale-[1.06] duration-200 ease-out"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {open ? children : lastChildrenRef.current}
      </div>
    </div>,
    document.body
  );
}
