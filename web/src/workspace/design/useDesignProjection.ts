import { useCallback, useEffect, useReducer, useRef } from "react";
import type { SparkDesignProjection } from "@spark-canvas/contracts";
import { jsonRequest } from "../../lib/spark";
import { designUpdates } from "../../lib/designUpdates";
import { designProjectionReducer } from "../core/designProjection";

export function useDesignProjection(projectId: string, _workspace?: unknown) {
  const [state, dispatch] = useReducer(designProjectionReducer, { pending: false });
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    dispatch({ type: "loading" });
    try {
      const projection = await jsonRequest<SparkDesignProjection>(`/api/projects/${encodeURIComponent(projectId)}/design`);
      if (id === request.current) dispatch({ type: "loaded", projection, settled: true });
    } catch (error) {
      if (id === request.current) dispatch({ type: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  }, [projectId]);
  useEffect(() => {
    dispatch({ type: "reset" });
    void refresh();
    const unsubscribe = designUpdates.subscribe(update => { if (update.changed) void refresh(); });
    return () => { request.current++; unsubscribe(); };
  }, [refresh]);
  return { ...state, refresh };
}
