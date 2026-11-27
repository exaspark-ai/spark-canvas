export interface DesignUpdate { online: boolean; changed: boolean }

/** Share short polling requests within a tab; never reserve an HTTP/1 stream. */
export function createDesignUpdateMonitor(
  read: (signal: AbortSignal) => Promise<{ generation: number }>,
  schedule: (callback: () => void) => () => void = callback => {
    const timer = setTimeout(callback, 2000);
    return () => clearTimeout(timer);
  },
) {
  const listeners = new Set<(update: DesignUpdate) => void>();
  let controller: AbortController | undefined, cancelTimer: (() => void) | undefined;
  let generation: number | undefined, online: boolean | undefined;
  async function poll() {
    cancelTimer = undefined;
    if (!listeners.size) return;
    const active = new AbortController(); controller = active;
    try {
      const result = await read(active.signal);
      if (controller !== active) return;
      const changed = generation !== result.generation;
      generation = result.generation; online = true;
      listeners.forEach(listener => listener({ online: true, changed }));
    } catch {
      if (controller !== active || active.signal.aborted) return;
      online = false;
      listeners.forEach(listener => listener({ online: false, changed: false }));
    } finally {
      if (controller === active) {
        controller = undefined;
        if (listeners.size) cancelTimer = schedule(() => void poll());
      }
    }
  }
  return {
    subscribe(listener: (update: DesignUpdate) => void) {
      listeners.add(listener);
      if (online !== undefined) listener({ online, changed: false });
      if (!controller && !cancelTimer) void poll();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          cancelTimer?.(); cancelTimer = undefined;
          controller?.abort(); controller = undefined;
          generation = undefined; online = undefined;
        }
      };
    },
  };
}
