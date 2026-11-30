import * as React from "react";
import { createPortal } from "react-dom";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { History, X } from "lucide-react";
import { cn } from "cn";
import {
  addRecentValue,
  clearRecentValues,
  deriveHistoryKey,
  getRecentValues,
  removeRecentValue,
  subscribeInputHistory,
} from "@/lib/inputHistory";

const SKIP_HISTORY_TYPES = new Set([
  "password",
  "hidden",
  "file",
  "checkbox",
  "radio",
  "number",
  "date",
  "datetime-local",
  "time",
  "month",
  "week",
  "color",
  "range",
]);

export interface InputProps extends React.ComponentProps<"input"> {
  /** Override the storage key used for "Recently used" suggestions. */
  historyKey?: string;
  /** Disable custom "Recently used" suggestions for this input. */
  disableHistory?: boolean;
}

function setNativeInputValue(el: HTMLInputElement, nextValue: string) {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  );
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function Input({
  className,
  type,
  autoComplete,
  historyKey,
  disableHistory = false,
  ref,
  value,
  defaultValue,
  onFocus,
  onBlur,
  onChange,
  onClick,
  onKeyDown,
  ...props
}: InputProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const editedInFocusRef = React.useRef(false);

  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;
      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        (ref as React.MutableRefObject<HTMLInputElement | null>).current = node;
      }
    },
    [ref]
  );

  const resolvedType = type ?? "text";
  const historyEnabled =
    !disableHistory &&
    !props.disabled &&
    !props.readOnly &&
    !SKIP_HISTORY_TYPES.has(resolvedType);

  const resolvedKey = React.useMemo(() => {
    if (!historyEnabled) return null;
    return deriveHistoryKey({
      historyKey,
      name: props.name,
      id: props.id,
      ariaLabel: props["aria-label"],
      placeholder: props.placeholder,
    });
  }, [
    historyEnabled,
    historyKey,
    props.name,
    props.id,
    props["aria-label"],
    props.placeholder,
  ]);

  const [recentValues, setRecentValues] = React.useState<string[]>(() =>
    resolvedKey ? getRecentValues(resolvedKey) : []
  );
  const [focused, setFocused] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);
  const [editedInFocus, setEditedInFocus] = React.useState(false);
  const [highlightedIndex, setHighlightedIndex] = React.useState(-1);
  const [coords, setCoords] = React.useState<{
    top: number;
    left: number;
    width: number;
    side: "bottom" | "top";
    caretLeft: number;
  } | null>(null);

  // Sync recent values when key changes or another input updates the same key
  React.useEffect(() => {
    if (!resolvedKey) {
      setRecentValues([]);
      return;
    }
    setRecentValues(getRecentValues(resolvedKey));
    return subscribeInputHistory(resolvedKey, () => {
      setRecentValues(getRecentValues(resolvedKey));
    });
  }, [resolvedKey]);

  // Record on containing form submit
  React.useEffect(() => {
    const el = inputRef.current;
    if (!el || !resolvedKey) return;
    const form = el.closest("form");
    if (!form) return;

    function handleFormSubmit() {
      if (!resolvedKey || !inputRef.current) return;
      addRecentValue(resolvedKey, inputRef.current.value);
    }

    form.addEventListener("submit", handleFormSubmit);
    return () => {
      form.removeEventListener("submit", handleFormSubmit);
    };
  }, [resolvedKey]);

  const currentValue =
    value !== undefined
      ? String(value)
      : inputRef.current?.value ?? (defaultValue !== undefined ? String(defaultValue) : "");

  const filteredItems = React.useMemo(() => {
    if (!resolvedKey || recentValues.length === 0) return [];
    const trimmedCurrent = currentValue.trim();
    const query = trimmedCurrent.toLowerCase();

    return recentValues.filter((item) => {
      if (item === trimmedCurrent) return false;
      if (editedInFocus && query.length > 0) {
        return item.toLowerCase().includes(query);
      }
      return true;
    });
  }, [resolvedKey, recentValues, currentValue, editedInFocus]);

  const isOpen =
    historyEnabled &&
    Boolean(resolvedKey) &&
    focused &&
    !dismissed &&
    filteredItems.length > 0;

  // Keep highlighted index valid when list changes
  React.useEffect(() => {
    if (!isOpen) {
      setHighlightedIndex(-1);
      return;
    }
    setHighlightedIndex((prev) =>
      prev >= filteredItems.length ? filteredItems.length - 1 : prev
    );
  }, [isOpen, filteredItems.length]);

  // Position the portal popover relative to the input
  React.useEffect(() => {
    if (!isOpen) return;

    function updatePosition() {
      const el = inputRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 220), window.innerWidth - 24);
      const estimatedHeight = 230;
      const openAbove =
        rect.bottom + estimatedHeight > window.innerHeight &&
        rect.top > estimatedHeight;

      let left = rect.left;
      if (left + width > window.innerWidth - 12) {
        left = Math.max(12, window.innerWidth - width - 12);
      }
      const caretLeft = Math.min(
        Math.max(rect.left - left + 20, 16),
        width - 20
      );

      setCoords({
        top: openAbove ? rect.top - 8 : rect.bottom + 8,
        left,
        width,
        side: openAbove ? "top" : "bottom",
        caretLeft,
      });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen, filteredItems.length]);

  function selectSuggestion(item: string) {
    const el = inputRef.current;
    if (!el) return;
    setNativeInputValue(el, item);
    editedInFocusRef.current = false;
    setEditedInFocus(false);
    setDismissed(true);
    setHighlightedIndex(-1);
    el.focus();
  }

  return (
    <>
      <InputPrimitive
        ref={setRefs}
        type={type}
        value={value}
        defaultValue={defaultValue}
        autoComplete={autoComplete ?? "off"}
        data-slot="input"
        className={cn(
          "h-9 w-full min-w-0 rounded-4xl border border-input bg-input/30 px-3 py-1 text-base transition-colors outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          className
        )}
        onFocus={(e) => {
          setFocused(true);
          setDismissed(false);
          editedInFocusRef.current = false;
          setEditedInFocus(false);
          onFocus?.(e);
        }}
        onClick={(e) => {
          if (focused && dismissed) {
            setDismissed(false);
          }
          onClick?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          // For standalone inputs (not inside a <form>), record edited values on blur
          if (
            resolvedKey &&
            editedInFocusRef.current &&
            inputRef.current &&
            !inputRef.current.closest("form")
          ) {
            addRecentValue(resolvedKey, inputRef.current.value);
          }
          editedInFocusRef.current = false;
          setEditedInFocus(false);
          onBlur?.(e);
        }}
        onChange={(e) => {
          editedInFocusRef.current = true;
          setEditedInFocus(true);
          setDismissed(false);
          onChange?.(e);
        }}
        onKeyDown={(e) => {
          if (isOpen) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlightedIndex((prev) =>
                prev < filteredItems.length - 1 ? prev + 1 : 0
              );
              onKeyDown?.(e);
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlightedIndex((prev) =>
                prev > 0 ? prev - 1 : filteredItems.length - 1
              );
              onKeyDown?.(e);
              return;
            }
            if (e.key === "Enter" && highlightedIndex >= 0) {
              e.preventDefault();
              selectSuggestion(filteredItems[highlightedIndex]);
              onKeyDown?.(e);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setDismissed(true);
              setHighlightedIndex(-1);
              onKeyDown?.(e);
              return;
            }
          } else if (
            e.key === "ArrowDown" &&
            historyEnabled &&
            resolvedKey &&
            filteredItems.length > 0
          ) {
            e.preventDefault();
            setDismissed(false);
            setHighlightedIndex(0);
            onKeyDown?.(e);
            return;
          } else if (
            e.key === "Enter" &&
            resolvedKey &&
            inputRef.current &&
            !inputRef.current.closest("form")
          ) {
            addRecentValue(resolvedKey, inputRef.current.value);
          }

          onKeyDown?.(e);
        }}
        {...props}
      />

      {isOpen &&
        coords &&
        resolvedKey &&
        createPortal(
          <div
            role="listbox"
            aria-label="Recently used values"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.side === "top" ? "translateY(-100%)" : undefined,
            }}
            onMouseDown={(e) => {
              // Keep focus inside the input when interacting with the popover
              e.preventDefault();
            }}
            className="z-[120] rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
          >
            {/* Pointed caret */}
            <span
              style={{ left: coords.caretLeft }}
              className={cn(
                "absolute size-2.5 rotate-45 bg-popover border-border",
                coords.side === "bottom"
                  ? "-top-[6px] border-l border-t"
                  : "-bottom-[6px] border-r border-b"
              )}
            />

            <div className="flex items-center justify-between border-b border-border/70 px-3 py-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                <History className="size-3" />
                Recently used
              </span>
              <button
                type="button"
                onClick={() => {
                  clearRecentValues(resolvedKey);
                  setDismissed(true);
                }}
                className="text-[11px] text-muted-foreground hover:text-foreground transition-colors"
              >
                Clear
              </button>
            </div>

            <div className="max-h-44 overflow-y-auto py-1">
              {filteredItems.map((item, idx) => {
                const isActive = idx === highlightedIndex;
                return (
                  <div
                    key={item}
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => selectSuggestion(item)}
                    className={cn(
                      "group flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-sm transition-colors",
                      isActive
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-muted/70"
                    )}
                  >
                    <span className="truncate">{item}</span>
                    <button
                      type="button"
                      aria-label={`Remove "${item}" from recently used`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeRecentValue(resolvedKey, item);
                      }}
                      className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-background/80 hover:text-foreground group-hover:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

export { Input };
