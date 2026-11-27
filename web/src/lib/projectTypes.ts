export interface WorkspaceInfo {
  id: string;
  name: string;
  root: string;
  canvasDirectory: string;
  canvasRoot: string;
  lastOpenedAt?: string;
  available?: boolean;
  canvasTitle?: string;
  repository?: {
    commonDirectory: string;
    root: string;
    name: string;
    checkoutRoot: string;
    worktree: boolean;
    branch?: string;
    detached: boolean;
  };
  temporary?: boolean;
  codex?: { threadId: string; mode: "composer" };
}

/** A canvas's size and the first page's layout, longer side scaled to 1000. */
export interface CanvasSummary {
  pages: number;
  boards: number;
  preview?: { width: number; height: number; boards: Array<[number, number, number, number]> };
}

export interface InspectedCanvas {
  directory: string;
  exists: boolean;
  title?: string;
  summary?: CanvasSummary;
}

export interface ProjectInspection {
  root: string;
  name: string;
  canvases: InspectedCanvas[];
  projects?: Array<{ root: string; name: string }>;
  /** When the chosen folder is itself a canvas: its directory under `root`. */
  selected?: string;
}

/** Recent bindings, and every canvas found in the local repositories they belong to. */
export interface ProjectLibraryResponse {
  projects: WorkspaceInfo[];
  locations: Array<{ root: string; canvases: InspectedCanvas[] }>;
}

export interface GitChange {
  path: string;
  originalPath?: string;
  index: string;
  worktree: string;
  canvas: boolean;
}

export interface ProjectGitStatus {
  available: boolean;
  root?: string;
  branch?: string;
  upstream?: string;
  ahead: number;
  behind: number;
  changes: GitChange[];
  revision: string;
  message?: string;
  detached?: boolean;
}

/** What the canvas's sync says, which is nothing unless a person must act. */
export type SyncNoticeKind = "both" | "offline" | "blocked" | "denied";
export interface SyncNotice { id: string; kind: SyncNoticeKind; at: string; boards?: Array<{ file: string; copy: string; title?: string }> }
export interface SyncStatus { available: boolean; enabled: boolean; follows?: string; syncing: boolean; lastSyncedAt?: string; offline: boolean; notice?: SyncNotice }
export interface HistoryEntry {
  commit: string; author: string; at: string; subject: string; auto: boolean;
  boards: Array<{ file: string; title?: string; change: "added" | "changed" | "removed" }>;
  layout: boolean;
}
/** The app's own settings, kept by the local server. */
export interface AppSettings { sync: boolean; showCopies: boolean; syncOff: string[] }
