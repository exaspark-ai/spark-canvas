import type { DesignBounds, DesignCamera } from "./designEditor";

export interface DesignMinimapObject extends DesignBounds {
  id: string;
  kind?: "design" | "note" | "media";
  selected?: boolean;
}
export interface DesignMinimapViewport { width: number; height: number }
export interface DesignMinimapGeometry {
  width: number;
  height: number;
  world: DesignBounds;
  scale: number;
  offset: { x: number; y: number };
  viewport: DesignBounds;
  objects: DesignMinimapObject[];
}
const finiteBox = (box: DesignBounds) => [box.x, box.y, box.w, box.h, box.x + box.w, box.y + box.h].every(Number.isFinite) && box.w > 0 && box.h > 0;

/** Screen-sized geometry keeps the map readable at every canvas zoom level.
 * Callers supply only visible objects from the current page. */
export function designMinimapGeometry(objects: readonly DesignMinimapObject[], camera: DesignCamera, viewport: DesignMinimapViewport): DesignMinimapGeometry | undefined {
  if (![camera.x, camera.y, camera.scale, viewport.width, viewport.height].every(Number.isFinite) || camera.scale <= 0 || viewport.width <= 0 || viewport.height <= 0) return undefined;
  const visible = { x: -camera.x / camera.scale, y: -camera.y / camera.scale, w: viewport.width / camera.scale, h: viewport.height / camera.scale };
  if (!finiteBox(visible)) return undefined;
  const validObjects = objects.filter(finiteBox);
  let left = visible.x, top = visible.y, right = visible.x + visible.w, bottom = visible.y + visible.h;
  for (const object of validObjects) {
    left = Math.min(left, object.x); top = Math.min(top, object.y);
    right = Math.max(right, object.x + object.w); bottom = Math.max(bottom, object.y + object.h);
  }
  const world = { x: left, y: top, w: right - left, h: bottom - top };
  if (!finiteBox(world)) return undefined;
  const width = 200, height = 128, padding = 10;
  const scale = Math.min((width - padding * 2) / world.w, (height - padding * 2) / world.h);
  if (!Number.isFinite(scale) || scale <= 0) return undefined;
  const offset = { x: (width - world.w * scale) / 2, y: (height - world.h * scale) / 2 };
  const map = (box: DesignBounds): DesignBounds => ({ x: offset.x + (box.x - world.x) * scale, y: offset.y + (box.y - world.y) * scale, w: box.w * scale, h: box.h * scale });
  return { width, height, world, scale, offset, viewport: map(visible), objects: validObjects.map(object => ({ ...object, ...map(object) })) };
}

/** Recenter the real viewport at a map point without changing the user's zoom. */
export function designMinimapCameraAt(map: DesignMinimapGeometry, point: { x: number; y: number }, camera: DesignCamera, viewport: DesignMinimapViewport): DesignCamera {
  if (![point.x, point.y].every(Number.isFinite)) return camera;
  const x = map.world.x + (Math.max(0, Math.min(map.width, point.x)) - map.offset.x) / map.scale;
  const y = map.world.y + (Math.max(0, Math.min(map.height, point.y)) - map.offset.y) / map.scale;
  const next = { x: viewport.width / 2 - x * camera.scale, y: viewport.height / 2 - y * camera.scale, scale: camera.scale };
  return [next.x, next.y].every(Number.isFinite) ? next : camera;
}

export function designMinimapPanCamera(camera: DesignCamera, viewport: DesignMinimapViewport, key: string, fast = false): DesignCamera {
  const fraction = fast ? .5 : .1;
  switch (key) {
    case "ArrowLeft": return { ...camera, x: camera.x + viewport.width * fraction };
    case "ArrowRight": return { ...camera, x: camera.x - viewport.width * fraction };
    case "ArrowUp": return { ...camera, y: camera.y + viewport.height * fraction };
    case "ArrowDown": return { ...camera, y: camera.y - viewport.height * fraction };
    default: return camera;
  }
}
