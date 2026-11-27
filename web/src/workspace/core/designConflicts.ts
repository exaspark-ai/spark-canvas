import { mergeSparkDesignManifest, sparkDesignCanvasDependencies, sparkDesignCanvasResourceRoots, type SparkDesignCanvasDocument, type SparkDesignCanvasBoard, type SparkDesignCanvasPage } from "@spark-canvas/contracts";
import { sameDesignValue } from "./designHistory";

export interface DesignResourceConflict {
  id: string;
  path: string[];
  before: unknown;
  remote: unknown;
  board?: { file: string; local: DesignBoardVersion; remote: DesignBoardVersion; restoredPage?: string };
  orphan?: boolean;
}
interface DesignBoardVersion { board?: SparkDesignCanvasBoard; page?: SparkDesignCanvasPage; files: Record<string, string>; index: number }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export const designResourceKey = (path: readonly string[]) => JSON.stringify(path);
export function designResourceValue(value: unknown, path: readonly string[]): unknown {
  for (const key of path) value = Array.isArray(value) ? value.find(item => record(item) && item.id === key) : record(value) ? value[key] : undefined;
  return value;
}
/** Immutable resource update; keys are source names, never evaluated paths. */
export function setDesignResource<T>(value: T, path: readonly string[], next: unknown): T {
  if (!path.length) return next as T;
  const [key, ...rest] = path;
  if (Array.isArray(value)) {
    const index = value.findIndex(item => record(item) && item.id === key);
    const changed = setDesignResource(index >= 0 ? value[index] : undefined, rest, next);
    const result = [...value];
    if (index >= 0) changed === undefined ? result.splice(index, 1) : result.splice(index, 1, changed);
    else if (changed !== undefined) result.push(changed);
    return result as T;
  }
  const result: Record<string, unknown> = { ...(record(value) ? value : {}) };
  const changed = setDesignResource(result[key!], rest, next);
  if (changed === undefined) delete result[key!];
  else Object.defineProperty(result, key!, { value: changed, enumerable: true, configurable: true, writable: true });
  return result as T;
}

function sourceClosure(files: Record<string, string>, roots: string[]): Record<string, string> {
  const result: Record<string, string> = {}, visited = new Set<string>(), queue = [...roots];
  while (queue.length) {
    const file = queue.shift()!; if (visited.has(file)) continue; visited.add(file);
    const source = files[file]; if (source === undefined) continue;
    Object.defineProperty(result, file, { value: source, enumerable: true, configurable: true, writable: true });
    queue.push(...sparkDesignCanvasDependencies(file, source));
  }
  return result;
}
function boardVersion(document: SparkDesignCanvasDocument, file: string): DesignBoardVersion {
  const board = document.manifest.boards[file];
  return { ...(board ? { board, page: document.manifest.pages.find(page => page.id === (board.page ?? document.manifest.pages[0]?.id)) } : {}),
    index: document.manifest.order.indexOf(file), files: board ? sourceClosure(document.files, [file]) : {} };
}
/** Structural deletion conflicts are one choice: frame, source closure, page and
 * order travel together so neither option can leave an unrenderable artboard. */
function applyBoardVersion(document: SparkDesignCanvasDocument, file: string, version: DesignBoardVersion): SparkDesignCanvasDocument {
  const boards = { ...document.manifest.boards }, pages = [...document.manifest.pages], order = document.manifest.order.filter(id => id !== file);
  if (version.board) {
    boards[file] = version.board;
    order.splice(version.index < 0 ? order.length : Math.min(version.index, order.length), 0, file);
    if (version.page && !pages.some(page => page.id === version.page!.id)) pages.push(version.page);
  } else delete boards[file];
  const manifest = { ...document.manifest, boards, pages, order };
  if (manifest.launch?.view === "focused" && !boards[manifest.launch.file]) manifest.launch = { view: "canvas", page: pages[0]?.id };
  // Dependencies can be shared with other boards and have already been merged
  // per file. Restore only missing dependencies; the board source itself belongs
  // to this structural choice.
  const files = { ...version.files, ...document.files };
  if (version.files[file] !== undefined) files[file] = version.files[file]!;
  return { ...document, manifest, files };
}
function tidyDocument(document: SparkDesignCanvasDocument, restoredPages: string[] = []): SparkDesignCanvasDocument {
  const usedPages = new Set([...Object.values(document.manifest.boards), ...Object.values(document.manifest.notes)].map(item => item.page ?? document.manifest.pages[0]?.id));
  const pages = document.manifest.pages.filter(page => !restoredPages.includes(page.id) || usedPages.has(page.id));
  const manifest = { ...document.manifest, pages };
  const launchPage = manifest.launch?.view === "canvas" ? manifest.launch.page : undefined;
  if (launchPage && !pages.some(page => page.id === launchPage)) manifest.launch = { view: "canvas", page: pages[0]?.id };
  return { ...document, manifest, files: sourceClosure(document.files, sparkDesignCanvasResourceRoots(manifest)) };
}

export function resolveDesignResourceConflict(document: SparkDesignCanvasDocument, conflict: DesignResourceConflict, choice: "mine" | "theirs"): SparkDesignCanvasDocument {
  if (conflict.board) return tidyDocument(applyBoardVersion(document, conflict.board.file, choice === "mine" ? conflict.board.local : conflict.board.remote), choice === "theirs" && conflict.board.restoredPage ? [conflict.board.restoredPage] : []);
  return choice === "theirs" ? tidyDocument(setDesignResource(document, conflict.path, conflict.remote)) : document;
}

/** Source conflicts are local to a file. Unrelated published changes still arrive.
 * Existing unresolved choices remain unresolved across refreshes and recovery. */
export function reconcileDesignDocuments(base: SparkDesignCanvasDocument, local: SparkDesignCanvasDocument, remote: SparkDesignCanvasDocument, previous: readonly DesignResourceConflict[] = []): { document: SparkDesignCanvasDocument; conflicts: DesignResourceConflict[] } {
  const conflicts: DesignResourceConflict[] = [];
  const prior = new Map(previous.map(conflict => [conflict.id, conflict]));
  function merge(before: unknown, mine: unknown, theirs: unknown, path: string[]): unknown {
    const id = designResourceKey(path), pending = prior.get(id);
    if (sameDesignValue(mine, theirs)) return mine;
    if (pending) { conflicts.push({ ...pending, remote: pending.orphan && theirs === undefined ? pending.remote : theirs }); return mine; }
    if (sameDesignValue(mine, before)) return theirs;
    if (sameDesignValue(theirs, before)) return mine;
    if (record(before) && record(mine) && record(theirs)) {
      let result: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(before), ...Object.keys(mine), ...Object.keys(theirs)])) {
        result = setDesignResource(result, [key], merge(before[key], mine[key], theirs[key], [...path, key]));
      }
      return result;
    }
    conflicts.push({ id, path, before, remote: theirs });
    return mine;
  }
  const manifestMerge = mergeSparkDesignManifest(base.manifest, local.manifest, remote.manifest);
  let manifest = manifestMerge.manifest;
  for (const relative of manifestMerge.conflicts) {
    const path = ["manifest", ...relative];
    conflicts.push({ id: designResourceKey(path), path, before: designResourceValue(base, path), remote: designResourceValue(remote, path) });
  }
  for (const conflict of previous.filter(item => item.path[0] === "manifest")) {
    const mine = designResourceValue(local, conflict.path), theirs = conflict.orphan && designResourceValue(remote, conflict.path) === undefined ? conflict.remote : designResourceValue(remote, conflict.path);
    if ((conflict.board || !sameDesignValue(mine, theirs)) && !conflicts.some(item => item.id === conflict.id)) {
      conflicts.push({ ...conflict, remote: theirs });
      manifest = setDesignResource(manifest, conflict.path.slice(1), mine);
    }
  }
  const files = merge(base.files, local.files, remote.files, ["files"]) as SparkDesignCanvasDocument["files"];
  let document = { ...remote, manifest, files };
  for (const conflict of previous.filter(item => item.path[0] === "files")) {
    const mine = designResourceValue(local, conflict.path), theirs = conflict.orphan && designResourceValue(remote, conflict.path) === undefined ? conflict.remote : designResourceValue(remote, conflict.path);
    if ((conflict.board || !sameDesignValue(mine, theirs)) && !conflicts.some(item => item.id === conflict.id)) {
      conflicts.push({ ...conflict, remote: theirs });
      document = setDesignResource(document, conflict.path, mine);
    }
  }
  const structural = new Set<string>();
  for (const [file, board] of Object.entries(document.manifest.boards)) {
    const page = board.page ?? local.manifest.pages[0]?.id;
    if (page && !document.manifest.pages.some(item => item.id === page) && local.manifest.boards[file]) structural.add(file);
  }
  for (const conflict of conflicts) {
    const file = conflict.board?.file ?? (conflict.path[0] === "files" ? conflict.path[1] : conflict.path[0] === "manifest" && conflict.path[1] === "boards" ? conflict.path[2] : undefined);
    if (file && !conflict.orphan && (!!local.manifest.boards[file] !== !!remote.manifest.boards[file] || conflict.board)) structural.add(file);
  }
  for (const file of structural) {
    const priorBoard = previous.find(item => item.board?.file === file)?.board;
    const localVersion = priorBoard?.local ?? boardVersion(local, file), remoteVersion = boardVersion(remote, file);
    const related = conflicts.filter(item => item.board?.file === file || item.path[0] === "files" && item.path[1] === file || item.path[0] === "manifest" && item.path[1] === "boards" && item.path[2] === file);
    for (const item of related) conflicts.splice(conflicts.indexOf(item), 1);
    const path = ["files", file], restoredPage = localVersion.page && !remote.manifest.pages.some(page => page.id === localVersion.page!.id) ? localVersion.page.id : undefined;
    conflicts.push({ id: designResourceKey(path), path, before: base.files[file], remote: remote.files[file], board: { file, local: localVersion, remote: remoteVersion, ...(restoredPage ? { restoredPage } : {}) } });
    document = applyBoardVersion(document, file, localVersion.board ? localVersion : remoteVersion);
  }
  document = tidyDocument(document);
  return { document, conflicts };
}
