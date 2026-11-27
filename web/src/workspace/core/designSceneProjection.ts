import type { SparkCreativeCanvasGroup, SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { designObjectPage } from "./designEditor";
import { designMediaSelectionLineage } from "./designMediaLineage";
import type { DesignMinimapObject } from "./designMinimap";
import { sceneKeys, sceneObject, type DesignSceneMedia, type DesignSceneState } from "./designScene";
import { sceneGroups } from "./designSceneGroups";

export interface DesignSceneReference {
  id: string; from: DesignSceneMedia; to: DesignSceneMedia; assetId: string; editable: boolean;
  failed?: boolean;
  status?: "generating" | "failed";
  lineage?: "lit" | "dimmed";
}
export interface DesignSceneMediaData {
  asset?: { id: string };
  outputAsset?: { id: string };
  operation?: { request: { inputAssetIds?: string[] }; status: string };
}
export interface DesignSceneDraftData { source: { referenceAssetIds: string[]; phase: string } }
type Scene = Pick<DesignSceneState, "document" | "media" | "selection" | "page" | "noteLayouts">;

/** Geometry and lineage depend on the document, not the viewport. The caller
 * owns a single selector so a closed canvas cannot leave a global graph cache. */
export function createDesignSceneProjectionSelector() {
  let previous: readonly unknown[] | undefined;
  let result: ReturnType<typeof projectDesignScene>;
  return (state: Scene, media: ReadonlyMap<string, DesignSceneMediaData>, drafts: ReadonlyMap<string, DesignSceneDraftData>, groups?: readonly SparkCreativeCanvasGroup[], minimap = false) => {
    const inputs = [state.noteLayouts, state.document.manifest, state.media, state.selection, state.page, media, drafts, groups, minimap];
    if (!previous || inputs.some((value, i) => value !== previous![i])) {
      result = projectDesignScene(state, media, drafts, groups, minimap);
      previous = inputs;
    }
    return result;
  };
}

// Keep this closure outside the projection's scope: a cached resolver must not
// retain the old state's source files or undo history after file-only updates.
function createPlacementResolver(placements: ReadonlyMap<string, { first: DesignSceneMedia; pages: ReadonlyMap<string, DesignSceneMedia> }>, defaultPage: string) {
  return (assetId: string, page = defaultPage) => {
    const placement = placements.get(assetId);
    return placement?.pages.get(page) ?? placement?.first;
  };
}

export function projectDesignScene(state: Scene, media: ReadonlyMap<string, DesignSceneMediaData>, drafts: ReadonlyMap<string, DesignSceneDraftData>, groups?: readonly SparkCreativeCanvasGroup[], minimap = false) {
  const manifest = state.document.manifest;
  const visibleMedia = Object.values(state.media).filter(object => !object.hidden);
  const sceneMedia = visibleMedia.filter(object => designObjectPage(manifest, object) === state.page);
  const selectedMediaId = state.selection.length === 1 && state.media[state.selection[0]] ? state.selection[0] : undefined;
  // The first placement is the stable cross-page fallback; the page index avoids
  // rescanning repeated placements for each reference on large storyboards.
  const placements = new Map<string, { first: DesignSceneMedia; pages: Map<string, DesignSceneMedia> }>();
  for (const [id, data] of media) {
    const asset = data.asset ?? data.outputAsset, object = state.media[id];
    if (!asset || !object || object.hidden) continue;
    let placement = placements.get(asset.id);
    if (!placement) { placement = { first: object, pages: new Map() }; placements.set(asset.id, placement); }
    const page = designObjectPage(manifest, object);
    if (!placement.pages.has(page)) placement.pages.set(page, object);
  }
  const sourceOnPage = createPlacementResolver(placements, state.page);
  const assetSources = new Map([...placements.keys()].map(id => [id, sourceOnPage(id)!]));
  const allReferenceEdges: DesignSceneReference[] = [];
  for (const target of visibleMedia) {
    const data = media.get(target.id), draft = drafts.get(target.id);
    for (const assetId of draft?.source.referenceAssetIds ?? data?.operation?.request.inputAssetIds ?? []) {
      const from = sourceOnPage(assetId, designObjectPage(manifest, target));
      if (from && from.id !== target.id) allReferenceEdges.push({ id: `${from.id}:${target.id}:${assetId}`, from, to: target, assetId,
        editable: !!draft && !target.locked && draft.source.phase !== "submitting" && draft.source.phase !== "waiting_review",
        status: data?.operation?.status === "failed" ? "failed" : data?.operation?.status === "running" || data?.operation?.status === "queued" ? "generating" : undefined });
    }
  }
  const lineage = designMediaSelectionLineage(allReferenceEdges, selectedMediaId);
  const sceneMediaIds = new Set(sceneMedia.map(object => object.id));
  const referenceEdges = allReferenceEdges.filter(edge => sceneMediaIds.has(edge.from.id) && sceneMediaIds.has(edge.to.id)).map(edge => ({ ...edge,
    lineage: lineage.related ? edge.from.id === selectedMediaId || edge.to.id === selectedMediaId ? "lit" as const : "dimmed" as const : undefined }));
  const selectionIds = new Set(state.selection);
  const boardIds = manifest.order.filter(id => { const board = manifest.boards[id]; return board && !board.hidden && designObjectPage(manifest, board) === state.page; });
  const notes = Object.keys(manifest.notes).map(id => [id, sceneObject(state, `note:${id}`) as SparkDesignCanvasNote] as const).filter(([, note]) => !note.hidden && designObjectPage(manifest, note) === state.page);
  const minimapObjects: DesignMinimapObject[] = minimap ? sceneKeys(state).flatMap(id => {
    const object = sceneObject(state, id);
    return object && !object.hidden && designObjectPage(manifest, object) === state.page ? [{ id, x: object.x, y: object.y, w: object.w, h: object.h ?? 160,
      kind: state.media[id] ? "media" as const : id.startsWith("board:") ? "design" as const : "note" as const, selected: selectionIds.has(id) }] : [];
  }) : [];
  return { sceneMedia, selectedMediaId, sourceOnPage, assetSources, allReferenceEdges, lineage, referenceEdges, selectionIds, boardIds, notes, minimapObjects, groups: sceneGroups(state, groups) };
}
