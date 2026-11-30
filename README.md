# LegeRok

LegeRok is a local-first desktop data tracker built with Tauri 2. It combines flexible boards and spreadsheet import/export with optional modules for email automation and tool-calling AI.

The application currently provides:

- Board creation, renaming, listing, navigation, and deletion
- Custom fields and typed records
- Search, field filtering, sorting, and overdue-date indicators
- Excel and CSV import and export
- A module system with persisted enable/disable state
- LegeRok Relay for SMTP/IMAP mailboxes, inbox synchronization, campaigns, sequences, and queued email
- LegeRok AI for BYOK chat with OpenAI-compatible providers and provider-confirmed tool actions

Core data is stored locally in SQLite. AI providers and mail servers are contacted only when their respective features are used.

## Current Status

### Core boards

- Create, rename, and delete boards.
- Add, edit, reorder, and delete board fields.
- Add, edit, delete, search, filter, and sort records.
- Support text, long text, email, phone, number, date, datetime, single-select, multi-select, checkbox, and URL fields.
- Import `.xlsx`, `.xls`, and `.csv` files into a new board with column type detection and mapping.
- Export the current filtered and sorted records to `.xlsx` or `.csv`.
- Use confirmation dialogs for destructive board, field, and record actions.

### Modules

Modules can be enabled or disabled from the Modules view. Their state is persisted in SQLite.

- **LegeRok Relay** connects SMTP/IMAP mailboxes, including password and Microsoft OAuth 2.0 authentication.
- Relay supports mailbox presets, inbox synchronization, inbox message deletion, campaign creation, sequence steps, template interpolation, and human-in-the-loop or automatic queue modes.
- Due scheduled emails are processed by a 30-second scheduler while the desktop application remains open.
- **LegeRok AI** provides an OpenAI-compatible chat interface for board and Relay tools.
- AI providers include OpenAI, Gemini-compatible endpoints, OpenRouter, Ollama, and custom OpenAI-compatible services.
- Destructive or external actions, such as deleting a record or sending queued email, require user approval in the chat UI.

### Built foundation

- Tauri 2 desktop shell and Rust-native mail/OAuth commands
- Versioned SQLite migrations
- Shared SDK/read APIs for boards, fields, and records
- Registered AI tools for core and Relay operations
- Responsive desktop UI with Base UI, Tailwind CSS, and Lucide icons

Automatic background scheduling only runs while the app is open. There is no separate daemon or cloud synchronization service.

## Requirements

- Node.js 20 or newer with npm.
- Rust and Cargo with the platform prerequisites required by [Tauri 2](https://v2.tauri.app/start/prerequisites/).
- On Windows, the Microsoft C++ Build Tools and WebView2 runtime required by Tauri.

## Development

Install JavaScript dependencies:

```bash
npm install
```

Start the Vite frontend:

```bash
npm run dev
```

Run the full desktop application with Tauri:

```bash
npm run tauri dev
```

The Tauri development configuration expects the frontend at `http://localhost:1420`.

## Build

Check the TypeScript project and produce the frontend bundle:

```bash
npm run build
```

Build the desktop application and its installers for the configured Tauri targets:

```bash
npm run tauri build
```

Preview the frontend bundle without the Tauri shell:

```bash
npm run preview
```

The frontend build uses strict TypeScript settings, including unused-value checks.

## Project Structure

```text
src/
	components/      Boards, fields, records, import, layout, and shared UI
	lib/              SQLite access and domain operations
	modules/ai/       BYOK AI provider and tool-calling chat
	modules/relay/    Mailboxes, campaigns, inbox, outbox, and native bridge
	sdk/              Module SDK, registry, types, and registered AI tools
	types/            Shared data and field definitions
	App.tsx           Application routes and module composition
	main.tsx          React entry point
src-tauri/
	src/lib.rs          SQLite migrations and native command registration
	src/mail.rs         SMTP/IMAP connection, send, fetch, and delete commands
	src/oauth.rs        Microsoft OAuth and token refresh commands
	src/main.rs         Native application entry point
	capabilities/       Tauri window permissions
	tauri.conf.json     Desktop build and window configuration
```

## Data Storage

The app opens `sqlite:legerok.db` using `@tauri-apps/plugin-sql`. Versioned migrations currently create:

- `boards`: names, descriptions, timestamps, and ordering positions.
- `fields`: board-specific field definitions, types, options, required flags, and positions.
- `records`: JSON data associated with a board.
- `module_states`: enabled/disabled module state.
- `app_settings`: locally stored AI configuration and OAuth client settings.
- Relay mailboxes, campaigns, sequence steps, email queue entries, and cached inbox messages.
- Indexes on board foreign keys and Relay inbox mailbox/UID pairs.

Deleting a board cascades through its fields and records where foreign keys are defined. Deleting a mailbox can cascade through associated Relay campaigns and inbox records. The database is local to the Tauri application profile and is not checked into this repository.

Relay passwords and OAuth tokens are persisted in the local SQLite database. AI API keys and provider settings are also stored in `app_settings`. Use appropriate operating-system protections and backups for the application profile.

## Relay Configuration

Enable **LegeRok Relay** from the Modules view, then add a mailbox. Supported presets include Hostinger, Gmail, Outlook/Microsoft 365, Zoho, Spacemail, Namecheap, Proton Mail Bridge, and custom SMTP/IMAP.

Gmail requires an App Password. Proton Mail requires the local Proton Mail Bridge. Custom providers require SMTP and IMAP host/port/security values and valid credentials.

Microsoft OAuth 2.0 uses a configured Microsoft OAuth client ID and opens a native authorization flow. The client ID can be entered in the mailbox flow or supplied through app settings. The native commands refresh expired access tokens as needed.

## AI Configuration

Enable **LegeRok AI** from the Modules view and open API Settings. Configure an OpenAI-compatible provider, base URL, model, and API key:

- OpenAI
- Google Gemini-compatible endpoint
- OpenRouter
- Ollama at `http://localhost:11434/v1`
- A custom OpenAI-compatible endpoint

Ollama does not require an API key. Tool calls are registered from the modules currently enabled in the app. Mutating confirmation points are handled by the chat interface before a tool is executed.

## Technology

- [Tauri 2](https://v2.tauri.app/) for the Rust desktop runtime and packaging.
- [React 19](https://react.dev/) and [TypeScript 6](https://www.typescriptlang.org/) for the interface.
- [Vite 8](https://vite.dev/) for development and frontend builds.
- [SQLite](https://www.sqlite.org/) through `@tauri-apps/plugin-sql` for local persistence.
- [lettre](https://lettre.rs/), `imap`, `native-tls`, `mailparse`, and `reqwest` for native Relay operations.
- [SheetJS](https://sheetjs.com/) for spreadsheet parsing and export.
- [Tailwind CSS 4](https://tailwindcss.com/), [Base UI](https://base-ui.com/), and [Lucide](https://lucide.dev/) for UI foundations.
- [uuid](https://github.com/uuidjs/uuid) for entity identifiers.

## Repository Conventions

- Use the `@/` alias for imports from `src`.
- Keep database operations in `src/lib` rather than directly in components.
- Keep shared domain shapes in `src/types`.
- Add schema changes as versioned Tauri SQL migrations in `src-tauri/src/lib.rs`.
- Run `npm run build` before submitting frontend changes.

## License

LegeRok is available under the [Prosperity Public License 3.0.0](LICENSE).

This is a source-available, noncommercial license, not an OSI-approved open-source license. Personal, educational, research, hobby, and other qualifying noncommercial use is permitted. Commercial use is limited to a 30-day trial per company; continued commercial use requires a separate commercial license from the contributor. See the complete [LICENSE](LICENSE) for the controlling terms.

Third-party dependencies remain under their own licenses. This repository's license does not replace or relicense those dependencies.

## Contributing

By submitting feedback, code, or other contributions, please ensure you have the right to do so. Contributions intended for inclusion in LegeRok must be compatible with the repository license and may be used, modified, and distributed by the contributor under the terms of the Prosperity Public License 3.0.0.
