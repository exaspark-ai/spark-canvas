// The editor's entry point. It renders the app shell (projects page, canvas tabs, rail and settings) around the design
// editor or, when the page carries a host binding, the hosted canvas instead.
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IconSettings, IconHistory, IconRefresh, IconLayoutGrid, IconPalette, IconComponents, IconFileZip, IconFileTypePdf, IconLayoutSidebarRight } from "@tabler/icons-react";
import { SparkMark } from "./components/SparkMark";
import { isCanvasReloadShortcut } from "./workspace/core/designEditorSync";
import { createRoot } from "react-dom/client";
import { LocaleProvider, useLocale } from "./locale";
import { DesignEditor } from "./workspace/design/DesignEditor";
import { jsonMutation, jsonRequest } from "./lib/spark";
import { designUpdates } from "./lib/designUpdates";
import { DesignSystems } from "./design-system/DesignSystems";
import { CanvasSettings } from "./components/CanvasSettings";
import { ProjectHome } from "./components/ProjectHome";
import { ProjectCanvases } from "./components/ProjectCanvases";
import { CanvasTabStrip } from "./components/CanvasTabs";
import { openCanvasAfterRecovery } from "./workspace/core/projectLibrary";
import {
  EMPTY_CANVAS_TABS,
  activateCanvasTab,
  canvasNavigation,
  closeCanvasTab,
  findCanvasTab,
  moveCanvasTab,
  openCanvasTab,
  persistCanvasTabs,
  readSavedCanvasTabs,
  replaceCanvasTab,
  type CanvasTabs,
} from "./workspace/core/canvasTabs";
import { GitPanel } from "./components/GitPanel";
import { SyncNotice } from "./components/SyncNotice";
import { HistoryPanel } from "./components/HistoryPanel";
import type { AppSettings, WorkspaceInfo } from "./lib/projectTypes";
import {
  DEFAULT_CANVAS_PREFERENCES,
  readCanvasPreferences,
  persistCanvasPreferences,
  type CanvasPreferences,
} from "./workspace/core/canvasPreferences";
import "./theme.css";
import "./shell.css";
import { HostedCanvas, type HostedBinding } from './HostedCanvas';

class CanvasBoundary extends Component<
  { children: ReactNode },
  { error?: string }
> {
  state: { error?: string } = {};
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  render() {
    return this.state.error ? (
      <div className="canvas-error" role="alert">
        <h2>画布无法打开</h2>
        <p>{this.state.error}</p>
        <button onClick={() => location.reload()}>重新加载</button>
      </div>
    ) : (
      this.props.children
    );
  }
}
/** sessionStorage, or nothing where the browser refuses it; tabs then last for this page only. */
function sessionStore(): Storage | undefined {
  try { return window.sessionStorage; } catch { return undefined; }
}

function App() {
  // Every open canvas keeps its editor mounted (hidden when another tab is shown), like a browser tab.
  const [{ tabs, active }, setTabs] = useState<CanvasTabs>(EMPTY_CANVAS_TABS);
  const tabsNow = useRef<CanvasTabs>(EMPTY_CANVAS_TABS);
  tabsNow.current = { tabs, active };
  const workspace = tabs.find((tab) => tab.id === active);
  const activeWorkspace = useRef<string>();
  activeWorkspace.current = workspace?.id;
  const [gitOpen, setGitOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  // The local server keeps the app's own settings (sync, Advanced); the canvas preferences stay in this window.
  const [appSettings, setAppSettings] = useState<AppSettings>();
  useEffect(() => {
    const controller = new AbortController();
    jsonRequest<AppSettings>("/api/settings", { signal: controller.signal }).then(setAppSettings).catch(() => {});
    return () => controller.abort();
  }, []);
  const changeAppSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setAppSettings(await jsonMutation<AppSettings>("/api/settings", "PUT", patch));
  }, []);
  const [tabError, setTabError] = useState<string>();
  // An open still loading when a newer navigation starts leaves the window as that one left it.
  const [navigation] = useState(canvasNavigation);
  // Each tab's editor registers how to leave it safely (wait for saves, keep drafts); its design systems say whether
  // they hold unsaved edits. Both are asked before a tab closes or shows another canvas.
  const switchGuards = useRef(new Map<string, () => Promise<void>>());
  const saveGuards = useRef(new Map<string, () => Promise<void>>());
  const unsavedSystems = useRef(new Set<string>());
  type Register = (guard: (() => Promise<void>) | undefined) => void;
  const tabCallbacks = useRef(new Map<string, { guard: Register; save: Register; systems: (dirty: boolean) => void }>());
  const callbacksFor = useCallback((id: string) => {
    let callbacks = tabCallbacks.current.get(id);
    if (!callbacks) {
      callbacks = {
        guard: (guard) => { if (guard) switchGuards.current.set(id, guard); else switchGuards.current.delete(id); },
        save: (guard) => { if (guard) saveGuards.current.set(id, guard); else saveGuards.current.delete(id); },
        systems: (dirty) => { if (dirty) unsavedSystems.current.add(id); else unsavedSystems.current.delete(id); },
      };
      tabCallbacks.current.set(id, callbacks);
    }
    return callbacks;
  }, []);
  const [preferences, setPreferences] = useState(readCanvasPreferences);
  // `?project=<id>` opens that recent canvas (the app launcher's way in); a reload reopens this window's tabs;
  // a fresh window starts on the project list. Only a recent's id is honoured, so a link can never bind a new folder.
  const [linked] = useState(() => {
    const id = new URLSearchParams(window.location.search).get("project");
    return id && /^[a-f0-9]{24}$/.test(id) ? id : undefined;
  });
  const [restore] = useState(() => {
    const storage = sessionStore();
    return linked || !storage ? undefined : readSavedCanvasTabs(storage);
  });
  const [view, setView] = useState<"home" | "canvas" | "systems">(linked || (restore && !restore.home) ? "canvas" : "home");
  const [boardFocusRequest, setBoardFocusRequest] = useState<{
    file: string;
    requestId: string;
  }>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [preferencesPersisted, setPreferencesPersisted] = useState(true);
  const [connection, setConnection] = useState<"online" | "offline">("online");
  // A refresh of the shown canvas: its editor reads every file again from disk.
  const [reloadRequest, setReloadRequest] = useState<{ projectId: string; requestId: string }>();
  const reloadCanvas = useCallback(() => {
    const id = tabsNow.current.active;
    if (id) setReloadRequest({ projectId: id, requestId: crypto.randomUUID() });
  }, []);
  // Export in the top bar asks the shown canvas's editor to export: every design as a ZIP, or this page as a PDF.
  const [exportRequest, setExportRequest] = useState<{ projectId: string; kind: "project" | "page"; requestId: string }>();
  // The inspector toggle sits at the end of the top bar; each tab's editor reports whether its inspector is open.
  const [inspectorRequest, setInspectorRequest] = useState<{ projectId: string; requestId: string }>();
  const [inspectorOpen, setInspectorOpen] = useState<Record<string, boolean>>({});
  const inspectorChanged = useRef(new Map<string, (open: boolean) => void>());
  const reportInspector = (id: string) => {
    let report = inspectorChanged.current.get(id);
    if (!report) {
      report = (open: boolean) => setInspectorOpen((previous) => (previous[id] === open ? previous : { ...previous, [id]: open }));
      inspectorChanged.current.set(id, report);
    }
    return report;
  };
  const exportCanvas = (kind: "project" | "page") => {
    const id = tabsNow.current.active;
    if (id) setExportRequest({ projectId: id, kind, requestId: crypto.randomUUID() });
  };
  useEffect(() => {
    if (view !== "canvas") return;
    const keyDown = (event: KeyboardEvent) => {
      if (!isCanvasReloadShortcut(event)) return;
      // Instead of reloading the window, which would reopen the tabs, refresh the shown canvas.
      event.preventDefault();
      reloadCanvas();
    };
    // Captured before any editor (a note, the comment box, a dialog) stops the key, so the refresh still asks an
    // edit in progress to finish rather than the window reloading over it.
    window.addEventListener("keydown", keyDown, true);
    return () => window.removeEventListener("keydown", keyDown, true);
  }, [view, reloadCanvas]);
  const { text } = useLocale();
  const changePreferences = useCallback(
    (patch: Partial<CanvasPreferences>) =>
      setPreferences((previous) => ({ ...previous, ...patch })),
    [],
  );
  const resetPreferences = useCallback(
    () =>
      setPreferences((previous) => ({
        ...DEFAULT_CANVAS_PREFERENCES,
        theme: previous.theme,
      })),
    [],
  );
  useEffect(() => {
    setPreferencesPersisted(persistCanvasPreferences(preferences));
  }, [preferences]);
  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        preferences.theme === "system"
          ? system.matches
            ? "dark"
            : "light"
          : preferences.theme;
    };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [preferences.theme]);
  useEffect(() => {
    const controller = new AbortController();
    const reopen = linked
      ? jsonRequest<{ projects: WorkspaceInfo[] }>("/api/projects", { signal: controller.signal }).then(({ projects }) => {
          window.history.replaceState(null, "", window.location.pathname);
          const target = projects.find((item) => item.id === linked && item.available !== false);
          if (!target) throw new Error("This canvas is not among the recent projects.");
          return [target];
        })
      : restore && Promise.resolve(restore.tabs);
    if (reopen)
      void reopen
        .then(async (targets) => {
          // One at a time, as opening records each canvas among the recents.
          const opened: WorkspaceInfo[] = [];
          for (const target of targets) {
            try {
              opened.push(await jsonMutation<WorkspaceInfo>("/api/projects/open", "POST", { root: target.root, canvasDirectory: target.canvasDirectory }, { signal: controller.signal }));
            } catch (error) {
              if (controller.signal.aborted) throw error;
              /* A moved or unavailable canvas drops out of the tabs. */
            }
          }
          if (controller.signal.aborted) return;
          if (!opened.length) throw new Error("No canvas could be reopened.");
          const wanted = restore?.tabs.find((tab) => tab.id === restore.active);
          const shown = (wanted && findCanvasTab({ tabs: opened }, wanted)) ?? opened[0]!;
          // Canvases opened from the project list meanwhile stay, and stay shown.
          setTabs((previous) => {
            const next = opened.reduce(openCanvasTab, previous);
            return { tabs: next.tabs, active: previous.active ?? shown.id };
          });
        })
        // A moved, unavailable or unknown project falls back to the project list.
        .catch(() => { if (!controller.signal.aborted) setView("home"); });
    const unsubscribe = designUpdates.subscribe((update) =>
      setConnection(update.online ? "online" : "offline"),
    );
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    const storage = sessionStore();
    if (storage) persistCanvasTabs(storage, { tabs, active }, view === "home");
  }, [tabs, active, view]);
  // In the macOS app, a canvas opened with the app (by an agent, the Finder or the command line) opens in a tab here.
  // They take turns: one starting while another still loads would leave that one stale, and its tab would not open.
  const openFromDesktop = useRef(openWorkspace);
  openFromDesktop.current = openWorkspace;
  useEffect(() => window.sparkCanvasDesktop?.onOpenCanvas((canvas) => {
    navigation.queue(() => openFromDesktop.current(canvas.root, canvas.canvasDirectory, "tab"))
      .catch((error: unknown) => setTabError(error instanceof Error ? error.message : String(error)));
  }), [navigation]);
  /**
   * From the project list a canvas opens in a new tab (or shows the tab that has it); from the canvas switcher it
   * replaces the shown tab, after that tab's editor has saved or kept its drafts.
   */
  async function openWorkspace(root: string, canvasDirectory?: string, target: "tab" | "replace" = "tab") {
    const latest = navigation.start();
    setTabError(undefined);
    const state = tabsNow.current;
    const open = canvasDirectory === undefined ? undefined : findCanvasTab(state, { root, canvasDirectory });
    if (open) {
      selectTab(open.id);
      return;
    }
    const replacing = target === "replace" ? state.tabs.find((tab) => tab.id === state.active) : undefined;
    const load = () => {
      if (!latest()) throw new Error(text("已取消打开画布。", "Opening the canvas was cancelled."));
      return jsonMutation<WorkspaceInfo>("/api/projects/open", "POST", { root, canvasDirectory });
    };
    const next = replacing
      ? await openCanvasAfterRecovery({ current: replacing, root, directory: canvasDirectory,
          prepare: async () => { await guardTab(replacing.id); }, open: load })
      : await load();
    if (!latest()) return;
    if (next.id !== tabsNow.current.active) setBoardFocusRequest(undefined);
    // The tab left in the background saves; a replaced one has already been guarded.
    if (!replacing) void saveTab(tabsNow.current.active);
    setTabs((previous) => (replacing ? replaceCanvasTab(previous, replacing.id, next) : openCanvasTab(previous, next)));
    setView("canvas");
  }
  /**
   * Saves a tab's pending edits now. A hidden editor does not autosave, so leaving a tab saves it; when saving cannot
   * finish (an edit in progress, a conflict, code drafts), the leave guard keeps a durable draft instead.
   */
  async function saveTab(id: string | undefined) {
    if (!id) return;
    try { await saveGuards.current.get(id)?.(); } catch { /* The editor shows its save state; guardTab keeps a draft. */ }
  }
  /** Throws, naming what to finish, when a tab cannot be left without losing work. */
  async function guardTab(id: string) {
    if (unsavedSystems.current.has(id))
      throw new Error(text("这个画布的设计系统还有未保存的修改，请先保存或放弃。", "This canvas has unsaved design-system edits. Save or discard them first."));
    await saveTab(id);
    await switchGuards.current.get(id)?.();
  }
  function selectTab(id: string) {
    navigation.start();
    setTabError(undefined);
    if (id !== tabsNow.current.active) {
      setBoardFocusRequest(undefined);
      void saveTab(tabsNow.current.active);
    }
    setTabs((previous) => activateCanvasTab(previous, id));
    setView((previous) => (previous === "home" || id !== tabsNow.current.active ? "canvas" : previous));
  }
  const closing = useRef(new Set<string>());
  async function closeTab(id: string) {
    if (closing.current.has(id)) return;
    closing.current.add(id);
    setTabError(undefined);
    try {
      await guardTab(id);
    } catch (error) {
      // Show the tab, so what blocks it is in view.
      setTabs((previous) => activateCanvasTab(previous, id));
      setView(unsavedSystems.current.has(id) ? "systems" : "canvas");
      setTabError(error instanceof Error ? error.message : String(error));
      return;
    } finally {
      closing.current.delete(id);
    }
    if (id === tabsNow.current.active) setBoardFocusRequest(undefined);
    const next = closeCanvasTab(tabsNow.current, id);
    setTabs((previous) => closeCanvasTab(previous, id));
    tabCallbacks.current.delete(id);
    if (!next.tabs.length) setView("home");
  }
  function goHome() {
    navigation.start();
    setTabError(undefined);
    void saveTab(tabsNow.current.active);
    // Open tabs stay mounted, so their drafts and history are kept.
    setView("home");
  }
  async function requestCodex(
    selection: string,
    mode: "chat" | "copy" = "copy",
    target = workspace,
  ): Promise<"copied" | "opened"> {
    const prompt = `Canvas workspace: ${target?.root ?? "local canvas"}\nCanvas source directory: ${target?.canvasRoot ?? "design"}\nEdit existing source in this bound canvas directory. Canvas context paths beginning with design/ are relative to this directory (remove the design/ prefix when resolving them). Preserve unrelated project files.\n\n${selection}`;
    if (mode === "chat" && target?.codex) {
      await jsonMutation("/api/codex/chat", "POST", { prompt, projectId: target.id });
      return "opened";
    }
    await jsonMutation("/api/context", "PUT", { prompt, projectId: target?.id });
    await navigator.clipboard.writeText(prompt);
    return "copied";
  }
  return (
    <main className="canvas-app" data-view={view}>
      <header className="canvas-header">
        <div>
          <button className="canvas-home-trigger" title={text("所有项目", "All projects")} aria-current={view === "home" ? "page" : undefined} onClick={goHome}>
            <SparkMark />
            <strong>Spark Canvas</strong>
          </button>
          {tabs.length > 0 && (
            <CanvasTabStrip
              tabs={tabs}
              active={view === "home" ? undefined : active}
              error={tabError}
              onSelect={selectTab}
              onClose={(id) => void closeTab(id)}
              onMove={(id, to) => setTabs((previous) => moveCanvasTab(previous, id, to))}
              onNew={goHome}
              onDismissError={() => setTabError(undefined)}
            />
          )}
          {view !== "home" && !workspace && (
            <span className="canvas-project-name">{text("正在打开…", "Opening…")}</span>
          )}
        </div>
        <nav>
          {connection === "offline" && (
            <span className="canvas-offline" role="status">{text("正在重连…", "Reconnecting…")}</span>
          )}
          {view !== "home" && workspace && <ProjectCanvases key={workspace.id} workspace={workspace} onOpen={(root, directory) => openWorkspace(root, directory, "replace")} />}
          {view === "canvas" && workspace && (
            <button
              type="button"
              className="canvas-reload"
              aria-label={text("刷新画布", "Refresh canvas")}
              title={text("刷新：载入磁盘上的最新版本（⌘R / F5）", "Refresh: load the latest version from disk (⌘R / F5)")}
              onClick={reloadCanvas}
            >
              <IconRefresh size={17} aria-hidden="true" />
            </button>
          )}
          {view === "canvas" && workspace && (
            <details className="canvas-export" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector<HTMLElement>("summary")?.focus(); } }}>
              <summary>{text("导出", "Export")}</summary>
              <div className="canvas-menu" role="menu">
                <button type="button" role="menuitem" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); exportCanvas("project"); }}><IconFileZip size={16} aria-hidden="true" />{text("导出全部设计（ZIP）", "All designs (ZIP)")}</button>
                <button type="button" role="menuitem" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); exportCanvas("page"); }}><IconFileTypePdf size={16} aria-hidden="true" />{text("导出本页（PDF）", "This page (PDF)")}</button>
              </div>
            </details>
          )}
          {view === "canvas" && workspace && (
            <button
              type="button"
              className="canvas-reload"
              aria-label={text("切换属性面板", "Toggle inspector")}
              title={text("属性面板 (⌘\\)", "Inspector (⌘\\)")}
              aria-pressed={!!inspectorOpen[workspace.id]}
              onClick={() => setInspectorRequest({ projectId: workspace.id, requestId: crypto.randomUUID() })}
            >
              <IconLayoutSidebarRight size={18} aria-hidden="true" />
            </button>
          )}
        </nav>
      </header>
      <div className="canvas-body">
      <nav className="canvas-rail" aria-label="Spark Canvas">
        <div>
          <button type="button" aria-label={text("所有项目", "Projects")} title={text("所有项目", "Projects")} aria-current={view === "home" ? "page" : undefined} onClick={goHome}><IconLayoutGrid size={20} stroke={1.7} /></button>
        </div>
        <div>
          <button type="button" aria-label={text("画布", "Canvas")} title={text("画布", "Canvas")} aria-current={view === "canvas" ? "page" : undefined} disabled={!tabs.length} onClick={() => { if (active) selectTab(active); }}><IconPalette size={20} stroke={1.7} /></button>
          <button type="button" aria-label={text("设计系统", "Design systems")} title={text("设计系统", "Design systems")} aria-current={view === "systems" ? "page" : undefined} disabled={!workspace} onClick={() => setView("systems")}><IconComponents size={20} stroke={1.7} /></button>
          <button type="button" aria-label={text("历史", "History")} title={text("历史：按时间看改了哪些画板", "History: which boards changed, and when")} aria-expanded={historyOpen} aria-pressed={historyOpen} disabled={!workspace || view === "home"} onClick={() => { if (view !== "canvas" && active) selectTab(active); setHistoryOpen((previous) => !previous); }}><IconHistory size={20} stroke={1.7} /></button>
        </div>
        <div className="canvas-rail-foot">
          <button type="button" aria-label={text("设置", "Settings")} title={text("设置", "Settings")} aria-haspopup="dialog" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(true)}><IconSettings size={20} stroke={1.7} /></button>
        </div>
      </nav>
      <section className="canvas-content">
        {view === "home" && <ProjectHome current={workspace} showCopies={appSettings?.showCopies ?? false} onOpen={(root, directory) => openWorkspace(root, directory, "tab")} />}
        {view === "canvas" && workspace && <SyncNotice key={workspace.id} workspace={workspace} onOpenGit={() => setGitOpen(true)} onChanged={reloadCanvas} />}
        {view === "canvas" && workspace && historyOpen && <HistoryPanel key={workspace.id} workspace={workspace} onClose={() => setHistoryOpen(false)} onRestored={reloadCanvas} />}
        {tabs.map((item) => {
          // A hidden tab's editor stays mounted without frames, like the canvas behind the design-system view.
          const shown = item.id === active && view === "canvas";
          return (
            <CanvasBoundary key={item.id}>
              <div style={{ height: "100%", display: shown ? undefined : "none" }}>
                <DesignEditor
                  visible={shown}
                  boardFocusRequest={item.id === active ? boardFocusRequest : undefined}
                  reloadRequest={reloadRequest?.projectId === item.id ? reloadRequest : undefined}
                  exportRequest={exportRequest?.projectId === item.id ? exportRequest : undefined}
                  inspectorRequest={inspectorRequest?.projectId === item.id ? inspectorRequest : undefined}
                  onInspectorChange={reportInspector(item.id)}
                  projectId={item.id}
                  sessionId={item.codex?.threadId}
                  workspace={{ state: { gateway: { phase: connection } } }}
                  onRequestAgent={(prompt, mode) => requestCodex(prompt, mode, item)}
                  requestAgentMode={item.codex ? "chat" : "copy"}
                  preferences={preferences}
                  onPreferencesChange={changePreferences}
                  interactionsBlocked={settingsOpen || gitOpen || !shown}
                  onDesignSystems={() => setView("systems")}
                  onRegisterSwitchGuard={callbacksFor(item.id).guard}
                  onRegisterSaveGuard={callbacksFor(item.id).save}
                />
              </div>
            </CanvasBoundary>
          );
        })}
        {view === "canvas" && !workspace && (
          <p role="status">{text("正在读取画布…", "Loading canvas…")}</p>
        )}
        {tabs.map(item => <div key={item.id} style={{ height: "100%", display: item.id === active && view === "systems" ? undefined : "none" }}>
          <CanvasBoundary>
            <DesignSystems projectId={item.id} visible={item.id === active && view === "systems"}
              onCanvas={(file) => { if (activeWorkspace.current !== item.id) return; if (file) setBoardFocusRequest({ file, requestId: crypto.randomUUID() }); setView("canvas"); }}
              onChat={prompt => requestCodex(prompt, item.codex ? "chat" : "copy", item)}
              onDirtyChange={callbacksFor(item.id).systems}
              chatMode={!!item.codex} />
          </CanvasBoundary>
        </div>)}
      </section>
      </div>
      {gitOpen && workspace && <GitPanel workspace={workspace} onClose={() => setGitOpen(false)} />}
      {settingsOpen && (
        <CanvasSettings
          preferences={preferences}
          onChange={changePreferences}
          onReset={resetPreferences}
          onClose={() => setSettingsOpen(false)}
          persisted={preferencesPersisted}
          app={{ settings: appSettings, workspace, onChange: changeAppSettings, onOpenGit: workspace ? () => { setSettingsOpen(false); setGitOpen(true); } : undefined }}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <LocaleProvider>
    {document.getElementById('spark-hosted-binding') ? <HostedCanvas binding={JSON.parse(document.getElementById('spark-hosted-binding')!.textContent ?? '{}') as HostedBinding} /> : <App />}
  </LocaleProvider>,
);
