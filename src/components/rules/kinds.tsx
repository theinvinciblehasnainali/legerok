import type { Field, RecordItem } from "@/types";
import type { AnyRule, RuleKind } from "@/lib/rules/types";
import { AutomationPanel } from "./AutomationPanel";
import { DefaultsPanel } from "./DefaultsPanel";
import { DuplicatePanel } from "./DuplicatePanel";
import { FormatPanel } from "./FormatPanel";
import { FormLogicPanel } from "./FormLogicPanel";
import { LifecyclePanel } from "./LifecyclePanel";
import { RelayHookPanel } from "./RelayHookPanel";
import { ReminderPanel } from "./ReminderPanel";
import { ValidationPanel } from "./ValidationPanel";

/** Props every rule-kind panel receives from the Rules modal. */
export interface RulePanelProps {
  boardId: string;
  fields: Field[];
  records: RecordItem[];
  /** Only the rules of this panel's kind. */
  rules: AnyRule[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
  requestDiscard?: (onConfirm: () => void) => void;
}

export interface RuleKindDef {
  kind: RuleKind;
  /** Tab label. */
  label: string;
  Panel: (props: RulePanelProps) => React.JSX.Element;
}

/**
 * Registry of rule kinds shown in the Rules modal. To add a new kind:
 * 1. add it to `RuleKind` and `AnyRule` in lib/rules/types.ts,
 * 2. teach lib/rules/db.ts to parse its config,
 * 3. build a panel component and register it here.
 */
export const RULE_KINDS: RuleKindDef[] = [
  { kind: "reminder", label: "Reminders", Panel: ReminderPanel },
  { kind: "format", label: "Formatting", Panel: FormatPanel },
  { kind: "validation", label: "Validation", Panel: ValidationPanel },
  { kind: "form_logic", label: "Form behavior", Panel: FormLogicPanel },
  { kind: "defaults", label: "Defaults", Panel: DefaultsPanel },
  { kind: "duplicate", label: "Duplicates", Panel: DuplicatePanel },
  { kind: "automation", label: "Automations", Panel: AutomationPanel },
  { kind: "lifecycle", label: "Lifecycle", Panel: LifecyclePanel },
  { kind: "relay_hook", label: "Relay hooks", Panel: RelayHookPanel },
];
