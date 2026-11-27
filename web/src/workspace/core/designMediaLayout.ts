import type { DesignCamera } from "./designEditor";
interface Box { x: number; y: number; w: number; h: number }

/** Keep the preferred branch position unless it actually overlaps another
 * object. Lower rows of the same canvas must not push every new card offscreen. */
export function designMediaCreationPosition(occupied: readonly Box[], preferred: {x:number;y:number}, size: {w:number;h:number}, gap = 80): {x:number;y:number} {
  const point = {...preferred};
  const column = occupied.filter(box => point.x < box.x + box.w + gap && box.x < point.x + size.w + gap).sort((a,b) => a.y - b.y);
  for (const box of column) if (point.y < box.y + box.h + gap && box.y < point.y + size.h + gap) point.y = box.y + box.h + gap;
  return point;
}

/** Reveal a newly requested card with room for its composer. Existing visible
 * cards keep the current camera, and regular selections never invoke this. */
export function revealDesignMedia(camera: DesignCamera, box: Box, viewport: {width:number;height:number}): DesignCamera {
  const top = 160, bottom = 300, margin = 24;
  if (viewport.width <= margin * 2 || viewport.height <= 0 || box.w <= 0 || box.h <= 0) return camera;
  const scale = Math.min(camera.scale, (viewport.width - margin * 2) / box.w, Math.max(100, viewport.height - top - bottom) / box.h);
  const width = box.w * scale, height = box.h * scale;
  const left = box.x * scale + camera.x, y = box.y * scale + camera.y;
  const nextLeft = Math.max(margin, Math.min(left, viewport.width - width - margin));
  const nextTop = Math.max(top, Math.min(y, viewport.height - height - bottom));
  return { x: nextLeft - box.x * scale, y: nextTop - box.y * scale, scale };
}
