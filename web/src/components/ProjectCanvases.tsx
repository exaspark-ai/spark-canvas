import { useEffect, useReducer } from "react";
import { useLocale } from "../locale";
import { jsonMutation } from "../lib/spark";
import type { ProjectInspection, WorkspaceInfo } from "../lib/projectTypes";
import {
  canvasName,
  canvasSwitcherReducer,
  initialCanvasSwitcher,
} from "../workspace/core/projectLibrary";
import type { OpenCanvas } from "./ProjectHome";

/** Canvas selection changes the binding, using the same recovery guard as opening another project. */
export function ProjectCanvases({
  workspace,
  onOpen,
}: {
  workspace: WorkspaceInfo;
  onOpen: OpenCanvas;
}) {
  const { text } = useLocale();
  const [state, dispatch] = useReducer(
    canvasSwitcherReducer,
    initialCanvasSwitcher,
  );
  useEffect(() => {
    const controller = new AbortController(),
      request = crypto.randomUUID();
    dispatch({ type: "begin", request });
    void jsonMutation<ProjectInspection>(
      "/api/projects/inspect",
      "POST",
      { root: workspace.root },
      { signal: controller.signal },
    )
      .then((inspection) => {
        if (!controller.signal.aborted)
          dispatch({ type: "loaded", request, canvases: inspection.canvases });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          dispatch({ type: "failed", request, error: String(error) });
      });
    return () => controller.abort();
  }, [workspace.root]);
  const options = state.canvases.filter(
    (canvas) => canvas.exists || canvas.directory === workspace.canvasDirectory,
  );
  if (!options.some((canvas) => canvas.directory === workspace.canvasDirectory))
    options.unshift({
      directory: workspace.canvasDirectory,
      title: workspace.canvasTitle,
      exists: true,
    });
  async function change(directory: string) {
    if (directory === workspace.canvasDirectory) return;
    const request = crypto.randomUUID();
    dispatch({ type: "begin", request });
    try {
      await onOpen(workspace.root, directory);
      dispatch({ type: "finished", request });
    } catch (error) {
      dispatch({ type: "failed", request, error: String(error) });
    }
  }
  // One canvas in the checkout: its tab already names it, so the switcher stays out of the way.
  if (options.length <= 1 && !state.pending && !state.error) return null;
  return (
    <div className="canvas-binding-switcher">
      <select
        aria-label={text("当前画布", "Current canvas")}
        value={workspace.canvasDirectory}
        disabled={state.pending}
        onChange={(event) => void change(event.target.value)}
      >
        {options.map((canvas) => (
          <option key={canvas.directory} value={canvas.directory}>
            {canvasName(canvas, text("画布", "Canvas"))}
            {options.some(
              (other) =>
                other.directory !== canvas.directory &&
                canvasName(other, text("画布", "Canvas")) ===
                  canvasName(canvas, text("画布", "Canvas")),
            )
              ? ` · ${canvas.directory}`
              : ""}
          </option>
        ))}
      </select>
      {state.pending && (
        <span role="status">{text("正在打开…", "Opening…")}</span>
      )}
      {state.error && (
        <span className="canvas-switch-error" role="alert" title={state.error}>
          {state.error}
        </span>
      )}
    </div>
  );
}
