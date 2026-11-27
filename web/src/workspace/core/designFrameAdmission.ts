export interface DesignFrameAdmissionOptions {
  /** The caller supplies an idle callback (or its browser fallback). */
  schedule: (callback: () => void) => number;
  cancel: (token: number) => void;
  notify: (frames: ReadonlySet<string>) => void;
}

/** Admit one iframe per idle opportunity. Target ranking, the frame budget and
 * short-return retention belong to designFrameMounts; this only paces creation.
 * Removing a target releases it immediately, including while a gesture pauses
 * new admissions. Each scope owns its own guests and pending callbacks. */
export function createDesignFrameAdmission(options: DesignFrameAdmissionOptions) {
  let scope: string | undefined;
  let target: string[] = [];
  let admitted: ReadonlySet<string> = new Set();
  let moving = false;
  let disposed = false;
  let generation = 0;
  let pending: { generation: number; token: number } | undefined;

  function cancelPending() {
    generation += 1;
    if (pending) {
      const token = pending.token;
      pending = undefined;
      options.cancel(token);
    }
  }

  function publish(next: ReadonlySet<string>) {
    if (next.size === admitted.size && [...next].every(id => admitted.has(id))) return;
    admitted = next;
    options.notify(admitted);
  }

  function scheduleNext() {
    if (disposed || moving || pending || !target.some(id => !admitted.has(id))) return;
    const ticket = { generation, token: 0 };
    pending = ticket;
    ticket.token = options.schedule(() => {
      // Cancellation is best effort in browsers. An old callback may already
      // have been queued when a page, target or gesture changed.
      if (disposed || pending !== ticket || generation !== ticket.generation) return;
      pending = undefined;
      const next = target.find(id => !admitted.has(id));
      if (next !== undefined) publish(new Set([...admitted, next]));
      scheduleNext();
    });
  }

  return {
    update(ids: Iterable<string>, nextMoving: boolean, nextScope: string) {
      if (disposed) return;
      const nextTarget = [...new Set(ids)];
      const scopeChanged = scope !== nextScope;
      const targetChanged = nextTarget.length !== target.length || nextTarget.some((id, index) => id !== target[index]);
      if (!scopeChanged && !targetChanged && moving === nextMoving) return;

      cancelPending();
      scope = nextScope;
      target = nextTarget;
      moving = nextMoving;
      const eligible = new Set(target);
      publish(scopeChanged ? new Set() : new Set([...admitted].filter(id => eligible.has(id))));
      scheduleNext();
    },
    read(): ReadonlySet<string> {
      return admitted;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelPending();
      target = [];
      admitted = new Set();
    },
  };
}
