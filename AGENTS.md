# Agent Instructions

Before making any changes in this repository, read these files in order:
1. `GUARDRAILS.md` — Core vision, immutable architectural decisions, and what not to touch without asking.
2. `CONVENTIONS.md` — Tech stack, folder structure, coding patterns, and build commands.
3. `PROGRESS.md` — Current implementation status, uncommitted work, and next steps.

Keep `PROGRESS.md` updated whenever tasks are completed or handed off. Do not modify `AGENTS.md`, `CONVENTIONS.md`, or `GUARDRAILS.md`.

## Working Style
- Always diagnose and discuss options with the user before editing code.
- Roll out changes one step at a time.
- Verify with `npm run build` after edits, and commit/push only after the user's confirmation.
- Keep `PROGRESS.md` updated locally as tasks finish (do not force-add it; it is gitignored).
