// Helpers for the desktop main process, kept free of Electron so they can be unit-tested: open requests from the
// command line or a second instance, canvas folders, port choice, folder access and window bounds.
import { statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

/** A canvas to open: a folder or canvas path, or a folder with its canvas directory (the launcher's older form). */
export type OpenRequest = { path: string } | { root: string; canvasDirectory: string };

/** The usual port. The window's own storage (preferences, recovery drafts) belongs to its origin, so it stays put. */
export const DEFAULT_PORT = 4317;

/**
 * What the command line asks to open: folder or canvas paths, or `<folder> <canvas directory>` with a relative
 * canvas directory. Switches are not paths: Chromium's, `--inspect`, and the `-psn_…` serial number of older macOS.
 */
export function commandLineRequests(args: readonly string[], cwd: string): OpenRequest[] {
  const paths = args.filter((arg) => arg && !arg.startsWith("-"));
  if (paths.length === 2 && !isAbsolute(paths[1]!)) return [{ root: resolve(cwd, paths[0]!), canvasDirectory: paths[1]! }];
  return paths.map((path) => ({ path: resolve(cwd, path) }));
}

/** Requests another instance handed over, as it sent them; anything else is ignored. */
export function forwardedRequests(data: unknown): OpenRequest[] | undefined {
  const requests = data && typeof data === "object" && "requests" in data ? (data as { requests: unknown }).requests : undefined;
  if (!Array.isArray(requests)) return undefined;
  return requests.flatMap((request): OpenRequest[] => {
    if (!request || typeof request !== "object") return [];
    const { path, root, canvasDirectory } = request as Record<string, unknown>;
    if (typeof path === "string" && isAbsolute(path)) return [{ path }];
    if (typeof root === "string" && isAbsolute(root) && typeof canvasDirectory === "string") return [{ root, canvasDirectory }];
    return [];
  });
}

const kind = (path: string) => statSync(path, { throwIfNoEntry: false });

/**
 * The folder to bind for a path opened with the app. A canvas file or a folder inside a canvas means the nearest
 * folder above it that holds `canvas.json`, looking no higher than its checkout (the folder with `.git`); the server
 * then binds that canvas in its checkout. Any other folder is opened as a project folder, as the project list does.
 */
export function canvasFolder(path: string): string {
  const entry = kind(path);
  if (!entry) return path;
  const start = entry.isDirectory() ? path : dirname(path);
  for (let folder = start; ; folder = dirname(folder)) {
    if (kind(join(folder, "canvas.json"))?.isFile()) return folder;
    if (kind(join(folder, ".git")) || dirname(folder) === folder) return start;
  }
}

/**
 * Waits until the app may read the workspace, or the folder it will be made in. macOS asks the person before an app
 * reads Documents (the workspace's usual home), Desktop, Downloads or a cloud folder, and holds the read until they
 * answer; an app signed without a stable identity is asked again after each update. The server gets its time to
 * start only after this, so a question still on screen never ends the launch, and a refusal says where to allow it.
 */
export async function workspaceAccess(workspace: string, read: (folder: string) => Promise<unknown> = readdir): Promise<void> {
  try {
    await read(kind(workspace) ? workspace : dirname(workspace));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // A folder that is not there yet is made with the workspace.
    if (code === "ENOENT") return;
    if (code === "EPERM") {
      throw new Error(`Spark Canvas is not allowed to open ${workspace}. Allow it in System Settings › Privacy & Security › Files & Folders, then open Spark Canvas again.`);
    }
    throw error;
  }
}

/**
 * Messages for the window's page, kept until the page listens: one sent while the page reloads or navigates reaches
 * the page that is going away, and is lost. The page says when it listens; once it goes away (a reload, another
 * page, a closed window), what comes next waits for the next page to listen.
 */
export function pageQueue<T>(deliver: (message: T) => void) {
  const waiting: T[] = [];
  let listening = false;
  return {
    /** Whether the page has said it listens since it last went away. */
    get listening() {
      return listening;
    },
    /** Sends now while the page listens, otherwise once it does. */
    send(message: T) {
      if (listening) deliver(message);
      else waiting.push(message);
    },
    /** The page listens: what waited is sent, in order. */
    ready() {
      listening = true;
      while (waiting.length) deliver(waiting.shift()!);
    },
    /** The page goes away (its window closed, its renderer stopped): keep what comes until the next page listens. */
    reset() {
      listening = false;
    },
    /**
     * A navigation starts. The window's page going to another document (a reload, another page) brings a new page,
     * which listens anew; a frame's navigation, or one within the document (history, a fragment), keeps the page.
     */
    navigating(navigation: { isMainFrame: boolean; isSameDocument: boolean }) {
      if (navigation.isMainFrame && !navigation.isSameDocument) listening = false;
    },
  };
}

/** Ports to try: the one asked for, or the usual port and the next ones when another program already holds it. */
export function candidatePorts(requested: string | undefined): number[] {
  if (requested === undefined || requested === "") return Array.from({ length: 20 }, (_, offset) => DEFAULT_PORT + offset);
  const port = Number(requested);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`SPARK_CANVAS_PORT must be a port number, not "${requested}".`);
  return [port];
}

export interface Bounds { x: number; y: number; width: number; height: number }
export const MINIMUM_SIZE = { width: 720, height: 480 };

/** Saved window bounds, when they are whole numbers of a usable size and the title bar is on one of the displays. */
export function restoredBounds(saved: unknown, workAreas: readonly Bounds[]): Bounds | undefined {
  if (!saved || typeof saved !== "object") return undefined;
  const { x, y, width, height } = saved as Record<string, unknown>;
  if (![x, y, width, height].every((value) => typeof value === "number" && Number.isInteger(value))) return undefined;
  const bounds = { x, y, width, height } as Bounds;
  if (bounds.width < MINIMUM_SIZE.width || bounds.height < MINIMUM_SIZE.height) return undefined;
  const titleBar = { ...bounds, height: 28 };
  const overlap = (area: Bounds) => ({
    width: Math.min(titleBar.x + titleBar.width, area.x + area.width) - Math.max(titleBar.x, area.x),
    height: Math.min(titleBar.y + titleBar.height, area.y + area.height) - Math.max(titleBar.y, area.y),
  });
  return workAreas.some((area) => { const shared = overlap(area); return shared.width >= 120 && shared.height >= 20; }) ? bounds : undefined;
}
