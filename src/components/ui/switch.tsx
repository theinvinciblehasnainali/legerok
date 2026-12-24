import { cn } from "@/lib/utils";

interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
  "aria-label"?: string;
  id?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  disabled = false,
  size = "md",
  className,
  "aria-label": ariaLabel,
  id,
}: SwitchProps) {
  const isSmall = size === "sm";
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onCheckedChange(!checked);
      }}
      className={cn(
        "relative inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        isSmall ? "h-4 w-7" : "h-5 w-9",
        checked ? "bg-primary" : "bg-muted-foreground/35",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none block rounded-full shadow-sm transition-transform duration-150",
          isSmall ? "size-3" : "size-4",
          checked
            ? isSmall
              ? "bg-background translate-x-3"
              : "bg-background translate-x-4"
            : "bg-white translate-x-0"
        )}
      />
    </button>
  );
}
