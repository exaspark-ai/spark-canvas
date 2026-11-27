import { SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT, SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE, SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE, SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE, type SparkDesignCanvasBoard, type SparkDesignCanvasDocument, type SparkDesignCanvasNote } from "@spark-canvas/contracts";

const world = SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE;
function bounded(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
/** Interactive edits use the public geometry envelope before rendering/saving.
 * Incoming persisted documents are still validated at the server boundary. */
export function constrainDesignCanvasGeometry(before: SparkDesignCanvasDocument, next: SparkDesignCanvasDocument): SparkDesignCanvasDocument {
  if (before.manifest === next.manifest) return next;
  let manifest = next.manifest;
  for (const kind of ["boards", "notes"] as const) {
    if (before.manifest[kind] === next.manifest[kind]) continue;
    let collection = next.manifest[kind];
    for (const [id, item] of Object.entries(collection)) {
      const previous = before.manifest[kind][id];
      if (previous === item) continue;
      const artboard = kind === "boards", minSize = artboard ? SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE : Number.MIN_VALUE;
      const maxSize = artboard ? SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE : world;
      const patch: Record<string, unknown> = {};
      for (const axis of ["x", "y"] as const) {
        const value = bounded(item[axis], -world, world, previous?.[axis] ?? 0);
        if (value !== item[axis]) patch[axis] = value;
      }
      const width = bounded(item.w, minSize, maxSize, previous?.w ?? 1);
      if (width !== item.w) patch.w = width;
      if (item.h !== undefined) {
        const height = bounded(item.h, artboard ? minSize : 0, artboard ? SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT : world, previous?.h ?? (artboard ? 1 : 0));
        if (height !== item.h) patch.h = height;
      }
      if (!artboard) {
        const note = item as SparkDesignCanvasNote;
        if (note.maxH !== undefined) {
          const maxH = bounded(note.maxH, Number.MIN_VALUE, world, (previous as SparkDesignCanvasNote | undefined)?.maxH ?? 1);
          if (maxH !== note.maxH) patch.maxH = maxH;
        }
        if (note.points) {
          let changed = false;
          const points = note.points.map(([x, y]): [number, number] => {
            const point: [number, number] = [bounded(x, -world, world, 0), bounded(y, -world, world, 0)];
            if (point[0] !== x || point[1] !== y) changed = true;
            return point;
          });
          if (changed) patch.points = points;
        }
      }
      if (!Object.keys(patch).length) continue;
      if (collection === next.manifest[kind]) collection = { ...collection };
      collection[id] = { ...item, ...patch } as SparkDesignCanvasBoard & SparkDesignCanvasNote;
    }
    if (collection !== next.manifest[kind]) manifest = { ...manifest, [kind]: collection };
  }
  return manifest === next.manifest ? next : { ...next, manifest };
}
