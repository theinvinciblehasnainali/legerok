import { useEffect, useMemo, useState } from "react";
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

function App() {
  const [boards, setBoards] = useState<Board[]>([]);
  const [loadingBoards, setLoadingBoards] = useState(true);
  const [enabledModuleIds, setEnabledModuleIds] = useState<string[]>([]);
  const [route, setRoute] = useState<ActiveRoute>({ type: "home" });
  const [createBoardOpen, setCreateBoardOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("appearance");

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
        <TopBar sectionLabel={sectionLabel} />
        <main className="flex-1 overflow-y-auto">{renderMain()}</main>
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

      <ToastContainer />
    </div>
  );
}

export default App;
