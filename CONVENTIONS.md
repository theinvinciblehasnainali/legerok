# LegeRok Conventions

## Tech Stack
- **Desktop Shell:** Tauri v2 (`src-tauri/`) with SQLite (`@tauri-apps/plugin-sql`, `sqlite:legerok.db`), `window` min `960x640`, default `1200x780`, `"dragDropEnabled": false`.
- **Frontend:** React 19 + TypeScript (`~6.0`) + Vite 8 + Tailwind CSS v4 (`@tailwindcss/vite`).
- **UI Primitives:** Custom components in `src/components/ui/` (`button`, `card`, `checkbox`, `confirm-dialog`, `input`, `label`, `modal`, `select`, `token-input`, `tooltip`) + `lucide-react` icons.
- **Data / Export:** `xlsx` for `.xlsx`/`.csv` import/export, `uuid` for IDs.

## Folder Structure
- `src/App.tsx`: Root shell, route state (`home` | `board` | `modules` | `module`), `Sidebar`, `TopBar`, `SettingsModal`, `ToastContainer`.
- `src/main.tsx`: Theme initialization (`initTheme()`), reload/contextmenu guards, React mount.
- `src/types/index.ts`: Core domain types (`Board`, `Field`, `FieldType`, `FieldOptions`, `RecordItem`, `RecordData`).
- `src/lib/`: Persistence & business logic (`db.ts`, `boards.ts`, `fields.ts`, `records.ts`, `spreadsheet.ts`, `formula.ts`, `modules.ts`, `notifications.ts`, `theme.ts`, `rules/`).
- `src/components/`: UI grouped by feature (`boards/`, `fields/`, `import/`, `layout/`, `modules/`, `notifications/`, `records/`, `rules/`, `settings/`, `ui/`).
- `src/sdk/` & `src/modules/`: Pluggable module registry/SDK (`relay`, `ai`).
- `src-tauri/`: Rust backend, SQLite migrations (`src-tauri/src/lib.rs`), `tauri.conf.json`.

## Naming & Coding Patterns
- **Files:** `PascalCase.tsx` for React components; `camelCase.ts` for utilities/libs; `@/*` path alias maps to `src/*`.
- **State Persistence:**
  - **SQLite (`legerok.db`):** Boards (`boards.pinned`), fields, records, rules, module states, and per-board view state (`board_view_state:<boardId>` in `app_settings` for `sort`, `filterGroup`, `viewMode`, `columnSummaries`, `kanbanFieldKey`, `calendarFieldKey`).
  - **localStorage:** Synchronous pre-paint / per-device UI preferences (`legerok:theme:v1`, `legerok.sidebarCollapsed`, `legerok:home-boards-view:v1`, `legerok:recent-boards:v1`, `legerok:col-widths:v1:<boardId>`).
- **UI Primitives:**
  - Always use custom `Checkbox`, `Select`, `Tooltip`, and `Modal` from `src/components/ui/`—never raw browser `title` tooltips, native `<input type="checkbox">` styling, or ad-hoc `fixed inset-0` modal divs.
  - All modals use `<Modal open={...} onClose={...}>` for consistent `scale-[1.06] <-> scale-100` (`duration-200`, `ease-in` open / `ease-out` close) animations.
- **Drag-and-Drop:** Always use **pointer events** (`onPointerDown` + `window` `pointermove`/`pointerup` + 6px threshold + `createPortal` preview), NOT HTML5 `draggable` (WebView2 intercepts HTML5 drag).
- **Windows PowerShell 5.1:** Use `;` and `$LASTEXITCODE` checks instead of `&&`/`||`.

## Build & Verification
- Typecheck & bundle: `npm run build` (`tsc && vite build`).
- Dev server: `npm run dev` (Vite) or `npm run tauri dev` (full Tauri desktop app).
- Rust clean/check: `cargo check --manifest-path src-tauri/Cargo.toml`.
