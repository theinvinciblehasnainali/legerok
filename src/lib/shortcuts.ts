export function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

export interface ShortcutGroup {
  title: string;
  items: { keys: string[]; description: string }[];
}

export const APP_SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Global & Shell",
    items: [
      { keys: ["Ctrl", "P"], description: "Open Quick Switcher" },
      { keys: ["Ctrl", "/"], description: "Toggle keyboard shortcuts help" },
      { keys: ["?"], description: "Open keyboard shortcuts (outside inputs)" },
      { keys: ["Ctrl", "B"], description: "Toggle sidebar collapse" },
      { keys: ["Ctrl", ","], description: "Open Settings" },
      { keys: ["Ctrl", "Shift", "B"], description: "Create new board" },
      { keys: ["Ctrl", "Shift", "I"], description: "Import CSV / Excel" },
      { keys: ["Ctrl", "1"], description: "Go to Home" },
      { keys: ["Ctrl", "2"], description: "Go to Modules" },
      { keys: ["Ctrl", "["], description: "Navigate Back" },
      { keys: ["Ctrl", "]"], description: "Navigate Forward" },
      { keys: ["Esc"], description: "Close active modal, drawer, or switcher" },
    ],
  },
  {
    title: "Home Dashboard (outside inputs)",
    items: [
      { keys: ["V"], description: "Toggle Block / List view" },
      { keys: ["N"], description: "Create new board" },
    ],
  },
  {
    title: "Board Toolbar & Views",
    items: [
      { keys: ["Ctrl", "K"], description: "Focus record search" },
      { keys: ["/"], description: "Focus record search (outside inputs)" },
      { keys: ["Ctrl", "Z"], description: "Undo last board action (outside inputs)" },
      { keys: ["Ctrl", "Y"], description: "Redo last board action (or Ctrl+Shift+Z)" },
      { keys: ["Ctrl", "N"], description: "Add new record" },
      { keys: ["N"], description: "Add new record (outside inputs)" },
      { keys: ["1", "2", "3"], description: "Switch view: Table / Kanban / Calendar" },
      { keys: ["V"], description: "Cycle view mode" },
      { keys: ["F"], description: "Toggle Filter Builder (or Ctrl+Shift+F)" },
      { keys: ["="], description: "Toggle Formula Builder (or Ctrl+Shift+E)" },
      { keys: ["M"], description: "Open Manage Fields" },
      { keys: ["R"], description: "Open Rules & Reminders" },
      { keys: ["A"], description: "Toggle Archived records" },
      { keys: ["!"], description: "Toggle Needs attention filter" },
    ],
  },
  {
    title: "Table Navigation & Bulk Actions (outside inputs)",
    items: [
      { keys: ["↑", "↓"], description: "Move active row highlight (or J / K)" },
      { keys: ["Enter"], description: "Open Record Inspector for highlighted row" },
      { keys: ["E"], description: "Open Edit Record modal for highlighted row" },
      { keys: ["D"], description: "Duplicate highlighted row" },
      { keys: ["X"], description: "Toggle row checkbox selection" },
      { keys: ["Ctrl", "A"], description: "Select / deselect all visible rows" },
      { keys: ["Del"], description: "Delete selected rows" },
    ],
  },
  {
    title: "Record Form & Inspector",
    items: [
      { keys: ["Ctrl", "S"], description: "Save record (or Ctrl+Enter)" },
      { keys: ["Ctrl", "Shift", "Enter"], description: "Save & Add Another (Record Form)" },
      { keys: ["["], description: "Previous record in Inspector (or ← outside inputs)" },
      { keys: ["]"], description: "Next record in Inspector (or → outside inputs)" },
      { keys: ["Ctrl", "D"], description: "Duplicate record in Inspector" },
      { keys: ["Ctrl", "Shift", "A"], description: "Archive / Restore record in Inspector" },
    ],
  },
];
