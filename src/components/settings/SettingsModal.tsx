import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Database,
  Monitor,
  Moon,
  Palette,
  Plug,
  Sun,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ModulesView } from "@/components/modules/ModulesView";
import { clearAllNotifications, notify } from "@/lib/notifications";
import {
  getThemeMode,
  setThemeMode,
  subscribeTheme,
  type ThemeMode,
} from "@/lib/theme";

export type SettingsTab = "appearance" | "modules" | "general";

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  enabledModuleIds: string[];
  onToggleModule: (moduleId: string, enabled: boolean) => Promise<void>;
  onOpenModule: (moduleId: string) => void;
  onClose: () => void;
}

const THEME_OPTIONS: {
  mode: ThemeMode;
  label: string;
  description: string;
  icon: typeof Sun;
}[] = [
  {
    mode: "system",
    label: "System",
    description: "Follow your Windows light or dark setting automatically.",
    icon: Monitor,
  },
  {
    mode: "light",
    label: "Light",
    description: "Clean bright surfaces for daytime work.",
    icon: Sun,
  },
  {
    mode: "dark",
    label: "Dark",
    description: "Low-glare dark surfaces for night or dim rooms.",
    icon: Moon,
  },
];

export function SettingsModal({
  open,
  initialTab = "appearance",
  enabledModuleIds,
  onToggleModule,
  onOpenModule,
  onClose,
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    return subscribeTheme(setTheme);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const navItems: {
    id: SettingsTab;
    label: string;
    icon: typeof Palette;
    badge?: number;
  }[] = [
    { id: "appearance", label: "Appearance", icon: Palette },
    {
      id: "modules",
      label: "Modules",
      icon: Plug,
      badge: enabledModuleIds.length,
    },
    { id: "general", label: "General & Data", icon: Database },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <Card
        className="w-[min(92vw,1060px)] h-[min(88vh,760px)] flex flex-col overflow-hidden shadow-xl p-0 gap-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b px-5 py-3.5 shrink-0">
          <h2 className="text-base font-semibold tracking-tight">Settings</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Two-Pane Body */}
        <div className="flex-1 min-h-0 flex">
          {/* Left Settings Nav */}
          <nav className="w-52 shrink-0 border-r bg-muted/25 p-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
                    active
                      ? "bg-accent text-accent-foreground font-medium"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="size-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-primary/15 text-primary">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Settings Content */}
          <div className="flex-1 min-w-0 overflow-y-auto p-6">
            {tab === "appearance" && (
              <div className="space-y-6 max-w-xl">
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    Appearance
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Choose how LegeRok looks on this device.
                  </p>
                </div>

                <div className="space-y-3">
                  <p className="text-sm font-medium">Theme</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {THEME_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const selected = theme === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => setThemeMode(opt.mode)}
                          className={`relative text-left rounded-2xl border p-3.5 transition-all ${
                            selected
                              ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                              : "border-border hover:bg-muted/40"
                          }`}
                        >
                          <div className="flex items-center justify-between mb-2.5">
                            <span
                              className={`flex size-8 items-center justify-center rounded-xl ${
                                selected
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              <Icon className="size-4" />
                            </span>
                            {selected && (
                              <Check className="size-4 text-primary" />
                            )}
                          </div>
                          <p className="text-sm font-medium">{opt.label}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                            {opt.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {tab === "modules" && (
              <ModulesView
                embedded
                enabledModuleIds={enabledModuleIds}
                onToggleModule={onToggleModule}
                onOpenModule={(moduleId) => {
                  onOpenModule(moduleId);
                  onClose();
                }}
              />
            )}

            {tab === "general" && (
              <div className="space-y-6 max-w-xl">
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">
                    General &amp; Data
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Manage local browser/app caches and view app info.
                  </p>
                </div>

                <div className="divide-y rounded-2xl border">
                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="text-sm font-medium">
                        Recently used input history
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Clear saved field suggestions shown in text inputs.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        try {
                          window.localStorage.removeItem(
                            "legerok:input-history:v1"
                          );
                          notify.success(
                            "Input history cleared",
                            "Removed all saved input suggestions."
                          );
                        } catch {
                          // ignore
                        }
                      }}
                    >
                      Clear
                    </Button>
                  </div>

                  <div className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="text-sm font-medium">
                        Notification history
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Remove all stored notifications from the Notification
                        Bell.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void clearAllNotifications().then(() =>
                          notify.info(
                            "Notifications cleared",
                            "Your notification history is now empty."
                          )
                        );
                      }}
                    >
                      Clear
                    </Button>
                  </div>
                </div>

                <div className="rounded-2xl border bg-muted/20 p-4 space-y-1">
                  <p className="text-sm font-medium">LegeRok</p>
                  <p className="text-xs text-muted-foreground">
                    Version 0.1.0 · Local-first data stored in SQLite on this
                    device.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>,
    document.body
  );
}
