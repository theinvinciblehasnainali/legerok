import { invoke } from "@tauri-apps/api/core";
import { v4 as uuidv4 } from "uuid";
import { getDb } from "@/lib/db";
import type {
  CampaignMode,
  CampaignStatus,
  InboxMessage,
  OAuthTokenResult,
  QueueStatus,
  RelayCampaign,
  RelayEmailQueueItem,
  RelayMailbox,
  RelaySequenceStep,
  StoredInboxMessage,
} from "./types";

// --- OAuth Settings & Helpers ---

export async function getSavedMicrosoftClientId(): Promise<string> {
  const db = await getDb();
  const rows = await db.select<{ value: string }[]>(
    "SELECT value FROM app_settings WHERE key = 'ms_oauth_client_id'"
  );
  return rows[0]?.value ?? "";
}

export async function saveMicrosoftClientId(clientId: string): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ('ms_oauth_client_id', $1, $2)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [clientId.trim(), now]
  );
}

export async function startMicrosoftOAuth(
  clientId: string
): Promise<OAuthTokenResult> {
  return await invoke<OAuthTokenResult>("start_microsoft_oauth", {
    clientId: clientId.trim(),
  });
}

export async function cancelMicrosoftOAuth(): Promise<void> {
  await invoke<void>("cancel_microsoft_oauth");
}

export async function ensureFreshMailbox(
  mailbox: RelayMailbox
): Promise<RelayMailbox> {
  if (mailbox.auth_type !== "oauth2") return mailbox;
  if (!mailbox.refresh_token || !mailbox.oauth_client_id) return mailbox;

  const expiresAt = mailbox.token_expires_at
    ? new Date(mailbox.token_expires_at).getTime()
    : 0;
  // Refresh if expiring within 5 minutes
  if (Date.now() < expiresAt - 5 * 60 * 1000) {
    return mailbox;
  }

  const refreshed = await invoke<OAuthTokenResult>("refresh_microsoft_token", {
    clientId: mailbox.oauth_client_id,
    refreshToken: mailbox.refresh_token,
  });

  const nextExpires = new Date(
    Date.now() + refreshed.expires_in * 1000
  ).toISOString();
  const nextRefresh = refreshed.refresh_token ?? mailbox.refresh_token;
  const now = new Date().toISOString();

  const db = await getDb();
  await db.execute(
    `UPDATE relay_mailboxes
     SET access_token = $1, refresh_token = $2, token_expires_at = $3, updated_at = $4
     WHERE id = $5`,
    [refreshed.access_token, nextRefresh, nextExpires, now, mailbox.id]
  );

  return {
    ...mailbox,
    access_token: refreshed.access_token,
    refresh_token: nextRefresh,
    token_expires_at: nextExpires,
    updated_at: now,
  };
}

// --- Mailboxes ---

export async function getMailboxes(): Promise<RelayMailbox[]> {
  const db = await getDb();
  return await db.select<RelayMailbox[]>(
    "SELECT * FROM relay_mailboxes ORDER BY created_at DESC"
  );
}

export async function createMailbox(
  input: Omit<RelayMailbox, "id" | "created_at" | "updated_at">
): Promise<RelayMailbox> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO relay_mailboxes
      (id, name, provider, email, smtp_host, smtp_port, smtp_security, imap_host, imap_port, username, password, auth_type, oauth_client_id, access_token, refresh_token, token_expires_at, daily_limit, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
    [
      id,
      input.name,
      input.provider,
      input.email,
      input.smtp_host,
      input.smtp_port,
      input.smtp_security,
      input.imap_host,
      input.imap_port,
      input.username,
      input.password,
      input.auth_type,
      input.oauth_client_id,
      input.access_token,
      input.refresh_token,
      input.token_expires_at,
      input.daily_limit,
      now,
      now,
    ]
  );

  const rows = await db.select<RelayMailbox[]>(
    "SELECT * FROM relay_mailboxes WHERE id = $1",
    [id]
  );
  return rows[0];
}

export async function deleteMailbox(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM relay_mailboxes WHERE id = $1", [id]);
}

type MailboxConnectionFields = Pick<
  RelayMailbox,
  | "email"
  | "smtp_host"
  | "smtp_port"
  | "smtp_security"
  | "imap_host"
  | "imap_port"
  | "username"
  | "password"
  | "auth_type"
  | "access_token"
>;

function toRustConfig(m: MailboxConnectionFields) {
  return {
    email: m.email,
    smtp_host: m.smtp_host,
    smtp_port: m.smtp_port,
    smtp_security: m.smtp_security,
    imap_host: m.imap_host,
    imap_port: m.imap_port,
    username: m.username,
    password: m.password,
    auth_type: m.auth_type,
    access_token: m.access_token,
  };
}

export async function testMailboxConnection(
  mailbox: MailboxConnectionFields | RelayMailbox
): Promise<string> {
  const ready = "id" in mailbox ? await ensureFreshMailbox(mailbox) : mailbox;
  return await invoke<string>("test_mailbox_connection", {
    config: toRustConfig(ready),
  });
}

export async function sendEmailViaMailbox(
  mailbox: RelayMailbox,
  to: string,
  subject: string,
  body: string
): Promise<string> {
  const ready = await ensureFreshMailbox(mailbox);
  return await invoke<string>("send_smtp_email", {
    config: toRustConfig(ready),
    to,
    subject,
    body,
  });
}

export async function getStoredInboxMessages(
  mailboxId: string
): Promise<StoredInboxMessage[]> {
  const db = await getDb();
  return await db.select<StoredInboxMessage[]>(
    "SELECT * FROM relay_inbox_messages WHERE mailbox_id = $1 ORDER BY uid DESC",
    [mailboxId]
  );
}

export async function syncMailboxInbox(
  mailbox: RelayMailbox,
  limit = 25
): Promise<{ addedCount: number; messages: StoredInboxMessage[] }> {
  const ready = await ensureFreshMailbox(mailbox);
  const db = await getDb();
  const maxRows = await db.select<{ max_uid: number | null }[]>(
    "SELECT MAX(uid) as max_uid FROM relay_inbox_messages WHERE mailbox_id = $1",
    [ready.id]
  );
  const maxUid = maxRows[0]?.max_uid ?? null;

  const fetched = await invoke<InboxMessage[]>("fetch_imap_inbox", {
    config: toRustConfig(ready),
    limit,
    sinceUid: maxUid,
  });

  const now = new Date().toISOString();
  let addedCount = 0;

  for (const msg of fetched) {
    const res = await db.execute(
      `INSERT OR IGNORE INTO relay_inbox_messages
        (id, mailbox_id, uid, subject, from_addr, date_str, snippet, body_text, body_html, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        uuidv4(),
        ready.id,
        msg.uid,
        msg.subject,
        msg.from,
        msg.date,
        msg.snippet,
        msg.body_text,
        msg.body_html,
        now,
      ]
    );
    if (res.rowsAffected > 0) addedCount++;
  }

  const messages = await getStoredInboxMessages(ready.id);
  return { addedCount, messages };
}

export async function deleteMailboxMessage(
  mailbox: RelayMailbox,
  uid: number
): Promise<void> {
  const ready = await ensureFreshMailbox(mailbox);
  await invoke<void>("delete_imap_message", {
    config: toRustConfig(ready),
    uid,
  });
  const db = await getDb();
  await db.execute(
    "DELETE FROM relay_inbox_messages WHERE mailbox_id = $1 AND uid = $2",
    [ready.id, uid]
  );
}

// --- Campaigns ---

export async function getCampaigns(): Promise<RelayCampaign[]> {
  const db = await getDb();
  return await db.select<RelayCampaign[]>(
    "SELECT * FROM relay_campaigns ORDER BY created_at DESC"
  );
}

export async function createCampaign(input: {
  name: string;
  board_id: string;
  mailbox_id: string;
  mode: CampaignMode;
  email_field_key: string;
  status_field_key?: string | null;
}): Promise<RelayCampaign> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO relay_campaigns
      (id, name, board_id, mailbox_id, mode, status, email_field_key, status_field_key, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      input.name,
      input.board_id,
      input.mailbox_id,
      input.mode,
      "draft",
      input.email_field_key,
      input.status_field_key ?? null,
      now,
      now,
    ]
  );

  const rows = await db.select<RelayCampaign[]>(
    "SELECT * FROM relay_campaigns WHERE id = $1",
    [id]
  );
  return rows[0];
}

export async function updateCampaignStatus(
  id: string,
  status: CampaignStatus
): Promise<void> {
  const db = await getDb();
  await db.execute(
    "UPDATE relay_campaigns SET status = $1, updated_at = $2 WHERE id = $3",
    [status, new Date().toISOString(), id]
  );
}

export async function deleteCampaign(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM relay_campaigns WHERE id = $1", [id]);
}

// --- Sequence Steps ---

export async function getSequenceSteps(
  campaignId: string
): Promise<RelaySequenceStep[]> {
  const db = await getDb();
  return await db.select<RelaySequenceStep[]>(
    "SELECT * FROM relay_sequence_steps WHERE campaign_id = $1 ORDER BY step_order ASC",
    [campaignId]
  );
}

export async function createSequenceStep(input: {
  campaign_id: string;
  step_order: number;
  delay_days: number;
  subject_template: string;
  body_template: string;
}): Promise<RelaySequenceStep> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO relay_sequence_steps
      (id, campaign_id, step_order, delay_days, subject_template, body_template, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      input.campaign_id,
      input.step_order,
      input.delay_days,
      input.subject_template,
      input.body_template,
      now,
      now,
    ]
  );

  const rows = await db.select<RelaySequenceStep[]>(
    "SELECT * FROM relay_sequence_steps WHERE id = $1",
    [id]
  );
  return rows[0];
}

export async function deleteSequenceStep(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM relay_sequence_steps WHERE id = $1", [id]);
}

// --- Email Queue ---

export async function getQueueItems(
  campaignId?: string
): Promise<RelayEmailQueueItem[]> {
  const db = await getDb();
  if (campaignId) {
    return await db.select<RelayEmailQueueItem[]>(
      "SELECT * FROM relay_email_queue WHERE campaign_id = $1 ORDER BY created_at DESC",
      [campaignId]
    );
  }
  return await db.select<RelayEmailQueueItem[]>(
    "SELECT * FROM relay_email_queue ORDER BY created_at DESC"
  );
}

export async function enqueueEmail(input: {
  campaign_id: string;
  record_id: string;
  mailbox_id: string;
  step_id?: string | null;
  to_email: string;
  subject: string;
  body: string;
  status: QueueStatus;
  scheduled_at?: string | null;
}): Promise<RelayEmailQueueItem> {
  const db = await getDb();
  const id = uuidv4();
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO relay_email_queue
      (id, campaign_id, record_id, mailbox_id, step_id, to_email, subject, body, status, scheduled_at, sent_at, error_message, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, NULL, $11, $12)`,
    [
      id,
      input.campaign_id,
      input.record_id,
      input.mailbox_id,
      input.step_id ?? null,
      input.to_email,
      input.subject,
      input.body,
      input.status,
      input.scheduled_at ?? null,
      now,
      now,
    ]
  );

  const rows = await db.select<RelayEmailQueueItem[]>(
    "SELECT * FROM relay_email_queue WHERE id = $1",
    [id]
  );
  return rows[0];
}

export async function updateQueueItem(
  id: string,
  patch: Partial<
    Pick<
      RelayEmailQueueItem,
      "subject" | "body" | "status" | "scheduled_at" | "sent_at" | "error_message"
    >
  >
): Promise<void> {
  const db = await getDb();
  const rows = await db.select<RelayEmailQueueItem[]>(
    "SELECT * FROM relay_email_queue WHERE id = $1",
    [id]
  );
  const existing = rows[0];
  if (!existing) return;

  const now = new Date().toISOString();
  await db.execute(
    `UPDATE relay_email_queue
     SET subject = $1, body = $2, status = $3, scheduled_at = $4, sent_at = $5, error_message = $6, updated_at = $7
     WHERE id = $8`,
    [
      patch.subject ?? existing.subject,
      patch.body ?? existing.body,
      patch.status ?? existing.status,
      patch.scheduled_at !== undefined ? patch.scheduled_at : existing.scheduled_at,
      patch.sent_at !== undefined ? patch.sent_at : existing.sent_at,
      patch.error_message !== undefined
        ? patch.error_message
        : existing.error_message,
      now,
      id,
    ]
  );
}

export async function deleteQueueItem(id: string): Promise<void> {
  const db = await getDb();
  await db.execute("DELETE FROM relay_email_queue WHERE id = $1", [id]);
}
