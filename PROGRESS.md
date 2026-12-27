# LegeRok Progress

Last updated: 2026-12-27

## Completed & Pushed to `origin/main`
- **Core Rule Engine & Automations:** Condition builder, reminders, conditional formatting, validation, defaults, duplicate detection, lifecycle, relay hooks, and scheduled automations.
- **UI Polish:** Custom `Tooltip` across the app, custom primary-colored `Checkbox`, `destructive-ghost` styling for delete icon buttons.
- **Theme, Settings & Navigation (`2a38ff8`):** System/Light/Dark theme manager (`src/lib/theme.ts`), two-pane `SettingsModal` (Appearance, Modules, General & Data), updated `Sidebar` (`Home` route, section icons + collapsed `+` hover, bottom `Settings`), upgraded `Home` dashboard, Tauri window min/default sizes, pointer-event drag-and-drop in `ModulesView` (with persistent drop slot), and dark-mode contrast + sidebar backdrop fixes.
- **Home Board Management & Full-Width Layouts (`03c525e`):** Full-width page containers across all main views, Home **Block / List** view toggle, Home **Multiselect** bulk actions (DB-backed Pin/Unpin, Duplicate, multi-sheet Excel export, Delete), and `Checkbox` full-hit-area click fix.
- **Table Inline Editing, Filtering & Views (`410d7aa`, `cc65e74`):**
  - Inline cell editing across field types, bulk record selection & actions (Duplicate, Archive/Restore, Export Excel/CSV, Delete), sticky header, and drag-to-resize columns.
  - Sticky-right `⋮` row menu + right-click row context menu (Option C), and rule-aware single/bulk duplication.
  - Multi-field Filter Builder (`ConditionBuilder` + `evaluateGroup`), SQLite-persisted `BoardViewState` (`sort`, `filterGroup`, `viewMode`, `columnSummaries`, `kanbanFieldKey`, `calendarFieldKey`), Table Summary Footer (`Σ` tooltip + `None`/`Count`/`Filled`/`Empty`/`Sum`/`Avg`/`Min`/`Max`), Kanban View (pointer drag-and-drop), and Calendar View.
- **Formula Builder, Sticky Table Z-Index, Reload Guards & Modal Animations:**
  - `src/lib/formula.ts`: Safe recursive-descent tokenizer/parser/evaluator (`IF`, `AND`, `OR`, `NOT`, `IS_EMPTY`, `COALESCE`, `CONCAT`, `LOWER`, `UPPER`, `TRIM`, `LEN`, `CONTAINS`, `LEFT`, `RIGHT`, `REPLACE`, `ROUND`, `FLOOR`, `CEIL`, `ABS`, `MIN`, `MAX`, `TODAY`, `NOW`, `DAYS_BETWEEN`, `DATE_ADD`).
  - `src/components/records/FormulaBuilderPanel.tsx`: Guided recipes + Power Editor + per-row live preview, wired to **Formulas** button in `BoardView.tsx`.
  - Removed `Formula` from `FieldManagerModal.tsx`'s add-field dropdown; integrated formula values into `RecordsTable.tsx`, `RecordFormModal.tsx`, `BoardView.tsx`, and `spreadsheet.ts`.
  - Raised `thead`/`tfoot` to `z-20` and sticky-right corners to `z-30` with opaque `bg-muted` in `RecordsTable.tsx`.
  - Blocked `F5`, `Ctrl/Cmd+R`, `Ctrl/Cmd+Shift+R`, `Ctrl/Cmd+P`, `Alt+Left/Right`, and default WebView2 `contextmenu` outside inputs/text selections in `src/main.tsx`.
  - Unified modal open/close zoom+fade animations (`src/components/ui/modal.tsx` + all 14 modal overlays).

- **Formula Builder v2 & Number Decimal Precision:**
  - `src/lib/formula.ts`: Static function-name & argument-count validation, indirect circular-reference detection (`A → B → A`), `AGE()`, `DATE_DIFF()`, unit-aware `DATE_ADD()`, `YEAR`/`MONTH`/`DAY`/`WEEKDAY`, short-circuiting `IFS()` & `SWITCH()`, `POW`/`SQRT`/`CLAMP`, `STARTS_WITH`/`ENDS_WITH`/`SUBSTRING`/`SPLIT_GET`/`TEXT`, array-aware `HAS()`/`CONTAINS()`/`COUNT_ITEMS()`, numeric-aware `==`/`!=`, timestamp-aware date comparisons, and `hasFormula()`/`getFormulaExpression()`.
  - `src/components/records/FormulaBuilderPanel.tsx` + `RecordsTable.tsx` + `RecordFormModal.tsx` + `BoardView.tsx`: Existing-column formula targeting + **Detach** button, Guided Mode **Date difference**, **Add time to a date**, **N-branch `If / Elif / Else`**, **Text transform / extract** (`SPLIT_GET`, `LEFT`, `RIGHT`, `REPLACE`, `UPPER`, `LOWER`, `TRIM`), **Tag / multi-select check**, **Customize in Power Editor →** handoff, and categorized Power Editor function chips (**Logic**, **Date**, **Math**, **Text**).
  - `FieldManagerModal.tsx`, `RecordsTable.tsx`, `RecordFormModal.tsx`: Exposed **Decimal precision** (`Auto`, `0`–`5` decimals) on `Number` fields with `step` enforcement, rounding on save, and up to 5-decimal formatting in cells & summaries.
- **Default Record Order & Full Session Persistence:**
  - `src/lib/records.ts`: Changed `getRecords(boardId)` from `ORDER BY created_at DESC` to `ORDER BY created_at ASC` so new records are added at the bottom by default.
  - `src/App.tsx` & `src/components/boards/BoardView.tsx`: Persisted active route (`legerok:last-route:v1` with safe fallback), app-level modal state (`legerok:app-ui:v1`), per-route `<main>` scroll position (`legerok:scroll:v1:<routeKey>`), and per-board UI state (`legerok:board-ui:v1:<boardId>` for `search`, `filterBuilderOpen`, `formulaBuilderOpen`, `rulesModalOpen`, `fieldModalOpen`, `recordModalOpen` + `editingRecordId`, `needsAttentionOnly`, `showArchived`).

- **Core #3 — Record Inspector / Detail Drawer (Baseline):**
  - `src/lib/recordForm.ts`, `RecordInspectorDrawer.tsx`, `RecordFormModal.tsx`, `RecordsTable.tsx`, `BoardView.tsx`: Floating rounded (`p-3`, `rounded-2xl`) detail drawer with Prev/Next stepping, active reminder badges, quick actions, shared validation/normalization, drawer hotkeys (`Ctrl/Cmd+S`, `Alt+←/→`), and `inspectedRecordId` persistence.
- **Application-Wide Keyboard Shortcuts & Quick Switcher:**
  - `QuickSwitcherModal.tsx`, `src/lib/shortcuts.ts`, `ShortcutsHelpModal.tsx`, `TopBar.tsx`, `App.tsx`, `Sidebar.tsx`, `BoardList.tsx`, `BoardView.tsx`, `RecordsTable.tsx`, `RecordFormModal.tsx`, `RecordInspectorDrawer.tsx`: `Ctrl/Cmd+P` Quick Switcher, `Ctrl/Cmd+B` sidebar toggle, Home (`V`, `N`), Board (`1`/`2`/`3`, `V`, `F`, `=`, `M`, `R`, `A`, `!`, `Ctrl/Cmd+K`, `/`, `Ctrl/Cmd+N`), Table navigation (`↑`/`↓`/`J`/`K`, `Enter`, `E`, `D`, `X`, `Ctrl/Cmd+A`, `Delete`), and Form/Inspector shortcuts (`Ctrl/Cmd+S`/`Ctrl/Cmd+Enter`, `Ctrl/Cmd+Shift+Enter`, `[`/`]`, `Ctrl/Cmd+D`, `Ctrl/Cmd+Shift+A`).

- **Per-Board Undo / Redo & TopBar Navigation History:**
  - `src/lib/records.ts`, `BoardView.tsx`, `RecordFormModal.tsx`, `RecordInspectorDrawer.tsx`, `src/lib/shortcuts.ts`: `restoreRecordSnapshot()` + 40-step per-board Undo/Redo stack (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Y` / `Ctrl/Cmd+Shift+Z`) + toolbar Undo/Redo buttons.
  - `TopBar.tsx`, `App.tsx`, `src/lib/shortcuts.ts`: 50-step `localStorage`-persisted navigation history (`legerok:nav-history:v1`) with **Back** (`Ctrl/Cmd+[`) and **Forward** (`Ctrl/Cmd+]`) buttons in `TopBar.tsx`.

- **Unified 3-Tier Export & Native Save Location:**
  - `src-tauri/src/lib.rs`, `Cargo.toml`, `capabilities/default.json`: Added `tauri-plugin-dialog` + `get_default_export_dir` & `save_export_file` commands.
  - `src/lib/exportEngine.ts`, `ExportModal.tsx`, `BoardView.tsx`, `BoardList.tsx`: Single **Export** button opening `ExportModal` (editable filename, location + native **Browse** folder picker, 3-tier `.xlsx` / `.csv` / `.json` selector, scope toggle). ExcelJS export includes bold frozen headers, `decimals` number formatting, rule/reminder colors, Excel Data Validation dropdowns (`single_select` / `checkbox`), `multi_select` hints, and chunked `_LegeRok_Meta` sheet.

- **Round-Trip & Polished Import:**
  - `src/lib/spreadsheet.ts`, `ImportBoardModal.tsx`, `ExportModal.tsx`, `src/lib/fields.ts`, `src/lib/rules/db.ts`, `src/App.tsx`: Lossless `.xlsx` round-trip restore (field types, `formula`, `choices`, `decimals`, `preservedKey`, `rules`, `viewState`) while reading live row data from Sheet 1; `.json` backup restore (single/multi-board); multi-sheet selector; **Import into existing board** column mapping; single-file drag-and-drop in `ImportBoardModal`; user-friendly labels (hiding internal `_LegeRok_Meta`); and capture-phase `Ctrl+Shift+I` handling.

- **Tauri Version Alignment & Kanban Sticky Scrollbar:**
  - `package.json`, `package-lock.json`: Aligned `@tauri-apps/api` (`~2.11.0`) and `@tauri-apps/plugin-dialog` (`~2.7.0`) to match `src-tauri/Cargo.lock` (`tauri 2.11.5`, `tauri-plugin-dialog 2.7.3`).
  - `KanbanView.tsx`: Added a `sticky bottom-0` 2-way synced horizontal scrollbar (`ResizeObserver`-backed) without altering card sizes or vertical scrolling.

- **Core #4 — Settings (`General & Data`):**
  - `SettingsModal.tsx`, `src/App.tsx`: Live SQLite workspace stats (**Boards**, **Fields**, **Records** + archived count, **Rules**), **Export full workspace** (via `ExportModal`), **Import or restore backup** (via `ImportBoardModal`), **UI & navigation cache** reset, and **Shortcuts** button.

- **Custom Theme-Aware Scrollbars & Kanban Sticky Bar Fix:**
  - `src/index.css`, `src/components/ui/select.tsx`: Sleek `10px` (`6px` pill) vertical/horizontal scrollbars in `@layer base` with transparent tracks/corners, translucent `muted-foreground` thumb, `--primary` drag state, and `.thin-scrollbar` in `Select` dropdown menus.
  - `KanbanView.tsx`: Added `-mb-6 md:-mb-8` to the `sticky bottom-0` horizontal scrollbar so it stays flush at the bottom even when scrolled all the way down.

- **Import Upgrade — Stage 1: Data Fidelity:**
  - `src/lib/spreadsheet.ts`, `ImportBoardModal.tsx`: Excel date serial conversion (`XLSX.SSF.is_date` + `excelSerialToIso()`), `parseFlexibleDate()` (ISO, `M/D/YYYY`, `D/M/YYYY`, named months), `parseFormattedNumber()` (currency, commas, `(neg)`, `%`), and first non-empty `sampleValue` preview per column.

- **Import Upgrade — Stage 2: `.json` Fidelity & Header-Row Selector:**
  - `src/lib/records.ts`, `src/lib/spreadsheet.ts`, `ImportBoardModal.tsx`: Added `bulkRestoreRecords()` preserving `archived_at`, `created_at`, and `updated_at` on `.json` restore, and added a **Header row** selector to skip banner/title rows above column headers.

- **Import Upgrade — Stage 3: Round-Trip Warnings & Rule-Aware Append:**
  - `src/lib/spreadsheet.ts`, `ImportBoardModal.tsx`: Added `findRoundTripWarnings()` for missing/renamed columns and affected rules, plus **Check validation & duplicate rules (skip blocked rows)** toggle on existing-board append using `createRecord()` and a rolling duplicate pool.

- **Import Upgrade — Stage 4: External `.xlsx` Dropdown & CF Rule Import & Performance Optimizations:**
  - `src/lib/excelMetaReader.ts`, `src/lib/spreadsheet.ts`, `src/lib/records.ts`, `src/components/import/ImportBoardModal.tsx`:
    - Direct ECMA-376 ZIP + XML reader (`DecompressionStream("deflate-raw")` + `DOMParser`) skipping `<sheetData>` so large `.xlsx` imports stay snappy and non-blocking, while resolving range-reference dropdowns via the already-parsed SheetJS workbook and reusing a single `ArrayBuffer`.
    - Detects Excel `dataValidation` `list` dropdowns and translates supported Excel conditional formatting rules (`cellIs`, `containsText`/`notContainsText`, `containsBlanks`/`notContainsBlanks`, simple single-ref `expression`) into LegeRok `FormatRule`s mapped to semantic palettes, with import toggle and skipped-rule count.
    - Fixed CF/dropdown column targeting using `excelColIndex` (`decodedRange.s.c + index`), full-column ref regex, and largest-range `sqref` scoring.
    - Batched `bulkCreateRecords()` and `bulkRestoreRecords()` into 100-row parameterized multi-row `INSERT`s with `onProgress(done, total)` (`Importing X / Y...`).
    - Skipped completely empty columns (blank header and no non-empty values in any row) in `parseWorkbookSheet()` while preserving `index` and `excelColIndex`.

- **Calendar Day Records Modal (`src/components/records/CalendarView.tsx`):**
  - Made `+N more` and day numbers with records clickable to open a scrollable Day Records `<Modal>` with reminder dots, secondary field previews, and an instant search box (`disableHistory`) filtering across all field values for that day.

- **Formula Builder Power Editor Polish (`src/components/records/FormulaBuilderPanel.tsx`):**
  - Added the 6 missing function chips (`COUNT_ITEMS()`, `DAYS_BETWEEN()`, `WEEKDAY()`, `STARTS_WITH()`, `ENDS_WITH()`, `TEXT()`), matching all 43 supported functions in `formula.ts`.
  - Switched Field/Function chip clicks to cursor/selection-aware insertion with focus preservation (`onMouseDown` preventDefault + `setSelectionRange`).
  - Clarified Guided Mode label from `"Trim spaces"` to `"Trim leading & trailing spaces"`.

- **Large-Board Search & Table Performance (`BoardView.tsx`, `RecordsTable.tsx`):**
  - Added a 150 ms debounced live search (`debouncedSearch`) with an instant inline clear `×` button (wrapped in custom `Tooltip`) and persisted `debouncedSearch` to `localStorage` so keystrokes don't spam storage or block input.
  - Added a per-record `enrichedDataById` & `searchTextById` cache in `BoardView.tsx` keyed by `record.data` (resetting when `fields` or `now` changes), eliminating redundant `JSON.parse` and formula evaluation across filtering, sorting (now decorated once), row rendering, and summary calculations.
  - Virtualized `RecordsTable.tsx` above 100 rows using scroll-windowed slicing (`ROW_HEIGHT_ESTIMATE = 48`, `OVERSCAN = 10`, top/bottom spacer rows, `ResizeObserver`, and keyboard focus scroll-into-view) and memoized `tfoot` column summaries.

- **Canonical `{field_key}` Formula Storage (`formula.ts`, `FormulaBuilderPanel.tsx`):**
  - Added string-literal-aware `canonicalizeFormulaToKeys()` and `formatFormulaForDisplay()` helpers in `src/lib/formula.ts`.
  - `FormulaBuilderPanel.tsx` now stores immutable `{field_key}` references on save and translates them to current `{Field Name}` display names when loading into the editor, while `resolveField()` remains backward-compatible with legacy `{Field Name}` formulas.

- **Formula Builder Power Editor Undo/Redo (`FormulaBuilderPanel.tsx`):**
  - Added a 100-step undo/redo stack with caret restoration across typing (500 ms coalescing), pastes/deletions, field/function chip insertions, and Guided→Power handoffs.
  - Wired `Ctrl/Cmd+Z`, `Ctrl/Cmd+Y` / `Ctrl/Cmd+Shift+Z` (stopping propagation to board-level undo/redo) plus compact Undo/Redo toolbar buttons beside the expression label.

- **Filter Builder Condition Toggles & Reusable `<Switch>` (`switch.tsx`, `types.ts`, `conditions.ts`, `ConditionBuilder.tsx`, `BoardView.tsx`):**
  - Added accessible theme-aware `<Switch>` primitive (`src/components/ui/switch.tsx`, `role="switch"`, `sm`/`md` sizes) with crisp dark-mode unchecked thumb contrast.
  - Added optional `enabled?: boolean` (default `true`) on `Condition` and skipped disabled conditions in `evaluateGroup()`.
  - Enabled per-condition toggle switches with tooltips in the Filter Builder (`allowToggle` prop on `ConditionBuilder`, keeping paused rows at full opacity so controls remain clearly editable and clickable), vertically centered multi-value tag pills (`items-center min-h-9`), removed the redundant toolbar `× Clear` button, moved `Clear all` to the bottom-right row opposite `+ Add filter` (`footerActions` prop) with a destructive `<ConfirmDialog>`, added a muted live `Showing X of Y records` status line directly below the search/filter toolbar when search/filter/*Needs attention* is active, and updated the **Filter** button badge in `BoardView.tsx` to display `active/total` when some conditions are paused.

- **Rules & Reminders Toggle Switches (`src/components/rules/*Panel.tsx`):**
  - Replaced both the draft `Enabled` checkbox and saved-rule `"On"` checkbox with `<Switch size="sm" />` (with custom `Tooltip` on saved rule cards) across all 9 rule panels (`AutomationPanel`, `DefaultsPanel`, `DuplicatePanel`, `FormatPanel`, `FormLogicPanel`, `LifecyclePanel`, `RelayHookPanel`, `ReminderPanel`, `ValidationPanel`).
  - Removed `opacity-60` dimming on disabled rule cards so all controls remain crisp and clearly clickable.

- **Search Field Scope & Match Highlighting (`BoardView.tsx`, `RecordsTable.tsx`):**
  - Added a persisted `searchFieldKey` dropdown (`All fields` or any column) beside the search box in `BoardView.tsx`, updating placeholder text and narrowing both matching and highlighting when scoped.
  - Added a regex-free `highlightMatch()` helper in `RecordsTable.tsx` that highlights matched substrings in visible virtualized cells with a theme-aware `<mark>` (`bg-primary/25 text-foreground`).

- **AI `query_records` Tool Upgrade (`src/sdk/tools.ts`):**
  - Replaced `JSON.stringify(row)` matching with field-value matching (including formula-enriched values), added optional `field` (key or name), `limit` (default `50`, max `200`), and `offset`, and returned `{ total, returned, offset, limit, records }` with `matched_fields` when searching.

## Merged to `origin/main` (`72c6d58..93fbfdf` — `feat/core-data-hygiene`)
- **Step 1 — Import Date Serials, `choices` Strip & Strict Per-Field Validation (`spreadsheet.ts`, `ImportBoardModal.tsx`):**
  - Converted both numeric and stringified Excel serials (e.g. `"46216"`) in `date`/`datetime` coercion via `tryParseExcelSerial()`.
  - Added `validateAndCoerceCell()` & `summarizeImportValidation()` validating `email` (rejects spaces & trailing `.`), `url`, `date`, `datetime`, `number`, `checkbox`, and `single_select` (when choices exist), with `coerceCellValue()` delegating to it.
  - Added a live type-mismatch warning card in `ImportBoardModal.tsx` (per-column count + sample bad values) with **`Clear invalid cells (keep rows)`** (default) vs. **`Skip N invalid rows`**, applied to both new-board and existing-board imports.
  - Stripped leftover `options.choices` **on final save** when a column's type isn't `single_select`/`multi_select` (so switching dropdowns in preview never loses choices prematurely).
- **Step 2 — Layered Excel Dropdown Extraction & Choice Provenance (`excelMetaReader.ts`, `spreadsheet.ts`, `ImportBoardModal.tsx`):**
  - Upgraded `excelMetaReader.ts` to parse standard `<dataValidations>` **and** modern `<x14:dataValidations>` (`<xm:sqref>`, `<x14:formula1><xm:f>`), resolve `<definedNames>` named ranges from `xl/workbook.xml`, strip leading `=` from list formulas, expand range-ref cap to 500 rows, and merge multiple validations per column.
  - Added `choiceSources` provenance (`defined` / `inferred` / `observed`) to `DetectedColumn` (including initial `detectColumnType()` tagging as `observed`), combining **Defined → Inferred (CF rules) → Observed (all rows)** in strict authority order.
  - Added inline choice chips in `ImportBoardModal.tsx` with provenance tooltips (highlighting inferred-only choices with dashed amber styling) plus add/remove controls before import.
  - Fixed silent `DOMParser` namespace failures (`xr:uid` etc.) on `<dataValidations>` and `<conditionalFormatting>` fragments by copying all prefixed `xmlns:*` declarations from `<worksheet>` (with `x14`/`xm` fallbacks for `<ext>` blocks) and logging `console.warn` on `<parsererror>`. Verified against the 2k contact-book `.xlsx` (`formula1="nil,Pending,Success,Fail,Nurture"`).
- **Step 3 — Year-less & Named-Month Date Parsing with Assumed-Year Control (`src/lib/spreadsheet.ts`, `src/components/import/ImportBoardModal.tsx`):**
  - Replaced `new Date(str)` parsing in `parseFlexibleDate()` with an explicit `MONTH_INDEX` lookup + `buildValidIsoDate()` rollover check (rejects invalid dates like `31-Feb` or non-leap `29-Feb`).
  - Added support for hyphenated/slash/space named-month dates with 4-digit or 2-digit years (`23-Jul-2026`, `23-Jul-26`, `Jul-23-26`, `23/Jul/2026`, etc.) and year-less forms (`23-Jul`, `2-Sep`, `Jul-23`, `23 Jul`, `Jul 23`), tagging year-less matches with `yearInferred: true`.
  - Plumbed optional `defaultYear` through `parseFlexibleDate()`, `validateAndCoerceCell()`, `coerceCellValue()`, and `summarizeImportValidation()`, tracking `yearInferredCount` and `yearInferredColumns`.
  - Added a contextual **Assumed year** banner in `ImportBoardModal.tsx` (defaults to current year, shown only when year-less dates exist in mapped `date`/`datetime` columns; immediately re-validates leap-year edge cases on change).
  - Verified with `npm run build` (clean `tsc && vite build`).
- **Step 4 — Bulk Duplicate Detection & Cleanup Tool (`src/lib/duplicates.ts`, `src/lib/records.ts`, `src/components/records/FindDuplicatesModal.tsx`, `src/components/boards/BoardView.tsx`):**
  - Chunked `deleteRecords()` and `setRecordsArchived()` in `src/lib/records.ts` into 200-ID batches to prevent SQLite parameter-limit errors on large cleanups.
  - Added `src/lib/duplicates.ts`: active-only grouping (`Selected fields` composite match or `Exact full row`), `hasDifferences` conflict detection, auto-keeper selection (`most_complete` / `oldest` / `newest`), and `buildFillBlanksPatch()` (copies newest non-empty value into blank keeper fields).
  - Added `FindDuplicatesModal.tsx` launched from a new **Duplicates** button in `BoardView.tsx`: seeds match fields from enabled `DuplicateRule` (or `email`, else exact full row), conflict/identical filter tabs, per-group skip checkbox, click-to-pick keeper, optional unchecked-by-default **Fill empty fields on keeper from removed duplicates** toggle (applied via `updateRecord()` so rules/automations run), **Archive** (safe/reversible) and **Delete** (with `<ConfirmDialog>`), and 50-group windowed rendering with **Show more**.
  - Added Formula Builder notes and future v2 per-field conflict-merge note to `BACKLOG.md`.
  - Verified with `npm run build` (clean `tsc && vite build`).
- **Step 5 — Orphaned / Drifted Record Key Audit, Remap & `deleteField()` Prevention (`src/lib/orphanedKeys.ts`, `src/lib/fields.ts`, `src/components/fields/FieldManagerModal.tsx`):**
  - Added `src/lib/orphanedKeys.ts`: `auditOrphanedKeys()` (active + archived records, row counts, sample values, token-based `suggestedFieldKey`), `stripKeyFromBoardRecords()`, and `remapOrphanedKeyInBoard()` (`fill_blanks` / `overwrite`), all updating SQLite directly so automations and `on_update` Relay hooks never fire.
  - Updated `deleteField()` in `src/lib/fields.ts` to strip the deleted field's key from all records on the board immediately after removing the schema row (preventing future orphans from UI deletes).
  - Updated `FieldManagerModal.tsx` with a collapsible amber notice bar (shown only when unused keys exist in records) supporting **Remap to existing field** (`Only fill blanks` / `Overwrite existing`), **Restore column**, and **Remove key permanently** (with `<ConfirmDialog>`).
  - Updated `deleteField` confirmation copy and added post-v1 `relation` / linked-boards roadmap note to `BACKLOG.md` (committed with Step 5).
  - Verified with `npm run build` (clean `tsc && vite build`).
- **Step 6 — Multi-Sheet Batch Import & Unified Sheet Bar (`src/components/import/ImportBoardModal.tsx`):**
  - Replaced the hidden `"batch"` dropdown mode with a visible **Worksheets to import** chip bar whenever `parsed.sheetNames.length > 1` in new-board mode (`Create new board(s)` vs. `Add rows to existing board`).
  - Each chip has a checkbox (all valid sheets pre-checked; empty/error sheets disabled & skipped) and clickable sheet label to preview & edit that sheet's name, header row, columns, choices, and CF rules.
  - Added a lightweight settings-only `sheetDraftsRef` cache (no `rawRows` duplication) so switching sheets preserves every edit without re-scanning; `handleBatchImport()` imports all checked sheets using their saved drafts (1 sheet → `Create "Name" (X rows)`, 2+ sheets → `Import N Sheets as Boards`).
  - Verified with `npm run build` (clean `tsc && vite build`).

## Completed Locally (Uncommitted)
None.

## Backlog & Audit Findings
All deduplicated audit findings, security/safety items, AI tool-contract improvements, data hygiene notes, and the solo-dev branching plan now live in [BACKLOG.md](BACKLOG.md).

## Remaining Work for v1.0 Release (Est. ~1.5–3 Days / 10–18 Hours)
1. **Core Polish:**
   - ~~**#3 Record Inspector / Detail Drawer**~~ (Done & pushed).
   - ~~**#4 Settings (`General & Data`) & Import Polish**~~ (Done & pushed).
   - ~~**Large-Board Search/Table Perf, Canonical `{field_key}` Formulas, Filter/Rules `<Switch>`, Search Scope & Highlighting**~~ (Done & pushed through `72c6d58`).
2. **Relay Safety & AI Tool Boundary** (`fix/relay-hitl-and-validation`, `feat/ai-tool-boundary`) — see [BACKLOG.md](BACKLOG.md) P0/P1.
3. **LegeRok AI Polish (~2–3 hrs)** (`feat/ai-chat-persistence`) — Persist chat history, New Chat / Clear, API/network error UX.
4. **LegeRok Relay Hardening & QA (~6–12 hrs / 1–2 days)** (`feat/relay-hardening`) — 30s scheduler loop audit, `daily_limit`, tab/selection persistence, live provider QA.
5. **Tauri Release Build & Clean-Install QA (~2–4 hrs)** — `npm run tauri build`, installer/icon/metadata, fresh `legerok.db` migrations, release WebView2 verification.

## Next Steps for Fresh Session
- **Current branch:** `main` (synced with `origin/main` at `93fbfdf`; `feat/core-data-hygiene` is fully merged).
- **Recommended next tracks** (pick one at a time, diagnose & discuss before editing):
  - **Core UI polish (`feat/core-ui-polish`):** Kanban perf/drag fix, `overscroll-behavior` lock, sticky-left checkboxes + `Shift + Click`, Formula Builder UX (stale Guided field clear, confirm on close, disabled reason tooltip, function signatures), duplicate `<RecordInspectorDrawer />` cleanup, manual record ordering (requires SQLite `position` migration — ask first per `GUARDRAILS.md`).
  - **P0/P1 tracks in [BACKLOG.md](BACKLOG.md):** `fix/relay-hitl-and-validation`, `feat/ai-tool-boundary`, `feat/ai-chat-persistence`, `feat/relay-hardening`.
