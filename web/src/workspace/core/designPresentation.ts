import type { SparkDesignCanvasBoard } from "@spark-canvas/contracts";

/** A scrolling page keeps its authored CSS viewport width. Only the surrounding
 * frame scales to fit; its shorter viewport lets the full document scroll. */
export function designPresentationGeometry(
  board: SparkDesignCanvasBoard,
  viewport: { width: number; height: number },
  mode: "fit" | "fill",
): { width: number; height: number; scale: number; scrolling: boolean } {
  if (board.expand === "scroll") {
    const scale = Math.min(1, Math.max(1, viewport.width - 32) / board.w);
    return { width: board.w, height: Math.max(1, viewport.height - 90) / scale, scale, scrolling: true };
  }
  if (board.expand === "fill") {
    return { width: Math.max(1, viewport.width - 32), height: Math.max(1, viewport.height - 90), scale: 1, scrolling: false };
  }
  const scale = (mode === "fill" ? Math.max : Math.min)(viewport.width / board.w, Math.max(1, viewport.height - 110) / board.h);
  return { width: board.w, height: board.h, scale, scrolling: false };
}
