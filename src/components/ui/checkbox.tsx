import * as React from "react";
import { Check } from "lucide-react";
import { cn } from "cn";

interface CheckboxProps
  extends Omit<React.ComponentProps<"input">, "type" | "size"> {
  size?: "sm" | "default";
}

function Checkbox({
  className,
  size = "default",
  checked,
  disabled,
  ...props
}: CheckboxProps) {
  const isChecked = Boolean(checked);
  const boxSize = size === "sm" ? "size-3.5" : "size-4";
  const iconSize = size === "sm" ? "size-2.5" : "size-3";

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        boxSize,
        className
      )}
    >
      <input
        type="checkbox"
        checked={isChecked}
        disabled={disabled}
        className="peer absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        {...props}
      />
      <span
        aria-hidden="true"
        className={cn(
          "flex items-center justify-center rounded-[5px] border transition-colors",
          boxSize,
          isChecked
            ? "border-primary bg-primary text-primary-foreground"
            : "border-input bg-background peer-hover:border-primary/60",
          "peer-focus-visible:border-ring peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50",
          "peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
        )}
      >
        {isChecked && <Check className={cn(iconSize, "stroke-[3]")} />}
      </span>
    </span>
  );
}

export { Checkbox };
