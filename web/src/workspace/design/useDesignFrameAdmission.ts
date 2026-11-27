import { useLayoutEffect, useRef, useState } from "react";
import { createDesignFrameAdmission } from "../core/designFrameAdmission";

/** Create at most one guest per frame's idle opportunity, so HTML preparation
 * cannot fill an entire overview in one synchronous React render. */
export function useDesignFrameAdmission(target: ReadonlySet<string>, moving: boolean, scope: string): ReadonlySet<string> {
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set());
  const admission = useRef<ReturnType<typeof createDesignFrameAdmission>>();
  useLayoutEffect(() => {
    let sequence = 0;
    const pending = new Map<number, { frame?: number; idle?: number; timer?: number }>();
    const instance = createDesignFrameAdmission({
      schedule(callback) {
        const token = ++sequence, request: { frame?: number; idle?: number; timer?: number } = {};
        pending.set(token, request);
        request.frame = window.requestAnimationFrame(() => {
          request.frame = undefined;
          const run = () => { pending.delete(token); callback(); };
          if (window.requestIdleCallback) request.idle = window.requestIdleCallback(run, { timeout: 250 });
          else request.timer = window.setTimeout(run, 0);
        });
        return token;
      },
      cancel(token) {
        const request = pending.get(token);
        if (!request) return;
        if (request.frame !== undefined) window.cancelAnimationFrame(request.frame);
        if (request.idle !== undefined) window.cancelIdleCallback(request.idle);
        if (request.timer !== undefined) window.clearTimeout(request.timer);
        pending.delete(token);
      },
      notify: setMounted,
    });
    admission.current = instance;
    setMounted(instance.read());
    return () => { instance.dispose(); admission.current = undefined; };
  }, []);
  useLayoutEffect(() => admission.current?.update(target, moving, scope), [target, moving, scope]);
  return mounted;
}
