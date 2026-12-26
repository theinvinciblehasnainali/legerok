# LegeRok Backlog

Last updated: 2026-12-26

Consolidated, deduplicated tracker of audit findings, security/safety gaps, tool-contract improvements, and data hygiene items from live AI probing and design reviews.
For current implementation status and handoffs, see [PROGRESS.md](PROGRESS.md).

---

## Branching Strategy (Solo Dev)
Use **short-lived topic branches** for multi-file or risky tracks, then build/QA and merge back into `main`. Keep tiny isolated UI polish tweaks directly on `main`.
- `fix/relay-hitl-and-validation` — HITL approval gate, email validation, suppression/dedupe guard
- `feat/ai-tool-boundary` — Normalized `get_board_schema`, rule-aware writes, richer `query_records`, safety & error contract, schema/bulk/queue tools
- `feat/ai-chat-persistence` — Persisted chat history, New Chat / Clear, error UX
- `feat/relay-hardening` — 30s scheduler audit, `daily_limit`, tab/selection persistence, live provider QA

---

## P0 — Security & Irreversible-Action Safety (Code-Enforced, Never Prompt-Only)

### Relay Governance (`fix/relay-hitl-and-validation`)
- [ ] **HITL approval gate bypass (`src/sdk/tools.ts`):** `relay_send_queued_email` sends immediately via SMTP using only `queue_id` and never verifies that a human approved the draft (even when campaign `mode === "hitl"`). Gate sending in code behind an explicit `approved` state set only via human UI action (or remove `relay_send_queued_email` from the AI-exposed tool surface).
- [ ] **Unvalidated recipients on send/queue:** Relay sends to whatever `email_field_key` contains. Live data contains `"dead end"` (40 rows on 2k board), `"matthew.portman@gmail.com (risky)"` (20 rows on 2k board), and `"ajenkins@volterradigital.com."` (trailing dot on mastersheet). Enforce strict email format validation before queuing/sending.
- [ ] **Suppression, unsubscribe & duplicate-send guard:** No do-not-contact / bounce / unsubscribe list exists yet. Combined with duplicate contact rows (e.g., 20× identical rows on the 2k board), one campaign run could email the same person repeatedly. Add suppression list + recipient dedupe check before queuing/sending.
- [ ] **Derive or cross-check `to_email` vs. `record_id`:** `relay_queue_draft_email` accepts both independently with no precedence rule. Derive `to_email` from the record or reject mismatches.
- [ ] **Rate limits, caps & sandbox mode:** Audit/enforce per-mailbox `daily_limit`, send windows / `send_after`, and consider a clear test/sandbox indicator so personal/production mailboxes aren't triggered accidentally during testing.
- [ ] **Campaign write-back loop:** Verify/enforce `status_field_key` write-back (live campaign had `status_field_key: null`) so sent mail updates `status`, `no_of_touches`, and `last_followup_date` automatically with a link between sent email and record.

### AI Security & Safety Posture (`feat/ai-tool-boundary`)
- [ ] **Prompt-injection hardening principle:** Third-party content (email bodies, contact notes, names) is untrusted data. Never rely on system prompt instructions to enforce access or safety boundaries — enforce all irreversible/sensitive checks in code. Red-team with an injected draft body as a test case.
- [ ] **Tool-call audit log:** Log every AI tool call (timestamp, tool name, args, result/error) so mutations are attributable and debuggable.
- [ ] **`delete_record` safety:** Currently permanent and returns nothing recoverable. Return a full deleted record snapshot so mistakes can be undone, require `board_id` as a cross-check, and consider soft-delete/archive for AI deletes.
- [ ] **Require `board_id` on `update_record`:** Prevents mutating a stale or wrong-board record ID.
- [ ] **Rule integrity on AI writes (`GUARDRAILS.md` §3):** `create_record` and `update_record` in `src/sdk/tools.ts` currently bypass `computeViolations` and `computeDuplicateViolations`.
- [ ] **PII exposure awareness:** Tools return plaintext PII (e.g., DOB, phone, email, family fields on `practiceboard`) with no masking or read-audit log. Acceptable for local-only BYOK use; document/warn clearly if external cloud LLMs are configured.

---

## P1 — AI Tool Boundary & Contract Polish (`feat/ai-tool-boundary`)

### `get_board_schema`
- [ ] Parse `options` into a real JSON object (currently a double-encoded JSON string).
- [ ] Return booleans for `required` and `pinned` (currently SQLite `1`/`0`).
- [ ] Add `read_only: true` on formula fields (and note that keys are immutable collision-suffixed slugs distinct from mutable display names).
- [ ] Include a compact summary of active board rules (required, defaults, duplicate checks, validation) so the AI knows rules actually exist.
- [ ] Optional: `fields` filter param for wide boards.

### `query_records` & Reads
- [ ] Structured **`filters`** param (reusing `evaluateGroup` / `ConditionGroup` for `=`, `!=`, `>`, `>=`, `<`, `<=`, `contains`, `is_empty`, `is_any_of`, `older_than`, `AND`/`OR`).
- [ ] Optional **`sort`** param (`field` + `direction`).
- [ ] Explicit **`archived`** scope filter (currently returns active and archived records mixed together).
- [ ] Optional **`fields`** projection param to return a subset of columns.
- [ ] Include **`created_at`** and **`updated_at`** in returned record objects.
- [ ] Add **`get_record(record_id, board_id?)`** so callers don't have to scan pages to resolve a single ID from Relay.
- [ ] Add pagination (`limit`, `offset`, `total`) to `list_boards` and `relay_list_queue`.

### Writes, Bulk & Schema Evolution
- [ ] **Explicit `update_record` semantics:** Document and implement patch/merge by default, where `null` explicitly clears a field and omitted keys stay untouched.
- [ ] **Bulk operations & upsert:** `create_records` and `update_records` with per-record success/failure reporting, plus **upsert keyed on a unique field** (e.g., `email`).
- [ ] **Schema management tools:** `update_field` (rename, change type, edit `choices`, toggle `required`), `delete_field`, reorder fields, and a dedicated formula creation/update tool (keeping `formula` out of UI's add-field dropdown per `GUARDRAILS.md` §4).
- [ ] **Board lifecycle tools:** `update_board` (rename, description, pin/reorder) and `delete_board` / archive.
- [ ] **Structured error vocabulary:** Consistent error codes (`FIELD_NOT_FOUND` with suggestions, `CHOICE_INVALID` with allowed choices, `RECORD_NOT_FOUND`, `BOARD_NOT_FOUND`, `APPROVAL_REQUIRED`, `INVALID_EMAIL`).
- [ ] **Optional `dry_run`** mode on write/bulk tools to validate before committing.
- [ ] **Namespace & payload consistency:** Consider consistent naming as more modules arrive; ensure `list_boards` only returns fields supported by tools (`position`/`pinned` either exposed via tools or documented clearly).

### Relay Tool Surface
- [ ] **`relay_list_queue`:** Add status filter (`pending_approval` / `approved` / `sent` / `failed`), pagination (`limit`/`offset`/`total`), and investigate why live call returned `[]` (verify DB contents vs. filter).
- [ ] **Draft edit & cancel:** Add `relay_update_queued_email` and `relay_cancel_queued_email` so drafts aren't append-only.
- [ ] **Mailbox health:** Expose connection/verification status before queuing against a mailbox.
- [ ] **Campaign & template tools:** Campaign create/update, template management, and send/delivery/bounce history tools.

---

## P1 — Relay Hardening & QA (`feat/relay-hardening`)
- [ ] Audit & harden the 30s scheduled-email loop (prevent duplicate sends, enforce `daily_limit`, clean retry/error handling).
- [ ] Persist active Relay tab/selection state across reloads/sleep.
- [ ] Verify auto-stop on reply / IMAP reply sync, bounce handling, and unsubscribe link insertion.
- [ ] Live end-to-end testing of SMTP send, IMAP sync/delete, Microsoft OAuth2 refresh, and campaign sequences across providers.

---

## P2 — Core Data Integrity, Import & UX Hygiene
- [ ] **Email format validation on import & writes:** Warn/flag/skip malformed addresses (`"dead end"`, `"(risky)"`, trailing dots) on import and validation rules.
- [ ] **Import date & type detection edge cases:** Investigate why imported columns on `mastersheet board` and the 2k board retained Excel serial numbers (`46216`), `"nil"` in date fields, or `options.choices` lists on date columns.
- [ ] **Import `single_select` missing unused choices (`src/lib/excelMetaReader.ts`, `src/lib/spreadsheet.ts`):**
  - `excelMetaReader.ts` currently misses: `<x14:dataValidations>` inside `<extLst>` (modern cross-sheet dropdowns), named ranges (`=StatusOptions` via `xl/workbook.xml` `<definedNames>`), leading `=` on inline/range formulas (`="Opt1,Opt2"`), and keeps only the first `<dataValidation>` per column (line 413).
  - `detectColumnType()` only samples the first 50 rows (`dataRows.slice(0, 50)`), and sheets with `> AUTO_SCAN_ROW_LIMIT` (2,000 rows) skip auto-scan unless triggered manually.
  - Target layered strategy: **Defined** (`dataValidations` + `x14:dataValidations` + `<definedNames>` + cross-sheet refs) → **Inferred** (CF rules referencing choice values) → **Observed** (all unique row values), editable in the Import Modal preview before saving.
- [ ] **Multi-sheet batch import:** Currently `ImportBoardModal` imports **one selected sheet at a time** (with a sheet selector dropdown); consider adding optional *"Import all sheets as separate boards"* later.
- [ ] **Orphaned/drifted record key audit & remap:** `outreachboard` has `first_contact_date` on 5/6 rows vs. schema key `contact_date` on 1 row. Consider a lightweight audit/remap helper in Settings (`General & Data`) or Import.
- [ ] **Bulk duplicate detection & cleanup tool:** Live boards contain duplicated copies across 3 boards (20× identical rows on 2k board, duplicate `Company23` with conflicting statuses on `outreachboard`). Consider a safe dedupe utility.
  - *(Future v2 merge enhancements)* Build on v1's "Fill empty fields" toggle by adding a **full per-field conflict picker merge** (side-by-side matrix for choosing values across conflicting duplicate rows, e.g., `Status: Pending` vs. `Nurture`).
- [ ] **Board `position` defaults:** All boards showed `position: 0`; assign contiguous positions on create/reorder if ordering matters.
- [ ] **Optional field `description` / help text:** Requires SQLite schema migration (`ALTER TABLE fields ADD COLUMN description TEXT`, ask user first per `GUARDRAILS.md`). High leverage for AI-authored long-text fields like `portfolio_fit_note`.
- [ ] ***(Post-v1)* Linked boards / relational fields (`relation`):** Keep fixed core tables (`boards`, `fields`, `records`, `board_rules`) rather than dynamic per-board SQL DDL, and add a `relation` field type backed by a single `record_links` join table (`FOREIGN KEY ... ON DELETE CASCADE`) for `Companies` ↔ `Contacts` ↔ `Outreach` links and lookups. Requires SQLite migration (ask user first per `GUARDRAILS.md`).
- [ ] **Formula Builder UX polish:**
  - Confirm dialog when closing `FormulaBuilderPanel` (or switching target column) with unsaved changes so work isn't lost on accidental close.
  - Hover tooltip / inline reason explaining why **`Add Formula Column`** / **`Save Formula`** is disabled (e.g., missing column name, empty expression, validation error).
  - Power Editor function parameter guidance (e.g., hover tooltip showing signature + 1-line description/example per function chip, and/or compact `?` reference popover).
  - Clarify / improve **`Check tag / multi-select`** guided recipe copy so it's obvious how `HAS()` works on both `single_select` and `multi_select` fields.
  - Clear or re-validate stale Guided recipe field references when switching **Target column** (e.g., dropdown shows `Select...` while `Generated:` still shows `REPLACE({Agency Name}, ...)`).
  - *(Future)* Consider a **one-time bulk Transform / Find & Replace** tool for modifying stored column values in place (without attaching a dynamic formula, which intentionally disallows self-reference).
- [ ] **Table selection UX (`src/components/records/RecordsTable.tsx`):**
  - Make the leftmost checkbox column sticky on horizontal scroll (`sticky left-0`, matching the sticky-right `⋮` actions column; include header select-all checkbox and footer `Σ` cell with opaque background and proper `z-index` layering so scrolled cells don't bleed through).
  - Add **`Shift + Click`** range multi-select on row checkboxes (track last-clicked row anchor ID/index and select/toggle the contiguous range in the current filtered/sorted row order).
- [ ] **Manual record ordering & positional insert (Core UI/UX — requires SQLite `position` migration, ask first per `GUARDRAILS.md`):**
  - Drag-and-drop manual reordering of records (single row and bulk selected rows, using pointer events per `CONVENTIONS.md` — not HTML5 drag).
  - Insert a new record at a specific position (e.g., *Insert above / Insert below* from the row menu / context menu).
  - Add an **Add record after this one** action inside `RecordInspectorDrawer` that inserts immediately after the currently inspected record regardless of its position.
- [ ] **Kanban view severe lag & drag freeze (`src/components/records/KanbanView.tsx`):**
  - **Root cause (confirmed):** (1) Renders **all** cards (e.g. 2,145+ on large boards) into the DOM with no virtualization/capping; (2) `onPointerMove` calls `setDragState({ x, y })` on every mouse move, re-rendering every column and every un-memoized card per pixel; (3) `col.items.map()` calls `parseRecordData(record.data)` (`JSON.parse`), `getCardTitle()`, and `getPreviewFields()` on every card during every re-render instead of reusing `BoardView`'s `enrichedDataById` cache; (4) `detectColumn()` calls `getBoundingClientRect()` on every `pointermove` and moves the drag ghost via React `left`/`top` state instead of a ref + `transform: translate3d(...)`; (5) `<Card>` uses `transition-all` across thousands of cards.
  - **Fix direction:** Move drag ghost positioning to a DOM ref + `translate3d` (no React state updates per `pointermove`), cache column rects on pointer-down, reuse `enrichedDataById` (or memoize parsed card view-models), memoize card components (`React.memo`), replace `transition-all` with targeted transitions, and cap/window visible cards per column (e.g. initial batch + *Load more* or per-column virtualization).
- [ ] **Disable desktop window overscroll / rubber-band bouncing (`src/index.css` & scroll containers):**
  - Currently `html` / `body` have no `overscroll-behavior: none` or `overflow: hidden`, so WebView2 allows scrolling/bouncing the entire app shell (pushing the top bar and sidebar title off-screen) horizontally and vertically, and lets inner scroll containers (table view, sidebar, modals) chain overscroll to the viewport.
  - **Fix direction:** Lock `html, body, #root` to `overflow: hidden; overscroll-behavior: none;`, and apply `overscroll-behavior: contain` / `none` on inner scrollable panes (`main`, table scroll container, Kanban, sidebar, modals).
- [ ] **Remove duplicate `<RecordInspectorDrawer />` render** noticed in `src/components/boards/BoardView.tsx` (rendered twice in a row near the bottom of the component).
- [ ] **Data hygiene (user data, not code):** Consolidate the 3 agency contact boards (`258` / `257` / `2,145` rows), standardize status choice vocabularies (`Nil`/`Pending`/`Nurture`/`Success`/`Failure`), add `Success` to the 2k board, and clean up `practiceboard` test columns (`age` vs. `age_2`, `Column 13`).

---

## P2 — LegeRok AI Polish (`feat/ai-chat-persistence`)
- [ ] Persist chat history across reloads/sleep/navigation (currently in-memory `useState`).
- [ ] Add **New Chat / Clear** action.
- [ ] Improve API/network error UX.

---

## P3 — Release Readiness
- [ ] Run `npm run tauri build`, verify Windows installer/icon/metadata.
- [ ] Test clean-install SQLite migrations on a fresh `legerok.db`.
- [ ] Verify release WebView2 behavior (native reload/context-menu accelerators).
- [ ] Future note: only consider SQLite FTS5 indexing if boards grow beyond ~50k–100k records.

---

## Already Resolved (From Earlier Reviews — Do Not Re-File)
- ✅ `query_records` pagination (`limit`, `offset`, `total`, `returned`) — shipped in `72c6d58`.
- ✅ `query_records` value-only matching (no `JSON.stringify` key matches) & `field` scoping — shipped in `72c6d58`.
- ✅ `query_records` returns `matched_fields` and formula-enriched values — shipped in `72c6d58`.
- ✅ Formulas store immutable `{field_key}` canonically on save and display `{Field Name}` in editor — shipped in `6938ecc`.
- ✅ Large-board (2k+) search/scroll performance (row cache, 150 ms debounce, table virtualization) — shipped in `6938ecc`.
- ✅ False positives that **already exist in UI/DB** (not exposed to AI tools yet): Reminders, Calendar view, validation/duplicate/automation/form-logic/lifecycle rules, multi-step Relay sequences, and per-mailbox `daily_limit`.
