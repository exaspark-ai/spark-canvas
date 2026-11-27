import { useMemo, useRef } from "react";

/** Stable component inputs that always invoke this render's handlers. */
export function useLatestCallbacks<T extends Record<string, (...args: any[]) => unknown>>(handlers: T): T {
  const latest = useRef(handlers); latest.current = handlers;
  return useMemo(() => Object.fromEntries(Object.keys(handlers).map(key => [key, (...args: unknown[]) => latest.current[key]!(...args)])) as T, []);
}
