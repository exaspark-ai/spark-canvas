import type { SparkDesignProjection } from "@spark-canvas/contracts";

export type DesignProjectionState = { projection?: SparkDesignProjection; pending: boolean; error?: string };
export type DesignProjectionAction =
  | { type: "loading" }
  | { type: "loaded"; projection: SparkDesignProjection; settled?: boolean }
  | { type: "failed"; error: string }
  | { type: "reset" };

export function designProjectionReducer(state: DesignProjectionState, action: DesignProjectionAction): DesignProjectionState {
  if (action.type === "reset") return { pending: false };
  if (action.type === "loading") return { ...state, pending: true, error: undefined };
  if (action.type === "failed") {
    // A healthy SSE projection can settle the load before its GET fails. That
    // obsolete failure must not put the recovered design back into error.
    if (!state.pending && state.projection && !state.projection.diagnostics.length) return state;
    return { ...state, pending: false, error: action.error };
  }
  if (state.projection && action.projection.environmentId === state.projection.environmentId && action.projection.generation < state.projection.generation) return action.settled ? { ...state, pending: false } : state;
  return { projection: action.projection, pending: false };
}
