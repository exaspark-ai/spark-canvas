import type { DesignCamera } from "./designEditor";

/** Coalesce pointer positions and wheel deltas; optional painting defers the final scene commit. */
export function createDesignCameraUpdates(commit: (camera: DesignCamera) => void, request: (callback: () => void) => number, cancel: (id: number) => void, paint?: (camera: DesignCamera) => void, onMotion?: (moving: boolean) => void) {
  let pending: DesignCamera | undefined, frame: number | undefined;
  let moving = false;
  const motion = (next: boolean) => { if (moving !== next) { moving = next; onMotion?.(next); } };
  const flush = () => {
    if (frame !== undefined) cancel(frame);
    frame = undefined;
    const camera = pending; pending = undefined;
    if (camera) { paint?.(camera); commit(camera); }
    motion(false);
  };
  return {
    read: (fallback: DesignCamera) => pending ?? fallback,
    schedule(camera: DesignCamera) {
      pending = camera;
      motion(true);
      if (frame === undefined) frame = request(() => {
        if (!paint) { flush(); return; }
        frame = undefined;
        // Keep the latest painted position available to wheel accumulation and
        // release/blur. Painting need not reconcile the entire React scene.
        if (pending) paint(pending);
      });
    },
    flush,
    cancel() { if (frame !== undefined) cancel(frame); frame = undefined; pending = undefined; motion(false); },
  };
}
