// The design editor's state and reducer for one canvas document: camera, selection, edits, undo history and drafts.
// Framework-independent and unit-tested; React components render this state and dispatch actions to it.
import type {
  SparkDesignCanvasDocument, SparkDesignCanvasManifest, SparkDesignCanvasBoard, SparkDesignCanvasNote, SparkDesignCanvasGuide,
} from "@spark-canvas/contracts";
import { sparkDesignCanvasDependencies, sparkDesignCanvasResourceRoots, resolveSparkDesignCanvasFile } from "@spark-canvas/contracts";
import { sameDesignDocumentContent, designPendingReadAllowsAction } from "./designEditorSync";
import { reconcileDesignDocuments, resolveDesignResourceConflict, type DesignResourceConflict } from "./designConflicts";
import { constrainDesignCanvasGeometry } from "./designGeometry";
import { boundDesignHistory, sameDesignValue, shareDesignValue, type DesignHistoryUsage } from "./designHistory";

export type DesignEditorTool = "select" | "hand" | "text" | "artboard" | "note" | "draw" | "rect" | "ellipse" | "line" | "arrow";
/** Long document artboards still fit in an ordinary desktop viewport. */
export const DESIGN_MIN_CAMERA_SCALE = .01;
/** How many pages, and how many notes and shapes, one canvas can hold. */
export const DESIGN_CANVAS_MAX_PAGES = 200;
export const DESIGN_CANVAS_MAX_NOTES = 1000;
export function designNoteCapacity(manifest: SparkDesignCanvasManifest): number { return Math.max(0, DESIGN_CANVAS_MAX_NOTES - Object.keys(manifest.notes).length); }
/** x/y are screen-pixel translation; source geometry is in world pixels. */
export interface DesignCamera { x: number; y: number; scale: number }
export interface DesignBounds { x: number; y: number; w: number; h: number }
export interface DesignGuideGeometry {
  kind: SparkDesignCanvasGuide["kind"];
  count: number;
  track: number;
  gutter: number;
  bounds: DesignBounds;
  pattern: DesignBounds;
  tile: { w: number; h: number };
}
/** Layout guides share the board's CSS-pixel coordinate system; patterns keep rendering O(1). */
export function getDesignGuideGeometry(board: Pick<SparkDesignCanvasBoard, "w" | "h">, guide: SparkDesignCanvasGuide): DesignGuideGeometry | null {
  if (guide.hidden || !Number.isFinite(board.w) || !Number.isFinite(board.h) || board.w <= 0 || board.h <= 0) return null;
  const columns = guide.kind === "columns";
  const size = guide.size ?? (columns ? 64 : 8);
  const offset = guide.offset ?? 0;
  if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(offset)) return null;
  if (guide.kind === "grid") return { kind: "grid", count: 0, track: size, gutter: 0, bounds: { x: 0, y: 0, w: board.w, h: board.h }, pattern: { x: offset, y: offset, w: size, h: size }, tile: { w: size, h: size } };
  const length = columns ? board.w : board.h;
  const alignment = guide.align ?? (columns ? "stretch" : "start");
  const gutter = guide.gutter ?? (columns ? 24 : 8), margin = guide.margin ?? 0;
  if (!Number.isFinite(gutter) || gutter < 0 || !Number.isFinite(margin) || margin < 0) return null;
  const available = Math.max(0, alignment === "stretch" ? length - margin * 2 : alignment === "center" ? length : length - offset);
  const requested = guide.count ?? (columns ? 12 : "auto");
  const count = requested === "auto" ? Math.floor((available + gutter) / (size + gutter)) : Math.floor(requested);
  if (!Number.isFinite(count) || count <= 0) return null;
  const track = alignment === "stretch" ? (available - gutter * (count - 1)) / count : size;
  const span = count * track + (count - 1) * gutter;
  if (!Number.isFinite(track) || track <= 0 || !Number.isFinite(span) || span <= 0) return null;
  const start = alignment === "stretch" ? margin : alignment === "center" ? (length - span) / 2 : alignment === "end" ? length - offset - span : offset;
  return {
    kind: guide.kind, count, track, gutter,
    bounds: columns ? { x: start, y: 0, w: span, h: board.h } : { x: 0, y: start, w: board.w, h: span },
    pattern: columns ? { x: start, y: 0, w: track + gutter, h: board.h } : { x: 0, y: start, w: board.w, h: track + gutter },
    tile: columns ? { w: track, h: board.h } : { w: board.w, h: track },
  };
}
export interface DesignHistoryEntry { document: SparkDesignCanvasDocument; label: string; selection: string[]; page: string; retainedBytes?: number }
export interface DesignEditorState {
  document: SparkDesignCanvasDocument;
  baseline?: SparkDesignCanvasDocument;
  conflicts?: DesignResourceConflict[];
  localCopy?: boolean;
  past: DesignHistoryEntry[];
  future: DesignHistoryEntry[];
  historyUsage?: DesignHistoryUsage;
  selection: string[];
  camera: DesignCamera;
  page: string;
  tool: DesignEditorTool;
  spaceHeld: boolean;
  epoch: number;
  savedEpoch: number;
  dirty: boolean;
  mergeKey?: string;
  gesture?: DesignHistoryEntry & { wasDirty: boolean; future: DesignHistoryEntry[] };
  load: { status: "idle" | "pending" | "error"; requestId?: string; error?: string; queued?: boolean; background?: boolean };
  save: { status: "idle" | "pending" | "saved" | "error" | "conflict"; requestId?: string; epoch?: number; error?: string; remote?: SparkDesignCanvasDocument; document?: SparkDesignCanvasDocument };
}
export type DesignEditorAction =
  | { type: "document.replace"; document: SparkDesignCanvasDocument }
  | { type: "document.edit"; manifest?: SparkDesignCanvasManifest; files?: Record<string, string | null>; label?: string; mergeKey?: string }
  | { type: "selection.set"; selection: string[]; mode?: "replace" | "toggle" | "add" }
  | { type: "camera.set"; camera: DesignCamera }
  | { type: "tool.set"; tool: DesignEditorTool }
  | { type: "space.set"; held: boolean }
  | { type: "page.set"; page: string }
  | { type: "page.add"; id: string; name: string }
  | { type: "page.rename"; id: string; name: string }
  /** A proposal is decided in the canvas: its page is marked adopted, stored beside the page. */
  | { type: "page.adopt"; id: string; adopted: boolean }
  | { type: "page.delete"; id: string }
  | { type: "board.add"; file: string; board: SparkDesignCanvasBoard; source: string }
  | { type: "board.patch"; file: string; patch: Partial<SparkDesignCanvasBoard>; mergeKey?: string }
  | { type: "note.add"; id: string; note: SparkDesignCanvasNote }
  | { type: "note.patch"; id: string; patch: Partial<SparkDesignCanvasNote>; mergeKey?: string }
  | { type: "selection.delete" }
  | { type: "selection.move"; dx: number; dy: number; mergeKey?: string }
  /** `origin` is the selection's bounds when the drag began: what the pointer changed is measured against it, not against bounds that re-layout has since moved. */
  | { type: "selection.resize"; bounds: DesignBounds; origin?: DesignBounds; mergeKey?: string }
  | { type: "selection.rotate"; rotation: number; mergeKey?: string }
  | { type: "selection.align"; alignment: "left" | "center" | "right" | "top" | "middle" | "bottom" }
  | { type: "selection.distribute"; axis: "x" | "y" }
  | { type: "selection.flags"; locked?: boolean; hidden?: boolean }
  | { type: "selection.group"; group: string | null }
  | { type: "selection.order"; direction: "front" | "back" | "forward" | "backward" }
  | { type: "selection.duplicate"; suffix: string; dx?: number; dy?: number }
  | { type: "selection.paste"; document: SparkDesignCanvasDocument; selection: string[]; suffix: string; dx?: number; dy?: number }
  | { type: "gesture.begin"; label?: string }
  | { type: "gesture.commit" }
  | { type: "gesture.cancel" }
  | { type: "undo" } | { type: "redo" }
  | { type: "load.begin"; requestId: string; background?: boolean }
  | { type: "load.queue" }
  | { type: "load.defer"; requestId: string }
  | { type: "load.local"; requestId: string; document: SparkDesignCanvasDocument }
  | { type: "load.success"; requestId: string; document: SparkDesignCanvasDocument }
  | { type: "load.error"; requestId: string; error: string }
  | { type: "save.begin"; requestId: string; document?: SparkDesignCanvasDocument }
  | { type: "save.success"; requestId: string; revision: string; document?: SparkDesignCanvasDocument }
  | { type: "save.error"; requestId: string; error: string }
  | { type: "save.conflict"; requestId: string; error: string; remote?: SparkDesignCanvasDocument }
  | { type: "conflict.resolve"; id: string; choice: "mine" | "theirs" }
  | { type: "conflict.accept"; document: SparkDesignCanvasDocument };

export function createDesignEditorState(document: SparkDesignCanvasDocument = { manifest: { v: 3, title: "页面设计", pages: [], boards: {}, order: [], notes: {} }, files: {}, revision: "" }): DesignEditorState {
  if (!document.manifest.pages.length) document = { ...document, manifest: { ...document.manifest, pages: [{ id: "page-1", name: "页面 1" }] } };
  return { document, baseline: document, past: [], future: [], selection: [], camera: { x: 80, y: 100, scale: .6 }, page: document.manifest.launch?.view === "canvas" ? document.manifest.launch.page ?? document.manifest.pages[0]?.id ?? "" : document.manifest.pages[0]?.id ?? "", tool: "select", spaceHeld: false, epoch: 0, savedEpoch: 0, dirty: false, load: { status: "idle" }, save: { status: "idle" } };
}
export function designObjectId(kind: "board" | "note", id: string): string { return `${kind}:${id}`; }
export function designObject(manifest: SparkDesignCanvasManifest, id: string): SparkDesignCanvasBoard | SparkDesignCanvasNote | undefined {
  return id.startsWith("board:") ? manifest.boards[id.slice(6)] : id.startsWith("note:") ? manifest.notes[id.slice(5)] : undefined;
}
export function designObjectPage(manifest: SparkDesignCanvasManifest, object: { page?: string }): string { return object.page ?? manifest.pages[0]?.id ?? ""; }
export function getDesignSelectionBounds(manifest: SparkDesignCanvasManifest, selection: string[]): DesignBounds | null {
  const objects = selection.map((id) => designObject(manifest, id)).filter((item): item is SparkDesignCanvasBoard | SparkDesignCanvasNote => !!item);
  if (!objects.length) return null;
  const x = Math.min(...objects.map((item) => item.x));
  const y = Math.min(...objects.map((item) => item.y));
  return { x, y, w: Math.max(...objects.map((item) => item.x + item.w)) - x, h: Math.max(...objects.map((item) => item.y + (item.h ?? 160))) - y };
}
/** What of the stage the canvas shows: its size, less `top`, the toolbar lying across its top. */
export interface DesignViewport { width: number; height: number; top?: number }

export function fitDesignCamera(bounds: DesignBounds | null, viewport: DesignViewport, padding = 64): DesignCamera {
  const top = viewport.top ?? 0, height = Math.max(1, viewport.height - top);
  if (!bounds) return { x: padding, y: top + padding + 40, scale: 1 };
  const scale = Math.max(DESIGN_MIN_CAMERA_SCALE, Math.min(8, (viewport.width - padding * 2) / Math.max(1, bounds.w), (height - padding * 2) / Math.max(1, bounds.h)));
  return { x: (viewport.width - bounds.w * scale) / 2 - bounds.x * scale, y: top + (height - bounds.h * scale) / 2 - bounds.y * scale, scale };
}

/** The canvas dots follow the camera; their spacing doubles or halves to stay between 16 and 40 px on screen. */
export function designGridStep(scale: number, base = 25): number {
  let step = base * (Number.isFinite(scale) && scale > 0 ? scale : 1);
  while (step < 16) step *= 2;
  while (step > 40) step /= 2;
  return step;
}
export function zoomDesignCamera(camera: DesignCamera, scale: number, point: { x: number; y: number }): DesignCamera {
  const next = Math.max(DESIGN_MIN_CAMERA_SCALE, Math.min(8, Number.isFinite(scale) ? scale : camera.scale));
  return { x: point.x - (point.x - camera.x) * next / camera.scale, y: point.y - (point.y - camera.y) * next / camera.scale, scale: next };
}
export function designSnapMove(manifest: SparkDesignCanvasManifest, selection: string[], delta: { dx: number; dy: number }, scale: number, disabled = false): { dx: number; dy: number; guides: { axis: "x" | "y"; value: number }[] } {
  const bounds = getDesignSelectionBounds(manifest, selection);
  const result = { ...delta, guides: [] as { axis: "x" | "y"; value: number }[] };
  if (!bounds || disabled) return result;
  const selected = new Set(selection);
  const page = designObjectPage(manifest, designObject(manifest, selection[0]!)!);
  const others = [...Object.entries(manifest.boards).map(([id, object]) => ({ id: designObjectId("board", id), object })), ...Object.entries(manifest.notes).map(([id, object]) => ({ id: designObjectId("note", id), object }))].filter(({ id, object }) => !selected.has(id) && !object.hidden && designObjectPage(manifest, object) === page);
  for (const axis of ["x", "y"] as const) {
    const length = axis === "x" ? "w" : "h";
    const change = axis === "x" ? "dx" : "dy";
    const points = [bounds[axis] + delta[change], bounds[axis] + delta[change] + bounds[length] / 2, bounds[axis] + delta[change] + bounds[length]];
    let closest: { distance: number; value: number } | undefined;
    for (const { object } of others) for (const value of [object[axis], object[axis] + (object[length] ?? 160) / 2, object[axis] + (object[length] ?? 160)]) for (const point of points) {
      const distance = value - point;
      if (Math.abs(distance) <= 8 / Math.max(DESIGN_MIN_CAMERA_SCALE, scale) && (!closest || Math.abs(distance) < Math.abs(closest.distance))) closest = { distance, value };
    }
    if (closest) { result[change] += closest.distance; result.guides.push({ axis, value: closest.value }); }
  }
  return result;
}
function snapshot(state: DesignEditorState, label: string): DesignHistoryEntry { return { document: state.document, label, selection: state.selection, page: state.page }; }
function cleanSelection(manifest: SparkDesignCanvasManifest, selection: string[]): string[] { return [...new Set(selection)].filter((id) => !!designObject(manifest, id)); }
function sameResourceRoots(before: SparkDesignCanvasManifest, after: SparkDesignCanvasManifest): boolean {
  if (before.boards === after.boards && before.designSystems === after.designSystems) return true;
  const roots = new Set(sparkDesignCanvasResourceRoots(before)), next = sparkDesignCanvasResourceRoots(after);
  return roots.size === next.length && next.every((file) => roots.has(file));
}
function cleanFiles(document: SparkDesignCanvasDocument): SparkDesignCanvasDocument {
  const keep = new Set(sparkDesignCanvasResourceRoots(document.manifest));
  const queue = [...keep];
  while (queue.length) {
    const file = queue.shift()!;
    for (const dependency of sparkDesignCanvasDependencies(file, document.files[file] ?? "")) if (!keep.has(dependency)) { keep.add(dependency); queue.push(dependency); }
  }
  const entries = Object.entries(document.files), retained = entries.filter(([file]) => keep.has(file));
  return retained.length === entries.length ? document : { ...document, files: Object.fromEntries(retained) };
}
function commit(state: DesignEditorState, document: SparkDesignCanvasDocument, label: string, mergeKey?: string): DesignEditorState {
  document = constrainDesignCanvasGeometry(state.document, document);
  if (sameDesignValue(document, state.document)) return state;
  const merge = mergeKey !== undefined && mergeKey === state.mergeKey;
  return { ...state, document, selection: cleanSelection(document.manifest, state.selection), past: state.gesture || merge ? state.past : [...state.past, snapshot(state, label)], future: [], epoch: state.epoch + 1, dirty: true, mergeKey, save: state.save.status === "pending" || state.save.status === "conflict" ? state.save : { status: "idle" } };
}
function patchObjects(state: DesignEditorState, change: (object: SparkDesignCanvasBoard | SparkDesignCanvasNote, id: string) => Partial<SparkDesignCanvasBoard | SparkDesignCanvasNote>, label: string, mergeKey?: string, includeLocked = false): DesignEditorState {
  const manifest = { ...state.document.manifest, boards: { ...state.document.manifest.boards }, notes: { ...state.document.manifest.notes } };
  for (const id of state.selection) {
    const object = designObject(manifest, id);
    if (!object || (!includeLocked && object.locked)) continue;
    if (id.startsWith("board:")) manifest.boards[id.slice(6)] = { ...object, ...change(object, id) } as SparkDesignCanvasBoard;
    else manifest.notes[id.slice(5)] = { ...object, ...change(object, id) } as SparkDesignCanvasNote;
  }
  return commit(state, { ...state.document, manifest }, label, mergeKey);
}
function duplicate(state: DesignEditorState, source: SparkDesignCanvasDocument, selected: string[], suffix: string, dx = 40, dy = 40): DesignEditorState {
  const manifest = { ...state.document.manifest, boards: { ...state.document.manifest.boards }, notes: { ...state.document.manifest.notes }, order: [...state.document.manifest.order] };
  const files = { ...state.document.files };
  const selection: string[] = [];
  const renamed = new Map<string, string>();
  const groups = new Set([...Object.values(manifest.boards), ...Object.values(manifest.notes)].map((object) => object.group).filter((group): group is string => typeof group === "string"));
  const copiedGroups = new Map<string, string>();
  const copiedGroup = (group: unknown): string | undefined => {
    if (typeof group !== "string") return undefined;
    const known = copiedGroups.get(group); if (known) return known;
    let name = `${group}-${suffix || "copy"}`, index = 2;
    while (groups.has(name)) name = `${group}-${suffix || "copy"}-${index++}`;
    groups.add(name); copiedGroups.set(group, name); return name;
  };
  const unique = (key: string, exists: (key: string) => boolean) => { let value = key, index = 2; while (exists(value)) { value = `${key}-${index++}`; } return value; };
  for (const id of selected) {
    const object = designObject(source.manifest, id);
    if (!object) continue;
    if (id.startsWith("board:")) {
      const old = id.slice(6);
      let stem = unique(`${old.slice(0, -8)}-${suffix.replace(/[^A-Za-z0-9_-]/g, "") || "copy"}`, (name) => Object.prototype.hasOwnProperty.call(files, `${name}.dc.html`));
      const file = `${stem}.dc.html`;
      renamed.set(old, file);
      manifest.boards[file] = { ...object, x: object.x + dx, y: object.y + dy, locked: false, group: copiedGroup(object.group), ...(state.page ? { page: state.page } : {}) } as SparkDesignCanvasBoard;
      if (!state.page) delete manifest.boards[file]!.page;
      manifest.order.push(file); selection.push(`board:${file}`);
      files[file] = source.files[old] ?? "";
    } else {
      const noteId = unique(`${id.slice(5)}-${suffix || "copy"}`, (key) => Object.prototype.hasOwnProperty.call(manifest.notes, key));
      manifest.notes[noteId] = { ...object, x: object.x + dx, y: object.y + dy, locked: false, group: copiedGroup(object.group), ...(state.page ? { page: state.page } : {}) } as SparkDesignCanvasNote;
      if (!state.page) delete manifest.notes[noteId]!.page;
      selection.push(`note:${noteId}`);
    }
  }
  // References between copied boards follow the copies; unrelated component sources stay shared.
  const relativePath = (from: string, to: string) => {
    const base = from.split("/").slice(0, -1), target = to.split("/");
    while (base.length && target.length && base[0] === target[0]) { base.shift(); target.shift(); }
    return [...base.map(() => ".."), ...target].join("/");
  };
  for (const [before, after] of renamed) files[after] = files[after]!.replace(/<(?:dc-import|a)\b[^>]*>/gi, (tag) => {
    const imported = /^<dc-import\b/i.test(tag);
    return tag.replace(imported ? /(\bname\s*=\s*)(["'])(.*?)\2/i : /(\bhref\s*=\s*)(["'])(.*?)\2/i, (attribute, prefix: string, quote: string, value: string) => {
      const target = resolveSparkDesignCanvasFile(before, imported && !value.endsWith(".dc.html") ? `${value}.dc.html` : value);
      const copied = target ? renamed.get(target) : undefined;
      return copied ? `${prefix}${quote}${relativePath(after, copied)}${quote}` : attribute;
    });
  });
  // Copy all required source dependencies without touching a same-named destination file.
  const pending = [...renamed.keys()];
  const visited = new Set<string>();
  while (pending.length) {
    const file = pending.shift()!;
    if (visited.has(file)) continue;
    visited.add(file);
    for (const dependency of sparkDesignCanvasDependencies(file, source.files[file] ?? "")) {
      if (!Object.prototype.hasOwnProperty.call(files, dependency) && source.files[dependency] !== undefined) files[dependency] = source.files[dependency]!;
      pending.push(dependency);
    }
  }
  const next = commit(state, cleanFiles({ ...state.document, manifest, files }), "复制对象");
  return { ...next, selection };
}
/** Shared transition; the outer editor/scene reducer owns history accounting. */
export function reduceDesignEditor(state: DesignEditorState, action: DesignEditorAction): DesignEditorState {
  if (state.localCopy && !designPendingReadAllowsAction(action.type)) return state;
  switch (action.type) {
    case "document.replace": return createDesignEditorState(action.document);
    case "document.edit": {
      const files = action.files ? { ...state.document.files } : state.document.files;
      for (const [file, source] of Object.entries(action.files ?? {})) source === null ? delete files[file] : files[file] = source;
      const document = { ...state.document, manifest: action.manifest ?? state.document.manifest, files };
      // Geometry changes cannot change the dependency closure. Scan source only
      // when authored files or resource roots changed (including design systems).
      const unchangedDependencies = files === state.document.files && sameResourceRoots(state.document.manifest, document.manifest);
      return commit(state, unchangedDependencies ? document : cleanFiles(document), action.label ?? "修改设计", action.mergeKey);
    }
    case "selection.set": {
      const incoming = cleanSelection(state.document.manifest, action.selection);
      const selection = action.mode === "toggle" ? [...state.selection.filter((id) => !incoming.includes(id)), ...incoming.filter((id) => !state.selection.includes(id))] : action.mode === "add" ? [...new Set([...state.selection, ...incoming])] : incoming;
      return { ...state, selection, mergeKey: undefined };
    }
    case "camera.set": return Number.isFinite(action.camera.x) && Number.isFinite(action.camera.y) && Number.isFinite(action.camera.scale) ? { ...state, camera: { ...action.camera, scale: Math.max(DESIGN_MIN_CAMERA_SCALE, Math.min(8, action.camera.scale)) } } : state;
    case "tool.set": return { ...state, tool: action.tool };
    case "space.set": return { ...state, spaceHeld: action.held };
    case "page.set": return action.page === "" && !state.document.manifest.pages.length || state.document.manifest.pages.some((page) => page.id === action.page) ? { ...state, page: action.page, selection: [], mergeKey: undefined } : state;
    case "page.add": {
      if (!action.id || state.document.manifest.pages.some((page) => page.id === action.id) || state.document.manifest.pages.length >= DESIGN_CANVAS_MAX_PAGES) return state;
      let manifest = state.document.manifest;
      // An implicit existing first page must not silently move into the newly added page.
      if (!manifest.pages.length && (manifest.order.length || Object.keys(manifest.notes).length)) manifest = { ...manifest, pages: [{ id: "page-1", name: "页面 1" }] };
      if (manifest.pages.some((page) => page.id === action.id)) return state;
      return { ...commit(state, { ...state.document, manifest: { ...manifest, pages: [...manifest.pages, { id: action.id, name: action.name }] } }, "新增页面"), page: action.id, selection: [] };
    }
    case "page.adopt": return commit(state, { ...state.document, manifest: { ...state.document.manifest, pages: state.document.manifest.pages.map((page) => {
      if (page.id !== action.id) return page;
      const { adopted: _adopted, ...rest } = page;
      return action.adopted ? { ...rest, adopted: true } : rest;
    }) } }, action.adopted ? "标为采用" : "取消采用");
    case "page.rename": return commit(state, { ...state.document, manifest: { ...state.document.manifest, pages: state.document.manifest.pages.map((page) => page.id === action.id ? { ...page, name: action.name } : page) } }, "重命名页面");
    case "page.delete": {
      const m = state.document.manifest;
      if (m.pages.length < 2 || !m.pages.some((page) => page.id === action.id)) return state;
      const pages = m.pages.filter((page) => page.id !== action.id);
      const boards = Object.fromEntries(Object.entries(m.boards).filter(([, board]) => designObjectPage(m, board) !== action.id));
      const notes = Object.fromEntries(Object.entries(m.notes).filter(([, note]) => designObjectPage(m, note) !== action.id));
      const manifest = { ...m, pages, boards, notes, order: m.order.filter((file) => Object.prototype.hasOwnProperty.call(boards, file)) };
      if (manifest.launch?.view === "canvas" && manifest.launch.page === action.id || manifest.launch?.view === "focused" && !Object.prototype.hasOwnProperty.call(boards, manifest.launch.file)) manifest.launch = { view: "canvas", page: pages[0]!.id };
      const next = commit(state, cleanFiles({ ...state.document, manifest }), "删除页面");
      return { ...next, page: state.page === action.id ? pages[0]!.id : state.page };
    }
    case "board.add": {
      if (Object.prototype.hasOwnProperty.call(state.document.manifest.boards, action.file)) return state;
      return { ...commit(state, { ...state.document, manifest: { ...state.document.manifest, boards: { ...state.document.manifest.boards, [action.file]: action.board }, order: [...state.document.manifest.order, action.file] }, files: { ...state.document.files, [action.file]: action.source } }, "新增画板"), selection: [`board:${action.file}`] };
    }
    case "board.patch": {
      const board = state.document.manifest.boards[action.file];
      return board ? commit(state, { ...state.document, manifest: { ...state.document.manifest, boards: { ...state.document.manifest.boards, [action.file]: { ...board, ...action.patch } } } }, "修改画板", action.mergeKey) : state;
    }
    case "note.add": return Object.prototype.hasOwnProperty.call(state.document.manifest.notes, action.id) || !designNoteCapacity(state.document.manifest) ? state : { ...commit(state, { ...state.document, manifest: { ...state.document.manifest, notes: { ...state.document.manifest.notes, [action.id]: action.note } } }, "新增对象"), selection: [`note:${action.id}`] };
    case "note.patch": {
      const note = state.document.manifest.notes[action.id];
      return note ? commit(state, { ...state.document, manifest: { ...state.document.manifest, notes: { ...state.document.manifest.notes, [action.id]: { ...note, ...action.patch } } } }, "修改对象", action.mergeKey) : state;
    }
    case "selection.delete": {
      const manifest = { ...state.document.manifest, boards: { ...state.document.manifest.boards }, notes: { ...state.document.manifest.notes } };
      for (const id of state.selection) {
        if (designObject(manifest, id)?.locked) continue;
        id.startsWith("board:") ? delete manifest.boards[id.slice(6)] : delete manifest.notes[id.slice(5)];
      }
      manifest.order = manifest.order.filter((file) => Object.prototype.hasOwnProperty.call(manifest.boards, file));
      if (manifest.launch?.view === "focused" && !Object.prototype.hasOwnProperty.call(manifest.boards, manifest.launch.file)) manifest.launch = { view: "canvas" };
      return commit(state, cleanFiles({ ...state.document, manifest }), "删除对象");
    }
    case "selection.move": return Number.isFinite(action.dx) && Number.isFinite(action.dy) ? patchObjects(state, (object) => ({ x: object.x + action.dx, y: object.y + action.dy }), "移动对象", action.mergeKey) : state;
    case "selection.resize": {
      const old = getDesignSelectionBounds(state.document.manifest, state.selection.filter((id) => !designObject(state.document.manifest, id)?.locked));
      if (!old || action.bounds.w <= 0 || action.bounds.h <= 0 || !Object.values(action.bounds).every(Number.isFinite)) return state;
      const sx = action.bounds.w / Math.max(1, old.w), sy = action.bounds.h / Math.max(1, old.h);
      return patchObjects(state, (object, id) => ({ x: action.bounds.x + (object.x - old.x) * sx, y: action.bounds.y + (object.y - old.y) * sy, w: Math.max(1, object.w * sx), h: Math.max(1, (object.h ?? 160) * sy), ...(id.startsWith("note:") && Array.isArray(object.points) ? { points: (object.points as [number, number][]).map(([x, y]): [number, number] => [x * sx, y * sy]) } : {}) }), "调整大小", action.mergeKey);
    }
    case "selection.rotate": return Number.isFinite(action.rotation) ? patchObjects(state, () => ({ rotation: ((action.rotation % 360) + 360) % 360 }), "旋转对象", action.mergeKey) : state;
    case "selection.align": {
      const bounds = getDesignSelectionBounds(state.document.manifest, state.selection);
      if (!bounds) return state;
      return patchObjects(state, (object) => action.alignment === "left" ? { x: bounds.x } : action.alignment === "center" ? { x: bounds.x + (bounds.w - object.w) / 2 } : action.alignment === "right" ? { x: bounds.x + bounds.w - object.w } : action.alignment === "top" ? { y: bounds.y } : action.alignment === "middle" ? { y: bounds.y + (bounds.h - (object.h ?? 160)) / 2 } : { y: bounds.y + bounds.h - (object.h ?? 160) }, "对齐对象");
    }
    case "selection.distribute": {
      const axis = action.axis, length = axis === "x" ? "w" : "h";
      const ordered = state.selection.map((id) => ({ id, object: designObject(state.document.manifest, id) })).filter((item): item is { id: string; object: SparkDesignCanvasBoard | SparkDesignCanvasNote } => !!item.object && !item.object.locked).sort((a, b) => a.object[axis] - b.object[axis]);
      if (ordered.length < 3) return state;
      const first = ordered[0]!.object, last = ordered[ordered.length - 1]!.object;
      const gap = (last[axis] + (last[length] ?? 160) - first[axis] - ordered.reduce((sum, item) => sum + (item.object[length] ?? 160), 0)) / (ordered.length - 1);
      let cursor = first[axis]; const positions = new Map<string, number>();
      for (const { id, object } of ordered) { positions.set(id, cursor); cursor += (object[length] ?? 160) + gap; }
      return patchObjects(state, (_, id) => positions.has(id) ? { [axis]: positions.get(id)! } : {}, "均匀分布");
    }
    case "selection.flags": return patchObjects(state, () => ({ ...(action.locked === undefined ? {} : { locked: action.locked }), ...(action.hidden === undefined ? {} : { hidden: action.hidden }) }), "修改对象状态", undefined, true);
    case "selection.group": return patchObjects(state, () => ({ group: action.group ?? undefined }), action.group ? "组合对象" : "取消组合");
    case "selection.order": {
      const m = state.document.manifest, selected = new Set(state.selection.filter((id) => id.startsWith("board:")).map((id) => id.slice(6)));
      let order = [...m.order];
      if (action.direction === "front" || action.direction === "back") { const yes = order.filter((id) => selected.has(id)), no = order.filter((id) => !selected.has(id)); order = action.direction === "front" ? [...no, ...yes] : [...yes, ...no]; }
      else if (action.direction === "forward") { for (let i = order.length - 2; i >= 0; i--) if (selected.has(order[i]!) && !selected.has(order[i + 1]!)) [order[i], order[i + 1]] = [order[i + 1]!, order[i]!]; }
      else { for (let i = 1; i < order.length; i++) if (selected.has(order[i]!) && !selected.has(order[i - 1]!)) [order[i], order[i - 1]] = [order[i - 1]!, order[i]!]; }
      return commit(state, { ...state.document, manifest: { ...m, order } }, "调整叠放顺序");
    }
    case "selection.duplicate": return duplicate(state, state.document, state.selection, action.suffix, action.dx, action.dy);
    case "selection.paste": return duplicate(state, action.document, action.selection, action.suffix, action.dx, action.dy);
    case "gesture.begin": return state.gesture ? state : { ...state, gesture: { ...snapshot(state, action.label ?? "调整设计"), wasDirty: state.dirty, future: state.future }, mergeKey: undefined };
    case "gesture.commit": {
      if (!state.gesture) return state;
      const { future: _future, wasDirty: _wasDirty, ...entry } = state.gesture;
      return { ...state, past: sameDesignValue(entry.document, state.document) ? state.past : [...state.past, entry], gesture: undefined, mergeKey: undefined };
    }
    case "gesture.cancel": {
      if (!state.gesture) return state;
      const changed = !sameDesignValue(state.gesture.document, state.document);
      return { ...state, document: { ...state.gesture.document, revision: state.document.revision }, selection: state.gesture.selection, page: state.gesture.page, gesture: undefined, mergeKey: undefined, future: state.gesture.future, epoch: state.epoch + (changed ? 1 : 0), dirty: state.gesture.wasDirty || state.gesture.document.revision !== state.document.revision };
    }
    case "undo": case "redo": {
      if (state.gesture) return reduceDesignEditor(state, { type: "gesture.cancel" });
      const list = action.type === "undo" ? state.past : state.future;
      const entry = list[list.length - 1]; if (!entry) return state;
      return { ...state, document: { ...entry.document, revision: state.document.revision }, selection: entry.selection, page: entry.page, past: action.type === "undo" ? state.past.slice(0, -1) : [...state.past, snapshot(state, entry.label)], future: action.type === "redo" ? state.future.slice(0, -1) : [...state.future, snapshot(state, entry.label)], epoch: state.epoch + 1, dirty: true, mergeKey: undefined, save: state.save.status === "pending" ? state.save : { status: "idle" } };
    }
    case "load.queue": return { ...state, load: { ...state.load, queued: true } };
    case "load.defer": return state.load.requestId !== action.requestId ? state : { ...state, load: { status: "idle", queued: true } };
    case "load.begin": return { ...state, load: { status: "pending", requestId: action.requestId, ...(action.background ? { background: true } : {}) } };
    // A copy stands in only for the read that opens the canvas, pending or failed, before a read or an edit is on screen.
    case "load.local": return state.load.requestId !== action.requestId || state.load.status === "idle" || state.load.background || state.dirty || state.conflicts?.length ? state
      : { ...createDesignEditorState(action.document), baseline: undefined, localCopy: true, camera: state.camera, load: state.load };
    case "load.success": {
      if (state.load.requestId !== action.requestId) return state;
      // A complete read takes the place of the copy, whatever the copy held.
      if (state.localCopy) { const { localCopy: _copy, ...shown } = state; return reduceDesignEditor(shown, action); }
      if (state.dirty || state.conflicts?.length) {
        const merged = state.baseline ? reconcileDesignDocuments(state.baseline, state.document, action.document, state.conflicts)
          : { document: state.document, conflicts: sameDesignDocumentContent(state.document, action.document) ? [] : [
            { id: '["manifest"]', path: ["manifest"], before: undefined, remote: action.document.manifest },
            { id: '["files"]', path: ["files"], before: undefined, remote: action.document.files },
          ] };
        const document = { ...merged.document, revision: action.document.revision };
        const dirty = !!merged.conflicts.length || !sameDesignDocumentContent(document, action.document);
        return { ...state, baseline: action.document, document: shareDesignValue(state.document, document), conflicts: merged.conflicts,
          selection: cleanSelection(document.manifest, state.selection), page: document.manifest.pages.some(page => page.id === state.page) ? state.page : document.manifest.pages[0]?.id ?? "", dirty, epoch: state.epoch + 1,
          load: { status: "idle", queued: state.load.queued }, save: { status: merged.conflicts.length ? "conflict" : dirty ? "idle" : "saved", ...(merged.conflicts.length ? { remote: action.document } : {}) } };
      }
      if (sameDesignDocumentContent(state.document, action.document)) return { ...state, baseline: action.document, document: state.document.revision === action.document.revision ? state.document : { ...state.document, revision: action.document.revision }, load: { status: "idle", queued: state.load.queued } };
      return { ...createDesignEditorState(action.document), load: { status: "idle", queued: state.load.queued }, camera: state.camera, selection: cleanSelection(action.document.manifest, state.selection), page: state.page && action.document.manifest.pages.some((page) => page.id === state.page) ? state.page : createDesignEditorState(action.document).page };
    }
    // A failed read keeps its identity, so the copy can still stand in for it.
    case "load.error": return state.load.requestId !== action.requestId ? state : { ...state, load: { status: "error", requestId: action.requestId, error: action.error, ...(state.load.background ? { background: true } : {}) } };
    case "save.begin": return { ...state, save: { status: "pending", requestId: action.requestId, epoch: state.epoch, document: action.document ?? state.document }, mergeKey: undefined };
    case "save.success": {
      if (state.save.requestId !== action.requestId) return state;
      const remote = { ...(action.document ?? state.save.document ?? state.document), revision: action.revision };
      const submitted = state.save.document ?? state.document;
      const merged = reconcileDesignDocuments(submitted, state.document, remote, state.conflicts);
      const document = shareDesignValue(state.document, merged.document), dirty = !!merged.conflicts.length || !sameDesignDocumentContent(document, remote);
      return { ...state, baseline: remote, document, conflicts: merged.conflicts, dirty, savedEpoch: state.save.epoch ?? state.savedEpoch,
        save: { status: merged.conflicts.length ? "conflict" : dirty ? "idle" : "saved", ...(merged.conflicts.length ? { remote } : {}) } };
    }
    case "conflict.resolve": {
      const conflict = state.conflicts?.find(item => item.id === action.id);
      if (!conflict || state.save.status === "pending") return state;
      const document = resolveDesignResourceConflict(state.document, conflict, action.choice);
      const conflicts = state.conflicts!.filter(item => item.id !== action.id);
      const dirty = !!conflicts.length || !state.baseline || !sameDesignDocumentContent(document, state.baseline);
      return { ...state, document, conflicts, selection: cleanSelection(document.manifest, state.selection), page: document.manifest.pages.some(page => page.id === state.page) ? state.page : document.manifest.pages[0]?.id ?? "", dirty, epoch: state.epoch + 1,
        save: { status: conflicts.length ? "conflict" : dirty ? "idle" : "saved" } };
    }
    case "save.error": return state.save.requestId !== action.requestId ? state : { ...state, save: { status: "error", error: action.error } };
    case "save.conflict": return state.save.requestId !== action.requestId ? state : { ...state, save: { status: "conflict", error: action.error, ...(action.remote ? { remote: action.remote } : {}) } };
    case "conflict.accept": return { ...createDesignEditorState(action.document), camera: state.camera };
  }
}
export function designEditorReducer(state: DesignEditorState, action: DesignEditorAction): DesignEditorState {
  return boundDesignHistory(state, reduceDesignEditor(state, action));
}
