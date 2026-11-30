import { useEffect, useRef, useState } from "react";
import type { Field, RecordItem } from "@/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { AnyRule, RuleKind } from "@/lib/rules/types";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { RULE_KINDS } from "./kinds";

interface RulesModalProps {
  open: boolean;
  boardId: string;
  fields: Field[];
  records: RecordItem[];
  rules: AnyRule[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

/**
 * Hosts every rule kind registered in `RULE_KINDS`. Each kind renders its own
 * panel; a tab bar appears once there is more than one kind.
 */
export function RulesModal({
  open,
  boardId,
  fields,
  records,
  rules,
  onClose,
  onChanged,
}: RulesModalProps) {
  const [activeKind, setActiveKind] = useState<RuleKind>(RULE_KINDS[0].kind);
  const [isDirty, setIsDirty] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(
    null
  );
  const tabsRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  function updateScrollState() {
    const el = tabsRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }

  useEffect(() => {
    if (!open) {
      setIsDirty(false);
      setPendingDiscard(null);
      return;
    }
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [open, rules]);

  if (!open) return null;

  function requestDiscard(action: () => void) {
    if (!isDirty) {
      action();
      return;
    }
    setPendingDiscard(() => action);
  }

  function scrollTabs(direction: -1 | 1) {
    const el = tabsRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 200, behavior: "smooth" });
  }

  const active = RULE_KINDS.find((k) => k.kind === activeKind) ?? RULE_KINDS[0];
  const Panel = active.Panel;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onClick={() => requestDiscard(onClose)}
    >
      <Card
        className="w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-1 border-b px-3 pt-2.5 shrink-0">
          {RULE_KINDS.length > 1 ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Scroll rule tabs left"
                disabled={!canScrollLeft}
                onClick={() => scrollTabs(-1)}
                className="shrink-0 mb-1"
              >
                <ChevronLeft className="size-4" />
              </Button>

              <div
                ref={tabsRef}
                onScroll={updateScrollState}
                className="flex-1 flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {RULE_KINDS.map((k) => {
                  const count = rules.filter((r) => r.kind === k.kind).length;
                  const isActive = k.kind === active.kind;
                  return (
                    <button
                      key={k.kind}
                      type="button"
                      onClick={() => {
                        if (k.kind === active.kind) return;
                        requestDiscard(() => {
                          setIsDirty(false);
                          setActiveKind(k.kind);
                        });
                      }}
                      className={`px-3 py-2 text-sm whitespace-nowrap shrink-0 rounded-t-lg border-b-2 transition-colors ${
                        isActive
                          ? "border-primary text-foreground font-medium"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {k.label}
                      {count > 0 && (
                        <span className="ml-1.5 text-xs px-1.5 rounded-full bg-primary/15 text-primary">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Scroll rule tabs right"
                disabled={!canScrollRight}
                onClick={() => scrollTabs(1)}
                className="shrink-0 mb-1"
              >
                <ChevronRight className="size-4" />
              </Button>
            </>
          ) : (
            <div className="flex-1" />
          )}

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close"
            onClick={() => requestDiscard(onClose)}
            className="shrink-0 ml-1 mb-1"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* key remounts the panel when switching tabs, resetting its draft */}
        <Panel
          key={active.kind}
          boardId={boardId}
          fields={fields}
          records={records}
          rules={rules.filter((r) => r.kind === active.kind)}
          onClose={() => requestDiscard(onClose)}
          onChanged={onChanged}
          onDirtyChange={setIsDirty}
          requestDiscard={requestDiscard}
        />
      </Card>

      <ConfirmDialog
        open={!!pendingDiscard}
        title="Discard unsaved rule?"
        description="You have unsaved changes to this rule. Leaving now will discard them."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => {
          const action = pendingDiscard;
          setPendingDiscard(null);
          setIsDirty(false);
          action?.();
        }}
        onCancel={() => setPendingDiscard(null)}
      />
    </div>
  );
}
