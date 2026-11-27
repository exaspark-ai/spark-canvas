import { useEffect, useMemo, useRef } from "react";
import type { SparkDesignCanvasManifest } from "@spark-canvas/contracts";
import { SparkApiError } from "../../lib/apiFailure";
import { jsonMutation } from "../../lib/spark";
import { designObjectPage, type DesignCamera } from "../core/designEditor";
import { designSceneIntersectsViewport } from "../core/designSceneViewport";
import { DESIGN_VIEW_NOTE, createDesignViewPublisher, designViewContext, type DesignViewElement } from "../core/designViewContext";
import { getDesignElementAddress } from "./designDocument";

/**
 * Tells the agent what the viewer is looking at: `.spark-canvas/view.json`, rewritten (at most every 400 ms) while the
 * canvas is open and removed when it closes. Nothing here changes the design.
 */
export function useDesignViewContext({ projectId, enabled, manifest, files, page, camera, viewport, selection, element, fullscreen, dirty, errors }: {
  projectId: string; enabled: boolean; manifest: SparkDesignCanvasManifest; files: Readonly<Record<string, string>>; page: string;
  camera: DesignCamera; viewport: { width: number; height: number }; selection: readonly string[];
  element?: { boardId: string; nodeId: string }; fullscreen?: string; dirty: boolean; errors: readonly { file: string; messages: readonly string[] }[];
}) {
  const address = useMemo((): DesignViewElement | undefined => {
    const found = element && files[element.boardId] !== undefined ? getDesignElementAddress(files[element.boardId]!, element.nodeId) : undefined;
    return element && found ? { file: element.boardId, ...found } : undefined;
  }, [element?.boardId, element?.nodeId, element && files[element.boardId]]);
  const context = useMemo(() => {
    if (!enabled) return undefined;
    const boards = manifest.order.filter(file => { const board = manifest.boards[file]; return board && !board.hidden && designObjectPage(manifest, board) === page; });
    const focused = fullscreen !== undefined && manifest.boards[fullscreen] !== undefined;
    const wholeBoards = selection.flatMap(id => id.startsWith("board:") ? [id.slice(6)] : []);
    const info = manifest.pages.find(item => item.id === page);
    // A lone untouched default page is how the canvas file spells "no pages".
    const implicit = manifest.pages.length === 1 && manifest.pages[0]!.id === "page-1" && manifest.pages[0]!.name === "Page 1";
    return designViewContext({
      mode: focused ? "focused" : "canvas", ...(info && !implicit ? { page: { id: info.id, name: info.name } } : {}),
      visible: focused ? [fullscreen!] : boards.filter(file => designSceneIntersectsViewport(manifest.boards[file]!, camera, viewport, 0)),
      selectedBoards: boards.filter(file => wholeBoards.includes(file) || address?.file === file),
      errors: errors.flatMap(entry => entry.messages[0] === undefined ? [] : [{ file: entry.file, message: entry.messages[0] }]),
      dirty, elements: address ? [address] : [],
    });
  }, [enabled, manifest, page, camera, viewport.width, viewport.height, selection, address, fullscreen, dirty, errors]);

  const publisher = useRef<ReturnType<typeof createDesignViewPublisher>>();
  useEffect(() => {
    if (!enabled) return;
    let supported = true;
    const created = createDesignViewPublisher(async view => {
      if (!supported) return;
      try { await jsonMutation("/api/view", "PUT", { projectId, view: view && { note: DESIGN_VIEW_NOTE, ...view } }, view ? {} : { keepalive: true }); }
      catch (error) {
        // A local server older than this page has no such route; do not ask it again on every change.
        if (error instanceof SparkApiError && error.status === 404) supported = false; else throw error;
      }
    });
    publisher.current = created;
    const close = () => created.close();
    window.addEventListener("pagehide", close);
    return () => { window.removeEventListener("pagehide", close); created.close(); if (publisher.current === created) publisher.current = undefined; };
  }, [projectId, enabled]);
  useEffect(() => { if (context !== undefined) publisher.current?.publish(context); }, [context, projectId, enabled]);
}
