import type { SparkDesignCanvasBoard } from "@spark-canvas/contracts";
import type { DesignCamera } from "./designEditor";
import { designSceneIntersectsViewport } from "./designSceneViewport";

interface FrameBudgetInput {
  scope: string;
  ids: readonly string[];
  boards: Record<string, SparkDesignCanvasBoard>;
  camera: DesignCamera;
  viewport: { width: number; height: number };
  selected: readonly string[];
  playing: readonly string[];
  coarse: boolean;
  screenWidth: number;
}

/** Overview pages need a guest for each visible board. Keep two spare slots for
 * short return trips, within the existing desktop/touch resource bounds. */
export function designFrameBudget(input: FrameBudgetInput): number {
  if (input.coarse) return input.screenWidth < 600 ? 3 : 6;
  const visible = input.ids.filter(id => designSceneIntersectsViewport(input.boards[id], input.camera, input.viewport, 0)).length;
  return Math.min(40, Math.max(10, visible + 2, input.playing.length + input.selected.filter(id => id.startsWith("board:")).length));
}

/** Do not change mount budgets mid-gesture: it would invalidate the mount
 * selector's camera freeze and reclaim live guests while the user is moving. */
export function createDesignFrameBudgetSelector() {
  let previous: { scope: string; coarse: boolean; limit: number } | undefined;
  return (input: FrameBudgetInput, moving: boolean): number => {
    if (moving && previous?.scope === input.scope && previous.coarse === input.coarse) return previous.limit;
    const limit = designFrameBudget(input);
    previous = { scope: input.scope, coarse: input.coarse, limit };
    return limit;
  };
}
