export type ThemeMode = "system" | "light" | "dark";

const THEME_STORAGE_KEY = "legerok:theme:v1";

let currentMode: ThemeMode = "system";
const listeners = new Set<(mode: ThemeMode) => void>();
let mediaWatcherInitialized = false;

function resolveIsDark(mode: ThemeMode): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyToDom(mode: ThemeMode): void {
  if (typeof document === "undefined") return;
  const isDark = resolveIsDark(mode);
  document.documentElement.classList.toggle("dark", isDark);
  document.documentElement.style.colorScheme = isDark ? "dark" : "light";
}

function readStoredMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // Ignore storage errors
  }
  return "system";
}

export function initTheme(): void {
  currentMode = readStoredMode();
  applyToDom(currentMode);

  if (!mediaWatcherInitialized && typeof window !== "undefined") {
    mediaWatcherInitialized = true;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", () => {
      if (currentMode === "system") {
        applyToDom("system");
        listeners.forEach((cb) => cb(currentMode));
      }
    });
  }
}

export function getThemeMode(): ThemeMode {
  return currentMode;
}

export function setThemeMode(mode: ThemeMode): void {
  currentMode = mode;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
  applyToDom(mode);
  listeners.forEach((cb) => cb(mode));
}

export function subscribeTheme(cb: (mode: ThemeMode) => void): () => void {
  listeners.add(cb);
  cb(currentMode);
  return () => {
    listeners.delete(cb);
  };
}
