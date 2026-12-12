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
    title: "Global",
    items: [
      { keys: ["Ctrl", "/"], description: "Toggle keyboard shortcuts help" },
      { keys: ["?"], description: "Open keyboard shortcuts (outside inputs)" },
      { keys: ["Ctrl", ","], description: "Open Settings" },
      { keys: ["Ctrl", "1"], description: "Go to Home" },
      { keys: ["Ctrl", "2"], description: "Go to Modules" },
      { keys: ["Esc"], description: "Close active modal or drawer" },
    ],
  },
  {
    title: "Board",
    items: [
      { keys: ["Ctrl", "K"], description: "Focus board search" },
      { keys: ["/"], description: "Focus board search (outside inputs)" },
      { keys: ["Ctrl", "N"], description: "Add new record" },
      { keys: ["Ctrl", "Shift", "F"], description: "Toggle Filter Builder" },
      { keys: ["Ctrl", "Shift", "E"], description: "Toggle Formula Builder" },
    ],
  },
  {
    title: "Record Inspector",
    items: [
      { keys: ["Ctrl", "S"], description: "Save changes" },
      { keys: ["Alt", "←"], description: "Previous record" },
      { keys: ["Alt", "→"], description: "Next record" },
      { keys: ["←", "→"], description: "Step records (outside inputs)" },
    ],
  },
];
