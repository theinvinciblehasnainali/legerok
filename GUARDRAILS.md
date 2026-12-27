# LegeRok Guardrails

## Core Concept & Vision
- **LegeRok** is a local-first desktop data tracker built with Tauri + SQLite + React.
- Everything runs locally on the user's machine (`sqlite:legerok.db`) with zero mandatory cloud dependency.
- **Themes:** Supports **System**, **Light**, and **Dark** modes (`src/lib/theme.ts`, `src/index.css`). Dark mode uses lightened `--primary` (`oklch(0.704 0.14 182.503)`) with dark `--primary-foreground` (`oklch(0.205 0.042 190)`) for accessible contrast, and `bg-background` on the root shell so the floating rounded sidebar corners match the main canvas.

## Immutable Architectural Decisions
1. **Desktop-First Native Behavior (`src/main.tsx`):**
   - Arbitrary browser reloads (`F5`, `Ctrl/Cmd+R`, `Ctrl/Cmd+Shift+R`), `Ctrl/Cmd+P`, `Alt+Left/Right` history nav, and WebView2's default right-click context menu (outside inputs/text selections) are intentionally blocked.
2. **Tauri Window & Drag Config (`src-tauri/tauri.conf.json`):**
   - Minimum window size (`960x640`), default size (`1200x780`), and `"dragDropEnabled": false` must be preserved.
3. **Rule Integrity on Record Mutations:**
   - All record creates/updates (including inline cell edits, Kanban card moves, and single/bulk record duplication) must pass through `computeViolations` / `computeDuplicateViolations` and `createRecord` / `updateRecord` (`src/lib/records.ts`) so validation, duplicate detection, automations, and relay hooks are never bypassed.
4. **Formula Philosophy:**
   - Formulas are row-level field-reference expressions (`{Field Name}`), evaluated safely via the recursive-descent parser in `src/lib/formula.ts` (never `eval()` or `Function()`).
   - Formula columns are managed from the top **Formula Builder** (`FormulaBuilderPanel.tsx`) in `BoardView`, **not** inside `FieldManagerModal`'s add-field dropdown.
5. **Visual & Interaction Standards:**
   - Delete **icon-only** buttons use `variant="destructive-ghost"` (subtle muted red at rest, full red icon + muted semi-transparent red background on hover); full Delete action buttons use `variant="destructive"`.
   - Use custom `Checkbox`, custom `Tooltip`, and `<Modal>` everywhere.
   - Keep `sticky` z-index hierarchy in `RecordsTable`: `thead`/`tfoot` (`z-20`, opaque `bg-muted`), sticky-right header/footer corners (`z-30`, opaque `bg-muted`), body `...` actions cell (`z-10`, `bg-card`).

## Do Not Modify Without Asking the User First
- **SQLite schema / Rust migrations (`src-tauri/src/lib.rs`)** or destructive `db.execute` schema changes.
- **Tauri security/capabilities/config (`src-tauri/tauri.conf.json`, `src-tauri/capabilities/`).**
- **The global reload & context-menu guards in `src/main.tsx`.**
- **Removing or refactoring existing modules (`src/modules/relay`, `src/modules/ai`) or rule kinds (`src/lib/rules/`).**
- **Git history / force-pushing / committing without user approval.**
