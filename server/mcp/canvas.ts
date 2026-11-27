// The canvas side of the MCP server: finds canvases in the bound workspace, summarizes and reads them, and changes
// them only through saveDesignCanvas, the editor's own save: revisions are checked, a newer file is never
// overwritten, and canvas.json is written after the files it lists. Every path goes through the canvas filesystem.
import { createHash } from "node:crypto";
import { readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  SPARK_DESIGN_CANVAS_MAX_BYTES, SparkDesignCanvasBoardSchema, SparkDesignCanvasManifestSchema, isSparkDesignCanvasFilePath,
  sparkDesignCanvasReferences, sparkDesignCanvasResourceRoots,
  type SparkDesignCanvasBoard, type SparkDesignCanvasDocument, type SparkDesignCanvasManifest,
} from "@spark-canvas/contracts";
import { createCanvasFilesystem, normalizeCanvasDirectory } from "../filesystem";
import { inspectProjectFiles } from "../projects";
import { createDesignAssetReader } from "../design-assets";
import {
  assertDesignCanvasPresentable, readDesignCanvas, saveDesignCanvas, DesignCanvasConflictError, DesignCanvasDocumentError,
} from "../src/design/canvas-document";
import { designExportFiles } from "../../web/src/workspace/design/designMediaExports";
import { designLocalAssetPaths } from "../../web/src/workspace/core/designExportAssets";
import { designObjectPage } from "../../web/src/workspace/core/designEditor";
import { readDesignDataProps } from "../../web/src/workspace/core/designTweaks";

/** A failure the agent can act on: the message says what failed, where, and what to do next. */
export class ToolError extends Error {}
/** The canvas cannot load because a file it needs does not exist. */
export class MissingFileError extends ToolError { constructor(message: string, readonly file: string) { super(message); } }
export type CanvasFilesystem = Awaited<ReturnType<typeof createCanvasFilesystem>>;
export type CanvasDocument = Awaited<ReturnType<typeof readDesignCanvas>>;
type CanvasFiles = Pick<SparkDesignCanvasDocument, "manifest" | "files">;
export interface Problem { severity: "error" | "warning"; file?: string; message: string }

/** A short content hash: what an agent read, so a write can tell whether the file changed since. */
export const revisionOf = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const own = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);

export interface Workspace {
  /** The workspace folder, symbolic links resolved. */
  root: string;
  createFilesystem: typeof createCanvasFilesystem;
  /** A path inside the workspace, relative to it with `/` separators; an absolute path must lie inside it. */
  relativePath(path: string): string;
  defaultCanvas(): Promise<string>;
  canvas(directory?: string): Promise<CanvasHandle>;
}
export interface CanvasHandle {
  workspace: Workspace;
  /** The canvas directory relative to the workspace, such as `design`. */
  directory: string;
  files: CanvasFilesystem;
  readAsset: ReturnType<typeof createDesignAssetReader>;
  /** A workspace-relative name for messages, such as `design/Main.dc.html`. */
  label(file?: string): string;
}

export async function openWorkspace(path: string, createFilesystem = createCanvasFilesystem): Promise<Workspace> {
  const given = resolve(path);
  const root = await realpath(given).catch(() => undefined);
  if (!root || !(await stat(root)).isDirectory()) throw new ToolError(`The workspace ${given} is not a folder. Pass an existing project folder with --workspace.`);
  const inside = (base: string, target: string) => {
    const rel = relative(base, target);
    return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) ? rel.split(sep).join("/") : undefined;
  };
  const workspace: Workspace = {
    root, createFilesystem,
    relativePath(target) {
      if (!isAbsolute(target)) return (sep === "\\" ? target.replace(/\\/g, "/") : target).replace(/^(?:\.\/)+/, "");
      // The workspace may have been named through a symbolic link, such as /tmp on macOS.
      const rel = inside(given, resolve(target)) ?? inside(root, resolve(target));
      if (rel === undefined) throw new ToolError(`${target} is outside the workspace ${root}. Use a path inside it.`);
      return rel;
    },
    async defaultCanvas() {
      const inspection = await inspectProjectFiles(root).catch(() => undefined);
      return inspection?.canvases.find((canvas) => canvas.exists)?.directory ?? "design";
    },
    async canvas(directory) {
      const asked = directory?.trim() ? workspace.relativePath(directory.trim()).replace(/\/+$/, "") : await workspace.defaultCanvas();
      let normalized: string;
      try { normalized = normalizeCanvasDirectory(asked); }
      catch (error) { throw new ToolError(`Cannot use "${directory}" as a canvas: ${errorText(error)} Pass a folder inside the workspace, such as design or design/project; list_canvases shows the canvases.`); }
      let files: CanvasFilesystem;
      try { files = await createFilesystem(root, normalized); }
      catch (error) { throw new ToolError(`Cannot open the canvas ${normalized}: ${errorText(error)} The server reads and writes only inside ${root}.`); }
      return {
        workspace, directory: normalized, files,
        readAsset: createDesignAssetReader(root, normalized),
        label: (file?: string) => file ? `${normalized}/${file}` : normalized,
      };
    },
  };
  return workspace;
}

/** Folders that hold a canvas, found the way the editor finds them: design/, design/project/ and design/<name>/. */
export async function listCanvases(workspace: Workspace) {
  let inspection: Awaited<ReturnType<typeof inspectProjectFiles>>;
  try { inspection = await inspectProjectFiles(workspace.root); }
  catch (error) { throw new ToolError(`Cannot look for canvases in ${workspace.root}: ${errorText(error)}`); }
  const canvases = inspection.canvases.map((canvas) => ({
    canvas: canvas.directory, exists: canvas.exists,
    ...(canvas.title ? { title: canvas.title } : {}),
    ...(canvas.summary ? { pages: canvas.summary.pages, artboards: canvas.summary.boards } : {}),
  }));
  const hints: string[] = [];
  if (!canvases.some((canvas) => canvas.exists)) hints.push("No canvas yet. create_artboard creates design/canvas.json together with the first artboard.");
  if (await stat(join(workspace.root, "canvas.json")).then((info) => info.isFile(), () => false))
    hints.push("This workspace folder holds a canvas.json itself. Start the server with --workspace set to the folder above it, so the canvas is a folder inside the workspace.");
  return { workspace: workspace.root, defaultCanvas: canvases.find((canvas) => canvas.exists)?.canvas ?? "design", canvases, ...(hints.length ? { hints } : {}) };
}

/** An artboard path as canvas.json keys it: relative to the canvas directory, `.dc.html`, no `..`, no backslash. */
export function artboardPath(canvas: CanvasHandle, file: string): string {
  let path = file.trim();
  // Requests name canvas files as `design/<file>`, relative to the canvas directory the editor binds as `design/`.
  if (path.startsWith(`${canvas.directory}/`)) path = path.slice(canvas.directory.length + 1);
  else if (path.startsWith("design/") && canvas.directory !== "design") path = path.slice("design/".length);
  if (!isSparkDesignCanvasFilePath(path))
    throw new ToolError(`"${file}" is not an artboard path. Artboards are .dc.html files named relative to the canvas directory, such as Main.dc.html or screens/Cart.dc.html, with no "..", backslash or leading "/".`);
  return path;
}

/** Wraps filesystem refusals (paths outside the workspace, symbolic link escapes) with the path that was refused. */
export async function guarded<T>(canvas: CanvasHandle, file: string, operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof ToolError || error instanceof DesignCanvasConflictError || error instanceof DesignCanvasDocumentError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") throw new ToolError(`Cannot access ${canvas.label(file)}: permission denied.`);
    if (code === "EISDIR") throw new ToolError(`${canvas.label(file)} is a folder, not a file.`);
    if (/outside the workspace|symlinks must stay|Only canvas files/i.test(errorText(error)))
      throw new ToolError(`Refused ${canvas.label(file)}: ${errorText(error)} The server reads and writes only inside the canvas folders of ${canvas.workspace.root}.`);
    throw error;
  }
}
export const readCanvasFile = (canvas: CanvasHandle, file: string) => guarded(canvas, file, () => canvas.files.read(`design/${file}`));

export function formatIssues(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
  const shown = issues.slice(0, 8).map((issue) => `${issue.path.map(String).join(".") || "(top level)"}: ${issue.message}`);
  return shown.join("; ") + (issues.length > shown.length ? `; and ${issues.length - shown.length} more` : "");
}

export interface CanvasIndex { source: string; raw: Record<string, unknown>; manifest: SparkDesignCanvasManifest; revision: string }
/** canvas.json alone, parsed and checked against the format; undefined when the canvas has none yet. */
export async function readIndex(canvas: CanvasHandle): Promise<CanvasIndex | undefined> {
  const info = await guarded(canvas, "canvas.json", async () => stat(await canvas.files.pathFor("design/canvas.json"))).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return undefined;
    throw error;
  });
  if (!info) return undefined;
  if (!info.isFile()) throw new ToolError(`${canvas.label("canvas.json")} is not a file.`);
  if (info.size > SPARK_DESIGN_CANVAS_MAX_BYTES) throw new ToolError(`${canvas.label("canvas.json")} is larger than the 128 MiB canvas limit.`);
  const source = await readCanvasFile(canvas, "canvas.json");
  if (source === undefined) return undefined;
  let raw: unknown;
  try { raw = JSON.parse(source); }
  catch (error) { throw new ToolError(`${canvas.label("canvas.json")} is not valid JSON (${errorText(error)}). Fix the file; check_canvas lists the canvas's problems.`); }
  const parsed = SparkDesignCanvasManifestSchema.safeParse(raw);
  if (!parsed.success || !raw || typeof raw !== "object" || Array.isArray(raw))
    throw new ToolError(`${canvas.label("canvas.json")} does not match the canvas format: ${parsed.success ? "expected an object" : formatIssues(parsed.error.issues)}. Fix those keys; get_canvas_guide describes the format.`);
  return { source, raw: raw as Record<string, unknown>, manifest: parsed.data as SparkDesignCanvasManifest, revision: revisionOf(source) };
}
export async function requireIndex(canvas: CanvasHandle): Promise<CanvasIndex> {
  const index = await readIndex(canvas);
  if (!index) throw new ToolError(`There is no canvas in ${canvas.label()}: ${canvas.label("canvas.json")} does not exist. create_artboard creates it with the first artboard; list_canvases shows the canvases in this workspace.`);
  return index;
}

/**
 * Everything a manifest needs, read from `known` first and from disk otherwise: its artboards, the design-system files
 * it lists, and what those refer to; a `known` entry that is undefined counts as absent. `missing` lists required files
 * that are nowhere; a link to an absent artboard is only a dead link, as in the editor. `referrers` records who needs
 * what, for messages.
 */
export async function collectFiles(canvas: CanvasHandle, manifest: SparkDesignCanvasManifest, known: Record<string, string | undefined> = {}) {
  const roots = sparkDesignCanvasResourceRoots(manifest);
  const required = new Set(roots), files: Record<string, string> = {}, seen = new Set<string>(), queue = [...roots];
  const referrers = new Map<string, Set<string>>(), links = new Map<string, Set<string>>();
  const note = (map: Map<string, Set<string>>, key: string, value: string) => { if (!map.has(key)) map.set(key, new Set()); map.get(key)!.add(value); };
  let bytes = 0;
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = own(known, file) ? known[file] : await readCanvasFile(canvas, file);
    if (source === undefined) continue;
    bytes += Buffer.byteLength(source);
    if (bytes > SPARK_DESIGN_CANVAS_MAX_BYTES) throw new ToolError(`The canvas ${canvas.label()} is larger than the 128 MiB canvas limit.`);
    files[file] = source;
    const references = sparkDesignCanvasReferences(file, source);
    for (const dependency of references.required) { required.add(dependency); note(referrers, dependency, file); }
    for (const target of references.navigation) note(links, target, file);
    queue.push(...references.required, ...references.navigation);
  }
  const missing = [...required].filter((file) => !own(files, file));
  const deadLinks = [...links].filter(([target]) => !own(files, target)).map(([target, from]) => ({ target, from: [...from] }));
  return { files, missing, referrers, deadLinks };
}

/** Explains why a canvas did not load, naming the missing file and how to restore it. */
async function explainLoad(canvas: CanvasHandle, error: unknown): Promise<unknown> {
  if (!(error instanceof DesignCanvasDocumentError)) return error;
  const message = errorText(error);
  if (/^The canvas layout is incomplete/.test(message)) {
    await requireIndex(canvas); // Throws the format problems, formatted.
    return new ToolError(`${canvas.label("canvas.json")} does not match the canvas format. Run check_canvas for details.`);
  }
  const missing = /^The artboard (.+) is not available yet\.$/.exec(message)?.[1];
  if (missing) return new MissingFileError(`The canvas ${canvas.label()} cannot load: ${missing} is listed in canvas.json or used by an artboard, but the file does not exist. Create it with create_artboard (file "${missing}"); if canvas.json lists it, update_canvas can also drop the entry. check_canvas shows every problem.`, missing);
  return new ToolError(`The canvas ${canvas.label()} cannot load: ${message}`);
}
/** The whole canvas as the editor loads it, retried while another writer is midway through a save. */
/** Reads canvas files, standing an empty file in for each of `absent`, so that a repair can load a canvas listing them. */
function readStandingIn(canvas: CanvasHandle, absent: ReadonlySet<string>) {
  if (!absent.size) return canvas.files.read;
  return async (path: string) => (await canvas.files.read(path)) ?? (path.startsWith("design/") && absent.has(path.slice("design/".length)) ? "" : undefined);
}

export async function loadDocument(canvas: CanvasHandle, absent: ReadonlySet<string> = new Set()): Promise<CanvasDocument> {
  for (let attempt = 0; ; attempt++) {
    try { return await guarded(canvas, "canvas.json", () => readDesignCanvas(readStandingIn(canvas, absent))); }
    catch (error) {
      if (error instanceof DesignCanvasConflictError && attempt < 3) { await new Promise((done) => setTimeout(done, 150)); continue; }
      throw await explainLoad(canvas, error);
    }
  }
}

/**
 * Makes a change against the latest canvas. When another writer (the open editor, another tool) saves between this
 * read and this write, saveDesignCanvas refuses before writing anything, and the change is made again on top of
 * their version. A change to the very file the caller read is refused by `apply` itself and never retried over.
 */
async function change<T>(canvas: CanvasHandle, apply: (document: CanvasDocument, absent: ReadonlySet<string>) => Promise<T>, options: { repair?: boolean } = {}): Promise<T> {
  const absent = new Set<string>();
  for (let attempt = 0; ; attempt++) {
    const document = await loadForChange(canvas, absent, options.repair === true);
    try { return await guarded(canvas, "", () => apply(document, absent)); }
    catch (error) {
      if (error instanceof DesignCanvasConflictError && attempt < 3) continue;
      if (error instanceof DesignCanvasConflictError) throw new ToolError(`The canvas ${canvas.label()} kept changing while saving. Wait until the other changes finish, then retry.`);
      if (error instanceof DesignCanvasDocumentError) throw new ToolError(`Cannot save ${canvas.label()}: ${errorText(error)}`);
      throw error;
    }
  }
}
/**
 * Loads the canvas for a change. A repair also loads a canvas whose index needs files that do not exist: they are
 * recorded in `absent`, read as empty, and the change must leave them out; they are never written.
 */
async function loadForChange(canvas: CanvasHandle, absent: Set<string>, repair: boolean): Promise<CanvasDocument> {
  for (;;) {
    try { return await loadDocument(canvas, absent); }
    catch (error) {
      if (!repair || !(error instanceof MissingFileError) || absent.has(error.file) || absent.size >= 100) throw error;
      absent.add(error.file);
    }
  }
}
function save(canvas: CanvasHandle, document: CanvasDocument, manifest: unknown, files: Record<string, string>, absent: ReadonlySet<string> = new Set()) {
  return saveDesignCanvas({ expectedRevision: document.revision, manifest, files }, {
    read: readStandingIn(canvas, absent), write: canvas.files.write, assertCurrent() {}, beforeWrite() {},
  });
}
/** The files a changed canvas consists of, or a ToolError naming the files it needs that do not exist. */
async function filesFor(canvas: CanvasHandle, manifest: SparkDesignCanvasManifest, known: Record<string, string>) {
  const { files, missing, referrers } = await collectFiles(canvas, manifest, known);
  if (missing.length) {
    const named = missing.slice(0, 5).map((file) => {
      const from = [...referrers.get(file) ?? []];
      return from.length ? `${file} (used by ${from.join(", ")})` : `${file} (listed in canvas.json)`;
    });
    throw new ToolError(`Not saved: ${named.join("; ")} ${missing.length === 1 ? "does" : "do"} not exist in ${canvas.label()}. Write stylesheets, scripts and imported artboards before the artboards that use them, and an artboard before its canvas.json entry.`);
  }
  return files;
}
function staleArtboard(canvas: CanvasHandle, file: string, revision: string, current: string): ToolError {
  return new ToolError(`${canvas.label(file)} changed since you read it (your revision ${revision}, current ${revisionOf(current)}): someone edited it on the canvas or another tool wrote it. Read it again with read_artboard, apply your change to the current source, and retry with its revision.`);
}

// ---- reading -----------------------------------------------------------------------------------------------------

const pageOf = (manifest: SparkDesignCanvasManifest, item: { page?: string }) => designObjectPage(manifest, item);
function noteSummary(id: string, note: Record<string, unknown>) {
  const kind = typeof note.kind === "string" ? note.kind : "sticky";
  const text = typeof note.text === "string" ? note.text.replace(/\s+/g, " ").trim() : "";
  return {
    id, kind,
    ...Object.fromEntries(["page", "x", "y", "w", "h", "maxW", "maxH", "color", "fill", "size"].filter((key) => note[key] !== undefined).map((key) => [key, note[key]])),
    ...(text ? { text: text.length > 160 ? `${text.slice(0, 159)}…` : text } : {}),
  };
}

/** The index as an agent needs it: pages, artboards with their frames, notes in short, design systems, revision. */
export async function getCanvas(canvas: CanvasHandle, page?: string) {
  const index = await requireIndex(canvas), { manifest, raw } = index;
  if (page !== undefined && !manifest.pages.some((item) => item.id === page))
    throw new ToolError(`Page "${page}" does not exist in ${canvas.label()}. Its pages are: ${manifest.pages.map((item) => `${item.id} (${item.name})`).join(", ")}.`);
  const rawNotes = raw.notes && typeof raw.notes === "object" && !Array.isArray(raw.notes) ? raw.notes as Record<string, Record<string, unknown>> : {};
  const notePage = (id: string) => pageOf(manifest, manifest.notes[id] ?? (typeof rawNotes[id]?.page === "string" ? { page: rawNotes[id].page as string } : {}));
  const pages = manifest.pages.map((item) => {
    const boards = manifest.order.map((file) => manifest.boards[file]).filter((board) => pageOf(manifest, board) === item.id);
    const left = Math.min(...boards.map((board) => board.x)), top = Math.min(...boards.map((board) => board.y));
    return {
      id: item.id, name: item.name, ...(item.adopted === true ? { adopted: true } : {}),
      artboards: boards.length, notes: Object.keys(rawNotes).filter((id) => notePage(id) === item.id).length,
      ...(boards.length ? { bounds: { x: left, y: top, w: Math.max(...boards.map((board) => board.x + board.w)) - left, h: Math.max(...boards.map((board) => board.y + board.h)) - top } } : {}),
    };
  });
  const shown = (itemPage: string) => page === undefined || itemPage === page;
  const artboards = manifest.order.filter((file) => shown(pageOf(manifest, manifest.boards[file]))).map((file) => {
    const { props: _props, x, y, w, h, title, page: _page, ...rest } = manifest.boards[file];
    return { file, ...(title ? { title } : {}), page: pageOf(manifest, manifest.boards[file]), x, y, w, h, ...rest };
  });
  const notes = Object.entries(rawNotes).filter(([id]) => shown(notePage(id))).map(([id, note]) => noteSummary(id, { ...note, page: notePage(id) }));
  const systems = Array.isArray(raw.designSystems) ? raw.designSystems.filter((system): system is Record<string, unknown> => !!system && typeof system === "object").map((system) => ({
    ...(typeof system.title === "string" ? { title: system.title } : {}), ...(typeof system.namespace === "string" ? { namespace: system.namespace } : {}),
    version: system.version ?? null, files: Array.isArray(system.files) ? system.files.length : 0,
  })) : [];
  return {
    canvas: canvas.directory, title: manifest.title, revision: index.revision,
    ...(raw.launch && typeof raw.launch === "object" ? { launch: raw.launch } : {}),
    pages, ...(!Array.isArray(raw.pages) || raw.pages.length === 0 ? { implicitPage: true } : {}),
    artboards, notes: notes.slice(0, 200), ...(notes.length > 200 ? { notesOmitted: notes.length - 200 } : {}),
    designSystems: systems,
  };
}

/** One artboard's source, whole or a line range of it, with its frame and revision. */
export async function readArtboard(canvas: CanvasHandle, input: { file: string; offset?: number; limit?: number }) {
  const file = artboardPath(canvas, input.file);
  const source = await readCanvasFile(canvas, file);
  if (source === undefined) throw new ToolError(`There is no artboard ${canvas.label(file)}. get_canvas lists the canvas's artboards.`);
  const index = await readIndex(canvas).catch(() => undefined);
  const board = index?.manifest.boards[file];
  const lines = source.split("\n"), first = input.offset ?? 1;
  if (first > lines.length) throw new ToolError(`offset ${first} is past the end of ${canvas.label(file)}, which has ${lines.length} lines.`);
  let last = Math.min(lines.length, input.limit ? first + input.limit - 1 : lines.length), bytes = 0;
  // One answer stays readable; a larger file is read in line ranges.
  for (let line = first; line <= last; line++) { bytes += Buffer.byteLength(lines[line - 1]!) + 1; if (bytes > 256 * 1024 && line > first) { last = line - 1; break; } }
  const whole = first === 1 && last === lines.length;
  return {
    meta: {
      file, ...(board?.title ? { title: board.title } : {}),
      ...(board ? { page: pageOf(index!.manifest, board), frame: { x: board.x, y: board.y, w: board.w, h: board.h }, ...(board.expand ? { expand: board.expand } : {}) } : { listed: false }),
      revision: revisionOf(source), lines: lines.length,
      ...(whole ? {} : { range: { from: first, to: last }, ...(last < lines.length ? { next: `Call read_artboard again with offset ${last + 1} for the rest.` } : {}) }),
    },
    source: whole ? source : lines.slice(first - 1, last).join("\n"),
  };
}

// ---- checking ----------------------------------------------------------------------------------------------------

export function previewSize(source: string) {
  const value = readDesignDataProps(source)?.$preview as Record<string, unknown> | undefined;
  return value && typeof value === "object" && typeof value.width === "number" && typeof value.height === "number" ? { width: value.width, height: value.height } : undefined;
}
const googleFonts = /^https:\/\/fonts\.(?:googleapis|gstatic)\.com(?:\/|$)/i;
/** The format rules an artboard can break silently, checked without running it. */
export function lintArtboard(file: string, source: string, board?: SparkDesignCanvasBoard): Problem[] {
  const problems: Problem[] = [];
  const warn = (message: string) => problems.push({ severity: "warning", file, message });
  if (!/<x-dc(?:\s|>)/i.test(source) || !/<\/x-dc\s*>/i.test(source)) problems.push({ severity: "error", file, message: "has no complete <x-dc> … </x-dc> template, so the canvas can neither render nor edit it. Put the artboard's content inside <x-dc>." });
  if (!/<script\b[^>]*\bsrc\s*=\s*["'][^"']*support\.js["']/i.test(source)) warn(`has no <script src="./support.js"></script> line in <head>. Keep that exact line: the canvas file format identifies an artboard by it.`);
  if (!/<script\b[^>]*\bdata-dc-script\b/i.test(source)) warn(`has no <script type="text/x-dc" data-dc-script> logic block after </x-dc>. Add one, even if renderVals() returns {}.`);
  const size = previewSize(source);
  if (board && size && (Math.abs(size.width - board.w) > 1 || Math.abs(size.height - board.h) > 1))
    warn(`declares $preview ${size.width}×${size.height}, but its frame is ${board.w}×${board.h}. Make them equal: change $preview, or the frame's w and h with update_canvas.`);
  const template = /<x-dc(?:\s[^>]*)?>([\s\S]*)<\/x-dc\s*>/i.exec(source)?.[1] ?? "";
  if (/<(?:iframe|object|embed)\b/i.test(template)) warn("uses <iframe>, <object> or <embed>, which artboards do not run. Leave them out.");
  const remote = new Set<string>();
  for (const match of source.matchAll(/<(?:img|script|video|audio|source|link|image|use)\b[^>]*?\b(?:src|href|poster)\s*=\s*["'](https?:\/\/[^"']+)["']|url\(\s*["']?(https?:\/\/[^)"'\s]+)/gi)) {
    const url = match[1] ?? match[2]!;
    if (!googleFonts.test(url)) remote.add(url);
  }
  if (remote.size) warn(`loads ${[...remote].slice(0, 3).join(", ")}${remote.size > 3 ? ` and ${remote.size - 3} more` : ""} from the network. Artboards may link only a Google Fonts css2 stylesheet; put images and other files under assets/.`);
  return problems;
}
/** Script syntax, compiled as the save path's presentability check compiles it, for one artboard and what it needs. */
export function scriptProblems(document: CanvasFiles, file: string): Problem[] {
  const files = designExportFiles(document.files, file);
  const board = document.manifest.boards[file] ?? { x: 0, y: 0, w: 100, h: 100 };
  const manifest = { ...document.manifest, boards: { [file]: { ...board, hidden: false } }, order: [file], notes: {}, launch: { view: "canvas" as const }, designSystems: [] };
  try { assertDesignCanvasPresentable({ manifest, files, revision: "" }); return []; }
  catch (error) {
    // Schema and template problems are reported by the index check and lintArtboard; only scripts are left here.
    if (!(error instanceof DesignCanvasDocumentError) || /needs a complete <x-dc>/.test(error.message)) return [];
    const source = Object.keys(files).sort((a, b) => b.length - a.length).find((name) => error.message.startsWith(`${name} `)) ?? file;
    return [{ severity: "error", file: source, message: error.message.startsWith(`${source} `) ? error.message.slice(source.length + 1) : error.message }];
  }
}
const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function overlapProblems(manifest: SparkDesignCanvasManifest, only?: Set<string>): Problem[] {
  const problems: Problem[] = [], visible = manifest.order.filter((file) => !manifest.boards[file].hidden);
  for (let a = 0; a < visible.length; a++) for (let b = a + 1; b < visible.length; b++) {
    // A frame that just changed is the subject of the warning.
    const [one, two] = only?.has(visible[b]!) && !only.has(visible[a]!) ? [visible[b]!, visible[a]!] : [visible[a]!, visible[b]!];
    const first = manifest.boards[one], second = manifest.boards[two];
    if ((!only || only.has(one) || only.has(two)) && pageOf(manifest, first) === pageOf(manifest, second) && overlaps(first, second))
      problems.push({ severity: "warning", file: one, message: `overlaps ${two} on page ${pageOf(manifest, first)}. Move one of them (update_canvas); leave 80 px between frames in a row and 120 px between rows.` });
  }
  return problems;
}

/** `.dc.html` files under the canvas directory, outside `ds/`, `assets/` and hidden folders; bounded. */
async function artboardFilesOnDisk(canvas: CanvasHandle): Promise<string[]> {
  const found: string[] = [];
  let visited = 0;
  async function walk(directory: string, depth: number) {
    if (depth > 6 || visited > 5000) return;
    // The canvas directory itself was authorized when the canvas filesystem was created; folders below it are
    // authorized one by one, so a symbolic link out of the canvas is skipped.
    const entries = directory ? await guarded(canvas, directory, () => canvas.files.list(`design/${directory}`)).catch(() => []) : await readdir(canvas.files.canvasRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (++visited > 5000) return;
      const path = directory ? `${directory}/${entry.name}` : entry.name;
      if (entry.isDirectory() && !entry.name.startsWith(".") && !(depth === 0 && ["ds", "assets", "node_modules"].includes(entry.name))) await walk(path, depth + 1);
      else if (entry.isFile() && entry.name.endsWith(".dc.html") && isSparkDesignCanvasFilePath(path)) found.push(path);
    }
  }
  await walk("", 0);
  return found.sort();
}

/** Every problem that can be found without rendering, and the canvas to render when it loads. */
export async function checkCanvasFiles(canvas: CanvasHandle): Promise<{ problems: Problem[]; document?: CanvasFiles }> {
  const problems: Problem[] = [];
  let index: CanvasIndex | undefined;
  try { index = await readIndex(canvas); }
  catch (error) {
    if (!(error instanceof ToolError)) throw error;
    problems.push({ severity: "error", file: "canvas.json", message: error.message });
    return { problems };
  }
  if (!index) { problems.push({ severity: "error", file: "canvas.json", message: `does not exist, so ${canvas.label()} is not a canvas yet. create_artboard creates it with the first artboard.` }); return { problems }; }
  const { manifest } = index;
  const { files, missing, referrers, deadLinks } = await collectFiles(canvas, manifest);
  for (const file of missing) {
    const from = [...referrers.get(file) ?? []];
    problems.push({ severity: "error", file, message: from.length ? `does not exist, but ${from.join(", ")} ${from.length === 1 ? "uses" : "use"} it, so the canvas cannot load. Create it, or remove the reference.` : `is listed in canvas.json but does not exist, so the canvas cannot load. Create it with create_artboard, or drop it with update_canvas: set boards["${file}"] to null and leave it out of order.` });
  }
  for (const link of deadLinks) problems.push({ severity: "warning", file: link.from[0], message: `links to ${link.target}, which does not exist, so Play goes nowhere${link.from.length > 1 ? ` (also linked from ${link.from.slice(1).join(", ")})` : ""}. Fix the href or create the artboard.` });
  for (const [file, source] of Object.entries(files)) {
    if (!file.endsWith(".dc.html")) continue;
    problems.push(...lintArtboard(file, source, manifest.boards[file]));
    for (const asset of designLocalAssetPaths({ [file]: source })) {
      const present = await guarded(canvas, asset, async () => stat(await canvas.files.pathFor(`design/${asset}`))).then((info) => info.isFile(), () => false);
      if (!present) problems.push({ severity: "warning", file, message: `uses ${asset}, which does not exist, so it shows as missing. Add the file under assets/ or fix the reference.` });
    }
  }
  const listed = new Set(Object.keys(manifest.boards));
  for (const file of await artboardFilesOnDisk(canvas)) {
    if (listed.has(file)) continue;
    problems.push({ severity: "warning", file, message: own(files, file)
      ? "is used by another artboard but has no entry in canvas.json. The format lists every .dc.html, components included: give it a frame the size of its $preview (update_canvas)."
      : "is not listed in canvas.json, so Spark Canvas does not show it, although other editors of the format show every .dc.html. List it with update_canvas, or delete it." });
  }
  problems.push(...overlapProblems(manifest));
  if (missing.length) return { problems };
  const document = { manifest, files }, reported = new Set<string>();
  for (const file of Object.keys(files).filter((name) => name.endsWith(".dc.html")))
    for (const problem of scriptProblems(document, file)) if (!reported.has(problem.message)) { reported.add(problem.message); problems.push(problem); }
  return { problems, document };
}

// ---- writing -----------------------------------------------------------------------------------------------------

/**
 * Where a new frame goes when the caller gives no position: right of the row that holds the page's newest artboard,
 * 80 px from it, unless that would touch another frame or note; otherwise at the start of a new row 120 px below
 * everything on the page.
 */
export function placeFrame(manifest: SparkDesignCanvasManifest, page: string, size: { w: number; h: number }) {
  const onPage = (item: { page?: string }) => pageOf(manifest, item) === page;
  const boards = manifest.order.map((file) => manifest.boards[file]).filter(onPage);
  const notes = Object.values(manifest.notes).filter(onPage).map((note) => ({ x: note.x, y: note.y, w: note.w, h: note.h ?? note.maxH ?? (note.type === "title" ? 96 : note.w * 4 / 3) }));
  const boxes = [...boards, ...notes];
  if (!boxes.length) return { x: 0, y: 0 };
  const clear = (point: { x: number; y: number }) => !boxes.some((box) => point.x < box.x + box.w + 80 && box.x < point.x + size.w + 80 && point.y < box.y + box.h + 120 && box.y < point.y + size.h + 120);
  const last = boards.at(-1);
  if (last) {
    const row = boards.filter((board) => board.y < last.y + last.h && last.y < board.y + board.h);
    const beside = { x: Math.max(...row.map((board) => board.x + board.w)) + 80, y: last.y };
    if (clear(beside)) return beside;
  }
  return { x: Math.min(...(boards.length ? boards : boxes).map((box) => box.x)), y: Math.max(...boxes.map((box) => box.y + box.h)) + 120 };
}

export interface FrameInput {
  title?: string; page?: string; x?: number; y?: number; width?: number; height?: number;
  expand?: "fill"; interactive?: boolean; print?: "flow"; paper?: "letter" | "a4";
}
/** Adds an artboard: its file first, then its canvas.json entry; the canvas itself when it has none yet. */
export async function createArtboard(canvas: CanvasHandle, input: FrameInput & { file: string; html: string; canvasTitle?: string }) {
  const file = artboardPath(canvas, input.file);
  if (!input.html.trim()) throw new ToolError("html is empty. Pass the artboard's complete source.");
  const created = (board: SparkDesignCanvasBoard, document: CanvasFiles) => ({
    file, page: pageOf(document.manifest, board), frame: { x: board.x, y: board.y, w: board.w, h: board.h }, revision: revisionOf(input.html),
    problems: [...lintArtboard(file, input.html, board), ...scriptProblems(document, file), ...overlapProblems(document.manifest, new Set([file]))],
  });
  const attempt = () => change(canvas, async (document) => {
    if (own(document.manifest.boards, file)) {
      if (document.files[file] === input.html) return created(document.manifest.boards[file], document);
      throw new ToolError(`${canvas.label(file)} is already on the canvas. Change it with edit_artboard or write_artboard, or choose another file name.`);
    }
    const existing = own(document.files, file) ? document.files[file] : await readCanvasFile(canvas, file);
    if (existing !== undefined && existing !== input.html)
      throw new ToolError(`${canvas.label(file)} already exists but has no entry in canvas.json. To keep it, list it with update_canvas; to replace it, delete it first or choose another name.`);
    const pages = document.manifest.pages;
    if (input.page !== undefined && !pages.some((page) => page.id === input.page))
      throw new ToolError(`Page "${input.page}" does not exist in ${canvas.label()}. Its pages are: ${pages.map((page) => `${page.id} (${page.name})`).join(", ")}. Add a page with update_canvas first.`);
    const page = input.page ?? pages[0]!.id;
    const size = previewSize(input.html);
    const w = input.width ?? size?.width, h = input.height ?? size?.height;
    if (w === undefined || h === undefined) throw new ToolError(`Give the frame's width and height, or declare "$preview": {"width": …, "height": …} in the artboard's data-props.`);
    const placed = input.x === undefined || input.y === undefined ? placeFrame(document.manifest, page, { w, h }) : undefined;
    const rawPages = document.manifestSource ? (JSON.parse(document.manifestSource) as { pages?: unknown }).pages : undefined;
    // A canvas with pages of its own names each artboard's page; one with the single implicit page names none.
    const namedPages = Array.isArray(rawPages) && rawPages.length > 0;
    const board: SparkDesignCanvasBoard = {
      x: input.x ?? placed!.x, y: input.y ?? placed!.y, w, h, ...(input.title ? { title: input.title } : {}), ...(namedPages || page !== pages[0]!.id ? { page } : {}),
      ...(input.expand ? { expand: input.expand } : {}), ...(input.interactive ? { is_interactive: true } : {}),
      ...(input.print ? { print: input.print, paper: input.paper ?? "letter" } : input.paper ? { paper: input.paper } : {}),
    };
    const manifest = {
      ...document.manifest, ...(document.exists ? {} : { title: input.canvasTitle?.trim() || "Untitled design" }),
      boards: { ...document.manifest.boards, [file]: board }, order: [...document.manifest.order, file],
    };
    const files = await filesFor(canvas, manifest, { ...document.files, [file]: input.html });
    await save(canvas, document, manifest, files);
    return created(board, { manifest, files });
  });
  try { return await attempt(); }
  catch (error) {
    // An index that already needs this very file keeps the canvas from loading until the file exists: write it, then
    // finish with the entry when canvas.json does not list it yet.
    if (!(error instanceof MissingFileError) || error.file !== file || await readCanvasFile(canvas, file) !== undefined) throw error;
    await guarded(canvas, file, () => canvas.files.write(`design/${file}`, input.html));
    return attempt();
  }
}

/** Replaces an artboard's source, provided it is still the revision the caller read. */
export async function writeArtboard(canvas: CanvasHandle, input: { file: string; revision: string; html?: string; edits?: { old_text: string; new_text: string }[] }) {
  const file = artboardPath(canvas, input.file);
  const written = (source: string, document: CanvasFiles, changed: number[]) => ({
    file, revision: revisionOf(source), ...(changed.length ? { changedLines: changed } : {}),
    problems: [...lintArtboard(file, source, document.manifest.boards[file]), ...scriptProblems(document, file)],
  });
  return change(canvas, async (document) => {
    const current = own(document.files, file) ? document.files[file] : undefined;
    if (current === undefined) {
      const onDisk = await readCanvasFile(canvas, file);
      throw new ToolError(onDisk === undefined
        ? `There is no artboard ${canvas.label(file)}. Create it with create_artboard; get_canvas lists the existing ones.`
        : `${canvas.label(file)} exists but is not part of the canvas: canvas.json does not list it and no artboard uses it. List it with update_canvas first.`);
    }
    if (revisionOf(current) !== input.revision) {
      // A retried request whose first attempt was saved.
      if (input.html !== undefined && current === input.html) return written(current, document, []);
      throw staleArtboard(canvas, file, input.revision, current);
    }
    const { html, changed } = input.edits ? applyEdits(canvas, file, current, input.edits) : { html: input.html ?? "", changed: [] };
    if (!html.trim()) throw new ToolError("The new source is empty. Use delete_artboard to remove an artboard.");
    if (html === current) return written(current, document, changed);
    const files = await filesFor(canvas, document.manifest, { ...document.files, [file]: html });
    await save(canvas, document, document.manifest, files);
    return written(html, { manifest: document.manifest, files }, changed);
  });
}
function applyEdits(canvas: CanvasHandle, file: string, source: string, edits: { old_text: string; new_text: string }[]) {
  let html = source;
  const changed: number[] = [];
  edits.forEach((edit, index) => {
    const label = edits.length > 1 ? `Edit ${index + 1}` : "The edit";
    if (!edit.old_text) throw new ToolError(`${label} has an empty old_text. Quote the exact text to replace.`);
    const at = html.indexOf(edit.old_text);
    if (at < 0) throw new ToolError(`${label}: old_text was not found in ${canvas.label(file)}. Copy it exactly from the current source (read_artboard), whitespace included. Nothing was changed.`);
    if (html.indexOf(edit.old_text, at + 1) >= 0) throw new ToolError(`${label}: old_text occurs more than once in ${canvas.label(file)}. Include more of the surrounding text so that it matches one place. Nothing was changed.`);
    html = html.slice(0, at) + edit.new_text + html.slice(at + edit.old_text.length);
    changed.push(html.slice(0, at).split("\n").length);
  });
  return { html, changed: [...new Set(changed)].sort((a, b) => a - b) };
}

const PROTECTED = ["v", "createdOnFiles", "convertedFrom", "designSystems", "attachments"];
function mergePatch(target: unknown, patch: unknown): unknown {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const result: Record<string, unknown> = target && typeof target === "object" && !Array.isArray(target) ? { ...target as Record<string, unknown> } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") throw new ToolError(`The patch uses the key "${key}", which canvas.json never contains.`);
    if (value === null) delete result[key];
    else result[key] = mergePatch(result[key], value);
  }
  return result;
}
/** Applies a JSON merge patch to canvas.json as it is on disk, provided it is still the revision the caller read. */
export async function updateCanvas(canvas: CanvasHandle, input: { revision: string; patch: Record<string, unknown> }) {
  const touched = PROTECTED.filter((key) => own(input.patch, key));
  if (touched.length)
    throw new ToolError(`The patch changes ${touched.join(", ")}, which update_canvas leaves alone: designSystems is written when a design system is installed (the design-system skill's tool), and v, createdOnFiles, convertedFrom and attachments stay as they are. Remove ${touched.length === 1 ? "that key" : "those keys"} from the patch.`);
  return change(canvas, async (document, absent) => {
    if (!document.exists || document.manifestSource === undefined) throw new ToolError(`There is no canvas in ${canvas.label()} yet. create_artboard creates canvas.json with the first artboard.`);
    const current = revisionOf(document.manifestSource), source = JSON.parse(document.manifestSource) as Record<string, unknown>;
    const next = mergePatch(source, input.patch) as Record<string, unknown>;
    if (current !== input.revision) {
      // A merge patch applies once: a retried request whose first attempt was saved finds nothing left to change.
      if (isDeepStrictEqual(next, source)) return { revision: current, changed: false, problems: [] as Problem[] };
      throw new ToolError(`${canvas.label("canvas.json")} changed since you read it (your revision ${input.revision}, current ${current}). Read it again with get_canvas, rebuild your patch against it, and retry with the new revision.`);
    }
    // The format's reader moves an item on an unknown page to the first page; a patch saying so is a mistake to report.
    const pageIds = new Set(Array.isArray(next.pages) && next.pages.length ? next.pages.map((page: { id?: unknown }) => page?.id) : ["page-1"]);
    const misplaced = (["boards", "notes"] as const).flatMap((key) => Object.entries(next[key] && typeof next[key] === "object" ? next[key] as Record<string, { page?: unknown }> : {})
      .filter(([, item]) => item && typeof item === "object" && item.page !== undefined && !pageIds.has(item.page)).map(([id, item]) => `${key}.${id}.page "${String(item.page)}"`));
    const launch = next.launch as { page?: unknown } | undefined;
    if (launch && typeof launch === "object" && launch.page !== undefined && !pageIds.has(launch.page)) misplaced.push(`launch.page "${String(launch.page)}"`);
    if (misplaced.length) throw new ToolError(`The patch puts things on pages that do not exist: ${misplaced.slice(0, 5).join(", ")}. The pages are ${[...pageIds].join(", ")}; add a page to pages first. Nothing was saved.`);
    // The reader also replaces a frame it cannot use with a default one; the frames a patch touches must be valid.
    const patched = input.patch.boards && typeof input.patch.boards === "object" ? Object.entries(input.patch.boards as Record<string, unknown>).filter(([, value]) => value !== null).map(([file]) => file) : [];
    const boards = (next.boards && typeof next.boards === "object" ? next.boards : {}) as Record<string, unknown>;
    const issues = patched.flatMap((file) => { const result = SparkDesignCanvasBoardSchema.safeParse(boards[file]); return result.success ? [] : result.error.issues.map((issue) => ({ ...issue, path: ["boards", file, ...issue.path] })); });
    if (input.patch.title !== undefined && typeof next.title !== "string") issues.push({ path: ["title"], message: "Expected a string" } as (typeof issues)[number]);
    const focused = next.launch as { view?: unknown; file?: unknown } | undefined;
    if (focused?.view === "focused" && !(typeof focused.file === "string" && own(boards, focused.file))) issues.push({ path: ["launch", "file"], message: "Expected an artboard listed in boards" } as (typeof issues)[number]);
    const parsed = SparkDesignCanvasManifestSchema.safeParse(next);
    if (!parsed.success) issues.push(...parsed.error.issues);
    if (issues.length || !parsed.success) throw new ToolError(`The patched canvas.json does not match the canvas format: ${formatIssues(issues)}. Nothing was saved.`);
    const manifest = parsed.data as SparkDesignCanvasManifest;
    // A canvas that lists files which do not exist can be repaired here, but only by taking them out.
    const kept = [...absent].filter((file) => own(manifest.boards, file));
    if (kept.length) throw new ToolError(`${canvas.label("canvas.json")} still lists ${kept.join(", ")}, which ${kept.length === 1 ? "does" : "do"} not exist. To drop ${kept.length === 1 ? "it" : "them"}, set boards["${kept[0]}"] to null and leave ${kept.length === 1 ? "it" : "them"} out of order in the same patch, or create ${kept.length === 1 ? "it" : "them"} with create_artboard. Nothing was saved.`);
    const known = Object.fromEntries(Object.entries(document.files).filter(([file]) => !absent.has(file)));
    const files = await filesFor(canvas, manifest, known);
    await save(canvas, document, next, files, absent);
    const saved = await readCanvasFile(canvas, "canvas.json");
    return { revision: saved === undefined ? current : revisionOf(saved), changed: saved !== document.manifestSource, problems: overlapProblems(manifest, new Set(patched)) };
  }, { repair: true });
}

/** Removes an artboard: its canvas.json entry first, so the index never names a missing file, then the file. */
export async function deleteArtboard(canvas: CanvasHandle, input: { file: string; revision: string }) {
  const file = artboardPath(canvas, input.file);
  const outcome = await change(canvas, async (document) => {
    const listed = own(document.manifest.boards, file), current = own(document.files, file) ? document.files[file] : await readCanvasFile(canvas, file);
    if (!listed && current === undefined) throw new ToolError(`There is no artboard ${canvas.label(file)}. get_canvas lists the canvas's artboards.`);
    if (current !== undefined && revisionOf(current) !== input.revision) throw staleArtboard(canvas, file, input.revision, current);
    const importers = Object.entries(document.files).filter(([other, source]) => other !== file && sparkDesignCanvasReferences(other, source).required.includes(file)).map(([other]) => other);
    if (importers.length) throw new ToolError(`${canvas.label(file)} is used by ${importers.join(", ")}. Remove it from ${importers.length === 1 ? "that file" : "those files"} first, then delete it.`);
    const { [file]: _removed, ...boards } = document.manifest.boards;
    const launch = document.manifest.launch?.view === "focused" && document.manifest.launch.file === file ? { view: "canvas" as const } : document.manifest.launch;
    const manifest = { ...document.manifest, boards, order: document.manifest.order.filter((item) => item !== file), ...(launch ? { launch } : {}) };
    // What stays: everything still reachable without the artboard; links to it become dead links.
    const { files } = await collectFiles(canvas, manifest, { ...document.files, [file]: undefined });
    if (listed) await save(canvas, document, manifest, files);
    return { current, linkedFrom: Object.keys(files).filter((other) => sparkDesignCanvasReferences(other, files[other]!).navigation.includes(file)) };
  });
  // The file goes only if it is still what the caller read.
  if (outcome.current !== undefined) {
    if (await readCanvasFile(canvas, file) !== outcome.current)
      throw new ToolError(`${canvas.label(file)} left canvas.json, but the file changed on disk before it could be deleted, so it was kept. Read it and decide whether to delete it.`);
    await guarded(canvas, file, () => canvas.files.remove(`design/${file}`));
  }
  const { linkedFrom } = outcome;
  return {
    file, deleted: true,
    problems: linkedFrom.length ? [{ severity: "warning" as const, file: linkedFrom[0], message: `links to ${file}, which no longer exists, so Play goes nowhere${linkedFrom.length > 1 ? ` (also ${linkedFrom.slice(1).join(", ")})` : ""}. Update those links.` }] : [],
  };
}
