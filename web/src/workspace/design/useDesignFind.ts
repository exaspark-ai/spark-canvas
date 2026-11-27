import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type { SparkDesignCanvasManifest } from "@spark-canvas/contracts";
import { designFindHighlightCss, designFindItems, designFindMatches, designFindNeedle, designFindReducer, designFindStatus, initialDesignFindState, type DesignFindMatch } from "../core/designFind";

/** Find in page: the state, the search that follows the query 120 ms after the last change, and the moves of the view it asks for. */
export function useDesignFind({ manifest, files, onReveal }: { manifest: SparkDesignCanvasManifest; files: Readonly<Record<string, string>>; onReveal: (match: DesignFindMatch) => void }) {
  const [state, dispatch] = useReducer(designFindReducer, initialDesignFindState);
  // Only an open bar reads the canvas; its text is extracted again only for artboards whose source changed.
  const items = useMemo(() => state.open ? designFindItems(manifest, files) : [], [state.open, manifest, files]);
  const latest = useRef({ state, items, onReveal }); latest.current = { state, items, onReveal };
  const search = useCallback(() => { const { state: current, items: all } = latest.current; if (current.open) dispatch({ type: "results", query: current.query, ...designFindMatches(all, current.query) }); }, []);
  useEffect(() => {
    if (!state.open || !designFindNeedle(state.query)) return;
    const timer = window.setTimeout(search, 120);
    return () => window.clearTimeout(timer);
  }, [state.open, state.query, items, search]);
  const revealed = useRef(0);
  useEffect(() => {
    if (state.reveal === revealed.current) return;
    revealed.current = state.reveal;
    const match = state.matches[state.current];
    if (match) latest.current.onReveal(match);
  }, [state.reveal]);
  return {
    state, status: designFindStatus(state), css: state.open ? designFindHighlightCss(state) : "",
    open: useCallback(() => dispatch({ type: "open" }), []),
    close: useCallback(() => dispatch({ type: "close" }), []),
    setQuery: useCallback((query: string) => dispatch({ type: "query", query }), []),
    /** Stepping before the search the query is owed has run runs that search instead, as a browser's find does. */
    step: useCallback((delta: 1 | -1) => { const { state: current } = latest.current; if (current.query !== current.matchedQuery) search(); else dispatch({ type: "step", delta }); }, [search]),
  };
}
