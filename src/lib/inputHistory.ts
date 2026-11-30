const STORAGE_KEY = "legerok:input-history:v1";
const MAX_ITEMS_PER_KEY = 8;
const MAX_KEYS = 100;
const MIN_VALUE_LENGTH = 2;
const MAX_VALUE_LENGTH = 120;

type HistoryMap = Record<string, string[]>;

const listeners = new Map<string, Set<() => void>>();

function notifyListeners(key: string) {
  const subs = listeners.get(key);
  if (!subs) return;
  for (const cb of subs) {
    cb();
  }
}

export function subscribeInputHistory(key: string, cb: () => void): () => void {
  let subs = listeners.get(key);
  if (!subs) {
    subs = new Set();
    listeners.set(key, subs);
  }
  subs.add(cb);
  return () => {
    subs?.delete(cb);
    if (subs?.size === 0) {
      listeners.delete(key);
    }
  };
}

function readStore(): HistoryMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as HistoryMap;
  } catch {
    return {};
  }
}

function writeStore(map: HistoryMap): void {
  if (typeof window === "undefined") return;
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_KEYS) {
      const trimmed: HistoryMap = {};
      for (const k of keys.slice(keys.length - MAX_KEYS)) {
        trimmed[k] = map[k];
      }
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function deriveHistoryKey(opts: {
  historyKey?: string;
  name?: string;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
}): string | null {
  const raw =
    opts.historyKey ??
    opts.name ??
    opts.id ??
    opts.ariaLabel ??
    opts.placeholder;
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

export function getRecentValues(key: string): string[] {
  const store = readStore();
  const list = store[key];
  return Array.isArray(list) ? list : [];
}

export function addRecentValue(key: string, value: string): string[] {
  const trimmed = value.trim();
  if (trimmed.length < MIN_VALUE_LENGTH || trimmed.length > MAX_VALUE_LENGTH) {
    return getRecentValues(key);
  }

  const store = readStore();
  const existing = Array.isArray(store[key]) ? store[key] : [];
  const next = [trimmed, ...existing.filter((item) => item !== trimmed)].slice(
    0,
    MAX_ITEMS_PER_KEY
  );

  // Re-insert key at the end so recently-used keys are preserved if MAX_KEYS is hit
  delete store[key];
  store[key] = next;
  writeStore(store);
  notifyListeners(key);
  return next;
}

export function removeRecentValue(key: string, value: string): string[] {
  const store = readStore();
  const existing = Array.isArray(store[key]) ? store[key] : [];
  const next = existing.filter((item) => item !== value);
  if (next.length === 0) {
    delete store[key];
  } else {
    store[key] = next;
  }
  writeStore(store);
  notifyListeners(key);
  return next;
}

export function clearRecentValues(key: string): void {
  const store = readStore();
  if (!(key in store)) return;
  delete store[key];
  writeStore(store);
  notifyListeners(key);
}
