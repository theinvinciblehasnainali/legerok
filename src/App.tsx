import { useEffect, useMemo, useRef, useState } from "react";
import type { Board } from "@/types";
import { getBoards } from "@/lib/boards";
import { getModuleStates, setModuleEnabled } from "@/lib/modules";
import { initNotifications } from "@/lib/notifications";
import { runReminderCheck } from "@/lib/rules/runner";
import { AVAILABLE_MODULES, getModuleById } from "@/sdk/registry";
import { createLegeRokSDK } from "@/sdk/createSdk";
import { Sidebar, type ActiveRoute } from "@/components/layout/Sidebar";
import { TopBar } from "@/components/layout/TopBar";
import { ToastContainer } from "@/components/notifications/ToastContainer";
import { BoardList, recordBoardVisit } from "@/components/boards/BoardList";
import { BoardView } from "@/components/boards/BoardView";
import { CreateBoardModal } from "@/components/boards/CreateBoardModal";
import { ModulesView } from "@/components/modules/ModulesView";
import { ImportBoardModal } from "@/components/import/ImportBoardModal";
import {
  SettingsModal,
  type SettingsTab,
} from "@/components/settings/SettingsModal";
import { ShortcutsHelpModal } from "@/components/settings/ShortcutsHelpModal";
import { QuickSwitcherModal } from "@/components/layout/QuickSwitcherModal";
import { isEditableEventTarget } from "@/lib/shortcuts";

const ROUTE_STORAGE_KEY = "legerok:last-route:v1";
const APP_UI_STORAGE_KEY = "legerok:app-ui:v1";
const SCROLL_STORAGE_PREFIX = "legerok:scroll:v1:";

function loadSavedRoute(): ActiveRoute {
  try {
    const raw = localStorage.getItem(ROUTE_STORAGE_KEY);
    if (!raw) return { type: "home" };
    const parsed = JSON.parse(raw) as Partial<ActiveRoute>;
    if (parsed.type === "board" && typeof parsed.boardId === "string" && parsed.boardId) {
      return { type: "board", boardId: parsed.boardId };
    }
    if (parsed.type === "modules") return { type: "modules" };
    if (parsed.type === "module" && typeof parsed.moduleId === "string" && parsed.moduleId) {
      return { type: "module", moduleId: parsed.moduleId };
    }
  } catch {
    // ignore corrupted storage
  }
  return { type: "home" };
}

interface AppUiState {
  settingsOpen?: boolean;
  settingsTab?: SettingsTab;
  createBoardOpen?: boolean;
  importOpen?: boolean;
}

function loadSavedAppUi(): AppUiState {
  try {
    const raw = localStorage.getItem(APP_UI_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AppUiState) : {};
  } catch {
    return {};
  }
}

function routeStorageKey(route: ActiveRoute): string {
  if (route.type === "board") return `board:${route.boardId}`;
  if (route.type === "module") return `module:${route.moduleId}`;
  return route.type;
}

function App() {
  const initialUi = useMemo(() => loadSavedAppUi(), []);
  const [boards, setBoards] = useState<Board[]>([]);
  const [loadingBoards, setLoadingBoards] = useState(true);
  const [loadingModules, setLoadingModules] = useState(true);
  const [enabledModuleIds, setEnabledModuleIds] = useState<string[]>([]);
  const [route, setRoute] = useState<ActiveRoute>(() => loadSavedRoute());
  const [createBoardOpen, setCreateBoardOpen] = useState(Boolean(initialUi.createBoardOpen));
  const [importOpen, setImportOpen] = useState(Boolean(initialUi.importOpen));
  const [settingsOpen, setSettingsOpen] = useState(Boolean(initialUi.settingsOpen));
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(
    initialUi.settingsTab ?? "appearance"
  );
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  const sdk = useMemo(() => createLegeRokSDK(), []);

  async function refreshBoards() {
    try {
      const data = await getBoards();
      setBoards(data);
    } catch (err) {
      console.error("Failed to load boards:", err);
    } finally {
      setLoadingBoards(false);
    }
  }

  async function refreshModules() {
    try {
      const states = await getModuleStates();
      setEnabledModuleIds(
        states.filter((s) => s.enabled === 1).map((s) => s.id)
      );
    } catch (err) {
      console.error("Failed to load module states:", err);
    } finally {
      setLoadingModules(false);
    }
  }

  useEffect(() => {
    // Load notification history first so reminder alerts aren't overwritten.
    void initNotifications().then(() => runReminderCheck());
    void refreshBoards();
    void refreshModules();

    // Reminders are time-based: re-check periodically while the app is open.
    const timer = setInterval(() => void runReminderCheck(), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Persist active route & app-level modal state across sleep/idle/restarts
  useEffect(() => {
    try {
      localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(route));
    } catch {
      // ignore storage quota errors
    }
  }, [route]);

  useEffect(() => {
    try {
      localStorage.setItem(
        APP_UI_STORAGE_KEY,
        JSON.stringify({
          settingsOpen,
          settingsTab,
          createBoardOpen,
          importOpen,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [settingsOpen, settingsTab, createBoardOpen, importOpen]);

  // Fall back safely if a persisted board was deleted or a module was disabled
  useEffect(() => {
    if (!loadingBoards && route.type === "board") {
      if (!boards.some((b) => b.id === route.boardId)) {
        setRoute({ type: "home" });
      }
    }
  }, [loadingBoards, boards, route]);

  useEffect(() => {
    if (!loadingModules && route.type === "module") {
      if (!enabledModuleIds.includes(route.moduleId)) {
        setRoute({ type: "modules" });
      }
    }
  }, [loadingModules, enabledModuleIds, route]);

  // Persist & restore main scroll position per route
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const key = `${SCROLL_STORAGE_PREFIX}${routeStorageKey(route)}`;

    let restoreTimer = window.setTimeout(() => {
      try {
        const saved = localStorage.getItem(key);
        if (saved !== null) {
          const y = Number(saved);
          if (!Number.isNaN(y) && y >= 0) {
            el.scrollTop = y;
          }
        } else {
          el.scrollTop = 0;
        }
      } catch {
        // ignore
      }
    }, 60);

    let saveTimer: number | undefined;
    function onScroll() {
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        try {
          localStorage.setItem(key, String(Math.round(el!.scrollTop)));
        } catch {
          // ignore
        }
      }, 120);
    }

    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearTimeout(restoreTimer);
      if (saveTimer !== undefined) window.clearTimeout(saveTimer);
      el.removeEventListener("scroll", onScroll);
    };
  }, [route]);

  // Global keyboard shortcuts
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "p") {
        e.preventDefault();
        setQuickSwitcherOpen((v) => !v);
        return;
      }
      if (mod && key === "b" && !e.shiftKey) {
        e.preventDefault();
        window.dispatchEvent(new Event("legerok:toggle-sidebar"));
        return;
      }
      if (mod && e.shiftKey && key === "b") {
        e.preventDefault();
        setCreateBoardOpen(true);
        return;
      }
      if (mod && e.shiftKey && key === "i") {
        e.preventDefault();
        setImportOpen(true);
        return;
      }
      if (mod && e.key === "/") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        openSettings();
        return;
      }
      if (mod && e.key === "1") {
        e.preventDefault();
        navigateTo({ type: "home" });
        return;
      }
      if (mod && e.key === "2") {
        e.preventDefault();
        navigateTo({ type: "modules" });
        return;
      }
      if (
        !mod &&
        !e.altKey &&
        e.key === "?" &&
        !isEditableEventTarget(e.target)
      ) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeModules = useMemo(
    () => AVAILABLE_MODULES.filter((m) => enabledModuleIds.includes(m.id)),
    [enabledModuleIds]
  );

  function openSettings(tab: SettingsTab = "appearance") {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }

  function navigateTo(next: ActiveRoute) {
    if (next.type === "board") {
      recordBoardVisit(next.boardId);
    }
    setRoute(next);
  }

  const sectionLabel = useMemo(() => {
    if (route.type === "board") {
      const b = boards.find((x) => x.id === route.boardId);
      return b ? `Boards / ${b.name}` : "Boards";
    }
    if (route.type === "modules") return "Modules";
    if (route.type === "module") {
      const mod = getModuleById(route.moduleId);
      return mod ? `Modules / ${mod.name}` : "Modules";
    }
    return "Home";
  }, [route, boards]);

  async function handleToggleModule(moduleId: string, enabled: boolean) {
    await setModuleEnabled(moduleId, enabled);
    await refreshModules();
    if (!enabled && route.type === "module" && route.moduleId === moduleId) {
      setRoute({ type: "modules" });
    }
  }

  function renderMain() {
    if (route.type === "board") {
      return (
        <BoardView
          boardId={route.boardId}
          onBoardsChanged={refreshBoards}
        />
      );
    }

    if (route.type === "modules") {
      return (
        <ModulesView
          enabledModuleIds={enabledModuleIds}
          onToggleModule={handleToggleModule}
          onOpenModule={(moduleId) => setRoute({ type: "module", moduleId })}
        />
      );
    }

    if (route.type === "module") {
      const mod = getModuleById(route.moduleId);
      if (mod && enabledModuleIds.includes(mod.id)) {
        return <>{mod.renderView(sdk)}</>;
      }
      return (
        <ModulesView
          enabledModuleIds={enabledModuleIds}
          onToggleModule={handleToggleModule}
          onOpenModule={(moduleId) => setRoute({ type: "module", moduleId })}
        />
      );
    }

    return (
      <BoardList
        boards={boards}
        loading={loadingBoards}
        activeModules={activeModules}
        onOpenBoard={(boardId) => navigateTo({ type: "board", boardId })}
        onOpenCreate={() => setCreateBoardOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        onOpenModule={(moduleId) => navigateTo({ type: "module", moduleId })}
        onOpenSettings={openSettings}
        onBoardsChanged={refreshBoards}
      />
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <Sidebar
        boards={boards}
        activeModules={activeModules}
        route={route}
        onNavigate={navigateTo}
        onOpenCreateBoard={() => setCreateBoardOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        onBoardsChanged={refreshBoards}
        onOpenSettings={openSettings}
      />

      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden bg-background">
        <TopBar
          sectionLabel={sectionLabel}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />
        <main ref={mainRef} className="flex-1 overflow-y-auto">{renderMain()}</main>
      </div>

      <CreateBoardModal
        open={createBoardOpen}
        onClose={() => setCreateBoardOpen(false)}
        onCreated={async (boardId) => {
          setCreateBoardOpen(false);
          await refreshBoards();
          navigateTo({ type: "board", boardId });
        }}
      />

      <ImportBoardModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={async (boardId) => {
          setImportOpen(false);
          await refreshBoards();
          navigateTo({ type: "board", boardId });
        }}
      />

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        enabledModuleIds={enabledModuleIds}
        onToggleModule={handleToggleModule}
        onOpenModule={(moduleId) => navigateTo({ type: "module", moduleId })}
        onClose={() => setSettingsOpen(false)}
      />

      <ShortcutsHelpModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />

      <QuickSwitcherModal
        open={quickSwitcherOpen}
        boards={boards}
        activeModules={activeModules}
        onClose={() => setQuickSwitcherOpen(false)}
        onNavigate={navigateTo}
        onOpenCreateBoard={() => setCreateBoardOpen(true)}
        onOpenImport={() => setImportOpen(true)}
        onOpenSettings={() => openSettings()}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <ToastContainer />
    </div>
  );
}

export default App;
