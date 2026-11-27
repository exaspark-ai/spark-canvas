import type { SparkCreativeCanvasGroup } from "@spark-canvas/contracts";
import { designObjectPage, type DesignBounds } from "./designEditor";
import { sceneBounds, sceneKeys, sceneObject, type DesignSceneState } from "./designScene";

type Scene = Pick<DesignSceneState, "document" | "media" | "selection" | "page">;

/** A click selects the visible siblings on this page, never distant/hidden objects. */
export function sceneSelectionMembers(state: Scene, id: string, options: { includeHidden?: boolean; includeLocked?: boolean } = {}): string[] {
  const object = sceneObject(state, id);
  if (!object) return [];
  const page = designObjectPage(state.document.manifest, object);
  return (object.group ? sceneKeys(state, page).filter((key) => sceneObject(state, key)?.group === object.group) : [id])
    .filter((key) => { const member = sceneObject(state, key)!; return (options.includeHidden || !member.hidden) && (options.includeLocked !== false || !member.locked); });
}

export interface DesignSceneGroupProjection {
  id: string;
  page: string;
  memberIds: string[];
  visibleMemberIds: string[];
  dragMemberId?: string;
  bounds: DesignBounds;
  /** Smallest frame that still contains the visible members and title padding. */
  minimumBounds: DesignBounds;
  title?: string;
  color?: string;
  kind: SparkCreativeCanvasGroup["kind"];
  locked: boolean;
  selected: boolean;
  persisted: boolean;
  /** Partial page/visibility projections auto-fit; only a whole frame can be resized. */
  resizable: boolean;
}

/** Frames are derived views; Creative owns media membership and frame metadata. */
export function sceneGroups(state: Scene, ownerGroups: readonly SparkCreativeCanvasGroup[] = []): DesignSceneGroupProjection[] {
  const groups = new Map<string, string[]>(), owner = new Map(ownerGroups.map((group) => [group.id, group]));
  const selectedIds = new Set(state.selection);
  for (const item of Object.values(state.media)) if (item.groupSource) owner.set(item.groupSource.id, item.groupSource);
  for (const id of sceneKeys(state, state.page)) {
    const group = sceneObject(state, id)?.group;
    if (typeof group !== "string" || !group) continue;
    const members = groups.get(group);
    if (members) members.push(id); else groups.set(group, [id]);
  }
  return [...groups].flatMap(([id, memberIds]) => {
    const visibleMemberIds = memberIds.filter((key) => !sceneObject(state, key)?.hidden);
    const visibleIds = new Set(visibleMemberIds);
    const bounds = sceneBounds(state, visibleMemberIds);
    if (!bounds) return [];
    const metadata = owner.get(id);
    // A frame with hidden or other-page members must not disclose their bounds.
    const complete = metadata && metadata.nodeIds.every((nodeId) => visibleIds.has(`media:${nodeId}`));
    const visibleBounds = { x: bounds.x - 24, y: bounds.y - 48, w: bounds.w + 48, h: bounds.h + 72 };
    // Optimistic scene movement precedes Creative's acknowledgement. Carry the
    // frame using the same delta instead of briefly stretching back to its old origin.
    const original = complete ? metadata.nodeIds.map((nodeId) => {
      const member = state.media[`media:${nodeId}`]!, source = member.source as Partial<{ x: number; y: number; width: number; height: number }> | undefined;
      return source && [source.x, source.y, source.width, source.height].every((value) => typeof value === "number" && Number.isFinite(value))
        ? { x: source.x!, y: source.y!, w: source.width!, h: source.height! } : member;
    }) : [];
    const live = complete ? sceneBounds(state, metadata.nodeIds.map((nodeId) => `media:${nodeId}`)) : null;
    const before = original.length ? { x: Math.min(...original.map((item) => item.x)), y: Math.min(...original.map((item) => item.y)), right: Math.max(...original.map((item) => item.x + item.w)), bottom: Math.max(...original.map((item) => item.y + item.h)) } : null;
    const frame = complete && live && before ? { x: metadata.x + live.x - before.x, y: metadata.y + live.y - before.y, w: metadata.width + live.w - (before.right - before.x), h: metadata.height + live.h - (before.bottom - before.y) } : null;
    const frameBounds = frame ? {
      x: Math.min(frame.x, visibleBounds.x), y: Math.min(frame.y, visibleBounds.y),
      w: Math.max(frame.x + frame.w, visibleBounds.x + visibleBounds.w) - Math.min(frame.x, visibleBounds.x),
      h: Math.max(frame.y + frame.h, visibleBounds.y + visibleBounds.h) - Math.min(frame.y, visibleBounds.y),
    } : visibleBounds;
    return [{ id, page: state.page, memberIds, visibleMemberIds, dragMemberId: visibleMemberIds.find(key => !sceneObject(state, key)?.locked), bounds: frameBounds, minimumBounds: visibleBounds, title: metadata?.title, color: metadata?.color,
      kind: metadata?.kind ?? "group", locked: visibleMemberIds.every((key) => sceneObject(state, key)?.locked),
      selected: visibleMemberIds.every((key) => selectedIds.has(key)), persisted: !!metadata, resizable: !!complete }];
  });
}

export type DesignSceneGroupResizeHandle = "nw" | "ne" | "se" | "sw";
export function resizeDesignSceneGroupFrame(bounds: DesignBounds, minimum: DesignBounds, handle: DesignSceneGroupResizeHandle, delta: { dx: number; dy: number }): DesignBounds {
  const left = handle.includes("w") ? Math.min(bounds.x + delta.dx, minimum.x) : bounds.x;
  const top = handle.includes("n") ? Math.min(bounds.y + delta.dy, minimum.y) : bounds.y;
  const right = handle.includes("e") ? Math.max(bounds.x + bounds.w + delta.dx, minimum.x + minimum.w) : bounds.x + bounds.w;
  const bottom = handle.includes("s") ? Math.max(bounds.y + bounds.h + delta.dy, minimum.y + minimum.h) : bounds.y + bounds.h;
  return { x: left, y: top, w: right - left, h: bottom - top };
}

export interface DesignSceneGroupResizeGesture {
  pointerId: number;
  start: { x: number; y: number };
  original: DesignBounds;
  minimum: DesignBounds;
  handle: DesignSceneGroupResizeHandle;
  scale: number;
  preview: DesignBounds;
}
type ResizeAction = { type: "begin"; gesture: Omit<DesignSceneGroupResizeGesture, "preview"> }
  | { type: "move"; pointerId: number; x: number; y: number }
  | { type: "cancel" };
/** Only local feedback lives here; persistence happens once after pointerup. */
export function designSceneGroupResizeReducer(state: DesignSceneGroupResizeGesture | undefined, action: ResizeAction): DesignSceneGroupResizeGesture | undefined {
  if (action.type === "cancel") return undefined;
  if (action.type === "begin") return { ...action.gesture, preview: action.gesture.original };
  if (!state || state.pointerId !== action.pointerId) return state;
  return { ...state, preview: resizeDesignSceneGroupFrame(state.original, state.minimum, state.handle, { dx: (action.x - state.start.x) / state.scale, dy: (action.y - state.start.y) / state.scale }) };
}
