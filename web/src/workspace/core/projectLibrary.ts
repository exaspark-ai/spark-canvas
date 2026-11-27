import type {
  CanvasSummary,
  ProjectInspection,
  ProjectLibraryResponse,
  WorkspaceInfo,
} from "../../lib/projectTypes";

/** One place a canvas opens from: a checkout or folder, and the canvas directory in it. */
export interface CanvasLocation {
  root: string;
  canvasDirectory: string;
  repository?: WorkspaceInfo["repository"];
  /** The recent record of this canvas here, once it has been opened here. */
  binding?: WorkspaceInfo;
  title?: string;
  summary?: CanvasSummary;
  /** When this canvas was last opened here, and when anything in this folder was. */
  openedAt?: string;
  folderOpenedAt?: string;
  temporary?: boolean;
}
export interface CanvasProject {
  key: string;
  /** The canvas's title, or its folder when it has none. */
  name: string;
  /** The repository or folder that holds the canvas. */
  owner: string;
  ownerKey: string;
  canvasDirectory: string;
  /** Where it opens, first the one it opens by default. */
  locations: CanvasLocation[];
  primary: CanvasLocation;
}
/** A repository or folder, with a tile for each of its canvases. */
export interface ProjectSection {
  key: string;
  owner: string;
  path: string;
  projects: CanvasProject[];
  /** Its recent records, which removing it from the list forgets. */
  bindings: WorkspaceInfo[];
}
export interface ProjectLibrary {
  sections: ProjectSection[];
  /** Canvases found only in agents' worktrees or temporary folders. */
  temporary: CanvasProject[];
  unavailable: WorkspaceInfo[];
}
export const canvasBindingKey = (
  binding: Pick<WorkspaceInfo, "root" | "canvasDirectory">,
) => JSON.stringify([binding.root, binding.canvasDirectory]);

const folderName = (root: string) =>
  root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;
const ownerKeyOf = (location: Pick<CanvasLocation, "repository" | "root">) =>
  location.repository ? location.repository.commonDirectory : location.root;
const mainCanvas = (directory: string) =>
  directory === "design" || directory === "design/project";
const later = (a?: string, b?: string) => ((a ?? "") > (b ?? "") ? a : b);

/**
 * Opened last here first; then where the person worked last, so a canvas made in the checkout they are using opens
 * there; then the main checkout before a worktree.
 */
function byLastUse(a: CanvasLocation, b: CanvasLocation) {
  return (
    (b.openedAt ?? "").localeCompare(a.openedAt ?? "") ||
    (b.folderOpenedAt ?? "").localeCompare(a.folderOpenedAt ?? "") ||
    Number(!!a.repository?.worktree) - Number(!!b.repository?.worktree) ||
    a.root.localeCompare(b.root)
  );
}
const lastUse = (project: CanvasProject) =>
  project.locations.reduce<string | undefined>(
    (latest, location) =>
      later(latest, later(location.openedAt, location.folderOpenedAt)),
    undefined,
  );

/**
 * One canvas folder is one project: a repository with a main design and a canvas
 * per requirement shows a tile for each, including the canvases its checkouts hold that nobody has opened yet.
 * Branches and worktrees are where a tile opens, never tiles of their own. Git's common directory identifies a
 * repository; matching folder names never do.
 */
export function projectLibrary(
  bindings: WorkspaceInfo[],
  found: ProjectLibraryResponse["locations"] = [],
): ProjectLibrary {
  const unavailable = bindings.filter((binding) => binding.available === false);
  const live = bindings.filter((binding) => binding.available !== false);
  const folders = new Map<string, WorkspaceInfo>(),
    folderOpenedAt = new Map<string, string | undefined>();
  for (const binding of live) {
    if (!folders.has(binding.root)) folders.set(binding.root, binding);
    folderOpenedAt.set(
      binding.root,
      later(folderOpenedAt.get(binding.root), binding.lastOpenedAt),
    );
  }
  const candidates = new Map<string, CanvasLocation>();
  for (const location of found) {
    const folder = folders.get(location.root);
    if (!folder) continue;
    for (const canvas of location.canvases.filter((item) => item.exists))
      candidates.set(canvasBindingKey({ root: location.root, canvasDirectory: canvas.directory }), {
        root: location.root,
        canvasDirectory: canvas.directory,
        repository: folder.repository,
        temporary: folder.temporary,
        title: canvas.title,
        summary: canvas.summary,
        folderOpenedAt: folderOpenedAt.get(location.root),
      });
  }
  for (const binding of live) {
    const key = canvasBindingKey(binding),
      known = candidates.get(key);
    candidates.set(key, {
      root: binding.root,
      canvasDirectory: binding.canvasDirectory,
      repository: binding.repository,
      temporary: binding.temporary,
      folderOpenedAt: folderOpenedAt.get(binding.root),
      ...known,
      title: known?.title ?? binding.canvasTitle,
      binding,
      openedAt: binding.lastOpenedAt,
    });
  }
  const groups = new Map<string, CanvasLocation[]>();
  for (const location of candidates.values()) {
    const key = JSON.stringify([
      location.repository ? "repository" : "folder",
      ownerKeyOf(location),
      location.canvasDirectory,
      // An agent's worktree never adds a location to a project people work on.
      ...(location.temporary ? ["temporary"] : []),
    ]);
    groups.set(key, [...(groups.get(key) ?? []), location]);
  }
  const projects: CanvasProject[] = [...groups].map(([key, entries]) => {
    const locations = [...entries].sort(byLastUse),
      primary = locations[0];
    const owner = primary.repository?.name ?? folderName(primary.root);
    const title =
      primary.title ?? locations.find((location) => location.title)?.title;
    return {
      key,
      name: canvasName({ title, directory: primary.canvasDirectory }, owner),
      owner,
      ownerKey: ownerKeyOf(primary),
      canvasDirectory: primary.canvasDirectory,
      locations,
      primary,
    };
  });
  const sections = new Map<string, ProjectSection>();
  for (const project of projects.filter((item) => !item.primary.temporary)) {
    const section = sections.get(project.ownerKey) ?? {
      key: project.ownerKey,
      owner: project.owner,
      path: project.primary.repository?.root ?? project.primary.root,
      projects: [],
      bindings: live.filter((binding) => ownerKeyOf(binding) === project.ownerKey),
    };
    section.projects.push(project);
    sections.set(project.ownerKey, section);
  }
  const latest = (items: CanvasProject[]) =>
    items.map(lastUse).reduce<string | undefined>(later, undefined) ?? "";
  const recency = (a: CanvasProject[], b: CanvasProject[]) =>
    latest(b).localeCompare(latest(a));
  return {
    sections: [...sections.values()]
      .map((section) => ({
        ...section,
        projects: section.projects.sort(
          (a, b) =>
            Number(mainCanvas(b.canvasDirectory)) -
              Number(mainCanvas(a.canvasDirectory)) ||
            a.name.localeCompare(b.name),
        ),
      }))
      .sort(
        (a, b) =>
          recency(a.projects, b.projects) || a.owner.localeCompare(b.owner),
      ),
    temporary: projects
      .filter((item) => item.primary.temporary)
      .sort((a, b) => recency([a], [b]) || a.name.localeCompare(b.name)),
    unavailable,
  };
}

/**
 * How a location reads beside its project: the branch for a checkout (two checkouts never hold one branch), else the
 * folder, as for a detached checkout. The menu adds the full path.
 */
export function locationLabel(location: CanvasLocation): string {
  return location.repository?.branch ?? folderName(location.repository?.checkoutRoot ?? location.root);
}

/** Titles distinguish canvases; their relative location disambiguates equal titles. */
export function canvasName(
  canvas: { title?: string; directory: string },
  fallback: string,
): string {
  if (canvas.title) return canvas.title;
  const parts = canvas.directory.split("/");
  return canvas.directory === "design" || canvas.directory === "design/project"
    ? fallback
    : parts
        .filter((part) => part !== "design" && part !== "project")
        .join(" / ") || fallback;
}

export interface ProjectHomeState {
  projects?: WorkspaceInfo[];
  /** The canvases found in the repositories of the recents, beside the recents themselves. */
  locations?: ProjectLibraryResponse["locations"];
  /** The canvas being opened, so only its tile shows progress. */
  opening?: string;
  root: string;
  inspection?: ProjectInspection;
  directory: string;
  advanced: boolean;
  pending?: {
    id: number;
    kind: "load" | "inspect" | "choose" | "open" | "forget";
  };
  error?: string;
}
export const initialProjectHome: ProjectHomeState = {
  root: "",
  directory: "design",
  advanced: false,
};
export type ProjectHomeAction =
  | {
      type: "begin";
      id: number;
      kind: NonNullable<ProjectHomeState["pending"]>["kind"];
    }
  | { type: "listed"; id: number; library: ProjectLibraryResponse }
  | {
      type: "inspected";
      id: number;
      inspection: ProjectInspection;
      directory?: string;
    }
  | { type: "failed"; id: number; error: string }
  | { type: "finished"; id: number }
  | { type: "opening"; key?: string }
  | { type: "home" }
  | { type: "path"; root: string }
  | { type: "directory"; directory: string }
  | { type: "advanced"; value: boolean };

export function projectHomeReducer(
  state: ProjectHomeState,
  action: ProjectHomeAction,
): ProjectHomeState {
  if (action.type === "home")
    return {
      ...initialProjectHome,
      projects: state.projects,
      locations: state.locations,
    };
  if (action.type === "opening") return { ...state, opening: action.key };
  if (action.type === "path")
    return {
      ...state,
      root: action.root,
      inspection: undefined,
      error: undefined,
    };
  if (action.type === "directory")
    return { ...state, directory: action.directory };
  if (action.type === "advanced") return { ...state, advanced: action.value };
  if (action.type === "begin")
    return {
      ...state,
      pending: { id: action.id, kind: action.kind },
      error: undefined,
    };
  if (state.pending?.id !== action.id) return state;
  if (action.type === "failed")
    return { ...state, pending: undefined, opening: undefined, error: action.error };
  if (action.type === "finished")
    return { ...state, pending: undefined, opening: undefined };
  if (action.type === "listed")
    return {
      ...state,
      projects: action.library.projects,
      locations: action.library.locations,
      pending: undefined,
    };
  const preferred =
    action.inspection.canvases.find(
      (canvas) => canvas.directory === action.directory,
    ) ??
    action.inspection.canvases.find((canvas) => canvas.exists) ??
    action.inspection.canvases[0];
  return {
    ...state,
    inspection: action.inspection,
    root: action.inspection.root,
    directory: preferred?.directory ?? "design",
    pending: undefined,
  };
}

export interface CanvasSwitcherState {
  request?: string;
  canvases: ProjectInspection["canvases"];
  pending: boolean;
  error?: string;
}
export const initialCanvasSwitcher: CanvasSwitcherState = {
  canvases: [],
  pending: false,
};
export type CanvasSwitcherAction =
  | { type: "begin"; request: string }
  | { type: "loaded"; request: string; canvases: ProjectInspection["canvases"] }
  | { type: "failed"; request: string; error: string }
  | { type: "finished"; request: string };
export function canvasSwitcherReducer(
  state: CanvasSwitcherState,
  action: CanvasSwitcherAction,
): CanvasSwitcherState {
  if (action.type === "begin")
    return {
      ...state,
      request: action.request,
      pending: true,
      error: undefined,
    };
  if (state.request !== action.request) return state;
  if (action.type === "loaded")
    return { ...state, canvases: action.canvases, pending: false };
  if (action.type === "failed")
    return { ...state, pending: false, error: action.error };
  return { ...state, pending: false };
}

/** A failed recovery flush must never open or register the next canvas. No mutation is retried here. */
export async function openCanvasAfterRecovery(input: {
  current?: Pick<WorkspaceInfo, "root" | "canvasDirectory">;
  root: string;
  directory?: string;
  prepare: () => Promise<void>;
  open: () => Promise<WorkspaceInfo>;
}): Promise<WorkspaceInfo> {
  if (
    input.root !== input.current?.root ||
    input.directory !== input.current?.canvasDirectory
  )
    await input.prepare();
  return input.open();
}
