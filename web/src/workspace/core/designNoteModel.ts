import { CANVAS_STICKY_FILL, CANVAS_STICKY_INK, type SparkDesignCanvasNote } from "@spark-canvas/contracts";
import type { DesignBounds } from "./designEditor";
import { designNoteBold, designNoteIsTitle, designNoteSize, designStickyMaxHeight } from "./designNoteTypography";

/**
 * Ids sort in creation order. The canvas file lists its notes in key order and nothing else records which one is on
 * top, so a note made later must sort after the ones made before it.
 */
export function designNoteId(now = Date.now(), random = Math.random()): string {
  return `object-${now.toString(36).padStart(9, "0")}${random.toString(36).slice(2, 5).padEnd(3, "0")}`;
}

export type DesignNoteTool = "text" | "note" | "draw" | "rect" | "ellipse" | "line" | "arrow";
/** The note a tool leaves behind. A sticky is 240 px wide; a text object is a `title1` at 24 px, not bold. */
export function designToolNote(tool: DesignNoteTool, bounds: DesignBounds, points: [number, number][], page: string, labels: { text: string; note: string }, dragged: boolean): SparkDesignCanvasNote {
  const at = { x: bounds.x, y: bounds.y, ...(page ? { page } : {}) };
  if (tool === "note") return { ...at, type: "note", w: dragged ? Math.max(1, bounds.w) : 240, text: labels.note };
  if (tool === "text") return { ...at, type: "title", w: 240, size: 24, bold: false, text: labels.text };
  const frame = { ...at, w: bounds.w, h: bounds.h, stroke: "#858c99", strokeWidth: 2 };
  const relative = (list: [number, number][]) => list.map(([x, y]): [number, number] => [x - bounds.x, y - bounds.y]);
  if (tool === "rect" || tool === "ellipse") return { ...frame, type: tool, fill: "#b5ccea" };
  if (tool === "draw") return { ...frame, type: "pen", points: relative(points) };
  return { ...frame, type: tool, points: points.length > 1 ? relative([points[0]!, points[points.length - 1]!]) : [[0, 0], [bounds.w, bounds.h]] };
}

/**
 * Resizing a sticky or a title sets the limits the canvas file stores rather than a fixed box. A sticky keeps
 * growing with its text up to `maxH`; a title shrinks to fit `maxW` by `maxH`. `authored` is the note as saved,
 * `shown` the same note at its measured size, `box` the new bounds, and `changed` which sides the pointer moved:
 * a narrower box re-wraps the text and moves the measured height, which is not a request for a new height.
 */
export function designTextResizePatch(authored: SparkDesignCanvasNote, shown: { w: number; h: number }, box: DesignBounds, changed = { width: Math.abs(box.w - shown.w) > .5, height: Math.abs(box.h - shown.h) > .5 }): Partial<SparkDesignCanvasNote> {
  const reset = { x: box.x, y: box.y, textSizing: undefined, h: undefined };
  const fixed = authored.textSizing === "fixed" || authored.type === "note" && authored.h !== undefined;
  if (designNoteIsTitle(authored)) {
    const legacy = authored.textSizing === "fixed";
    return { ...reset, ...(changed.width ? { maxW: Math.max(1, Math.round(box.w)) } : legacy ? { maxW: Math.round(authored.w) } : {}),
      ...(changed.height ? { maxH: Math.max(1, Math.round(box.h)) } : legacy && authored.h !== undefined ? { maxH: Math.round(authored.h) } : {}) };
  }
  const w = changed.width ? Math.max(1, box.w) : authored.w;
  if (!changed.height) return { ...reset, w, ...(fixed && authored.h !== undefined ? { maxH: Math.round(authored.h) } : {}) };
  // Dragging the bottom edge within the natural range leaves the sticky growing with its text.
  const natural = authored.maxH === undefined && !fixed && box.h >= shown.h - .5 && box.h <= designStickyMaxHeight({ ...authored, w, maxH: undefined }) + .5;
  return { ...reset, w, maxH: natural ? undefined : Math.max(1, Math.round(box.h)) };
}

/** A width or height typed into the inspector for a sticky or title: the limits the canvas file stores, not a fixed box. */
export function designTextSizeEdit(note: Pick<SparkDesignCanvasNote, "type">, side: "w" | "h", value: number): Partial<SparkDesignCanvasNote> {
  const size = Math.max(1, Math.round(value));
  if (side === "h") return { maxH: size, h: undefined, textSizing: undefined };
  return designNoteIsTitle(note) ? { maxW: size, textSizing: undefined } : { w: size };
}

/** What the floating toolbar shows for a note, with the canvas defaults where the note has no value of its own. */
export function designNoteToolbarStyles(note: SparkDesignCanvasNote): Record<string, string> {
  const sticky = (note.type ?? "note") === "note", fill = note.fill ?? (sticky ? CANVAS_STICKY_FILL : "#b5ccea");
  return {
    "font-family": String(note.fontFamily ?? "system-ui"), "font-size": `${designNoteSize(note)}px`, color: note.stroke ?? (sticky ? CANVAS_STICKY_INK : "#171717"),
    "font-weight": designNoteBold(note) ? "700" : "400", "font-style": note.italic ? "italic" : "normal", "text-align": String(note.textAlign ?? "left"),
    "background-color": fill, fill, stroke: note.stroke ?? "#858c99", "stroke-width": String(note.strokeWidth ?? 2),
    "border-radius": `${note.radius ?? 0}px`, "object-fit": String(note.objectFit ?? "cover"),
  };
}
