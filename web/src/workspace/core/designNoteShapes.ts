import type { SparkDesignCanvasNote } from "@spark-canvas/contracts";

export type DesignLineHead = "none" | "open" | "filled";
/** Arrowheads as the canvas file stores them: an arrow ends in a filled head unless `headEnd` says open, and either end may carry one. */
export function designLineHeads(note: Pick<SparkDesignCanvasNote, "type" | "headStart" | "headEnd">): { start: DesignLineHead; end: DesignLineHead } {
  const start = note.headStart === "open" || note.headStart === "filled" ? note.headStart : "none";
  return { start, end: note.type === "arrow" ? note.headEnd === "open" ? "open" : "filled" : "none" };
}
/**
 * A freehand path is drawn into the box it belongs to: its view box spans the largest x and y it uses (at least 1),
 * stretched, not letterboxed, to the note's width and height.
 */
export function designPenViewBox(d: string): string {
  const numbers = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  let w = 1, h = 1;
  for (let index = 0; index + 1 < numbers.length; index += 2) { w = Math.max(w, numbers[index]!); h = Math.max(h, numbers[index + 1]!); }
  return `0 0 ${w} ${h}`;
}
