// Recent canvases and where they live: the recent list, canvas detection inside a folder, the summaries the projects
// page shows, and the canonical checkout a canvas opens in.
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, opendir, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { clearTimeout, setTimeout } from "node:timers";
import { createCanvasFilesystem, normalizeCanvasDirectory } from "./filesystem";
import { canvasWorkspaceId } from "./workspace-id";
import { projectRepository, type ProjectRepository } from "./git";
import { desktopHost } from "./desktop-host";
import { SPARK_DESIGN_CANVAS_MAX_BYTES } from "@spark-canvas/contracts";

export interface WorkspaceInfo {
  id: string;
  name: string;
  root: string;
  canvasDirectory: string;
  canvasRoot: string;
  lastOpenedAt: string;
  available?: boolean;
  canvasTitle?: string;
  repository?: ProjectRepository;
  temporary?: boolean;
}
export interface ProjectContext {
  info: WorkspaceInfo;
  files: Awaited<ReturnType<typeof createCanvasFilesystem>>;
}
/** What the project list shows of a canvas without rendering it: its size, and where the first page's boards sit. */
export interface CanvasSummary {
  pages: number;
  boards: number;
  /** The first page that has boards, scaled so its longer side is 1000; at most PREVIEW_BOARDS rectangles. */
  preview?: { width: number; height: number; boards: Array<[x: number, y: number, w: number, h: number]> };
}
export interface InspectedCanvas { directory: string; exists: boolean; title?: string; summary?: CanvasSummary }
export interface ProjectInspection {
  root: string;
  name: string;
  canvases: InspectedCanvas[];
  /** Immediate subfolders that already hold a canvas, e.g. the repositories in ~/code. */
  projects?: Array<{ root: string; name: string }>;
  /** When the chosen folder is itself a canvas: its directory under `root`, to open at once. */
  selected?: string;
}
/** The project list: recent bindings, and every canvas found in the local repositories they belong to. */
export interface ProjectLibrary {
  projects: WorkspaceInfo[];
  locations: Array<{ root: string; canvases: InspectedCanvas[] }>;
}
export class ProjectError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 404 | 409 | 500 = 400) { super(message); }
}
function projectError(error: unknown): ProjectError {
  if (error instanceof ProjectError) return error;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOENT") return new ProjectError("The project directory does not exist.", 404);
  if (code === "EACCES" || code === "EPERM") return new ProjectError("The project directory is not accessible.", 403);
  return new ProjectError(error instanceof Error ? error.message : "Unable to open the project directory.");
}
const MAX_RECENT_PROJECTS = 20;
const MAX_DISCOVERY_ENTRIES = 128;
const PREVIEW_BOARDS = 48;
const MAX_STATE_BYTES = 256 * 1024;

async function projectRoot(path: string): Promise<string> {
  if (typeof path !== "string" || !path.trim()) throw new Error("A project directory is required.");
  const root = await realpath(resolve(path));
  if (!(await stat(root)).isDirectory()) throw new Error("The project root must be a directory.");
  return root;
}

/** Inspect only a chosen directory's conventional canvas locations. No home scan. */
export async function inspectProjectFiles(path: string, knownDirectories: string[] = []): Promise<ProjectInspection> {
  const root = await projectRoot(path);
  const candidates = new Set(["design", "design/project", ...knownDirectories]);
  // A bounded iterator also avoids allocating a listing for a very large folder.
  try {
    const design = await createCanvasFilesystem(root);
    const directory = await opendir(design.canvasRoot);
    let scanned = 0;
    for await (const entry of directory) {
      if (++scanned > MAX_DISCOVERY_ENTRIES) break;
      if (entry.isDirectory()) { candidates.add(`design/${entry.name}`); candidates.add(`design/${entry.name}/project`); }
    }
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) {
      // An unsafe conventional directory must not be silently offered as writable.
      throw error;
    }
  }
  const canvases: ProjectInspection["canvases"] = [];
  for (const directory of candidates) {
    try {
      const files = await createCanvasFilesystem(root, directory);
      const manifest = await files.pathFor("design/canvas.json");
      const exists = await stat(manifest).then((info) => info.isFile()).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
        throw error;
      });
      const facts = exists ? await canvasFacts(files) : undefined;
      if (exists || directory === "design") canvases.push({ directory, exists, ...(facts?.title ? { title: facts.title } : {}), ...(facts?.summary ? { summary: facts.summary } : {}) });
    } catch (error) {
      if (directory === "design") throw error;
      // A sibling binding that cannot be safely read is not a project candidate.
    }
  }
  const priority = (directory: string) => directory === "design" ? 0 : directory === "design/project" ? 1 : 2;
  canvases.sort((a, b) => priority(a.directory) - priority(b.directory) || a.directory.localeCompare(b.directory));
  return { root, name: basename(root), canvases };
}

/** A display label must not hold navigation while a cloud-backed file downloads. */
export async function canvasTitle(files: Pick<Awaited<ReturnType<typeof createCanvasFilesystem>>, "pathFor" | "read">): Promise<string | undefined> {
  return (await canvasFacts(files))?.title;
}

/** The title and summary of a canvas index, read under the same size and time limits as its label. */
async function canvasFacts(files: Pick<Awaited<ReturnType<typeof createCanvasFilesystem>>, "pathFor" | "read">): Promise<{ title?: string; summary?: CanvasSummary } | undefined> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const info = await stat(await files.pathFor("design/canvas.json"));
        if (!info.isFile() || info.size > SPARK_DESIGN_CANVAS_MAX_BYTES) return undefined;
        const manifest = JSON.parse(await files.read("design/canvas.json") ?? "null") as unknown;
        if (!manifest || typeof manifest !== "object") return undefined;
        const title = "title" in manifest && typeof manifest.title === "string" ? manifest.title.trim() || undefined : undefined;
        return { ...(title ? { title } : {}), summary: canvasSummary(manifest) };
      })(),
      new Promise<undefined>(resolve => { deadline = setTimeout(() => resolve(undefined), 1_000); }),
    ]);
  } catch { return undefined; } // An incomplete index can still be selected and repaired in the editor.
  finally { clearTimeout(deadline); }
}

/** Counts and the first page's layout. Pages and boards that do not parse are left out rather than failing the list. */
export function canvasSummary(manifest: object): CanvasSummary {
  const pages = "pages" in manifest && Array.isArray(manifest.pages)
    ? manifest.pages.flatMap((page: unknown) => page && typeof page === "object" && "id" in page && typeof page.id === "string" ? [page.id] : [])
    : [];
  const entries = "boards" in manifest && manifest.boards && typeof manifest.boards === "object" ? Object.values(manifest.boards as Record<string, unknown>) : [];
  const boards = entries.flatMap((board) => {
    if (!board || typeof board !== "object") return [];
    const { x, y, w, h, page } = board as Record<string, unknown>;
    return [x, y, w, h].every((value) => typeof value === "number" && Number.isFinite(value)) && (w as number) > 0 && (h as number) > 0
      ? [{ x: x as number, y: y as number, w: w as number, h: h as number, page: typeof page === "string" ? page : undefined }]
      : [];
  });
  // A board without a known page shows on the first page, as the editor places it.
  const pageOf = (board: (typeof boards)[number]) => board.page && pages.includes(board.page) ? board.page : pages[0];
  const shown = pages.find((page) => boards.some((board) => pageOf(board) === page));
  const onPage = pages.length ? boards.filter((board) => pageOf(board) === shown) : boards;
  const summary: CanvasSummary = { pages: pages.length || (boards.length ? 1 : 0), boards: entries.length };
  if (!onPage.length) return summary;
  const left = Math.min(...onPage.map((board) => board.x)), top = Math.min(...onPage.map((board) => board.y));
  const right = Math.max(...onPage.map((board) => board.x + board.w)), bottom = Math.max(...onPage.map((board) => board.y + board.h));
  const scale = 1000 / Math.max(right - left, bottom - top);
  const size = (value: number) => Math.max(1, Math.round(value * scale));
  return {
    ...summary,
    preview: {
      width: size(right - left),
      height: size(bottom - top),
      // The largest boards say most about a page that holds more than the picture can.
      boards: [...onPage].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, PREVIEW_BOARDS)
        .map((board) => [Math.round((board.x - left) * scale), Math.round((board.y - top) * scale), size(board.w), size(board.h)]),
    },
  };
}

/** Temporary locations are presentation hints, never filesystem authorization. Agents' own worktrees count as temporary. */
async function temporaryLocation(root: string): Promise<boolean> {
  const temporary = await realpath(tmpdir()).catch(() => resolve(tmpdir()));
  const within = (parent: string) => { const path = relative(parent, root); return path === "" || path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path); };
  return within(temporary) || within(resolve("/tmp")) || root.split(sep).some((part, index, parts) =>
    (part === ".codex" && ["visualizations", "worktrees"].includes(parts[index + 1])) || (part === ".claude" && parts[index + 1] === "worktrees"));
}

/** One level only: a chosen parent folder lists its projects without a recursive scan. */
async function nestedProjects(root: string): Promise<NonNullable<ProjectInspection["projects"]>> {
  const names: string[] = [];
  for await (const entry of await opendir(root)) {
    if (names.length >= MAX_DISCOVERY_ENTRIES) break;
    if (entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules") names.push(entry.name);
  }
  const children = await Promise.all(names.map((name) => inspectProjectFiles(join(root, name)).catch(() => undefined)));
  return children
    .filter((child) => child?.canvases.some((canvas) => canvas.exists))
    .map((child) => ({ root: child!.root, name: child!.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function inspectProject(path: string): Promise<ProjectInspection> {
  try {
    const inspection = await inspectProjectFiles(path);
    return { ...inspection, projects: await nestedProjects(inspection.root) };
  }
  catch (error) { throw projectError(error); }
}

// A topmost owner keeps the Windows dialog in front of the browser window.
const WINDOWS_FOLDER_DIALOG = `Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
if ($dialog.ShowDialog($owner) -eq "OK") { [Console]::OutputEncoding = [Text.Encoding]::UTF8; $dialog.SelectedPath }`;

/** The system folder dialog, shown by the local server on the user's own desktop. Undefined when canceled. */
export async function chooseProjectFolder(): Promise<string | undefined> {
  // In the macOS app the dialog is the app's own, attached to its window.
  if (desktopHost) return desktopHost.chooseFolder();
  const [command, args] = process.platform === "darwin" ? ["/usr/bin/osascript", ["-e", "activate", "-e", "POSIX path of (choose folder)"]]
    : process.platform === "win32" ? ["powershell.exe", ["-NoProfile", "-STA", "-EncodedCommand", Buffer.from(WINDOWS_FOLDER_DIALOG, "utf16le").toString("base64")]]
    : [];
  if (!command) throw new ProjectError("The folder dialog is available on macOS and Windows only. Enter the folder path instead.", 400);
  try {
    const { stdout } = await promisify(execFile)(command, args as string[], { timeout: 10 * 60_000, windowsHide: true });
    return stdout.trim().replace(/([^:])[\\/]$/, "$1") || undefined;
  } catch (error) {
    if (/\(-128\)/.test(String((error as { stderr?: unknown }).stderr))) return undefined;
    throw new ProjectError("Unable to show the folder dialog.", 500);
  }
}

export function defaultStatePath(): string {
  return process.env.SPARK_CANVAS_STATE_PATH || join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "spark-canvas", "projects.json");
}

async function readRecent(statePath: string): Promise<WorkspaceInfo[]> {
  let input: unknown;
  try {
    const handle = await open(statePath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > MAX_STATE_BYTES) return [];
      input = JSON.parse(await handle.readFile("utf8"));
    } finally { await handle.close(); }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return [];
    throw error;
  }
  if (!input || typeof input !== "object" || !("projects" in input) || !Array.isArray(input.projects)) return [];
  const recent: WorkspaceInfo[] = [];
  for (const item of input.projects.slice(0, MAX_RECENT_PROJECTS)) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !/^[a-f0-9]{24}$/.test(item.id) || typeof item.root !== "string" || !isAbsolute(item.root) || typeof item.canvasDirectory !== "string" || typeof item.lastOpenedAt !== "string") continue;
    try {
      const canvasDirectory = normalizeCanvasDirectory(item.canvasDirectory);
      const root = resolve(item.root);
      if (recent.some((prior) => prior.root === root && prior.canvasDirectory === canvasDirectory)) continue;
      recent.push({ id: item.id, name: basename(root), root, canvasDirectory, canvasRoot: join(root, canvasDirectory), lastOpenedAt: item.lastOpenedAt });
    } catch { /* Ignore invalid records without giving them filesystem authority. */ }
  }
  return recent;
}

async function saveRecent(statePath: string, recent: WorkspaceInfo[]): Promise<void> {
  await mkdir(dirname(statePath), { recursive: true, mode: 0o700 });
  const temporary = join(dirname(statePath), `.spark-canvas-projects-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify({ version: 1, projects: recent.map(({ id, name, root, canvasDirectory, canvasRoot, lastOpenedAt }) => ({ id, name, root, canvasDirectory, canvasRoot, lastOpenedAt })) }, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    await rename(temporary, statePath);
  } finally { await unlink(temporary).catch(() => {}); }
}

/**
 * A canvas is one thing, wherever it is checked out. Opening it from any checkout of a repository opens the
 * checkout on the repository's default branch when one holds the same canvas, so a person always sees the latest
 * rather than an agent's worktree or an old branch. Other checkouts open only with Settings > Advanced.
 */
export async function canonicalLocation(root: string, canvasDirectory: string): Promise<{ root: string; canvasDirectory: string }> {
  const asked = { root, canvasDirectory };
  try {
    const repository = await projectRepository(root);
    if (!repository || (await realpath(root)) !== repository.checkoutRoot) return asked;
    const run = (args: string[]) => promisify(execFile)("git", ["--no-pager", "-c", "core.quotepath=false", ...args], { cwd: root, encoding: "utf8", timeout: 10_000, env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_"))), LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" } }).then((result) => result.stdout);
    let branch = (await run(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]).catch(() => "")).trim().replace(/^[^/]+\//, "");
    const listing = (await run(["worktree", "list", "--porcelain"])).split("\n\n");
    const checkouts = listing.flatMap((block) => {
      const path = /^worktree (.+)$/m.exec(block)?.[1], head = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1];
      return path ? [{ path, branch: head }] : [];
    });
    if (!branch) branch = checkouts.some((item) => item.branch === "main") ? "main" : checkouts.some((item) => item.branch === "master") ? "master" : "";
    const target = branch ? checkouts.find((item) => item.branch === branch) : undefined;
    if (!target) return asked;
    const targetRoot = await realpath(target.path).catch(() => undefined);
    if (!targetRoot || targetRoot === repository.checkoutRoot) return asked;
    const exists = await stat(join(targetRoot, canvasDirectory, "canvas.json")).then((info) => info.isFile()).catch(() => false);
    return exists ? { root: targetRoot, canvasDirectory } : asked;
  } catch { return asked; }
}

/** Opened bindings retain their own filesystem and draft identity across switches. */
export async function createProjectRegistry(initialRoot: string, options: { statePath?: string; canvasDirectory?: string; allowedRoot?: string } = {}) {
  const allowedRoot = options.allowedRoot ? await projectRoot(options.allowedRoot) : undefined;
  async function assertHostedRoot(path: string) {
    if (!allowedRoot) return;
    const actual = await projectRoot(path);
    const rel = relative(allowedRoot, actual);
    if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\')) throw new ProjectError('Choose a managed cloud worktree.', 403);
  }
  const statePath = resolve(options.statePath ?? defaultStatePath());
  let recent = await readRecent(statePath);
  const contexts = new Map<string, ProjectContext>();
  let mutation: Promise<unknown> = Promise.resolve();

  async function describe(info: WorkspaceInfo, repository?: Promise<ProjectRepository | undefined>, readTitle = true): Promise<WorkspaceInfo> {
    const { repository: _repository, canvasTitle: _title, temporary: _temporary, ...saved } = info;
    info = saved;
    const available = await stat(info.root).then(entry => entry.isDirectory()).catch(() => false);
    if (!available) return { ...info, available: false };
    const [git, title, temporary] = await Promise.all([
      repository ?? projectRepository(info.root),
      readTitle ? createCanvasFilesystem(info.root, info.canvasDirectory).then(canvasTitle).catch(() => undefined) : undefined,
      temporaryLocation(info.root),
    ]);
    return { ...info, available, ...(git ? { repository: git } : {}), ...(title ? { canvasTitle: title } : {}), ...(temporary ? { temporary } : {}) };
  }

  /** A folder that is itself a canvas (it holds canvas.json) is that canvas of the checkout, or folder, above it. */
  async function canvasFolder(folder: string): Promise<{ root: string; directory: string } | undefined> {
    if (!(await stat(join(folder, "canvas.json")).then((entry) => entry.isFile()).catch(() => false))) return undefined;
    const checkout = (await projectRepository(folder))?.checkoutRoot;
    const root = checkout && checkout !== folder ? checkout : dirname(folder);
    if (root === folder) return undefined;
    try { await assertHostedRoot(root); } catch { return undefined; }
    return { root, directory: relative(root, folder).split(sep).join("/") };
  }

  async function inspect(path: string): Promise<ProjectInspection> {
    try {
      await assertHostedRoot(path);
      const chosen = await projectRoot(path);
      const canvas = await canvasFolder(chosen);
      const root = canvas?.root ?? chosen;
      const known = recent.filter(info => info.root === root).map(info => info.canvasDirectory);
      const inspection = await inspectProjectFiles(root, canvas ? [...known, canvas.directory] : known);
      return canvas ? { ...inspection, selected: canvas.directory } : { ...inspection, projects: await nestedProjects(root) };
    } catch (error) { throw projectError(error); }
  }

  /** `touch` false keeps a known binding's place and time in the recents, for the server's own startup canvas. */
  async function openProject(path: string, directory?: string, touch = true): Promise<ProjectContext> {
    const operation = mutation.then(async () => {
      await assertHostedRoot(path);
      const canvas = directory === undefined ? await canvasFolder(await projectRoot(path)) : undefined;
      if (canvas) { path = canvas.root; directory = canvas.directory; }
      const explicitRoot = directory === undefined ? undefined : await projectRoot(path);
      const inspection = explicitRoot ? { root: explicitRoot, name: basename(explicitRoot), canvases: [] } : await inspectProjectFiles(path);
      const canvasDirectory = normalizeCanvasDirectory(directory ?? inspection.canvases.find((canvas) => canvas.exists)?.directory ?? "design");
      const files = await createCanvasFilesystem(inspection.root, canvasDirectory);
      const baseId = await canvasWorkspaceId(files);
      let id = canvasDirectory === "design" ? baseId : createHash("sha256").update(`${baseId}\0${canvasDirectory}`).digest("hex").slice(0, 24);
      const sameBinding = (info: WorkspaceInfo) => info.root === files.root && info.canvasDirectory === canvasDirectory;
      // Copied workspace-id files must never cause an already-open URL to point
      // at a different checkout. Keep the established binding's identity.
      const previous = recent.find(sameBinding);
      if (previous) id = previous.id;
      const conflicting = [...contexts.values()].map((context) => context.info).concat(recent).filter((info) => info.id === id && !sameBinding(info));
      const collision = (await Promise.all(conflicting.map((info) => stat(info.root).then((entry) => entry.isDirectory()).catch(() => false)))).some(Boolean);
      if (collision) id = createHash("sha256").update(`${baseId}\0${files.root}\0${canvasDirectory}`).digest("hex").slice(0, 24);
      const keep = !touch && previous;
      const info = await describe({ id, name: inspection.name, root: files.root, canvasDirectory, canvasRoot: files.canvasRoot, lastOpenedAt: keep ? keep.lastOpenedAt : new Date().toISOString() });
      const next = (keep ? recent.map((item) => sameBinding(item) ? info : item) : [info, ...recent.filter((item) => !sameBinding(item))]).slice(0, MAX_RECENT_PROJECTS);
      // Failed validation or persistence never leaves a partially opened recent.
      try { await saveRecent(statePath, next); }
      catch { throw new ProjectError("Unable to save recent projects in the local configuration directory.", 500); }
      const context = { info, files };
      recent = next;
      contexts.set(id, context);
      return context;
    });
    mutation = operation.catch(() => {});
    try { return await operation; }
    catch (error) { throw projectError(error); }
  }

  async function list(): Promise<WorkspaceInfo[]> {
    await mutation;
    const repositories = new Map<string, Promise<ProjectRepository | undefined>>();
    return Promise.all(recent.map(info => {
      if (!repositories.has(info.root)) repositories.set(info.root, projectRepository(info.root));
      // History listing does not open every manifest or trigger cloud downloads.
      // Canvas labels are read when the person inspects or opens that location.
      return describe(info, repositories.get(info.root), false);
    }));
  }

  // Starting the server is not working on its startup canvas, so it keeps its place in the list.
  const initial = await openProject(initialRoot, options.canvasDirectory, false);
  return {
    initial,
    inspect,
    open: openProject,
    get: (id: string) => contexts.get(id),
    list,
    /**
     * Every canvas in the repositories the recents belong to, so a canvas made in a checkout shows before anyone opens
     * it. Only local repository checkouts are scanned; a plain folder may be cloud-backed and keeps its recents alone.
     */
    async library(): Promise<ProjectLibrary> {
      const projects = await list();
      const roots = [...new Set(projects.filter((info) => info.available && info.repository && !info.temporary).map((info) => info.root))];
      const locations = await Promise.all(roots.map(async (root) => {
        const known = recent.filter((info) => info.root === root).map((info) => info.canvasDirectory);
        const inspection = await inspectProjectFiles(root, known).catch(() => undefined);
        return { root, canvases: inspection?.canvases.filter((canvas) => canvas.exists) ?? [] };
      }));
      const titles = new Map(locations.flatMap((location) => location.canvases.flatMap((canvas) =>
        canvas.title ? [[JSON.stringify([location.root, canvas.directory]), canvas.title] as const] : [])));
      return {
        projects: projects.map((info) => {
          const title = titles.get(JSON.stringify([info.root, info.canvasDirectory]));
          return title ? { ...info, canvasTitle: title } : info;
        }),
        locations,
      };
    },
    async forget(bindings: Array<{ root: string; canvasDirectory: string }>): Promise<void> {
      const keys = new Set(bindings.map(binding => JSON.stringify([resolve(binding.root), normalizeCanvasDirectory(binding.canvasDirectory)])));
      const operation = mutation.then(async () => {
        const next = recent.filter(info => !keys.has(JSON.stringify([info.root, info.canvasDirectory])));
        if (next.length === recent.length) return;
        await saveRecent(statePath, next);
        recent = next;
      });
      mutation = operation.catch(() => {});
      await operation;
    },
  };
}
