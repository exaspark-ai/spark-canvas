import type { WorkspaceInfo } from "../../lib/projectTypes";

/**
 * The canvases open in this window, like browser tabs: each keeps its editor mounted while another is shown, so
 * switching back keeps its camera, selection and undo history. `active` is the tab the canvas view shows.
 */
export interface CanvasTabs {
  tabs: WorkspaceInfo[];
  active?: string;
}

export const EMPTY_CANVAS_TABS: CanvasTabs = { tabs: [] };

const sameBinding = (a: Pick<WorkspaceInfo, "root" | "canvasDirectory">, b: Pick<WorkspaceInfo, "root" | "canvasDirectory">) =>
  a.root === b.root && a.canvasDirectory === b.canvasDirectory;

/** The open tab for this canvas, matched by its folder and canvas directory as well as its id. */
export const findCanvasTab = (state: CanvasTabs, binding: Pick<WorkspaceInfo, "root" | "canvasDirectory">) =>
  state.tabs.find((tab) => sameBinding(tab, binding));

/** Opens a canvas in a new tab at the end, or shows the tab that already has it. */
export function openCanvasTab(state: CanvasTabs, workspace: WorkspaceInfo): CanvasTabs {
  const index = state.tabs.findIndex((tab) => tab.id === workspace.id || sameBinding(tab, workspace));
  if (index < 0) return { tabs: [...state.tabs, workspace], active: workspace.id };
  return { tabs: state.tabs.map((tab, at) => (at === index ? workspace : tab)), active: workspace.id };
}

/**
 * Shows another canvas in place of the tab `id`, as following a link does. A canvas already open in another tab is
 * shown there instead, so one canvas never has two editors.
 */
export function replaceCanvasTab(state: CanvasTabs, id: string, workspace: WorkspaceInfo): CanvasTabs {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return openCanvasTab(state, workspace);
  const elsewhere = state.tabs.findIndex((tab, at) => at !== index && (tab.id === workspace.id || sameBinding(tab, workspace)));
  if (elsewhere >= 0) return { tabs: state.tabs.map((tab, at) => (at === elsewhere ? workspace : tab)), active: workspace.id };
  return { tabs: state.tabs.map((tab, at) => (at === index ? workspace : tab)), active: workspace.id };
}

/**
 * Which canvas navigation is the latest. Opening a canvas, choosing a tab and going to the project list each start
 * one, and an open still loading from an earlier one is then stale: it leaves the window as the newer one left it.
 * Canvases opened with the macOS app take turns instead, so one never leaves another stale.
 */
export function canvasNavigation() {
  let latest = 0;
  let turn: Promise<unknown> = Promise.resolve();
  return {
    /** Starts a navigation; the check it returns says whether that navigation is still the latest. */
    start() {
      const navigation = ++latest;
      return () => navigation === latest;
    },
    /** Runs `open` once the opens queued before it have finished, opened or not. */
    queue(open: () => Promise<void>): Promise<void> {
      const opened = turn.then(open);
      turn = opened.catch(() => undefined);
      return opened;
    },
  };
}

/** Closes a tab; closing the shown one shows its right neighbour, else its left one, as a browser does. */
export function closeCanvasTab(state: CanvasTabs, id: string): CanvasTabs {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (state.active !== id) return { tabs, active: state.active };
  return { tabs, active: (tabs[index] ?? tabs[index - 1])?.id };
}

export const activateCanvasTab = (state: CanvasTabs, id: string): CanvasTabs =>
  state.tabs.some((tab) => tab.id === id) ? { ...state, active: id } : state;

/** Moves a tab to `to` (an index among the tabs as they are now), as dragging it does. */
export function moveCanvasTab(state: CanvasTabs, id: string, to: number): CanvasTabs {
  const from = state.tabs.findIndex((tab) => tab.id === id);
  if (from < 0) return state;
  const target = Math.max(0, Math.min(state.tabs.length - 1, to));
  if (target === from) return state;
  const tabs = [...state.tabs];
  const [moved] = tabs.splice(from, 1);
  tabs.splice(target, 0, moved!);
  return { ...state, tabs };
}

/** A tab's name: the canvas title, then the repository or folder; the folder joins a name two tabs share. */
export function canvasTabLabels(tabs: readonly WorkspaceInfo[], fallback: string): string[] {
  const base = tabs.map((tab) => tab.canvasTitle?.trim() || tab.repository?.name || tab.name || fallback);
  return tabs.map((tab, index) => {
    const shared = base.some((name, other) => other !== index && name === base[index]);
    if (!shared) return base[index]!;
    const where = tab.repository?.worktree && tab.repository.branch ? tab.repository.branch : tab.repository?.name ?? tab.name;
    const detail = where && where !== base[index] ? where : tab.canvasDirectory;
    return `${base[index]} · ${detail}`;
  });
}

const TABS_KEY = "spark:open-tabs";
const LEGACY_ACTIVE_KEY = "spark:active-project";

export interface SavedCanvasTabs extends CanvasTabs {
  /** The window showed the project list rather than a canvas. */
  home: boolean;
}

const isBinding = (value: unknown): value is WorkspaceInfo =>
  !!value && typeof value === "object" && typeof (value as WorkspaceInfo).id === "string" &&
  typeof (value as WorkspaceInfo).root === "string" && typeof (value as WorkspaceInfo).canvasDirectory === "string";

/** What this window had open before a reload, including the single canvas an older version remembered. */
export function readSavedCanvasTabs(storage: Pick<Storage, "getItem">): SavedCanvasTabs | undefined {
  try {
    const saved = JSON.parse(storage.getItem(TABS_KEY) ?? "null") as Partial<SavedCanvasTabs> | null;
    if (saved && Array.isArray(saved.tabs)) {
      const tabs = saved.tabs.filter(isBinding);
      if (!tabs.length) return undefined;
      const active = tabs.some((tab) => tab.id === saved.active) ? saved.active : tabs[0]!.id;
      return { tabs, active, home: saved.home === true };
    }
    const legacy = JSON.parse(storage.getItem(LEGACY_ACTIVE_KEY) ?? "null") as unknown;
    return isBinding(legacy) ? { tabs: [legacy], active: legacy.id, home: false } : undefined;
  } catch {
    return undefined;
  }
}

/** Remembers the tabs for a reload of this window; storage is optional, drafts have their own durable guard. */
export function persistCanvasTabs(storage: Pick<Storage, "setItem" | "removeItem">, state: CanvasTabs, home: boolean) {
  try {
    storage.removeItem(LEGACY_ACTIVE_KEY);
    if (!state.tabs.length) storage.removeItem(TABS_KEY);
    else storage.setItem(TABS_KEY, JSON.stringify({ tabs: state.tabs, active: state.active, home }));
  } catch {
    /* Optional. */
  }
}
