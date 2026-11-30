import { useState } from "react";
import type { Field, RecordItem } from "@/types";
import { Card } from "@/components/ui/card";
import type { AnyRule, RuleKind } from "@/lib/rules/types";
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

  if (!open) return null;

  const active = RULE_KINDS.find((k) => k.kind === activeKind) ?? RULE_KINDS[0];
  const Panel = active.Panel;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <Card
        className="w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {RULE_KINDS.length > 1 && (
          <div className="flex gap-1 border-b px-4 pt-3 shrink-0 overflow-x-auto">
            {RULE_KINDS.map((k) => {
              const count = rules.filter((r) => r.kind === k.kind).length;
              const isActive = k.kind === active.kind;
              return (
                <button
                  key={k.kind}
                  type="button"
                  onClick={() => setActiveKind(k.kind)}
                  className={`px-3 py-2 text-sm rounded-t-lg border-b-2 transition-colors ${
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
        )}

        {/* key remounts the panel when switching tabs, resetting its draft */}
        <Panel
          key={active.kind}
          boardId={boardId}
          fields={fields}
          records={records}
          rules={rules.filter((r) => r.kind === active.kind)}
          onClose={onClose}
          onChanged={onChanged}
        />
      </Card>
    </div>
  );
}
