import type { DesignCamera } from "./designEditor";

type Viewport = { width: number; height: number };
type ObjectBounds = { x: number; y: number; w: number; h?: number; rotation?: number };

/** Keep only the group with an uncommitted name editor alive across panning. */
export function mountedDesignSceneGroups<T extends { id: string; bounds: ObjectBounds }>(groups: readonly T[], camera: DesignCamera, viewport: Viewport, editingGroupId?: string, visible = true): T[] {
  return groups.filter(group => group.id === editingGroupId || visible && designSceneIntersectsViewport(group.bounds, camera, viewport));
}

/** Keep the preload margin consistent on screen at every zoom level. */
export function designSceneIntersectsViewport(object: ObjectBounds, camera: DesignCamera, viewport: Viewport, margin = 200): boolean {
  if (viewport.width <= 0 || viewport.height <= 0) return false;
  const width = object.w, height = object.h ?? 160;
  const radians = (object.rotation ?? 0) * Math.PI / 180;
  const halfWidth = (Math.abs(Math.cos(radians)) * width + Math.abs(Math.sin(radians)) * height) / 2;
  const halfHeight = (Math.abs(Math.sin(radians)) * width + Math.abs(Math.cos(radians)) * height) / 2;
  const centerX = (object.x + width / 2) * camera.scale + camera.x;
  const centerY = (object.y + height / 2) * camera.scale + camera.y;
  return centerX + halfWidth * camera.scale >= -margin && centerX - halfWidth * camera.scale <= viewport.width + margin
    && centerY + halfHeight * camera.scale >= -margin && centerY - halfHeight * camera.scale <= viewport.height + margin;
}

/** Bezier control points can overshoot the endpoints when connecting backwards. */
export function designConnectionIntersectsViewport(from: ObjectBounds, to: ObjectBounds, camera: DesignCamera, viewport: Viewport): boolean {
  const start = { x: from.x + from.w, y: from.y + (from.h ?? 160) / 2 };
  const end = { x: to.x, y: to.y + (to.h ?? 160) / 2 };
  const gap = Math.max(60, Math.abs(end.x - start.x) * .45);
  const left = Math.min(start.x, end.x - gap), right = Math.max(end.x, start.x + gap);
  return designSceneIntersectsViewport({ x: left, y: Math.min(start.y, end.y), w: right - left, h: Math.abs(start.y - end.y) }, camera, viewport);
}

/** Bound decoded media, not scene capacity. Tiny overview cards keep their
 * geometry and selection without allocating a player or image decoder. */
export function designSceneMediaPreviews(
  objects: readonly (ObjectBounds & { id: string })[], camera: DesignCamera,
  viewport: Viewport, selection: readonly string[],
): Set<string> {
  const active = selection.length === 1 ? selection[0] : undefined;
  const ranked = objects.filter(object => designSceneIntersectsViewport(object, camera, viewport))
    .map(object => ({ id: object.id, active: object.id === active,
      size: Math.min(object.w, object.h ?? 160) * camera.scale,
      distance: Math.hypot((object.x + object.w / 2) * camera.scale + camera.x - viewport.width / 2,
        (object.y + (object.h ?? 160) / 2) * camera.scale + camera.y - viewport.height / 2) }))
    .filter(object => object.active || object.size >= 48)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.distance - b.distance);
  return new Set(ranked.slice(0, 64).map(object => object.id));
}
