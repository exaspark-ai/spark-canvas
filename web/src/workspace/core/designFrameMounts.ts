import type { SparkDesignCanvasBoard } from "@spark-canvas/contracts";
import type { DesignCamera } from "./designEditor";

/** Keep the active editor, then nearby visible frames and active prototypes.
 * Previously opening a frame must not pin its decoded media offscreen forever. */
export function mountedDesignFrames(input: {
  ids: readonly string[];
  boards: Record<string, SparkDesignCanvasBoard>;
  camera: DesignCamera;
  viewport: { width: number; height: number };
  selected: readonly string[];
  playing: readonly string[];
  limit: number;
  page?: string;
  retained?: ReadonlySet<string>;
}): Set<string> {
  const { ids, boards, camera, viewport, selected, playing, limit } = input;
  const selectedBoards = selected.filter(id => id.startsWith("board:"));
  const activeEditor = selectedBoards.length === 1 ? selectedBoards[0]!.slice(6) : undefined;
  const playingIds = new Set(playing);
  const ranked = ids.map((id, index) => {
    const board = boards[id], angle = (board.rotation ?? 0) * Math.PI / 180;
    const width = Math.abs(board.w * Math.cos(angle)) + Math.abs(board.h * Math.sin(angle));
    const height = Math.abs(board.w * Math.sin(angle)) + Math.abs(board.h * Math.cos(angle));
    const left = (board.x + (board.w - width) / 2) * camera.scale + camera.x, top = (board.y + (board.h - height) / 2) * camera.scale + camera.y;
    const right = left + width * camera.scale, bottom = top + height * camera.scale;
    const visibleArea = Math.max(0, Math.min(right, viewport.width) - Math.max(left, 0)) * Math.max(0, Math.min(bottom, viewport.height) - Math.max(top, 0));
    const area = Math.max(0, Math.min(right, viewport.width + 200) - Math.max(left, -200)) * Math.max(0, Math.min(bottom, viewport.height + 200) - Math.max(top, -200));
    // A bulk selection must not pin thousands of offscreen frames. Visible
    // frames also take priority over offscreen playback to avoid a blank viewport.
    return { id, index, area, playing: playingIds.has(id), retained: input.retained?.has(id) ?? false, priority: id === activeEditor ? 4 : visibleArea > 0 ? 3 : area > 0 ? 2 : playingIds.has(id) ? 1 : -1 };
  }).filter(item => item.priority >= 0)
    .sort((a, b) => b.priority - a.priority || Number(b.playing) - Number(a.playing) || Number(b.retained) - Number(a.retained) || b.area - a.area || a.index - b.index);
  return new Set(ranked.slice(0, limit).map(item => item.id));
}

/** Keep recent guests in spare slots instead of rebuilding them on a short pan
 * back. Visible content always wins, and the existing frame limit bounds both
 * visible and cached iframes. Explicit page changes release the old guests. */
export function createDesignFrameMountSelector() {
  let previous: { input: Parameters<typeof mountedDesignFrames>[0]; frames: Set<string> } | undefined;
  const recent = new Set<string>();
  return (input: Parameters<typeof mountedDesignFrames>[0], moving: boolean): Set<string> => {
    if (input.page !== previous?.input.page) recent.clear();
    if (moving && previous && ["page", "ids", "boards", "selected", "playing", "limit", "viewport"].every(key => input[key as keyof typeof input] === previous!.input[key as keyof typeof input])) return previous.frames;
    const eligible = new Set(input.ids);
    for (const id of recent) if (!eligible.has(id)) recent.delete(id);
    const frames = mountedDesignFrames({ ...input, retained: recent });
    for (const id of frames) { recent.delete(id); recent.add(id); }
    for (const id of [...recent].reverse()) {
      if (frames.size >= input.limit) break;
      frames.add(id);
    }
    for (const id of recent) if (!frames.has(id)) recent.delete(id);
    previous = { input, frames };
    return frames;
  };
}
