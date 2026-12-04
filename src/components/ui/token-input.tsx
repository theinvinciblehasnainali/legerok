import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import { cn } from "cn";
import { Tooltip } from "@/components/ui/tooltip";

export interface TokenFieldOption {
  key: string;
  name: string;
}

interface TokenInputProps {
  value: string;
  onChange: (next: string) => void;
  fields: TokenFieldOption[];
  placeholder?: string;
  className?: string;
}

type Segment =
  | { type: "text"; text: string }
  | { type: "token"; raw: string; label: string };

function parseSegments(value: string, fields: TokenFieldOption[]): Segment[] {
  const byKey = new Map(fields.map((f) => [f.key, f.name]));
  const byName = new Map(
    fields.map((f) => [f.name.trim().toLowerCase(), f.name])
  );

  const segments: Segment[] = [];
  const regex = /\{\{\s*([^}]+?)\s*\}\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(value)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: "text",
        text: value.slice(lastIndex, match.index),
      });
    } else if (segments.length === 0 || segments[segments.length - 1].type !== "text") {
      segments.push({ type: "text", text: "" });
    }

    const inner = match[1].trim();
    const label =
      byKey.get(inner) ?? byName.get(inner.toLowerCase()) ?? inner;
    segments.push({ type: "token", raw: match[0], label });
    lastIndex = regex.lastIndex;
  }

  // Always end with a text segment so the user can type after the last pill
  segments.push({ type: "text", text: value.slice(lastIndex) });
  if (segments[0]?.type !== "text") {
    segments.unshift({ type: "text", text: "" });
  }
  return segments;
}

function serializeSegments(segments: Segment[]): string {
  return segments
    .map((s) => (s.type === "text" ? s.text : s.raw))
    .join("");
}

export function TokenInput({
  value,
  onChange,
  fields,
  placeholder = "Value",
  className,
}: TokenInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const inputRefs = useRef<Map<number, HTMLInputElement>>(new Map());
  const activeCursorRef = useRef<{ segIdx: number; pos: number } | null>(null);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [mentionFilter, setMentionFilter] = useState<{
    segIdx: number;
    atPos: number;
    query: string;
  } | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const segments = useMemo(
    () => parseSegments(value, fields),
    [value, fields]
  );

  const filteredFields = useMemo(() => {
    if (!mentionFilter || !mentionFilter.query) return fields;
    const q = mentionFilter.query.toLowerCase();
    return fields.filter((f) => f.name.toLowerCase().includes(q));
  }, [fields, mentionFilter]);

  useEffect(() => {
    setHighlighted(0);
  }, [filteredFields.length, pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;

    function updatePosition() {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 200), 280);
      const left = Math.min(rect.left, window.innerWidth - width - 12);
      setCoords({
        top: rect.bottom + 6,
        left: Math.max(12, left),
        width,
      });
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        !pickerRef.current?.contains(target)
      ) {
        setPickerOpen(false);
        setMentionFilter(null);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [pickerOpen]);

  function focusSegment(segIdx: number, pos?: number) {
    requestAnimationFrame(() => {
      const el = inputRefs.current.get(segIdx);
      if (!el) return;
      el.focus();
      const p = pos ?? el.value.length;
      el.setSelectionRange(p, p);
    });
  }

  function insertFieldToken(field: TokenFieldOption) {
    const token: Segment = {
      type: "token",
      raw: `{{${field.name}}}`,
      label: field.name,
    };

    const next = [...segments];
    let targetIdx = next.length - 1;
    const lastSeg = next[targetIdx];
    let splitPos = lastSeg?.type === "text" ? lastSeg.text.length : 0;
    let stripFromPos = splitPos;

    if (mentionFilter && next[mentionFilter.segIdx]?.type === "text") {
      targetIdx = mentionFilter.segIdx;
      stripFromPos = mentionFilter.atPos;
      splitPos = mentionFilter.atPos + 1 + mentionFilter.query.length;
    } else if (
      activeCursorRef.current &&
      next[activeCursorRef.current.segIdx]?.type === "text"
    ) {
      targetIdx = activeCursorRef.current.segIdx;
      stripFromPos = activeCursorRef.current.pos;
      splitPos = activeCursorRef.current.pos;
    }

    const seg = next[targetIdx];
    if (seg && seg.type === "text") {
      const before = seg.text.slice(0, stripFromPos);
      const after = seg.text.slice(splitPos);
      next.splice(
        targetIdx,
        1,
        { type: "text", text: before },
        token,
        { type: "text", text: after }
      );
      onChange(serializeSegments(next));
      setPickerOpen(false);
      setMentionFilter(null);
      focusSegment(targetIdx + 2, 0);
    }
  }

  function removeTokenAt(tokenIdx: number) {
    const next = [...segments];
    const prev = next[tokenIdx - 1];
    const after = next[tokenIdx + 1];
    if (prev?.type === "text" && after?.type === "text") {
      const joinPos = prev.text.length;
      next.splice(tokenIdx - 1, 3, {
        type: "text",
        text: prev.text + after.text,
      });
      onChange(serializeSegments(next));
      focusSegment(tokenIdx - 1, joinPos);
    } else {
      next.splice(tokenIdx, 1);
      onChange(serializeSegments(next));
    }
  }

  function handleTextChange(segIdx: number, nextText: string, cursor: number) {
    const next = segments.map((s, i) =>
      i === segIdx && s.type === "text" ? { ...s, text: nextText } : s
    );
    onChange(serializeSegments(next));
    activeCursorRef.current = { segIdx, pos: cursor };

    // Detect "@query" right before the cursor
    const beforeCursor = nextText.slice(0, cursor);
    const atMatch = beforeCursor.match(/(^|\s)@([^\s@]*)$/);
    if (atMatch && fields.length > 0) {
      const atPos = beforeCursor.lastIndexOf("@");
      setMentionFilter({ segIdx, atPos, query: atMatch[2] });
      setPickerOpen(true);
    } else if (mentionFilter?.segIdx === segIdx) {
      setMentionFilter(null);
      setPickerOpen(false);
    }
  }

  function handleTextKeyDown(
    segIdx: number,
    e: KeyboardEvent<HTMLInputElement>
  ) {
    if (pickerOpen && filteredFields.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlighted((h) => (h + 1) % filteredFields.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlighted(
          (h) => (h - 1 + filteredFields.length) % filteredFields.length
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insertFieldToken(filteredFields[highlighted]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setPickerOpen(false);
        setMentionFilter(null);
        return;
      }
    }

    const input = e.currentTarget;
    if (
      e.key === "Backspace" &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0 &&
      segIdx >= 2 &&
      segments[segIdx - 1]?.type === "token"
    ) {
      e.preventDefault();
      removeTokenAt(segIdx - 1);
      return;
    }

    if (
      e.key === "ArrowLeft" &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0 &&
      segIdx >= 2
    ) {
      e.preventDefault();
      focusSegment(segIdx - 2);
      return;
    }

    if (
      e.key === "ArrowRight" &&
      input.selectionStart === input.value.length &&
      segIdx + 2 < segments.length
    ) {
      e.preventDefault();
      focusSegment(segIdx + 2, 0);
    }
  }

  const lastTextIdx = segments.length - 1;

  return (
    <>
      <div
        ref={containerRef}
        onClick={() => {
          const last = inputRefs.current.get(lastTextIdx);
          if (
            last &&
            document.activeElement?.closest("[data-token-box]") !==
              containerRef.current
          ) {
            last.focus();
          }
        }}
        data-token-box="true"
        className={cn(
          "relative flex h-9 w-full items-center gap-1 rounded-4xl border border-input bg-input/30 pl-3 pr-1.5 text-sm transition-colors focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
          className
        )}
      >
        <div
          ref={scrollRef}
          className="flex flex-1 min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {segments.map((seg, idx) => {
            if (seg.type === "token") {
              return (
                <span
                  key={`tok-${idx}-${seg.label}`}
                  className="group relative inline-flex shrink-0 items-center rounded-full border border-border bg-background px-2.5 py-0.5 text-xs font-medium text-foreground shadow-2xs select-none"
                >
                  <span className="whitespace-nowrap">{seg.label}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${seg.label}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeTokenAt(idx);
                    }}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 flex size-4 items-center justify-center rounded-full border border-border bg-background text-muted-foreground opacity-0 shadow-xs transition-opacity hover:bg-muted hover:text-foreground group-hover:opacity-100"
                  >
                    <X className="size-2.5" />
                  </button>
                </span>
              );
            }

            const isLast = idx === lastTextIdx;
            const isEmptyAll = value.length === 0;
            const inputEl = (
              <input
                ref={(el) => {
                  if (el) inputRefs.current.set(idx, el);
                  else inputRefs.current.delete(idx);
                }}
                type="text"
                autoComplete="off"
                value={seg.text}
                placeholder={isLast && isEmptyAll ? placeholder : undefined}
                onFocus={(e) => {
                  activeCursorRef.current = {
                    segIdx: idx,
                    pos: e.currentTarget.selectionStart ?? seg.text.length,
                  };
                }}
                onClick={(e) => {
                  activeCursorRef.current = {
                    segIdx: idx,
                    pos: e.currentTarget.selectionStart ?? seg.text.length,
                  };
                }}
                onChange={(e) => {
                  const pos = e.target.selectionStart ?? e.target.value.length;
                  handleTextChange(idx, e.target.value, pos);
                  if (isLast && pos === e.target.value.length) {
                    requestAnimationFrame(() => {
                      if (scrollRef.current) {
                        scrollRef.current.scrollLeft =
                          scrollRef.current.scrollWidth;
                      }
                    });
                  }
                }}
                onKeyDown={(e) => handleTextKeyDown(idx, e)}
                className="absolute inset-0 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            );

            return (
              <span
                key={`txt-${idx}`}
                className={cn(
                  "relative inline-flex shrink-0 items-center",
                  isLast && "min-w-[60px]"
                )}
              >
                <span
                  aria-hidden="true"
                  className="invisible whitespace-pre text-sm"
                >
                  {seg.text || "\u200B"}
                </span>
                {inputEl}
              </span>
            );
          })}
          <span aria-hidden="true" className="flex-1 min-w-[12px]" />
        </div>

        {fields.length > 0 && (
          <Tooltip content="Insert field value (or type @)" side="top">
            <button
              type="button"
              aria-label="Insert field value"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                setMentionFilter(null);
                setPickerOpen((o) => !o);
              }}
              className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <Plus className="size-3.5" />
            </button>
          </Tooltip>
        )}
      </div>

      {pickerOpen &&
        coords &&
        createPortal(
          <div
            ref={pickerRef}
            role="listbox"
            aria-label="Insert field value"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            onMouseDown={(e) => e.preventDefault()}
            className="z-[120] rounded-xl border border-border bg-popover text-popover-foreground shadow-lg py-1"
          >
            <div className="px-3 py-1 text-[11px] font-medium text-muted-foreground border-b border-border/60">
              Insert field
            </div>
            <div className="max-h-48 overflow-y-auto py-1">
              {filteredFields.length === 0 ? (
                <p className="px-3 py-1.5 text-xs text-muted-foreground">
                  No matching fields
                </p>
              ) : (
                filteredFields.map((f, i) => (
                  <button
                    key={f.key}
                    type="button"
                    onMouseEnter={() => setHighlighted(i)}
                    onClick={() => insertFieldToken(f)}
                    className={cn(
                      "w-full text-left px-3 py-1.5 text-sm transition-colors",
                      i === highlighted
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-muted/70"
                    )}
                  >
                    {f.name}
                  </button>
                ))
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
