import { v4 as uuidv4 } from "uuid";
import { getDb } from "./db";

export type NotificationType = "success" | "info" | "warning" | "error";

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  read: number; // 0 or 1
  created_at: string;
}

export interface NotificationAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  action?: NotificationAction;
}

interface NotificationState {
  history: AppNotification[];
  toasts: ToastItem[];
}

const MAX_HISTORY = 200;
let state: NotificationState = { history: [], toasts: [] };
const listeners = new Set<(s: NotificationState) => void>();

function emit() {
  const snapshot = { history: [...state.history], toasts: [...state.toasts] };
  listeners.forEach((fn) => fn(snapshot));
}

export function subscribeNotifications(
  listener: (s: NotificationState) => void
): () => void {
  listeners.add(listener);
  listener({ history: [...state.history], toasts: [...state.toasts] });
  return () => {
    listeners.delete(listener);
  };
}

export async function initNotifications(): Promise<void> {
  try {
    const db = await getDb();
    const rows = await db.select<AppNotification[]>(
      "SELECT * FROM notifications ORDER BY created_at DESC LIMIT $1",
      [MAX_HISTORY]
    );
    state = { ...state, history: rows };
    emit();
  } catch (err) {
    console.error("Failed to load notifications:", err);
  }
}

export function dismissToast(id: string): void {
  state = {
    ...state,
    toasts: state.toasts.filter((t) => t.id !== id),
  };
  emit();
}

async function pushNotification(
  type: NotificationType,
  title: string,
  message = "",
  options?: { action?: NotificationAction; durationMs?: number }
): Promise<void> {
  const id = uuidv4();
  const created_at = new Date().toISOString();

  const item: AppNotification = {
    id,
    type,
    title,
    message,
    read: 0,
    created_at,
  };

  const toast: ToastItem = {
    id,
    type,
    title,
    message,
    action: options?.action,
  };

  state = {
    history: [item, ...state.history].slice(0, MAX_HISTORY),
    toasts: [...state.toasts, toast],
  };
  emit();

  const duration =
    options?.durationMs ?? (type === "error" ? 7000 : 4500);
  if (duration > 0) {
    setTimeout(() => {
      dismissToast(id);
    }, duration);
  }

  try {
    const db = await getDb();
    await db.execute(
      `INSERT INTO notifications (id, type, title, message, read, created_at)
       VALUES ($1, $2, $3, $4, 0, $5)`,
      [id, type, title, message, created_at]
    );
    // Prune beyond latest 200
    await db.execute(
      `DELETE FROM notifications
       WHERE id NOT IN (
         SELECT id FROM notifications ORDER BY created_at DESC LIMIT $1
       )`,
      [MAX_HISTORY]
    );
  } catch (err) {
    console.error("Failed to persist notification:", err);
  }
}

export const notify = {
  success: (
    title: string,
    message = "",
    options?: { action?: NotificationAction; durationMs?: number }
  ) => void pushNotification("success", title, message, options),
  info: (
    title: string,
    message = "",
    options?: { action?: NotificationAction; durationMs?: number }
  ) => void pushNotification("info", title, message, options),
  warning: (
    title: string,
    message = "",
    options?: { action?: NotificationAction; durationMs?: number }
  ) => void pushNotification("warning", title, message, options),
  error: (
    title: string,
    message = "",
    options?: { action?: NotificationAction; durationMs?: number }
  ) => void pushNotification("error", title, message, options),
};

export async function markNotificationRead(id: string): Promise<void> {
  state = {
    ...state,
    history: state.history.map((n) => (n.id === id ? { ...n, read: 1 } : n)),
  };
  emit();
  const db = await getDb();
  await db.execute("UPDATE notifications SET read = 1 WHERE id = $1", [id]);
}

export async function markAllNotificationsRead(): Promise<void> {
  state = {
    ...state,
    history: state.history.map((n) => ({ ...n, read: 1 })),
  };
  emit();
  const db = await getDb();
  await db.execute("UPDATE notifications SET read = 1 WHERE read = 0");
}

export async function deleteNotification(id: string): Promise<void> {
  state = {
    ...state,
    history: state.history.filter((n) => n.id !== id),
  };
  emit();
  const db = await getDb();
  await db.execute("DELETE FROM notifications WHERE id = $1", [id]);
}

export async function clearAllNotifications(): Promise<void> {
  state = { ...state, history: [] };
  emit();
  const db = await getDb();
  await db.execute("DELETE FROM notifications");
}
