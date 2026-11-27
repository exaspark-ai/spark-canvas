import { sameDesignDocumentContent, designPendingReadAllowsAction } from "./designEditorSync";
import { canvasNoteRotation, type SparkCreativeCanvasGroup, type SparkDesignCanvasBoard, type SparkDesignCanvasDocument, type SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { DESIGN_MIN_CAMERA_SCALE, createDesignEditorState, designNoteCapacity, designObject, designObjectPage, type DesignBounds, type DesignEditorState, type DesignHistoryEntry } from "./designEditor";
import { reduceDesignEditorWithDraft, type DesignEditorWithDraftAction } from "./designEditorDraft";
import { adoptDesignSceneMediaSuccessors } from "./designSceneLineage";
import type { DesignNoteLayout } from "./designNoteLayout";
import { designTextResizePatch } from "./designNoteModel";
import { boundDesignHistory, sameDesignValue as same } from "./designHistory";

/** A view of Creative-owned placement. Asset/job state never enters scene history. */
export interface DesignSceneMedia {
  id: string;
  kind: "asset" | "operation" | "draft";
  x: number; y: number; w: number; h: number;
  page?: string; title?: string; locked?: boolean; hidden?: boolean; group?: string; rotation?: number; zIndex?: number;
  /** Original placement/configuration, used only when restoring a deleted placement. */
  source?: unknown;
  /** Creative-owned frame metadata and the optimistic projection of user edits. */
  groupSource?: SparkCreativeCanvasGroup;
  /** Runtime lineage is read-only; it carries placement history across acceptance. */
  requestId?: string;
  operationId?: string;
}
export type DesignSceneGroupPatch = Partial<Pick<SparkCreativeCanvasGroup, "x" | "y" | "width" | "height" | "title" | "color" | "kind">>;
const groupFields: readonly (keyof DesignSceneGroupPatch)[] = ["x", "y", "width", "height", "title", "color", "kind"];
interface DesignSceneGroupEdit { id: string; before: DesignSceneGroupPatch; after: DesignSceneGroupPatch }
export type DesignSceneMediaPatch = Partial<Omit<DesignSceneMedia, "id" | "kind" | "source" | "groupSource" | "requestId" | "operationId">>;
type MediaField = keyof DesignSceneMediaPatch;
const mediaFields: readonly MediaField[] = ["x", "y", "w", "h", "page", "title", "locked", "hidden", "group", "rotation", "zIndex"];
export interface DesignSceneMediaEdit {
  id: string;
  before?: DesignSceneMedia;
  after?: DesignSceneMedia;
  /** Present on edits to existing placements; only these fields are reversed. */
  fields?: readonly MediaField[];
}
export type DesignSceneMediaChange = { sequence: number; id: string; groupSource?: SparkCreativeCanvasGroup; requestId?: string } & (
  | { type: "patch"; patch: DesignSceneMediaPatch }
  | { type: "remove"; fallbackPage?: string }
  | { type: "restore"; media: DesignSceneMedia }
  | { type: "group.patch"; patch: DesignSceneGroupPatch }
);
export interface DesignSceneHistoryEntry extends DesignHistoryEntry {
  designChanged: boolean;
  mediaEdits: DesignSceneMediaEdit[];
  groupEdits?: DesignSceneGroupEdit[];
}
export interface DesignSceneState extends DesignEditorState {
  noteLayouts?: Record<string, DesignNoteLayout>;
  media: Record<string, DesignSceneMedia>;
  mediaChanges: DesignSceneMediaChange[];
  mediaSequence: number;
  mediaAcknowledgedSequence: number;
  past: DesignSceneHistoryEntry[];
  future: DesignSceneHistoryEntry[];
  gesture?: DesignSceneHistoryEntry & { wasDirty: boolean; future: DesignSceneHistoryEntry[] };
}
export type DesignSceneAction = DesignEditorWithDraftAction
  | { type: "notes.layout"; layouts: Record<string, DesignNoteLayout> }
  | { type: "selection.paste"; document: SparkDesignCanvasDocument; selection: string[]; suffix: string; dx?: number; dy?: number; media?: Record<string, DesignSceneMedia> }
  | { type: "media.sync"; media: Record<string, DesignSceneMedia> }
  | { type: "media.ack"; through: number; media?: Record<string, DesignSceneMedia> }
  | { type: "media.patch"; id: string; patch: DesignSceneMediaPatch; mergeKey?: string }
  | { type: "group.patch"; id: string; patch: DesignSceneGroupPatch }
  /** The owner has already placed this object for an explicit user action. */
  | { type: "media.record"; id: string; before?: DesignSceneMedia; label?: string; mergeKey?: string }
  | { type: "media.add"; media: DesignSceneMedia }
  | { type: "media.remove"; id: string };

export function createDesignSceneState(document?: SparkDesignCanvasDocument, media: Record<string, DesignSceneMedia> = {}): DesignSceneState {
  return { ...createDesignEditorState(document), past: [], future: [], gesture: undefined, media, mediaChanges: [], mediaSequence: 0, mediaAcknowledgedSequence: 0 };
}
export type DesignSceneObject = SparkDesignCanvasBoard | SparkDesignCanvasNote | DesignSceneMedia;
export function sceneObject(state: Pick<DesignSceneState, "document" | "media" | "noteLayouts">, id: string): DesignSceneObject | undefined {
  if (id.startsWith("note:")) {
    const note = state.document.manifest.notes[id.slice(5)], layout = state.noteLayouts?.[id.slice(5)];
    return note && layout?.note === note ? { ...note, w: layout.w, h: layout.h } : note;
  }
  return state.media[id] ?? designObject(state.document.manifest, id);
}
/** Legacy manifests have no layer index; DOM order is their stable tie break. */
export function sceneZIndex(object: DesignSceneObject): number {
  return typeof object.zIndex === "number" && Number.isFinite(object.zIndex) ? Math.trunc(object.zIndex) : 0;
}
export function sceneKeys(state: Pick<DesignSceneState, "document" | "media" | "noteLayouts">, page?: string): string[] {
  const manifest = state.document.manifest;
  const keys = [...manifest.order.map((file) => `board:${file}`), ...Object.keys(manifest.notes).map((id) => `note:${id}`), ...Object.keys(state.media)];
  return keys.filter((id) => {
    const object = sceneObject(state, id);
    return object && (page === undefined || designObjectPage(manifest, object) === page);
  }).sort((left, right) => sceneZIndex(sceneObject(state, left)!) - sceneZIndex(sceneObject(state, right)!));
}
export function sceneBounds(state: Pick<DesignSceneState, "document" | "media" | "selection" | "noteLayouts">, selection = state.selection): DesignBounds | null {
  const objects = selection.map((id) => sceneObject(state, id)).filter((value): value is DesignSceneObject => !!value);
  if (!objects.length) return null;
  const x = Math.min(...objects.map((item) => item.x)), y = Math.min(...objects.map((item) => item.y));
  return { x, y, w: Math.max(...objects.map((item) => item.x + item.w)) - x, h: Math.max(...objects.map((item) => item.y + (item.h ?? 160))) - y };
}
export function sceneSnapMove(state: Pick<DesignSceneState, "document" | "media" | "selection" | "noteLayouts">, selection: string[], delta: { dx: number; dy: number }, scale: number, disabled = false): { dx: number; dy: number; guides: { axis: "x" | "y"; value: number }[] } {
  const result = { ...delta, guides: [] as { axis: "x" | "y"; value: number }[] }, bounds = sceneBounds(state, selection);
  const first = selection.map((id) => sceneObject(state, id)).find(Boolean);
  if (!bounds || !first || disabled) return result;
  const selected = new Set(selection), page = designObjectPage(state.document.manifest, first);
  const others = sceneKeys(state, page).filter((id) => !selected.has(id)).map((id) => sceneObject(state, id)!).filter((object) => !object.hidden);
  for (const axis of ["x", "y"] as const) {
    const length = axis === "x" ? "w" : "h", change = axis === "x" ? "dx" : "dy";
    const points = [bounds[axis] + delta[change], bounds[axis] + delta[change] + bounds[length] / 2, bounds[axis] + delta[change] + bounds[length]];
    let closest: { distance: number; value: number } | undefined;
    for (const object of others) for (const value of [object[axis], object[axis] + (object[length] ?? 160) / 2, object[axis] + (object[length] ?? 160)]) for (const point of points) {
      const distance = value - point;
      if (Math.abs(distance) <= 8 / Math.max(DESIGN_MIN_CAMERA_SCALE, scale) && (!closest || Math.abs(distance) < Math.abs(closest.distance))) closest = { distance, value };
    }
    if (closest) { result[change] += closest.distance; result.guides.push({ axis, value: closest.value }); }
  }
  return result;
}
function cleanSelection(state: Pick<DesignSceneState, "document" | "media" | "noteLayouts">, selection: string[]): string[] {
  const cleaned = [...new Set(selection)].filter((id) => !!sceneObject(state, id));
  return cleaned.length === selection.length && cleaned.every((id, index) => id === selection[index]) ? selection : cleaned;
}
function mediaDifference(before: Record<string, DesignSceneMedia>, after: Record<string, DesignSceneMedia>): DesignSceneMediaEdit[] {
  if (before === after) return [];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((id) => {
    const a = before[id], b = after[id];
    if (a === b) return [];
    if (!a || !b) return a === b ? [] : [{ id, before: a, after: b }];
    const fields = mediaFields.filter((key) => !Object.is(a[key], b[key]));
    return fields.length ? [{ id, before: a, after: b, fields }] : [];
  });
}
/** Coalesce gestures without absorbing unrelated owner updates between pointer moves. */
function mergeMediaEdits(first: DesignSceneMediaEdit[], next: DesignSceneMediaEdit[]): DesignSceneMediaEdit[] {
  const entries = new Map(first.map((edit) => [edit.id, edit]));
  for (const edit of next) {
    const previous = entries.get(edit.id);
    if (!previous) { entries.set(edit.id, edit); continue; }
    if (previous.fields && edit.fields && previous.before && previous.after && edit.before && edit.after) {
      const before = { ...previous.before }, after = { ...previous.after };
      for (const key of edit.fields) {
        if (!previous.fields.includes(key)) Object.assign(before, { [key]: edit.before[key] });
        Object.assign(after, { [key]: edit.after[key] });
      }
      const fields = [...new Set([...previous.fields, ...edit.fields])].filter((key) => !Object.is(before[key], after[key]));
      if (fields.length) entries.set(edit.id, { id: edit.id, before, after, fields }); else entries.delete(edit.id);
    } else {
      const before = previous.before, after = edit.after;
      if (!before && !after) entries.delete(edit.id);
      else if (before && after) {
        const fields = mediaFields.filter((key) => !Object.is(before[key], after[key]));
        if (fields.length) entries.set(edit.id, { id: edit.id, before, after, fields }); else entries.delete(edit.id);
      } else entries.set(edit.id, { id: edit.id, before, after });
    }
  }
  return [...entries.values()];
}
function fieldsPatch(object: DesignSceneMedia, fields: readonly MediaField[]): DesignSceneMediaPatch {
  return Object.fromEntries(fields.map((key) => [key, object[key]])) as DesignSceneMediaPatch;
}
function patchGroupSources(media: Record<string, DesignSceneMedia>, id: string, patch: DesignSceneGroupPatch): Record<string, DesignSceneMedia> {
  return Object.fromEntries(Object.entries(media).map(([key, item]) => [key, item.groupSource?.id === id ? { ...item, groupSource: { ...item.groupSource, ...patch } } : item]));
}
function groupSource(media: Record<string, DesignSceneMedia>, id: string): SparkCreativeCanvasGroup | undefined {
  return Object.values(media).find(item => item.groupSource?.id === id)?.groupSource;
}
function groupPatch(source: SparkCreativeCanvasGroup | undefined, fields: DesignSceneGroupPatch): DesignSceneGroupPatch {
  return Object.fromEntries(Object.keys(fields).map(key => [key, source?.[key as keyof DesignSceneGroupPatch]]));
}
function appendChanges(state: DesignSceneState, edits: DesignSceneMediaEdit[], groupEdits: DesignSceneGroupEdit[] = []): DesignSceneState {
  if (!edits.length && !groupEdits.length) return state;
  let sequence = state.mediaSequence;
  const changes = edits.map((edit): DesignSceneMediaChange => {
    const groupSource = edit.after?.groupSource?.id === edit.after?.group ? edit.after?.groupSource : undefined;
    const requestId = (edit.after ?? edit.before)?.requestId;
    const identity = { sequence: ++sequence, id: edit.id, ...(groupSource ? { groupSource } : {}), ...(requestId ? { requestId } : {}) };
    return edit.after ? edit.fields ? { ...identity, type: "patch", patch: fieldsPatch(edit.after, edit.fields) } : { ...identity, type: "restore", media: edit.after } : { ...identity, type: "remove", ...(edit.before?.kind === "draft" ? { fallbackPage: state.page } : {}) };
  });
  for (const edit of groupEdits) changes.push({ sequence: ++sequence, id: `group:${edit.id}`, type: "group.patch", patch: edit.after });
  return { ...state, mediaSequence: sequence, mediaChanges: [...state.mediaChanges, ...changes] };
}
function replayChanges(media: Record<string, DesignSceneMedia>, changes: DesignSceneMediaChange[], optimistic: Record<string, DesignSceneMedia> = {}): Record<string, DesignSceneMedia> {
  let result = { ...media };
  for (const change of changes) {
    if (change.type === "group.patch") result = patchGroupSources(result, change.id.slice(6), change.patch);
    else if (change.type === "remove") delete result[change.id];
    else if (change.type === "restore") result[change.id] = result[change.id] ? { ...result[change.id], ...fieldsPatch(change.media, mediaFields) } : change.media;
    else if (result[change.id] ?? optimistic[change.id]) result[change.id] = { ...(result[change.id] ?? optimistic[change.id])!, ...change.patch };
  }
  return result;
}
function historyEntry(state: DesignSceneState, label: string, designChanged: boolean, mediaEdits: DesignSceneMediaEdit[]): DesignSceneHistoryEntry {
  return { document: state.document, selection: state.selection, page: state.page, label, designChanged, mediaEdits };
}
function commit(before: DesignSceneState, next: DesignSceneState, label: string, mergeKey?: string): DesignSceneState {
  const designChanged = !same(before.document, next.document), edits = mediaDifference(before.media, next.media);
  if (!designChanged && !edits.length) return next;
  next = appendChanges({ ...next, selection: cleanSelection(next, next.selection), future: [], mergeKey }, edits);
  if (before.gesture) return { ...next, gesture: { ...before.gesture, designChanged: before.gesture.designChanged || designChanged, mediaEdits: mergeMediaEdits(before.gesture.mediaEdits, edits) } };
  if (mergeKey && mergeKey === before.mergeKey && before.past.length) {
    const last = before.past[before.past.length - 1]!;
    return { ...next, past: [...before.past.slice(0, -1), { ...last, designChanged: last.designChanged || designChanged, mediaEdits: mergeMediaEdits(last.mediaEdits, edits) }] };
  }
  return { ...next, past: [...before.past, historyEntry(before, label, designChanged, edits)] };
}
function patchMedia(media: DesignSceneMedia, patch: DesignSceneMediaPatch): DesignSceneMedia {
  const accepted = Object.fromEntries(mediaFields.filter((key) => Object.prototype.hasOwnProperty.call(patch, key)).map((key) => [key, patch[key]])) as DesignSceneMediaPatch;
  for (const key of ["x", "y", "w", "h"] as const) if (Object.prototype.hasOwnProperty.call(accepted, key) && (!Number.isFinite(accepted[key]) || ((key === "w" || key === "h") && accepted[key]! <= 0))) return media;
  for (const key of ["rotation", "zIndex"] as const) if (accepted[key] !== undefined && !Number.isFinite(accepted[key])) return media;
  return { ...media, ...accepted };
}
function patchSelection(state: DesignSceneState, change: (object: DesignSceneObject, id: string) => Partial<SparkDesignCanvasNote>, includeLocked = false): DesignSceneState {
  const manifest = { ...state.document.manifest, boards: { ...state.document.manifest.boards }, notes: { ...state.document.manifest.notes } }, media = { ...state.media };
  for (const id of state.selection) {
    const object = sceneObject(state, id);
    if (!object || object.locked && !includeLocked) continue;
    const patch = change(object, id);
    if (media[id]) media[id] = patchMedia(media[id], patch as DesignSceneMediaPatch);
    else if (id.startsWith("board:")) manifest.boards[id.slice(6)] = { ...object, ...patch } as SparkDesignCanvasBoard;
    else manifest.notes[id.slice(5)] = { ...manifest.notes[id.slice(5)], ...patch } as SparkDesignCanvasNote;
  }
  let next = { ...state, media };
  if (!same(manifest, state.document.manifest)) next = { ...next, ...reduceDesignEditorWithDraft({ ...state, past: [], future: [], gesture: undefined }, { type: "document.edit", manifest }), media, past: state.past, future: state.future, gesture: state.gesture };
  return { ...next, selection: state.selection };
}
function applyInverse(state: DesignSceneState, entry: DesignSceneHistoryEntry): DesignSceneState {
  let media = { ...state.media };
  for (const edit of [...entry.mediaEdits].reverse()) {
    if (edit.fields) { if (media[edit.id] && edit.before) media[edit.id] = { ...patchMedia(media[edit.id], fieldsPatch(edit.before, edit.fields)), ...(edit.fields.includes("group") ? { groupSource: edit.before.groupSource } : {}) }; }
    else if (!edit.before) delete media[edit.id];
    else if (!media[edit.id]) media[edit.id] = edit.before;
  }
  const groupEdits = (entry.groupEdits ?? []).flatMap(edit => {
    const current = groupSource(media, edit.id); if (!current) return [];
    const before = groupPatch(current, edit.before);
    media = patchGroupSources(media, edit.id, edit.before);
    return [{ id: edit.id, before, after: edit.before }];
  });
  const designChanged = entry.designChanged && !same({ ...entry.document, revision: state.document.revision }, state.document);
  return appendChanges({ ...state, media, ...(designChanged ? { document: { ...entry.document, revision: state.document.revision }, epoch: state.epoch + 1, dirty: true, save: state.save.status === "pending" || state.save.status === "conflict" ? state.save : { status: "idle" as const } } : {}), selection: entry.selection, page: entry.page, mergeKey: undefined }, mediaDifference(state.media, media), groupEdits);
}
/** Delegate source/save/recovery behavior without maintaining a second history or selection. */
function delegate(state: DesignSceneState, action: DesignEditorWithDraftAction): DesignSceneState {
  const designSelection = state.selection.filter((id) => !state.media[id]);
  const base = reduceDesignEditorWithDraft({ ...state, selection: designSelection, past: [], future: [], gesture: undefined, mergeKey: undefined }, action);
  const changesSelection = ["board.add", "note.add", "selection.duplicate", "selection.paste", "page.set", "page.add", "page.delete", "load.success", "load.local", "draft.restore", "conflict.accept", "conflict.resolve"].includes(action.type);
  const selection = changesSelection ? base.selection : cleanSelection({ document: base.document, media: state.media, noteLayouts: state.noteLayouts }, state.selection);
  // Only the editor says whether the canvas is still a copy; a read that replaces it leaves the field out.
  const { localCopy: _copy, ...scene } = state;
  const next = { ...scene, ...base, selection, media: state.media, past: state.past, future: state.future, gesture: state.gesture };
  if (["load.success", "load.local", "draft.restore", "conflict.accept", "conflict.resolve"].includes(action.type) && (!sameDesignDocumentContent(base.document, state.document) || !!base.baseline && !!state.baseline && !sameDesignDocumentContent(base.baseline, state.baseline))) return { ...next, past: [], future: [], gesture: undefined };
  if (["save.success", "save.begin", "save.error", "save.conflict", "load.queue", "load.defer", "load.begin", "load.error", "load.success", "load.local", "draft.restore", "conflict.resolve", "camera.set", "tool.set", "space.set", "page.set"].includes(action.type)) return next;
  return commit(state, next, base.past[base.past.length - 1]?.label ?? "修改画布", "mergeKey" in action ? action.mergeKey : undefined);
}

function reduceDesignScene(state: DesignSceneState, action: DesignSceneAction): DesignSceneState {
  if (state.localCopy && !designPendingReadAllowsAction(action.type)) return state;
  switch (action.type) {
    case "notes.layout": {
      const layouts = Object.fromEntries(Object.entries(action.layouts).filter(([id, layout]) => layout.note === state.document.manifest.notes[id] && Number.isFinite(layout.w) && Number.isFinite(layout.h) && layout.w > 0 && layout.h > 0));
      return { ...state, noteLayouts: layouts };
    }
    case "document.replace": return createDesignSceneState(action.document);
    case "media.sync": {
      state = adoptDesignSceneMediaSuccessors(state, action.media);
      const media = replayChanges(action.media, state.mediaChanges, state.media);
      return { ...state, media, selection: cleanSelection({ ...state, media }, state.selection) };
    }
    case "media.ack": {
      if (action.through < state.mediaAcknowledgedSequence) return state;
      const mediaChanges = state.mediaChanges.filter((change) => change.sequence > action.through);
      state = { ...state, mediaChanges };
      if (action.media) state = adoptDesignSceneMediaSuccessors(state, action.media);
      const media = action.media ? replayChanges(action.media, state.mediaChanges, state.media) : state.media;
      return { ...state, media, mediaAcknowledgedSequence: Math.max(state.mediaAcknowledgedSequence, Math.min(action.through, state.mediaSequence)), selection: cleanSelection({ ...state, media }, state.selection) };
    }
    case "media.add": return state.media[action.media.id] ? state : commit(state, { ...state, media: { ...state.media, [action.media.id]: action.media }, selection: [action.media.id] }, "添加素材");
    case "media.remove": {
      if (!state.media[action.id] || state.media[action.id].locked) return state;
      const media = { ...state.media }; delete media[action.id];
      return commit(state, { ...state, media }, "删除素材");
    }
    case "media.patch": return !state.media[action.id] ? state : commit(state, { ...state, media: { ...state.media, [action.id]: patchMedia(state.media[action.id], action.patch) } }, "修改素材", action.mergeKey);
    case "group.patch": {
      const source = groupSource(state.media, action.id); if (!source) return state;
      // An empty optional title means removal, including in history and owner saves.
      const patch = Object.prototype.hasOwnProperty.call(action.patch, "title") ? { ...action.patch, title: action.patch.title?.trim() || undefined } : action.patch;
      const after = Object.fromEntries(groupFields.filter(key => Object.prototype.hasOwnProperty.call(patch, key) && !Object.is(source[key], patch[key])).map(key => [key, patch[key]])) as DesignSceneGroupPatch;
      if (!Object.keys(after).length) return state;
      for (const key of ["x", "y", "width", "height"] as const) if (Object.prototype.hasOwnProperty.call(after, key) && (!Number.isFinite(after[key]) || ((key === "width" || key === "height") && after[key]! <= 0))) return state;
      const groupEdits = [{ id: action.id, before: groupPatch(source, after), after }];
      const next = appendChanges({ ...state, media: patchGroupSources(state.media, action.id, after), future: [], mergeKey: undefined }, [], groupEdits);
      return { ...next, past: [...state.past, { ...historyEntry(state, "修改组合", false, []), groupEdits }] };
    }
    case "media.record": {
      const object = state.media[action.id]; if (!object) return state;
      const edits = mediaDifference(action.before ? { [action.id]: action.before } : {}, { [action.id]: object });
      if (!edits.length) return state;
      if (state.gesture) return { ...state, future: [], gesture: { ...state.gesture, mediaEdits: mergeMediaEdits(state.gesture.mediaEdits, edits) } };
      if (action.mergeKey && action.mergeKey === state.mergeKey && state.past.length) {
        const last = state.past[state.past.length - 1]!;
        return { ...state, future: [], past: [...state.past.slice(0, -1), { ...last, mediaEdits: mergeMediaEdits(last.mediaEdits, edits) }] };
      }
      return { ...state, future: [], mergeKey: action.mergeKey, past: [...state.past, historyEntry(state, action.label ?? "添加素材", false, edits)] };
    }
    case "selection.set": {
      const incoming = cleanSelection(state, action.selection);
      const selection = action.mode === "toggle" ? [...state.selection.filter((id) => !incoming.includes(id)), ...incoming.filter((id) => !state.selection.includes(id))] : action.mode === "add" ? [...new Set([...state.selection, ...incoming])] : incoming;
      return { ...state, selection, mergeKey: undefined };
    }
    case "gesture.begin": return state.gesture ? state : { ...state, gesture: { ...historyEntry(state, action.label ?? "调整画布", false, []), wasDirty: state.dirty, future: state.future }, mergeKey: undefined };
    case "gesture.commit": {
      const gesture = state.gesture; if (!gesture) return state;
      const designChanged = !same({ ...gesture.document, revision: state.document.revision }, state.document);
      const changed = designChanged || gesture.mediaEdits.length > 0;
      const { future: _future, wasDirty: _wasDirty, ...entry } = gesture;
      return { ...state, gesture: undefined, mergeKey: undefined, past: changed ? [...state.past, { ...entry, designChanged }] : state.past, future: changed ? state.future : gesture.future, dirty: designChanged ? state.dirty : gesture.wasDirty || gesture.document.revision !== state.document.revision };
    }
    case "gesture.cancel": {
      const gesture = state.gesture; if (!gesture) return state;
      const next = applyInverse(state, gesture);
      return { ...next, gesture: undefined, future: gesture.future, selection: cleanSelection(next, gesture.selection), dirty: gesture.wasDirty || gesture.document.revision !== state.document.revision };
    }
    case "undo": case "redo": {
      if (state.gesture) return designSceneReducer(state, { type: "gesture.cancel" });
      const undo = action.type === "undo", entries = undo ? state.past : state.future, entry = entries[entries.length - 1];
      if (!entry) return state;
      const next = applyInverse(state, entry), inverse = { ...historyEntry(state, entry.label, !same(state.document, next.document), mediaDifference(state.media, next.media)), groupEdits: entry.groupEdits?.map(edit => ({ id: edit.id, before: groupPatch(groupSource(state.media, edit.id), edit.before), after: groupPatch(groupSource(next.media, edit.id), edit.before) })) };
      return { ...next, selection: cleanSelection(next, next.selection), past: undo ? state.past.slice(0, -1) : [...state.past, inverse], future: undo ? [...state.future, inverse] : state.future.slice(0, -1) };
    }
    case "selection.move": return !Number.isFinite(action.dx) || !Number.isFinite(action.dy) ? state : commit(state, patchSelection(state, (object) => ({ x: object.x + action.dx, y: object.y + action.dy })), "移动对象", action.mergeKey);
    case "selection.resize": {
      const old = sceneBounds(state, state.selection.filter((id) => !sceneObject(state, id)?.locked));
      if (!old || action.bounds.w <= 0 || action.bounds.h <= 0 || !Object.values(action.bounds).every(Number.isFinite)) return state;
      const sx = action.bounds.w / Math.max(1, old.w), sy = action.bounds.h / Math.max(1, old.h), from = action.origin ?? old;
      return commit(state, patchSelection(state, (object, id) => {
        const box = { x: action.bounds.x + (object.x - old.x) * sx, y: action.bounds.y + (object.y - old.y) * sy, w: Math.max(1, object.w * sx), h: Math.max(1, (object.h ?? 160) * sy) };
        const authored = id.startsWith("note:") ? state.document.manifest.notes[id.slice(5)] : undefined;
        // Stickies and titles store limits (`maxW`, `maxH`), not a fixed box.
        if (authored && ["note", "text", "title"].includes(authored.type ?? "note")) return designTextResizePatch(authored, { w: object.w, h: object.h ?? 160 }, box, { width: Math.abs(action.bounds.w - from.w) > .5, height: Math.abs(action.bounds.h - from.h) > .5 });
        return { ...box, ...(id.startsWith("note:") && "points" in object && Array.isArray(object.points) ? { points: (object.points as [number, number][]).map(([x, y]): [number, number] => [x * sx, y * sy]) } : {}) };
      }), "调整大小", action.mergeKey);
    }
    // Notes turn in whole degrees, as the canvas file stores them; what is drawn is what is saved.
    case "selection.rotate": return !Number.isFinite(action.rotation) ? state : commit(state, patchSelection(state, (_, id) => ({ rotation: id.startsWith("note:") ? canvasNoteRotation(action.rotation) : ((action.rotation % 360) + 360) % 360 })), "旋转对象", action.mergeKey);
    case "selection.align": {
      const bounds = sceneBounds(state); if (!bounds) return state;
      return commit(state, patchSelection(state, (object) => action.alignment === "left" ? { x: bounds.x } : action.alignment === "center" ? { x: bounds.x + (bounds.w - object.w) / 2 } : action.alignment === "right" ? { x: bounds.x + bounds.w - object.w } : action.alignment === "top" ? { y: bounds.y } : action.alignment === "middle" ? { y: bounds.y + (bounds.h - (object.h ?? 160)) / 2 } : { y: bounds.y + bounds.h - (object.h ?? 160) }), "对齐对象");
    }
    case "selection.distribute": {
      const axis = action.axis, length = axis === "x" ? "w" : "h";
      const objects = state.selection.map((id) => ({ id, object: sceneObject(state, id) })).filter((item): item is { id: string; object: DesignSceneObject } => !!item.object && !item.object.locked).sort((a, b) => a.object[axis] - b.object[axis]);
      if (objects.length < 3) return state;
      const first = objects[0]!.object, last = objects[objects.length - 1]!.object;
      const gap = (last[axis] + (last[length] ?? 160) - first[axis] - objects.reduce((sum, item) => sum + (item.object[length] ?? 160), 0)) / (objects.length - 1);
      let cursor = first[axis]; const positions = new Map<string, number>();
      for (const { id, object } of objects) { positions.set(id, cursor); cursor += (object[length] ?? 160) + gap; }
      return commit(state, patchSelection(state, (_, id) => positions.has(id) ? { [axis]: positions.get(id)! } : {}), "均匀分布");
    }
    case "selection.flags": return commit(state, patchSelection(state, () => ({ ...(action.locked === undefined ? {} : { locked: action.locked }), ...(action.hidden === undefined ? {} : { hidden: action.hidden }) }), true), "修改对象状态");
    case "selection.group": {
      const eligible = state.selection.filter((id) => { const object = sceneObject(state, id); return object && !object.locked && (!action.group || !object.hidden) && designObjectPage(state.document.manifest, object) === state.page; });
      if (action.group && eligible.length < 2) return state;
      const groups = new Set(eligible.map((id) => sceneObject(state, id)?.group).filter(Boolean));
      const selection = action.group ? eligible : sceneKeys(state, state.page).filter((id) => groups.has(sceneObject(state, id)?.group));
      const next = patchSelection({ ...state, selection }, () => ({ group: action.group ?? undefined }));
      return commit(state, { ...next, selection: state.selection }, action.group ? "组合对象" : "取消组合");
    }
    case "selection.order": {
      const selected = new Set(state.selection.filter(id => { const object = sceneObject(state, id); return object && !object.locked; }));
      const pages = new Set([...selected].map(id => designObjectPage(state.document.manifest, sceneObject(state, id)!)));
      const indices = new Map<string, number>();
      for (const page of pages) {
        const original = sceneKeys(state, page);
        let ordered = [...original];
        if (action.direction === "front" || action.direction === "back") {
          const yes = ordered.filter(id => selected.has(id)), no = ordered.filter(id => !selected.has(id));
          ordered = action.direction === "front" ? [...no, ...yes] : [...yes, ...no];
        } else if (action.direction === "forward") {
          for (let i = ordered.length - 2; i >= 0; i--) if (selected.has(ordered[i]!) && !selected.has(ordered[i + 1]!)) [ordered[i], ordered[i + 1]] = [ordered[i + 1]!, ordered[i]!];
        } else for (let i = 1; i < ordered.length; i++) if (selected.has(ordered[i]!) && !selected.has(ordered[i - 1]!)) [ordered[i], ordered[i - 1]] = [ordered[i - 1]!, ordered[i]!];
        // Normalize only pages whose visible order changed. Relative order
        // remains stable inside both the selection and its unselected peers.
        if (ordered.some((id, index) => id !== original[index])) for (const [index, id] of ordered.entries()) indices.set(id, index);
      }
      if (!indices.size) return state;
      const next = patchSelection({ ...state, selection: [...indices.keys()] }, (_, id) => ({ zIndex: indices.get(id)! }), true);
      return commit(state, { ...next, selection: state.selection }, "调整叠放顺序");
    }
    case "selection.delete": case "page.delete": {
      const next = delegate(state, action);
      if (action.type === "page.delete" && next.document === state.document) return state;
      const targets = action.type === "page.delete" ? sceneKeys(state, action.id) : state.selection, media = { ...state.media };
      for (const id of targets) {
        const object = media[id]; if (!object) continue;
        const source = object.source;
        const activeDraft = object.kind === "draft" && source && typeof source === "object" && "phase" in source
          && (source.phase === "submitting" || source.phase === "waiting_review");
        // Pending submissions/reviews cannot be dismissed by their owner. Move
        // the form instead, so its eventual result inherits a surviving page.
        if (action.type === "page.delete" && activeDraft) media[id] = { ...object, page: next.page };
        else if (action.type === "page.delete" || !object.locked) delete media[id];
      }
      return commit(state, { ...next, media, past: state.past, future: state.future, gesture: state.gesture }, action.type === "page.delete" ? "删除页面" : "删除对象");
    }
    case "selection.duplicate": case "selection.paste": {
      const source = action.type === "selection.paste" ? "media" in action ? action.media ?? {} : {} : state.media;
      const selection = action.type === "selection.paste" ? action.selection : state.selection;
      const copiedNotes = selection.filter((id) => id.startsWith("note:") && Object.prototype.hasOwnProperty.call((action.type === "selection.paste" ? action.document : state.document).manifest.notes, id.slice(5))).length;
      if (copiedNotes > designNoteCapacity(state.document.manifest)) return state;
      let next = delegate(state, action);
      const media = { ...state.media }, copied: string[] = [], groups = new Map<string, string>();
      const sourceDocument = action.type === "selection.paste" ? action.document : state.document;
      const originals = selection.filter((id) => !!designObject(sourceDocument.manifest, id));
      const usedGroups = new Set(sceneKeys(state).map((id) => sceneObject(state, id)?.group).filter((group): group is string => typeof group === "string"));
      const allocateGroup = (group: string, preferred = `${group}-${action.suffix || "copy"}`) => {
        if (groups.has(group)) return groups.get(group)!;
        let name = preferred, index = 2;
        while (usedGroups.has(name)) name = `${preferred}-${index++}`;
        usedGroups.add(name); groups.set(group, name); return name;
      };
      // Reuse the design reducer's group identity, including its collision suffix.
      for (const [index, id] of originals.entries()) {
        const group = designObject(sourceDocument.manifest, id)?.group, copiedId = next.selection[index];
        if (typeof group !== "string" || !copiedId) continue;
        const copiedObject = sceneObject(next, copiedId), preferred = copiedObject?.group;
        const name = allocateGroup(group, typeof preferred === "string" ? preferred : undefined);
        if (copiedObject && copiedObject.group !== name) {
          const manifest = { ...next.document.manifest, boards: { ...next.document.manifest.boards }, notes: { ...next.document.manifest.notes } };
          if (copiedId.startsWith("board:")) manifest.boards[copiedId.slice(6)] = { ...copiedObject, group: name } as SparkDesignCanvasBoard;
          else manifest.notes[copiedId.slice(5)] = { ...copiedObject, group: name } as SparkDesignCanvasNote;
          next = { ...next, document: { ...next.document, manifest } };
        }
      }
      for (const id of selection) {
        const object = source[id]; if (!object) continue;
        let newId = `${id}-${action.suffix || "copy"}`, index = 2;
        while (media[newId]) newId = `${id}-${action.suffix || "copy"}-${index++}`;
        const group = object.group ? allocateGroup(object.group) : undefined;
        media[newId] = { ...object, id: newId, ...(object.kind === "draft" ? { requestId: undefined } : {}), x: object.x + (action.dx ?? 40), y: object.y + (action.dy ?? 40), locked: false, page: state.page, group, groupSource: object.groupSource && group ? { ...object.groupSource, id: group, x: object.groupSource.x + (action.dx ?? 40), y: object.groupSource.y + (action.dy ?? 40) } : undefined };
        copied.push(newId);
      }
      return commit(state, { ...next, media, selection: [...next.selection, ...copied], past: state.past, future: state.future, gesture: state.gesture }, "复制对象");
    }
    default: return delegate(state, action);
  }
}
export function designSceneReducer(state: DesignSceneState, action: DesignSceneAction): DesignSceneState {
  return boundDesignHistory(state, reduceDesignScene(state, action));
}
