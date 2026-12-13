use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

mod mail;
mod oauth;

#[tauri::command]
fn get_default_export_dir(app: tauri::AppHandle) -> Result<String, String> {
    let path = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .or_else(|_| app.path().home_dir())
        .map_err(|e| format!("Could not resolve default export directory: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn save_export_file(dir: String, file_name: String, bytes: Vec<u8>) -> Result<String, String> {
    let trimmed_dir = dir.trim();
    if trimmed_dir.is_empty() {
        return Err("Export location cannot be empty.".to_string());
    }
    let clean_name = file_name
        .trim()
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    if clean_name.is_empty() {
        return Err("File name cannot be empty.".to_string());
    }

    let dir_path = std::path::PathBuf::from(trimmed_dir);
    std::fs::create_dir_all(&dir_path)
        .map_err(|e| format!("Failed to create directory '{}': {e}", dir_path.display()))?;

    let full_path = dir_path.join(&clean_name);
    std::fs::write(&full_path, &bytes)
        .map_err(|e| format!("Failed to write '{}': {e}", full_path.display()))?;

    Ok(full_path.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_initial_tables",
            sql: r#"
                CREATE TABLE IF NOT EXISTS boards (
                    id TEXT PRIMARY KEY NOT NULL,
                    name TEXT NOT NULL,
                    description TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    position INTEGER NOT NULL DEFAULT 0
                );
                    
                CREATE TABLE IF NOT EXISTS fields (
                    id TEXT PRIMARY KEY NOT NULL,
                    board_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    key TEXT NOT NULL,
                    type TEXT NOT NULL,
                    options TEXT,
                    required INTEGER NOT NULL DEFAULT 0,
                    position INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
                );
                
                CREATE TABLE IF NOT EXISTS records(
                    id TEXT PRIMARY KEY NOT NULL,
                    board_id TEXT NOT NULL,
                    data TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
                );
                
                CREATE INDEX IF NOT EXISTS idx_fields_board_id ON fields(board_id);
                CREATE INDEX IF NOT EXISTS idx_records_board_id ON records(board_id);
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "add_module_states_and_app_settings",
            sql: r#"
                CREATE TABLE IF NOT EXISTS module_states (
                    id TEXT PRIMARY KEY NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 0,
                    installed_at TEXT,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY NOT NULL,
                    value TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_relay_tables",
            sql: r#"
                CREATE TABLE IF NOT EXISTS relay_mailboxes (
                    id TEXT PRIMARY KEY NOT NULL,
                    name TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    email TEXT NOT NULL,
                    smtp_host TEXT NOT NULL,
                    smtp_port INTEGER NOT NULL,
                    smtp_security TEXT NOT NULL DEFAULT 'tls',
                    imap_host TEXT NOT NULL,
                    imap_port INTEGER NOT NULL,
                    username TEXT NOT NULL,
                    password TEXT NOT NULL,
                    daily_limit INTEGER NOT NULL DEFAULT 50,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS relay_campaigns (
                    id TEXT PRIMARY KEY NOT NULL,
                    name TEXT NOT NULL,
                    board_id TEXT NOT NULL,
                    mailbox_id TEXT NOT NULL,
                    mode TEXT NOT NULL DEFAULT 'hitl',
                    status TEXT NOT NULL DEFAULT 'draft',
                    email_field_key TEXT NOT NULL,
                    status_field_key TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE,
                    FOREIGN KEY (mailbox_id) REFERENCES relay_mailboxes(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS relay_sequence_steps (
                    id TEXT PRIMARY KEY NOT NULL,
                    campaign_id TEXT NOT NULL,
                    step_order INTEGER NOT NULL DEFAULT 0,
                    delay_days INTEGER NOT NULL DEFAULT 0,
                    subject_template TEXT NOT NULL,
                    body_template TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (campaign_id) REFERENCES relay_campaigns(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS relay_email_queue (
                    id TEXT PRIMARY KEY NOT NULL,
                    campaign_id TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    mailbox_id TEXT NOT NULL,
                    step_id TEXT,
                    to_email TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    body TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending_approval',
                    scheduled_at TEXT,
                    sent_at TEXT,
                    error_message TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (campaign_id) REFERENCES relay_campaigns(id) ON DELETE CASCADE,
                    FOREIGN KEY (mailbox_id) REFERENCES relay_mailboxes(id) ON DELETE CASCADE
                );
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "add_relay_inbox_messages",
            sql: r#"
                CREATE TABLE IF NOT EXISTS relay_inbox_messages (
                    id TEXT PRIMARY KEY NOT NULL,
                    mailbox_id TEXT NOT NULL,
                    uid INTEGER NOT NULL,
                    subject TEXT NOT NULL,
                    from_addr TEXT NOT NULL,
                    date_str TEXT NOT NULL,
                    snippet TEXT NOT NULL DEFAULT '',
                    body_text TEXT NOT NULL DEFAULT '',
                    body_html TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (mailbox_id) REFERENCES relay_mailboxes(id) ON DELETE CASCADE,
                    UNIQUE(mailbox_id, uid)
                );

                CREATE INDEX IF NOT EXISTS idx_relay_inbox_mailbox_uid
                ON relay_inbox_messages(mailbox_id, uid DESC);
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "add_oauth_columns_to_relay_mailboxes",
            sql: r#"
                ALTER TABLE relay_mailboxes ADD COLUMN auth_type TEXT NOT NULL DEFAULT 'password';
                ALTER TABLE relay_mailboxes ADD COLUMN oauth_client_id TEXT;
                ALTER TABLE relay_mailboxes ADD COLUMN access_token TEXT;
                ALTER TABLE relay_mailboxes ADD COLUMN refresh_token TEXT;
                ALTER TABLE relay_mailboxes ADD COLUMN token_expires_at TEXT;
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "add_notifications_table",
            sql: r#"
                CREATE TABLE IF NOT EXISTS notifications (
                    id TEXT PRIMARY KEY NOT NULL,
                    type TEXT NOT NULL,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    read INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_notifications_created_at
                ON notifications(created_at DESC);
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "add_board_rules",
            sql: r#"
                -- Generic, extensible rules table. `kind` selects the rule type
                -- (currently only 'reminder'); `config` holds kind-specific JSON.
                CREATE TABLE IF NOT EXISTS board_rules (
                    id TEXT PRIMARY KEY NOT NULL,
                    board_id TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    name TEXT NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    position INTEGER NOT NULL DEFAULT 0,
                    config TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_board_rules_board
                ON board_rules(board_id, kind, position);

                -- Remembers which (rule, record) pairs already produced a
                -- notification, so each trigger notifies only once until it
                -- stops being active.
                CREATE TABLE IF NOT EXISTS rule_alert_state (
                    rule_id TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    notified_at TEXT NOT NULL,
                    PRIMARY KEY (rule_id, record_id),
                    FOREIGN KEY (rule_id) REFERENCES board_rules(id) ON DELETE CASCADE,
                    FOREIGN KEY (record_id) REFERENCES records(id) ON DELETE CASCADE
                );
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "add_archived_at_to_records",
            sql: r#"
                ALTER TABLE records ADD COLUMN archived_at TEXT;
            "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "add_rule_run_logs",
            sql: r#"
                CREATE TABLE IF NOT EXISTS rule_run_logs (
                    id TEXT PRIMARY KEY NOT NULL,
                    board_id TEXT NOT NULL,
                    rule_id TEXT NOT NULL,
                    rule_name TEXT NOT NULL,
                    record_id TEXT NOT NULL,
                    trigger_type TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (board_id) REFERENCES boards(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_rule_run_logs_board
                ON rule_run_logs(board_id, created_at DESC);
            "#,
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
            .add_migrations("sqlite:legerok.db", migrations)
            .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_default_export_dir,
            save_export_file,
            mail::test_mailbox_connection,
            mail::send_smtp_email,
            mail::fetch_imap_inbox,
            mail::delete_imap_message,
            oauth::start_microsoft_oauth,
            oauth::cancel_microsoft_oauth,
            oauth::refresh_microsoft_token,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}