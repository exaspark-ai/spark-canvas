import { reflowDesignCanvas, isDesignCanvasNode, syncDesignCanvas } from "./designCanvas";
import type { SparkDesignProjection } from "@spark-canvas/contracts";
import { mergeSparkCreativeAsset } from "@spark-canvas/contracts";
import type {
  SparkCreativeAssetDto,
  SparkCreativeAssetCategoryDto,
  SparkCreativeAssetTagDto,
  SparkCreativeBrandKitDocument,
  SparkCreativeBrandKitDto,
  SparkCreativeCanvasDocument,
  SparkCreativeCanvasDto,
  SparkCreativeCanvasSummary,
  SparkCreativeCanvasGroup,
  SparkCreativeCanvasNode,
  SparkCreativeModelDto,
  SparkCreativeGenerationRequest,
  SparkCreativeOperationDto,
  SparkCreativeSnapshotDto,
} from "@spark-canvas/contracts";
import {
  reconcileSparkCreativeCanvasMediaGeometry,
  sparkCreativeCanvasFanOutSet,
} from "./creativeMediaGeometry";
import { EMPTY_SPARK_CREATIVE_BRAND_KIT } from "./creativeBrandKit";
import { recoverableCreativeDrafts } from "./creativeDraftStorage";

export type SparkCreativeCanvasSavePhase =
  | "idle"
  | "dirty"
  | "saving"
  | "saved"
  | "error"
  | "conflict";

export type SparkCreativeBrandKitSavePhase =
  | "loading"
  | "idle"
  | "dirty"
  | "saving"
  | "saved"
  | "error"
  | "conflict";

export interface SparkCreativeOperationActionState {
  kind: "cancel" | "retry";
  phase: "pending" | "error";
  message?: string;
}

export interface SparkCreativeUploadState {
  id: string;
  fileName: string;
  draftId?: string;
  referenceIndex?: number;
  kind?: SparkCreativeAssetDto["kind"];
  mediaType: string;
  sizeBytes: number;
  /** A link the server fetches; its size and type are unknown until it does. */
  via?: "link";
  phase: "creating" | "uploading" | "failed";
  message?: string;
  percent: number;
}

export interface SparkCreativeGenerationDraft {
  id: string;
  pageId?: string;
  sceneGroupId?: string;
  title?: string;
  locked?: boolean;
  hidden?: boolean;
  rotation?: number;
  kind: "image" | "video";
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  prompt: string;
  modelId?: string;
  aspectRatio: string;
  referenceAssetIds: string[];
  options?: Record<string, import("@spark-canvas/contracts").SparkJsonValue>;
  applyBrandKit?: boolean;
  count?: number;
  imageReferencesOnly?: boolean;
  revision: number;
  phase: "idle" | "submitting" | "waiting_review" | "error";
  message?: string;
  reviewRequest?: SparkCreativeGenerationRequest;
  reviewErrorCode?: string;
}

export function creativeCanvasShortcut(event: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing">) {
  if (event.isComposing || event.altKey) return undefined;
  if (event.metaKey || event.ctrlKey) {
    if (event.key.toLowerCase() === "d" && !event.shiftKey) return "duplicate";
    if (event.key.toLowerCase() === "g") {
      return event.shiftKey ? "ungroup" : "group";
    }
    if (event.key === "+" || event.key === "=") return "zoom-in";
    if (event.key === "-") return "zoom-out";
    return undefined;
  }
  if (event.shiftKey) {
    if (event.code === "Digit0") return "zoom-reset";
    if (event.code === "Digit1") return "fit-all";
    if (event.code === "Digit2") return "fit-selection";
    if (event.key === "+") return "zoom-in";
    if (event.key === "_") return "zoom-out";
    return undefined;
  }
  if (event.key.toLowerCase() === "h") return "hand";
  if (event.key.toLowerCase() === "v") return "select";
  if (event.key === "+" || event.key === "=") return "zoom-in";
  if (event.key === "-") return "zoom-out";
  if (event.key === "Escape") return "deselect";
  return undefined;
}

export interface SparkCreativeCanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

/**
 * One pinch step, anchored so the point under the fingers does not move.
 * `gain` is the exponent scale a wheel delta is worth; React Flow's own value
 * is 0.02 and is not configurable, which is why the canvas owns the gesture.
 */
export function sparkCreativePinchViewport(
  viewport: SparkCreativeCanvasViewport,
  deltaY: number,
  point: { x: number; y: number },
  gain: number,
  minZoom: number,
  maxZoom: number,
): SparkCreativeCanvasViewport {
  const zoom = Math.min(Math.max(viewport.zoom * 2 ** (-deltaY * gain), minZoom), maxZoom);
  const scale = zoom / viewport.zoom;
  return {
    x: point.x - (point.x - viewport.x) * scale,
    y: point.y - (point.y - viewport.y) * scale,
    zoom,
  };
}

/** The selected card's direct sources (its parents) and the cards generated from it. */
export function sparkCreativeSelectionLineage(
  edges: readonly { source: string; target: string }[],
  selectedId: string | undefined,
): { parents: string[]; children: string[]; related: boolean } {
  const parents = selectedId
    ? [...new Set(edges.filter((edge) => edge.target === selectedId).map((edge) => edge.source))]
    : [];
  const children = selectedId
    ? [...new Set(edges.filter((edge) => edge.source === selectedId).map((edge) => edge.target))]
    : [];
  return { parents, children, related: parents.length > 0 || children.length > 0 };
}

export function canConnectSparkCreativeReference(draft: SparkCreativeGenerationDraft | undefined, asset: SparkCreativeAssetDto | undefined, replacingAssetId?: string): boolean {
  if (!draft || draft.locked || draft.phase === "submitting" || draft.phase === "waiting_review" || asset?.status !== "ready") return false;
  if ((draft.kind === "image" || draft.imageReferencesOnly) && asset.kind !== "image") return false;
  const ids = draft.referenceAssetIds.filter((id) => id !== replacingAssetId);
  return !ids.includes(asset.id);
}

/** Every reference entry point promotes frame drafts when their inputs need Omni. */
function reconcileDraftReferences(draft: SparkCreativeGenerationDraft, assets: SparkCreativeAssetDto[]): SparkCreativeGenerationDraft {
  const mode = draft.options?.referenceMode;
  if (draft.kind !== "video" || mode !== "first_frame" && mode !== "first_last_frames") return draft;
  if (draft.referenceAssetIds.length <= (mode === "first_frame" ? 1 : 2) &&
      !draft.referenceAssetIds.some((id) => assets.some((asset) => asset.id === id && asset.kind !== "image"))) return draft;
  return { ...draft, imageReferencesOnly: false, options: { ...draft.options, referenceMode: "references" } };
}

export interface SparkCreativeWorkspaceState {
  /** Changes only when an authoritative snapshot arrives, including reconnect. */
  snapshotRevision: number;
  canvases: SparkCreativeCanvasSummary[];
  canvasStates: Record<string, SparkCreativeCanvasLocalState>;
  removedCanvasIds: string[];

  models: SparkCreativeModelDto[];
  operations: SparkCreativeOperationDto[];
  assets: SparkCreativeAssetDto[];
  categories: SparkCreativeAssetCategoryDto[];
  tags: SparkCreativeAssetTagDto[];
  brandKit?: SparkCreativeBrandKitDto;
  brandKitDocument: SparkCreativeBrandKitDocument;
  brandKitBaseRevision: number;
  brandKitSavePhase: SparkCreativeBrandKitSavePhase;
  brandKitSaveError?: string;
  brandKitSavingDocument?: SparkCreativeBrandKitDocument;
  brandKitConflict?: {
    remote: SparkCreativeBrandKitDto;
    message: string;
  };
  canvas?: SparkCreativeCanvasDto;
  canvasDocument: SparkCreativeCanvasDocument;
  canvasBaseRevision: number;
  canvasSavePhase: SparkCreativeCanvasSavePhase;
  canvasSaveError?: string;
  canvasSavingDocument?: SparkCreativeCanvasDocument;
  canvasConflict?: {
    remote: SparkCreativeCanvasDto;
    message: string;
  };
  selectedNodeId?: string;
  selectedCanvasIds?: readonly string[];
  selectedDraftId?: string;
  operationActions: Record<string, SparkCreativeOperationActionState>;
  uploads: Record<string, SparkCreativeUploadState>;
  generationDrafts: SparkCreativeGenerationDraft[];
}

export type SparkCreativeWorkspaceAction = (SparkCreativeWorkspaceBaseAction | {
  type: "canvases.loaded"; canvases: SparkCreativeCanvasSummary[];
} | { type: "canvas.activate"; canvas: SparkCreativeCanvasDto }
  | { type: "canvas.removed"; canvasId: string }) & { canvasId?: string };

export type SparkCreativeWorkspaceBaseAction =
  | { type: "snapshot"; value: SparkCreativeSnapshotDto }
  | { type: "models.replaced"; models: SparkCreativeModelDto[] }
  | { type: "operation.updated"; operation: SparkCreativeOperationDto }
  | { type: "asset.updated"; asset: SparkCreativeAssetDto }
  | { type: "assets.updated"; assets: SparkCreativeAssetDto[] }
  | {
      type: "taxonomy.replaced";
      categories: SparkCreativeAssetCategoryDto[];
      tags: SparkCreativeAssetTagDto[];
    }
  | { type: "category.updated"; category: SparkCreativeAssetCategoryDto }
  | { type: "category.removed"; categoryId: string }
  | { type: "brand-kit.remote"; brandKit: SparkCreativeBrandKitDto; force?: boolean }
  | { type: "brand-kit.edited"; brandKit: SparkCreativeBrandKitDocument }
  | { type: "brand-kit.save.started" }
  | {
      type: "brand-kit.save.succeeded";
      brandKit: SparkCreativeBrandKitDto;
      submittedDocument: SparkCreativeBrandKitDocument;
    }
  | { type: "brand-kit.save.failed"; message: string }
  | { type: "brand-kit.save.retry" }
  | { type: "brand-kit.save.conflict"; remote: SparkCreativeBrandKitDto; message: string }
  | { type: "brand-kit.conflict.accept-remote" }
  | { type: "brand-kit.conflict.retry-local" }
  | { type: "canvas.design.sync"; projection: SparkDesignProjection }
  | { type: "canvas.remote"; canvas: SparkCreativeCanvasDto }
  | { type: "canvas.node.add"; node: SparkCreativeCanvasNode }
  | { type: "canvas.node.remove"; nodeId: string }
  | { type: "canvas.node.scene"; nodeId: string; patch: Partial<Pick<SparkCreativeCanvasNode, "x" | "y" | "width" | "height" | "title" | "pageId" | "sceneGroupId" | "locked" | "hidden" | "rotation" | "zIndex">> }
  | { type: "canvas.node.move"; nodeId: string; x: number; y: number }
  | { type: "canvas.screen.viewport"; nodeId: string; viewport: { width: number; height: number } }
  | { type: "canvas.screen.measured"; nodeId: string; width: number; height: number; viewport: { width: number; height: number }; projection?: SparkDesignProjection }
  | { type: "canvas.selection"; changes: Array<{ id: string; selected: boolean }> }
  | { type: "canvas.node.resize"; nodeId: string; width: number; height: number }
  | { type: "canvas.node.rename"; nodeId: string; title?: string }
  | { type: "canvas.node.front"; nodeId: string }
  | { type: "canvas.group.create"; group: SparkCreativeCanvasGroup }
  | {
      type: "canvas.group.update";
      groupId: string;
      patch: Partial<Pick<
        SparkCreativeCanvasGroup,
        "title" | "color" | "kind" | "x" | "y" | "width" | "height"
      >>;
    }
  | { type: "canvas.group.remove"; groupId: string }
  | { type: "canvas.auto-layout"; design?: SparkDesignProjection }
  | { type: "canvas.operation.fan-out"; operationId: string }
  | { type: "canvas.reconcile-media-geometry" }
  | { type: "canvas.select"; nodeId?: string }
  | { type: "canvas.save.started" }
  | {
      type: "canvas.save.succeeded";
      canvas: SparkCreativeCanvasDto;
      submittedDocument: SparkCreativeCanvasDocument;
    }
  | { type: "canvas.save.failed"; message: string }
  | {
      type: "canvas.save.rebased";
      remote: SparkCreativeCanvasDto;
      document: SparkCreativeCanvasDocument;
    }
  | { type: "canvas.save.retry" }
  | { type: "canvas.save.conflict"; remote: SparkCreativeCanvasDto; message: string }
  | { type: "canvas.conflict.accept-remote" }
  | { type: "canvas.conflict.retry-local" }
  | { type: "draft.created"; draft: Omit<SparkCreativeGenerationDraft, "revision" | "phase" | "message"> }
  | { type: "draft.restored"; drafts: SparkCreativeGenerationDraft[] }
  | { type: "draft.updated"; draftId: string; patch: Partial<Pick<SparkCreativeGenerationDraft, "prompt" | "modelId" | "aspectRatio" | "referenceAssetIds" | "options" | "applyBrandKit" | "count" | "imageReferencesOnly">> }
  | { type: "draft.reference.connected"; draftId: string; assetId: string; previous?: { draftId: string; assetId: string } }
  | { type: "draft.reference.disconnected"; draftId: string; assetId: string }
  | { type: "draft.batch.started"; draftId: string; drafts: SparkCreativeGenerationDraft[] }
  | { type: "draft.moved"; draftId: string; x: number; y: number }
  | { type: "draft.scene"; draftId: string; patch: Partial<Pick<SparkCreativeGenerationDraft, "x" | "y" | "width" | "height" | "title" | "pageId" | "sceneGroupId" | "locked" | "hidden" | "rotation" | "zIndex">> }
  | { type: "draft.resized"; draftId: string; width: number; height: number }
  | { type: "draft.selected"; draftId?: string }
  | { type: "draft.dismissed"; draftId: string }
  | { type: "draft.submit.started"; draftId: string }
  | { type: "draft.review.waiting"; draftId: string; request: SparkCreativeGenerationRequest; message: string }
  | { type: "draft.review.failed"; draftId: string; request: SparkCreativeGenerationRequest; code: string; message: string }
  | { type: "draft.review.cancelled"; draftId: string }
  | { type: "draft.submit.failed"; draftId: string; message: string }
  | { type: "draft.submit.succeeded"; draftId: string; operation: SparkCreativeOperationDto; node: SparkCreativeCanvasNode }
  | { type: "operation.action.started"; operationId: string; kind: "cancel" | "retry" }
  | { type: "operation.action.finished"; operationId: string }
  | { type: "operation.action.failed"; operationId: string; kind: "cancel" | "retry"; message: string }
  | { type: "upload.started"; upload: Omit<SparkCreativeUploadState, "phase" | "percent"> }
  | { type: "upload.proxy-started"; id: string }
  | { type: "upload.progress"; id: string; percent: number }
  | { type: "upload.succeeded"; id: string; asset: SparkCreativeAssetDto }
  | { type: "upload.failed"; id: string; message?: string }
  | { type: "upload.dismissed"; id: string };

const EMPTY_CANVAS_DOCUMENT: SparkCreativeCanvasDocument = {
  version: 1,
  nodes: [],
};

function cloneBrandKitDocument(
  brandKit: SparkCreativeBrandKitDocument,
): SparkCreativeBrandKitDocument {
  return {
    ...brandKit,
    colors: [...brandKit.colors],
    assetIds: [...brandKit.assetIds],
  };
}

function brandKitDocumentsMatch(
  left: SparkCreativeBrandKitDocument,
  right: SparkCreativeBrandKitDocument,
): boolean {
  return left.enabled === right.enabled &&
    left.name === right.name &&
    left.typography === right.typography &&
    left.guidance === right.guidance &&
    left.colors.length === right.colors.length &&
    left.colors.every((color, index) => color === right.colors[index]) &&
    left.assetIds.length === right.assetIds.length &&
    left.assetIds.every((assetId, index) => assetId === right.assetIds[index]);
}

function cloneDocument(
  document: SparkCreativeCanvasDocument,
): SparkCreativeCanvasDocument {
  return {
    ...document,
    version: document.version,
    nodes: document.nodes.map((node) => ({ ...node })),
    ...(document.groups
      ? {
        groups: document.groups.map((group) => ({
          ...group,
          nodeIds: [...group.nodeIds],
        })),
      }
      : {}),
  };
}

/** Stores a group list, dropping the key entirely once nothing is grouped. */
function withGroups(
  document: SparkCreativeCanvasDocument,
  groups: SparkCreativeCanvasGroup[],
): SparkCreativeCanvasDocument {
  if (groups.length > 0) return { ...document, groups };
  if (!document.groups) return document;
  const { groups: _emptied, ...rest } = document;
  return rest;
}

/**
 * Restores the storage invariant the control plane also enforces: a group only
 * lists nodes the document still holds, and an emptied group goes away.
 */
function pruneGroups(
  document: SparkCreativeCanvasDocument,
): SparkCreativeCanvasDocument {
  if (!document.groups?.length) return document;
  const nodeIds = new Set(document.nodes.map((node) => node.id));
  let changed = false;
  // A node belongs to at most one group; the first claimant keeps it. The
  // merge path can otherwise hand the server two groups claiming one node,
  // which the schema rejects and no retry can clear.
  const owners = new Set<string>();
  const groups: SparkCreativeCanvasGroup[] = [];
  for (const group of document.groups) {
    const members = group.nodeIds.filter((nodeId) => {
      if (!nodeIds.has(nodeId) || owners.has(nodeId)) return false;
      owners.add(nodeId);
      return true;
    });
    if (members.length === group.nodeIds.length) groups.push(group);
    else {
      changed = true;
      if (members.length) groups.push({ ...group, nodeIds: members });
    }
  }
  return changed ? withGroups(document, groups) : document;
}

function nodesMatch(
  left: SparkCreativeCanvasNode | undefined,
  right: SparkCreativeCanvasNode | undefined,
): boolean {
  if (left === right) return true;
  if (
    !left ||
    !right ||
    left.id !== right.id ||
    left.type !== right.type ||
    left.x !== right.x ||
    left.y !== right.y ||
    left.width !== right.width ||
    left.height !== right.height ||
    left.zIndex !== right.zIndex ||
    left.title !== right.title ||
    left.positioning !== right.positioning ||
    left.pageId !== right.pageId ||
    left.sceneGroupId !== right.sceneGroupId ||
    left.locked !== right.locked ||
    left.hidden !== right.hidden ||
    left.rotation !== right.rotation
  ) return false;
  if (left.type === "asset") return right.type === "asset" && left.assetId === right.assetId;
  if (left.type === "operation") return right.type === "operation" && left.operationId === right.operationId;
  return right.type !== "asset" && right.type !== "operation" && left.environmentId === right.environmentId
    && left.documentPath === right.documentPath
    && (left.type !== "app-screen" || right.type === "app-screen" && left.screenId === right.screenId
      && left.viewport?.width === right.viewport?.width && left.viewport?.height === right.viewport?.height)
    && (left.type !== "product-spec" || right.type === "product-spec" && left.fragmentId === right.fragmentId);
}

function groupsMatch(
  left: SparkCreativeCanvasGroup | undefined,
  right: SparkCreativeCanvasGroup | undefined,
): boolean {
  if (left === right) return true;
  if (
    !left ||
    !right ||
    left.id !== right.id ||
    left.kind !== right.kind ||
    left.title !== right.title ||
    left.color !== right.color ||
    left.x !== right.x ||
    left.y !== right.y ||
    left.width !== right.width ||
    left.height !== right.height ||
    left.nodeIds.length !== right.nodeIds.length
  ) return false;
  return left.nodeIds.every((nodeId, index) => nodeId === right.nodeIds[index]);
}

function documentsMatch(
  left: SparkCreativeCanvasDocument,
  right: SparkCreativeCanvasDocument,
): boolean {
  return left.version === right.version &&
    JSON.stringify(left.registeredDesignRefs ?? []) === JSON.stringify(right.registeredDesignRefs ?? []) &&
    left.nodes.length === right.nodes.length &&
    left.nodes.every((node, index) => nodesMatch(node, right.nodes[index])) &&
    (left.groups?.length ?? 0) === (right.groups?.length ?? 0) &&
    (left.groups ?? []).every((group, index) =>
      groupsMatch(group, right.groups?.[index])
    );
}

/**
 * Per-id three-way merge: one side that still matches the base loses to the
 * side that changed, and two different edits to the same item stay a conflict.
 */
function mergeById<T extends { id: string }>(
  base: readonly T[],
  local: readonly T[],
  remote: readonly T[],
  match: (left: T | undefined, right: T | undefined) => boolean,
): T[] | undefined {
  const baseById = new Map(base.map((item) => [item.id, item]));
  const localById = new Map(local.map((item) => [item.id, item]));
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  const ids = new Set([
    ...baseById.keys(),
    ...localById.keys(),
    ...remoteById.keys(),
  ]);
  const merged: T[] = [];
  for (const id of ids) {
    const before = baseById.get(id);
    const mine = localById.get(id);
    const theirs = remoteById.get(id);
    if (match(mine, theirs)) {
      if (mine) merged.push({ ...mine });
    } else if (match(mine, before)) {
      if (theirs) merged.push({ ...theirs });
    } else if (match(theirs, before)) {
      if (mine) merged.push({ ...mine });
    } else {
      // Both sessions changed the same item differently; keep the explicit
      // conflict UI rather than silently discarding either layout.
      return undefined;
    }
  }
  return merged;
}

export function mergeSparkCreativeCanvasDocuments(
  base: SparkCreativeCanvasDocument,
  local: SparkCreativeCanvasDocument,
  remote: SparkCreativeCanvasDocument,
): SparkCreativeCanvasDocument | undefined {
  const nodes = mergeById(base.nodes, local.nodes, remote.nodes, nodesMatch);
  const groups = mergeById(
    base.groups ?? [],
    local.groups ?? [],
    remote.groups ?? [],
    groupsMatch,
  );
  if (!nodes || !groups) return undefined;
  // Two sessions each framed the same card. Keeping one and dropping the other
  // would delete a frame the user drew without saying so, so this is the same
  // conflict as two titles for one frame.
  const claimed = new Set<string>();
  for (const group of groups) {
    for (const nodeId of group.nodeIds) {
      if (claimed.has(nodeId)) return undefined;
      claimed.add(nodeId);
    }
  }
  // One side may have deleted a node the other side's group still lists.
  return pruneGroups(withGroups({ version: local.version === 2 || remote.version === 2 ? 2 : 1, nodes,
    ...((local.registeredDesignRefs || remote.registeredDesignRefs) ? { registeredDesignRefs: [...new Set([...(local.registeredDesignRefs ?? []), ...(remote.registeredDesignRefs ?? [])])] } : {}) }, groups));
}

export function shouldCreateSparkCreativeOperationCanvasNode(
  operation: SparkCreativeOperationDto,
  nodes: readonly SparkCreativeCanvasNode[],
): boolean {
  if (operation.status !== "queued" && operation.status !== "running") {
    return false;
  }
  // Canvas drafts replace themselves in-place. Agent media tools are placed
  // durably by the server before their structured tool output returns. The
  // browser must not race either authority with a second random node.
  if (
    operation.clientRequestId.startsWith("canvas_draft_") ||
    operation.clientRequestId.startsWith("agent-")
  ) {
    return false;
  }
  return !nodes.some(
    (node) => node.type === "operation" && node.operationId === operation.id,
  );
}

function upsertAssets(
  items: readonly SparkCreativeAssetDto[], updates: readonly SparkCreativeAssetDto[],
): SparkCreativeAssetDto[] {
  const assets = new Map(items.map((asset) => [asset.id, asset]));
  let changed = false;
  for (const asset of updates) {
    const previous = assets.get(asset.id);
    const next = previous ? mergeSparkCreativeAsset(previous, asset) : asset;
    if (next !== previous) { assets.set(asset.id, next); changed = true; }
  }
  return changed ? [...assets.values()].sort(byUpdatedAt) : items as SparkCreativeAssetDto[];
}

function byUpdatedAt(left: { id: string; updatedAt: string }, right: { id: string; updatedAt: string }): number {
  return Date.parse(right.updatedAt) - Date.parse(left.updatedAt) || left.id.localeCompare(right.id);
}

function upsertAsset(items: readonly SparkCreativeAssetDto[], asset: SparkCreativeAssetDto): SparkCreativeAssetDto[] {
  return upsertAssets(items, [asset]);
}

function byUpdatedEntity<T extends { id: string; name: string; updatedAt: string }>(
  items: readonly T[],
  item: T,
): T[] {
  const current = items.find((candidate) => candidate.id === item.id);
  if (current && Date.parse(current.updatedAt) > Date.parse(item.updatedAt)) {
    return items as T[];
  }
  return [
    ...items.filter((candidate) => candidate.id !== item.id),
    item,
  ].sort((left, right) =>
    left.name.localeCompare(right.name) || left.id.localeCompare(right.id)
  );
}

function upsertOperations(
  items: readonly SparkCreativeOperationDto[], updates: readonly SparkCreativeOperationDto[],
): SparkCreativeOperationDto[] {
  const operations = new Map(items.map((operation) => [operation.id, operation]));
  let changed = false;
  for (const operation of updates) {
    const previous = operations.get(operation.id);
    if (previous && (operation.checkpointSeq < previous.checkpointSeq ||
      (operation.checkpointSeq === previous.checkpointSeq && Date.parse(operation.updatedAt) <= Date.parse(previous.updatedAt)))) continue;
    operations.set(operation.id, previous ? { ...previous, ...operation } : operation);
    changed = true;
  }
  return changed ? [...operations.values()].sort(byUpdatedAt) : items as SparkCreativeOperationDto[];
}

function upsertOperation(items: readonly SparkCreativeOperationDto[], operation: SparkCreativeOperationDto): SparkCreativeOperationDto[] {
  return upsertOperations(items, [operation]);
}

function replaceNode(
  document: SparkCreativeCanvasDocument,
  nodeId: string,
  update: (node: SparkCreativeCanvasNode) => SparkCreativeCanvasNode,
): SparkCreativeCanvasDocument {
  let changed = false;
  const nodes = document.nodes.map((node) => {
    if (node.id !== nodeId) return node;
    const next = update(node);
    if (next === node) return node;
    changed = true;
    return next;
  });
  return changed ? { ...document, nodes } : document;
}

function manuallyPositionedNode(node: SparkCreativeCanvasNode): SparkCreativeCanvasNode {
  // Legacy media already has fixed coordinates; only design or explicitly
  // arranged media needs an ownership marker to opt out of automatic rows.
  return isDesignCanvasNode(node) || node.positioning ? { ...node, positioning: "manual" } : node;
}

function autoLayoutDocument(
  document: SparkCreativeCanvasDocument,
  design?: SparkDesignProjection,
): SparkCreativeCanvasDocument {
  if (document.nodes.length < 1) return document;
  if (!document.groups?.length && document.nodes.some(isDesignCanvasNode)) return reflowDesignCanvas({
    ...document, nodes: document.nodes.map((node) => ({ ...node, positioning: "auto" })),
  }, design);
  const ordered = document.nodes.slice().sort((left, right) =>
    left.zIndex - right.zIndex || left.id.localeCompare(right.id)
  );
  const columns = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(ordered.length))));
  const columnWidths = Array.from({ length: columns }, (_, column) =>
    Math.max(
      280,
      ...ordered
        .filter((_node, index) => index % columns === column)
        .map((node) => node.width + 40),
    )
  );
  const rowCount = Math.ceil(ordered.length / columns);
  const rowHeights = Array.from({ length: rowCount }, (_, row) =>
    Math.max(
      240,
      ...ordered
        .slice(row * columns, (row + 1) * columns)
        .map((node) => node.height + 40),
    )
  );
  const positions = new Map(
    ordered.map((node, index) => [
      node.id,
      {
        x: 40 + columnWidths
          .slice(0, index % columns)
          .reduce((total, width) => total + width, 0),
        y: 40 + rowHeights
          .slice(0, Math.floor(index / columns))
          .reduce((total, height) => total + height, 0),
      },
    ]),
  );
  let changed = false;
  const nodes = document.nodes.map((node) => {
    const position = positions.get(node.id)!;
    if (node.x === position.x && node.y === position.y) return node;
    changed = true;
    return { ...node, ...position };
  });
  return changed ? { ...document, nodes } : document;
}

function withDirtyDocument(
  state: SparkCreativeWorkspaceState,
  document: SparkCreativeCanvasDocument,
): SparkCreativeWorkspaceState {
  // Every local edit routes through here, so removing a node anywhere — a
  // delete, a fan-out replacing its operation card — also leaves the group
  // list consistent instead of a document the control plane would reject.
  document = pruneGroups(document);
  if (document.version === 1 && document.nodes.some((node) => node.type !== "asset" && node.type !== "operation")) document = { ...document, version: 2 };
  if (document === state.canvasDocument) return state;
  return {
    ...state,
    canvasDocument: document,
    canvasSavePhase: "dirty",
    canvasSaveError: undefined,
    canvasConflict: undefined,
  };
}

function applyRemoteCanvas(
  state: SparkCreativeWorkspaceState,
  canvas: SparkCreativeCanvasDto,
  submittedDocument?: SparkCreativeCanvasDocument,
): SparkCreativeWorkspaceState {
  if (submittedDocument && state.canvasSavingDocument &&
    documentsMatch(submittedDocument, state.canvasSavingDocument)) {
    // Only the HTTP response finishes the PUT, even if newer SSE has arrived.
    state = { ...state, canvasSavingDocument: undefined };
  }
  if (canvas.revision < Math.max(state.canvasBaseRevision, state.canvasConflict?.remote.revision ?? 0)) {
    return state;
  }
  if (
    state.canvas &&
    canvas.revision === state.canvas.revision &&
    !documentsMatch(canvas.document, state.canvas.document)
  ) {
    // A canvas document is immutable within one revision. When an old
    // snapshot races a newer event, never let an equal/lower revision replace
    // the already-observed document.
    return state;
  }
  // The API can normalize a submitted document (for example, deduplicate
  // operation cards). Keep the request's document even if SSE arrived first.
  const acknowledgedDocument = submittedDocument ?? (
    state.canvasSavingDocument &&
    canvas.revision > state.canvasBaseRevision &&
    documentsMatch(canvas.document, state.canvasSavingDocument)
      ? state.canvasSavingDocument
      : undefined
  );
  // conflict must stay protected like dirty/saving/error: a newer remote
  // arriving during a conflict must refresh the conflict's remote, never
  // silently overwrite the unsaved local edits.
  const editing =
    state.canvasSavePhase === "dirty" ||
    state.canvasSavePhase === "saving" ||
    state.canvasSavePhase === "error" ||
    state.canvasSavePhase === "conflict";
  if (editing && canvas.revision === state.canvasBaseRevision && !acknowledgedDocument) {
    return state;
  }
  if (acknowledgedDocument || (editing && canvas.revision > state.canvasBaseRevision)) {
    const base = acknowledgedDocument ?? state.canvas?.document;
    const rebased = documentsMatch(canvas.document, state.canvasDocument) ||
      (acknowledgedDocument && documentsMatch(acknowledgedDocument, state.canvasDocument))
      ? cloneDocument(canvas.document)
      : base
        ? mergeSparkCreativeCanvasDocuments(base, state.canvasDocument, canvas.document)
        : undefined;
    if (rebased) {
      return {
        ...state,
        canvas,
        canvasDocument: rebased,
        canvasBaseRevision: canvas.revision,
        canvasSavePhase: documentsMatch(rebased, canvas.document)
          ? "saved"
          : "dirty",
        canvasSaveError: undefined,
        canvasConflict: undefined,
        selectedNodeId: rebased.nodes.some((node) => node.id === state.selectedNodeId)
          || rebased.groups?.some((group) => group.id === state.selectedNodeId)
          ? state.selectedNodeId
          : undefined,
      };
    }
    return {
      ...state,
      canvasConflict: {
        remote: canvas,
        message: "The same canvas content changed concurrently.",
      },
      canvasSavePhase: "conflict",
      canvasSaveError: undefined,
    };
  }
  if (
    canvas.revision === state.canvasBaseRevision &&
    documentsMatch(canvas.document, state.canvasDocument)
  ) {
    return state.canvas === canvas ? state : { ...state, canvas };
  }
  return {
    ...state,
    canvas,
    canvasDocument: cloneDocument(canvas.document),
    canvasBaseRevision: canvas.revision,
    canvasSavePhase: "idle",
    canvasSaveError: undefined,
    canvasConflict: undefined,
    // A group frame shares the canvas selection slot with the nodes; ids come
    // from the same generator, so they never collide.
    selectedNodeId: canvas.document.nodes.some(
        (node) => node.id === state.selectedNodeId,
      ) ||
        canvas.document.groups?.some(
          (group) => group.id === state.selectedNodeId,
        )
      ? state.selectedNodeId
      : undefined,
  };
}

export function createSparkCreativeWorkspaceState(
  snapshot?: SparkCreativeSnapshotDto,
): SparkCreativeWorkspaceState {
  return {
    snapshotRevision: 0,
    canvases: snapshot?.canvas.id ? [snapshot.canvas] : [],
    canvasStates: {},
    removedCanvasIds: [],
    models: snapshot ? [...snapshot.models] : [],
    operations: snapshot ? [...snapshot.operations] : [],
    assets: snapshot ? [...snapshot.assets] : [],
    categories: [],
    tags: [],
    brandKitDocument: cloneBrandKitDocument(EMPTY_SPARK_CREATIVE_BRAND_KIT),
    brandKitBaseRevision: 0,
    brandKitSavePhase: "loading",
    ...(snapshot ? { canvas: snapshot.canvas } : {}),
    canvasDocument: snapshot
      ? cloneDocument(snapshot.canvas.document)
      : cloneDocument(EMPTY_CANVAS_DOCUMENT),
    canvasBaseRevision: snapshot?.canvas.revision ?? 0,
    canvasSavePhase: "idle",
    operationActions: {},
    uploads: {},
    generationDrafts: [],
  };
}

const canvasLocalKeys = [
  "canvas", "canvasDocument", "canvasBaseRevision", "canvasSavePhase", "canvasSaveError",
  "canvasSavingDocument", "canvasConflict", "selectedNodeId", "selectedCanvasIds", "selectedDraftId", "generationDrafts", "uploads",
] as const;
export type SparkCreativeCanvasLocalState = Pick<SparkCreativeWorkspaceState, typeof canvasLocalKeys[number]>;

function localCanvasState(state: SparkCreativeWorkspaceState): SparkCreativeCanvasLocalState {
  return Object.fromEntries(canvasLocalKeys.map((key) => [key, state[key]])) as SparkCreativeCanvasLocalState;
}

export function creativeCanvasStates(state: SparkCreativeWorkspaceState): SparkCreativeCanvasLocalState[] {
  return [...Object.entries(state.canvasStates).filter(([id]) => id !== state.canvas?.id).map(([, value]) => value), localCanvasState(state)];
}

/** Reference review belongs to its source canvas even while another is visible. */
export function creativeReviewDrafts(state: SparkCreativeWorkspaceState): SparkCreativeGenerationDraft[] {
  return creativeCanvasStates(state).filter((local) => !local.canvas?.id || !state.removedCanvasIds.includes(local.canvas.id))
    .flatMap((local) => local.generationDrafts.filter((draft) => draft.phase === "waiting_review" && draft.reviewRequest));
}

/** Keep client-owned work mounted when the user opens another workspace tool. */
export function creativeHasPendingWork(state: SparkCreativeWorkspaceState): boolean {
  return creativeCanvasStates(state).some((local) => (!local.canvas?.id || !state.removedCanvasIds.includes(local.canvas.id)) && (
    local.canvasSavePhase === "dirty" || local.canvasSavePhase === "saving"
    || local.generationDrafts.some((draft) => draft.phase === "submitting" || draft.phase === "waiting_review" && Boolean(draft.reviewRequest))
    || Object.values(local.uploads).some((upload) => upload.phase === "creating" || upload.phase === "uploading")
  ));
}

function withCanvasSummary(state: SparkCreativeWorkspaceState, canvas: SparkCreativeCanvasDto): SparkCreativeWorkspaceState {
  if (!canvas.id || state.removedCanvasIds.includes(canvas.id)) return state;
  const previous = state.canvases.find((item) => item.id === canvas.id);
  if (previous && previous.revision > canvas.revision) return state;
  const { document: _document, ...summary } = canvas;
  return { ...state, canvases: previous ? state.canvases.map((item) => item.id === canvas.id ? summary : item) : [...state.canvases, summary] };
}

/** Local drafts and asynchronous completions are scoped to their originating canvas. */
export function sparkCreativeWorkspaceReducer(state: SparkCreativeWorkspaceState, action: SparkCreativeWorkspaceAction): SparkCreativeWorkspaceState {
  const next = reduceScopedCreativeWorkspace(state, action);
  if (!next.selectedCanvasIds?.length || (next.canvasDocument === state.canvasDocument && next.generationDrafts === state.generationDrafts && next.selectedCanvasIds === state.selectedCanvasIds)) return next;
  const existing = new Set([...next.canvasDocument.nodes, ...(next.canvasDocument.groups ?? []), ...next.generationDrafts].map((item) => item.id));
  const selectedCanvasIds = next.selectedCanvasIds.filter((id) => existing.has(id));
  if (selectedCanvasIds.length === next.selectedCanvasIds.length) return next;
  const primary = selectedCanvasIds.at(-1);
  const draft = next.generationDrafts.some((item) => item.id === primary);
  return { ...next, selectedCanvasIds, selectedNodeId: draft ? undefined : primary, selectedDraftId: draft ? primary : undefined };
}
function reduceScopedCreativeWorkspace(state: SparkCreativeWorkspaceState, action: SparkCreativeWorkspaceAction): SparkCreativeWorkspaceState {
  if (action.type === "canvases.loaded") {
    return { ...state, canvases: action.canvases.filter((item) => !item.id || !state.removedCanvasIds.includes(item.id)) };
  }
  if (action.type === "canvas.removed") {
    const canvasStates = { ...state.canvasStates };
    delete canvasStates[action.canvasId];
    return { ...state, canvasStates, canvases: state.canvases.filter((item) => item.id !== action.canvasId),
      removedCanvasIds: [...new Set([...state.removedCanvasIds, action.canvasId])] };
  }
  if (action.type === "canvas.activate") {
    const id = action.canvas.id;
    if (!id || state.removedCanvasIds.includes(id)) return state;
    if (id === state.canvas?.id) return withCanvasSummary(applyRemoteCanvas(state, action.canvas), action.canvas);
    const canvasStates = { ...state.canvasStates };
    if (state.canvas?.id && !state.removedCanvasIds.includes(state.canvas.id)) canvasStates[state.canvas.id] = localCanvasState(state);
    const target = canvasStates[id] ?? localCanvasState(createSparkCreativeWorkspaceState());
    return withCanvasSummary(applyRemoteCanvas({ ...state, ...target, canvasStates }, action.canvas), action.canvas);
  }
  if (action.type === "snapshot") {
    // Reconnect's default canvas must never replace a different open canvas.
    const next = reduceCreativeWorkspace(state, { ...action, value: { ...action.value, canvas: state.canvas ?? action.value.canvas } });
    return sparkCreativeWorkspaceReducer({ ...next, snapshotRevision: state.snapshotRevision + 1 }, { type: "canvas.remote", canvas: action.value.canvas });
  }
  const remote = action.type === "canvas.remote" || action.type === "canvas.save.succeeded" ? action.canvas
    : action.type === "canvas.save.rebased" || action.type === "canvas.save.conflict" ? action.remote : undefined;
  const targetId = remote?.id ?? action.canvasId;
  const scoped = action.type.startsWith("canvas.") || action.type.startsWith("draft.") || action.type.startsWith("upload.");
  if (targetId && scoped && state.removedCanvasIds.includes(targetId)) return state;
  if (targetId && state.canvas?.id && targetId !== state.canvas.id && scoped) {
    const target = state.canvasStates[targetId] ?? localCanvasState(createSparkCreativeWorkspaceState());
    const result = reduceCreativeWorkspace({ ...state, ...target }, action);
    const next = { ...result, ...localCanvasState(state), canvasStates: { ...state.canvasStates, [targetId]: localCanvasState(result) } };
    return remote ? withCanvasSummary(next, remote) : next;
  }
  const result = reduceCreativeWorkspace(state, action);
  return remote ? withCanvasSummary(result, remote) : result;
}

function reduceCreativeWorkspace(
  state: SparkCreativeWorkspaceState,
  action: SparkCreativeWorkspaceBaseAction,
): SparkCreativeWorkspaceState {
  switch (action.type) {
    case "snapshot": {
      const data = {
        ...state, models: [...action.value.models],
        operations: upsertOperations(state.operations, action.value.operations),
        assets: upsertAssets(state.assets, action.value.assets),
      };
      return applyRemoteCanvas(data, action.value.canvas);
    }
    case "models.replaced":
      return { ...state, models: [...action.models] };
    case "operation.updated": {
      return {
        ...state,
        operations: upsertOperation(state.operations, action.operation),
      };
    }
    case "asset.updated":
      return { ...state, assets: upsertAsset(state.assets, action.asset) };
    case "assets.updated":
      return { ...state, assets: upsertAssets(state.assets, action.assets) };
    case "taxonomy.replaced": {
      const categoryNames = new Map(
        action.categories.map((category) => [category.id, category.name]),
      );
      return {
        ...state,
        categories: [...action.categories],
        tags: [...action.tags],
        assets: state.assets.map((asset) => {
          const categoryName = asset.category
            ? categoryNames.get(asset.category.id)
            : undefined;
          return categoryName && categoryName !== asset.category?.name
            ? { ...asset, category: { id: asset.category!.id, name: categoryName } }
            : asset;
        }),
      };
    }
    case "category.updated":
      return {
        ...state,
        categories: byUpdatedEntity(state.categories, action.category),
        assets: state.assets.map((asset) =>
          asset.category?.id === action.category.id
            ? {
                ...asset,
                category: {
                  id: action.category.id,
                  name: action.category.name,
                },
              }
            : asset
        ),
      };
    case "category.removed":
      return {
        ...state,
        categories: state.categories.filter(
          (category) => category.id !== action.categoryId,
        ),
        assets: state.assets.map((asset) =>
          asset.category?.id === action.categoryId
            ? { ...asset, category: null }
            : asset
        ),
      };
    case "brand-kit.remote":
      if (
        !action.force &&
        state.brandKitSavePhase !== "loading" &&
        state.brandKitSavePhase !== "idle" &&
        state.brandKitSavePhase !== "saved"
      ) return state;
      return {
        ...state,
        brandKit: action.brandKit,
        brandKitDocument: cloneBrandKitDocument(action.brandKit.brandKit),
        brandKitBaseRevision: action.brandKit.revision,
        brandKitSavePhase: "idle",
        brandKitSaveError: undefined,
        brandKitSavingDocument: undefined,
        brandKitConflict: undefined,
      };
    case "brand-kit.edited":
      return brandKitDocumentsMatch(state.brandKitDocument, action.brandKit)
        ? state
        : {
            ...state,
            brandKitDocument: cloneBrandKitDocument(action.brandKit),
            brandKitSavePhase: "dirty",
            brandKitSaveError: undefined,
            brandKitConflict: undefined,
          };
    case "brand-kit.save.started":
      if (state.brandKitSavingDocument) return state;
      return {
        ...state,
        brandKitSavePhase: "saving",
        brandKitSaveError: undefined,
        brandKitSavingDocument: cloneBrandKitDocument(state.brandKitDocument),
      };
    case "brand-kit.save.succeeded": {
      if (!state.brandKitSavingDocument || !brandKitDocumentsMatch(
        action.submittedDocument, state.brandKitSavingDocument,
      )) return state;
      if (action.brandKit.revision < Math.max(
        state.brandKitBaseRevision, state.brandKitConflict?.remote.revision ?? 0,
      )) return { ...state, brandKitSavingDocument: undefined };
      const locallyChanged = !brandKitDocumentsMatch(
        state.brandKitDocument, action.submittedDocument,
      );
      return {
        ...state,
        brandKit: action.brandKit,
        brandKitDocument: locallyChanged
          ? state.brandKitDocument
          : cloneBrandKitDocument(action.brandKit.brandKit),
        brandKitBaseRevision: action.brandKit.revision,
        brandKitSavePhase: locallyChanged ? "dirty" : "saved",
        brandKitSaveError: undefined,
        brandKitSavingDocument: undefined,
        brandKitConflict: undefined,
      };
    }
    case "brand-kit.save.failed":
      return {
        ...state,
        brandKitSavePhase: "error",
        brandKitSaveError: action.message,
        brandKitSavingDocument: undefined,
      };
    case "brand-kit.save.retry":
      return {
        ...state,
        brandKitSavePhase: "dirty",
        brandKitSaveError: undefined,
      };
    case "brand-kit.save.conflict":
      return {
        ...state,
        brandKitSavePhase: "conflict",
        brandKitSaveError: undefined,
        brandKitSavingDocument: undefined,
        brandKitConflict: { remote: action.remote, message: action.message },
      };
    case "brand-kit.conflict.accept-remote":
      return state.brandKitConflict
        ? {
            ...state,
            brandKit: state.brandKitConflict.remote,
            brandKitDocument: cloneBrandKitDocument(
              state.brandKitConflict.remote.brandKit,
            ),
            brandKitBaseRevision: state.brandKitConflict.remote.revision,
            brandKitSavePhase: "idle",
            brandKitSaveError: undefined,
            brandKitSavingDocument: undefined,
            brandKitConflict: undefined,
          }
        : state;
    case "brand-kit.conflict.retry-local":
      return state.brandKitConflict
        ? {
            ...state,
            brandKit: state.brandKitConflict.remote,
            brandKitBaseRevision: state.brandKitConflict.remote.revision,
            brandKitSavePhase: "dirty",
            brandKitSaveError: undefined,
            brandKitSavingDocument: undefined,
            brandKitConflict: undefined,
          }
        : state;
    case "canvas.design.sync":
      return withDirtyDocument(state, syncDesignCanvas(state.canvasDocument, action.projection));
    case "canvas.remote":
      return applyRemoteCanvas(state, action.canvas);
    case "canvas.node.add": {
      const exists = state.canvasDocument.nodes.some(
        (node) => node.id === action.node.id,
      );
      const nodes = exists
        ? state.canvasDocument.nodes.map((node) =>
            node.id === action.node.id ? { ...action.node } : node
          )
        : [...state.canvasDocument.nodes, { ...action.node }];
      return {
        ...withDirtyDocument(state, reflowDesignCanvas({ ...state.canvasDocument, nodes })),
        selectedNodeId: action.node.id,
        selectedCanvasIds: [action.node.id],
        selectedDraftId: undefined,
      };
    }
    case "canvas.node.remove":
      return {
        ...withDirtyDocument(state, {
          ...state.canvasDocument,
          nodes: state.canvasDocument.nodes.filter(
            (node) => node.id !== action.nodeId,
          ),
        }),
        selectedNodeId:
          state.selectedNodeId === action.nodeId
            ? undefined
            : state.selectedNodeId,
      };
    case "canvas.node.scene":
      return withDirtyDocument(state, replaceNode(state.canvasDocument, action.nodeId, (node) => ({ ...node, ...action.patch, positioning: "manual" })));
    case "canvas.node.move":
      return withDirtyDocument(
        state,
        replaceNode(state.canvasDocument, action.nodeId, (node) =>
          node.x === action.x && node.y === action.y
            ? node
            : { ...manuallyPositionedNode(node), x: action.x, y: action.y }
        ),
      );
    case "canvas.screen.viewport":
      return withDirtyDocument(state, reflowDesignCanvas(replaceNode(state.canvasDocument, action.nodeId, (node) =>
        node.type !== "app-screen" || (node.viewport?.width === action.viewport.width && node.viewport?.height === action.viewport.height)
          ? node : { ...node, viewport: { ...action.viewport }, width: action.viewport.width, height: action.viewport.height })));
    case "canvas.screen.measured": {
      const document = replaceNode(state.canvasDocument, action.nodeId, (node) => {
        if (node.type !== "app-screen") return node;
        const viewport = node.viewport ?? action.projection?.product?.screens.find((screen) => screen.id === node.screenId)?.viewport ?? { width: 1440, height: 900 };
        // A late capture from the preceding viewport cannot stretch the new one.
        if (viewport.width !== action.viewport.width || viewport.height !== action.viewport.height) return node;
        const height = Math.ceil(node.width * action.height / action.width);
        return node.height === height ? node : { ...node, height };
      });
      return withDirtyDocument(state, reflowDesignCanvas(document, action.projection));
    }
    case "canvas.selection": {
      const ids = new Set(state.selectedCanvasIds ?? [state.selectedNodeId ?? state.selectedDraftId].filter((id): id is string => Boolean(id)));
      for (const change of action.changes) { if (change.selected) ids.add(change.id); else ids.delete(change.id); }
      const selectedCanvasIds = [...ids];
      const primary = selectedCanvasIds.at(-1);
      const draft = state.generationDrafts.some((item) => item.id === primary);
      return { ...state, selectedCanvasIds, selectedNodeId: draft ? undefined : primary, selectedDraftId: draft ? primary : undefined };
    }
    case "canvas.node.resize": {
      const width = Math.max(80, action.width);
      const height = Math.max(80, action.height);
      return withDirtyDocument(
        state,
        reflowDesignCanvas(replaceNode(state.canvasDocument, action.nodeId, (node) =>
          node.width === width && node.height === height
            ? node
            : { ...node, width, height }
        )),
      );
    }
    case "canvas.node.rename":
      return withDirtyDocument(
        state,
        replaceNode(state.canvasDocument, action.nodeId, (node) => {
          const title = action.title?.trim();
          if ((node.title ?? undefined) === (title || undefined)) return node;
          const { title: _previous, ...rest } = node;
          return title ? { ...rest, title } as SparkCreativeCanvasNode : rest as SparkCreativeCanvasNode;
        }),
      );
    case "canvas.node.front": {
      const zIndex = Math.max(0, ...state.canvasDocument.nodes.map((node) => node.zIndex)) + 1;
      return withDirtyDocument(
        state,
        replaceNode(state.canvasDocument, action.nodeId, (node) => ({
          ...node,
          zIndex,
        })),
      );
    }
    case "canvas.group.create": {
      const members = new Set(action.group.nodeIds);
      // A node belongs to at most one group, so re-grouping takes it away
      // from the frame that held it before.
      const kept = (state.canvasDocument.groups ?? [])
        .filter((group) => group.id !== action.group.id)
        .flatMap((group) => {
          const nodeIds = group.nodeIds.filter((nodeId) => !members.has(nodeId));
          if (!nodeIds.length) return [];
          return [
            nodeIds.length === group.nodeIds.length
              ? group
              : { ...group, nodeIds },
          ];
        });
      return {
        ...withDirtyDocument(
          state,
          withGroups({ ...state.canvasDocument, nodes: state.canvasDocument.nodes.map((node) => members.has(node.id) ? manuallyPositionedNode(node) : node) }, [
            ...kept,
            { ...action.group, nodeIds: [...action.group.nodeIds] },
          ]),
        ),
        selectedNodeId: action.group.id,
        selectedCanvasIds: [action.group.id],
        selectedDraftId: undefined,
      };
    }
    case "canvas.group.update": {
      const groups = state.canvasDocument.groups ?? [];
      const current = groups.find((group) => group.id === action.groupId);
      if (!current) return state;
      const next: SparkCreativeCanvasGroup = {
        ...current,
        ...action.patch,
        nodeIds: [...current.nodeIds],
      };
      if (!next.title) delete next.title;
      if (!next.color) delete next.color;
      if (groupsMatch(next, current)) return state;
      // Dragging the frame carries what it holds; a resize only reshapes the
      // frame, so members keep the absolute coordinates the document stores.
      const resized = next.width !== current.width ||
        next.height !== current.height;
      const dx = resized ? 0 : next.x - current.x;
      const dy = resized ? 0 : next.y - current.y;
      const moving = dx || dy ? new Set(next.nodeIds) : undefined;
      return withDirtyDocument(state, {
        ...state.canvasDocument,
        nodes: moving
          ? state.canvasDocument.nodes.map((node) =>
            moving.has(node.id) ? { ...manuallyPositionedNode(node), x: node.x + dx, y: node.y + dy } : node
          )
          : state.canvasDocument.nodes,
        groups: groups.map((group) =>
          group.id === action.groupId ? next : group
        ),
      });
    }
    case "canvas.group.remove": {
      const groups = (state.canvasDocument.groups ?? [])
        .filter((group) => group.id !== action.groupId);
      if (groups.length === (state.canvasDocument.groups?.length ?? 0)) {
        return state;
      }
      // Ungrouping keeps the member nodes; only the frame goes away.
      return {
        ...withDirtyDocument(state, withGroups(state.canvasDocument, groups)),
        selectedNodeId: state.selectedNodeId === action.groupId
          ? undefined
          : state.selectedNodeId,
      };
    }
    case "canvas.auto-layout":
      return withDirtyDocument(
        state,
        autoLayoutDocument(state.canvasDocument, action.design),
      );
    case "canvas.operation.fan-out": {
      if (state.canvasSavePhase === "conflict") return state;
      const operation = state.operations.find(
        (item) => item.id === action.operationId,
      );
      if (!operation) return state;
      const document = sparkCreativeCanvasFanOutSet(
        state.canvasDocument,
        operation,
        new Map(state.assets.map((asset) => [asset.id, asset])),
      );
      return document === state.canvasDocument
        ? state
        : withDirtyDocument(state, document);
    }
    case "canvas.reconcile-media-geometry":
      if (state.canvasSavePhase === "conflict") return state;
      return withDirtyDocument(
        state,
        reconcileSparkCreativeCanvasMediaGeometry(
          state.canvasDocument,
          state.operations,
          state.assets,
        ),
      );
    case "canvas.select":
      return state.selectedNodeId === action.nodeId && !state.selectedDraftId && (state.selectedCanvasIds?.length ?? 0) === (action.nodeId ? 1 : 0)
        ? state
        : {
            ...state,
            selectedNodeId: action.nodeId,
            selectedCanvasIds: action.nodeId ? [action.nodeId] : [],
            selectedDraftId: undefined,
          };
    case "canvas.save.started":
      return {
        ...state,
        canvasSavePhase: "saving",
        canvasSaveError: undefined,
        canvasSavingDocument: cloneDocument(state.canvasDocument),
      };
    case "canvas.save.succeeded":
      return applyRemoteCanvas(state, action.canvas, action.submittedDocument);
    case "canvas.save.failed":
      return {
        ...state,
        canvasSavePhase: "error",
        canvasSaveError: action.message,
        canvasSavingDocument: undefined,
      };
    case "canvas.save.rebased":
      // Rebase against what the canvas holds *now*, not the copy that was
      // sent: everything the user changed while the write was in flight is
      // part of the local side and must survive the merge.
      return applyRemoteCanvas(state, action.remote, action.document);
    case "canvas.save.retry":
      return {
        ...state,
        canvasSavePhase: "dirty",
        canvasSaveError: undefined,
        canvasSavingDocument: undefined,
      };
    case "canvas.save.conflict":
      return {
        ...state,
        canvasSavePhase: "conflict",
        canvasSaveError: undefined,
        canvasSavingDocument: undefined,
        canvasConflict: { remote: action.remote, message: action.message },
      };
    case "canvas.conflict.accept-remote":
      return state.canvasConflict
        ? applyRemoteCanvas(
            {
              ...state,
              canvasSavePhase: "idle",
              canvasSavingDocument: undefined,
              canvasConflict: undefined,
            },
            state.canvasConflict.remote,
          )
        : state;
    case "canvas.conflict.retry-local":
      return state.canvasConflict
        ? {
            ...state,
            canvas: state.canvasConflict.remote,
            canvasBaseRevision: state.canvasConflict.remote.revision,
            canvasSavePhase: "dirty",
            canvasSaveError: undefined,
            canvasSavingDocument: undefined,
            canvasConflict: undefined,
          }
        : state;
    case "draft.restored": {
      const existing = new Set(state.generationDrafts.map(draft => draft.id));
      const drafts = recoverableCreativeDrafts(action.drafts, state.operations).filter(draft => !existing.has(draft.id));
      return drafts.length ? { ...state, generationDrafts: [...state.generationDrafts, ...drafts] } : state;
    }
    case "draft.created":
      return {
        ...state,
        generationDrafts: [
          ...state.generationDrafts.filter((draft) => draft.id !== action.draft.id),
          {
            ...action.draft,
            referenceAssetIds: [...action.draft.referenceAssetIds],
            options: { ...action.draft.options },
            revision: 0,
            phase: "idle",
          },
        ],
        selectedNodeId: undefined,
        selectedDraftId: action.draft.id,
        selectedCanvasIds: [action.draft.id],
      };
    case "draft.updated": {
      let changed = false;
      const generationDrafts = state.generationDrafts.map((draft) => {
        if (draft.id !== action.draftId || draft.phase === "submitting" || draft.phase === "waiting_review") return draft;
        const next = reconcileDraftReferences({
          ...draft,
          ...action.patch,
          options: { ...(action.patch.options ?? draft.options) },
          ...(action.patch.referenceAssetIds
            ? { referenceAssetIds: [...action.patch.referenceAssetIds] }
            : {}),
          revision: draft.revision + 1,
          phase: "idle" as const,
          message: undefined,
          reviewRequest: undefined,
          reviewErrorCode: undefined,
        }, state.assets);
        if (
          draft.prompt === next.prompt &&
          draft.modelId === next.modelId &&
          draft.aspectRatio === next.aspectRatio &&
          draft.applyBrandKit === next.applyBrandKit &&
          draft.count === next.count &&
          draft.imageReferencesOnly === next.imageReferencesOnly &&
          JSON.stringify(draft.options) === JSON.stringify(next.options) &&
          JSON.stringify(draft.referenceAssetIds) === JSON.stringify(next.referenceAssetIds)
        ) return draft;
        changed = true;
        return next;
      });
      return changed ? { ...state, generationDrafts } : state;
    }
    case "draft.reference.connected": {
      const target = state.generationDrafts.find((draft) => draft.id === action.draftId);
      const previous = action.previous && state.generationDrafts.find((draft) => draft.id === action.previous!.draftId);
      if (action.previous && (!previous || previous.locked || previous.phase === "submitting" || previous.phase === "waiting_review" || !previous.referenceAssetIds.includes(action.previous.assetId))) return state;
      const replacing = previous?.id === target?.id ? action.previous?.assetId : undefined;
      if (!canConnectSparkCreativeReference(target, state.assets.find((asset) => asset.id === action.assetId), replacing)) return state;
      if (replacing === action.assetId) return state;
      return {
        ...state,
        generationDrafts: state.generationDrafts.map((draft) => {
          if (draft.id !== target!.id && draft.id !== previous?.id) return draft;
          let ids = draft.referenceAssetIds;
          if (draft.id === target!.id) ids = replacing
            ? ids.map((id) => id === replacing ? action.assetId : id)
            : [...ids, action.assetId];
          else ids = ids.filter((id) => id !== action.previous!.assetId);
          return reconcileDraftReferences({ ...draft, referenceAssetIds: ids, revision: draft.revision + 1, phase: "idle", message: undefined, reviewRequest: undefined, reviewErrorCode: undefined }, state.assets);
        }),
      };
    }
    case "draft.reference.disconnected": {
      const draft = state.generationDrafts.find((item) => item.id === action.draftId);
      if (!draft || draft.locked || draft.phase === "submitting" || draft.phase === "waiting_review" || !draft.referenceAssetIds.includes(action.assetId)) return state;
      return sparkCreativeWorkspaceReducer(state, { type: "draft.updated", draftId: draft.id, patch: { referenceAssetIds: draft.referenceAssetIds.filter((id) => id !== action.assetId) } });
    }
    case "draft.scene":
      return { ...state, generationDrafts: state.generationDrafts.map(draft => draft.id === action.draftId ? { ...draft, ...action.patch } : draft) };
    case "draft.moved":
      return {
        ...state,
        generationDrafts: state.generationDrafts.map((draft) =>
          draft.id === action.draftId && (draft.x !== action.x || draft.y !== action.y)
            ? { ...draft, x: action.x, y: action.y }
            : draft
        ),
      };
    case "draft.resized": {
      const width = Math.max(80, action.width);
      const height = Math.max(80, action.height);
      return {
        ...state,
        generationDrafts: state.generationDrafts.map((draft) =>
          draft.id === action.draftId && (draft.width !== width || draft.height !== height)
            ? { ...draft, width, height }
            : draft
        ),
      };
    }
    case "draft.selected":
      return state.selectedDraftId === action.draftId && !state.selectedNodeId && state.selectedCanvasIds?.length === 1
        ? state
        : {
            ...state,
            selectedNodeId: undefined,
            selectedDraftId: action.draftId,
            selectedCanvasIds: action.draftId ? [action.draftId] : [],
          };
    case "draft.dismissed":
      return {
        ...state,
        generationDrafts: state.generationDrafts.filter(
          (draft) => draft.id !== action.draftId,
        ),
        selectedDraftId: state.selectedDraftId === action.draftId
          ? undefined
          : state.selectedDraftId,
      };
    case "draft.batch.started":
      return { ...state, generationDrafts: state.generationDrafts.flatMap((draft) => draft.id === action.draftId ? action.drafts : [draft]) };
    case "draft.submit.started":
      return {
        ...state,
        generationDrafts: state.generationDrafts.map((draft) =>
          draft.id === action.draftId
            ? { ...draft, phase: "submitting", message: undefined, reviewErrorCode: undefined }
            : draft
        ),
      };
    case "draft.review.waiting":
    case "draft.review.failed":
      return {
        ...state,
        generationDrafts: state.generationDrafts.map((draft) =>
          draft.id === action.draftId && draft.phase === "submitting"
            ? { ...draft, phase: action.type === "draft.review.waiting" ? "waiting_review" : "error",
              reviewRequest: action.request, message: action.message,
              reviewErrorCode: action.type === "draft.review.failed" ? action.code : undefined }
            : draft
        ),
      };
    case "draft.review.cancelled":
      return {
        ...state,
        generationDrafts: state.generationDrafts.map((draft) =>
          draft.id === action.draftId && draft.phase === "waiting_review"
            ? { ...draft, phase: "idle", reviewRequest: undefined, reviewErrorCode: undefined, message: undefined }
            : draft
        ),
      };
    case "draft.submit.failed":
      return {
        ...state,
        generationDrafts: state.generationDrafts.map((draft) =>
          draft.id === action.draftId
            ? { ...draft, phase: "error", message: action.message }
            : draft
        ),
      };
    case "draft.submit.succeeded": {
      // Submission owns the operation identity; scene edits may continue while
      // the request is in flight and must win over its captured draft geometry.
      const current = state.generationDrafts.find(draft => draft.id === action.draftId);
      const node = current ? {
        ...action.node,
        x: current.x, y: current.y, width: current.width, height: current.height, zIndex: current.zIndex,
        pageId: current.pageId, sceneGroupId: current.sceneGroupId,
        locked: current.locked, hidden: current.hidden, rotation: current.rotation,
        title: current.title ?? action.node.title,
      } : action.node;
      const nodes = [
        ...state.canvasDocument.nodes.filter((node) =>
          node.type !== "operation" || node.operationId !== action.operation.id
        ),
        { ...node },
      ];
      // Drafts are local request forms and cannot be listed in the persisted
      // frame. Once accepted, promote their placement into that same frame.
      let groups = state.canvasDocument.groups?.map((group) => {
        if (group.id !== node.sceneGroupId || group.nodeIds.includes(node.id)) return group;
        const x = Math.min(group.x, node.x - 24), y = Math.min(group.y, node.y - 48);
        return { ...group, x, y,
          width: Math.max(group.x + group.width, node.x + node.width + 24) - x,
          height: Math.max(group.y + group.height, node.y + node.height + 24) - y,
          nodeIds: [...group.nodeIds, node.id],
        };
      });
      if (node.sceneGroupId && !groups?.some(group => group.id === node.sceneGroupId)) {
        // A draft grouped only with design objects has no persisted media
        // members yet. Its first accepted placement establishes that frame.
        groups = [...groups ?? [], { id: node.sceneGroupId, kind: "group", x: node.x - 24, y: node.y - 48,
          width: node.width + 48, height: node.height + 72, nodeIds: [node.id] }];
      }
      return {
        ...withDirtyDocument(state, { ...state.canvasDocument, nodes, ...(groups ? { groups } : {}) }),
        operations: upsertOperation(state.operations, action.operation),
        generationDrafts: state.generationDrafts.filter(
          (draft) => draft.id !== action.draftId,
        ),
        selectedNodeId: action.node.id,
        selectedCanvasIds: [action.node.id],
        selectedDraftId: undefined,
      };
    }
    case "operation.action.started":
      return {
        ...state,
        operationActions: {
          ...state.operationActions,
          [action.operationId]: { kind: action.kind, phase: "pending" },
        },
      };
    case "operation.action.finished": {
      const operationActions = { ...state.operationActions };
      delete operationActions[action.operationId];
      return { ...state, operationActions };
    }
    case "operation.action.failed":
      return {
        ...state,
        operationActions: {
          ...state.operationActions,
          [action.operationId]: {
            kind: action.kind,
            phase: "error",
            message: action.message,
          },
        },
      };
    case "upload.started":
      return {
        ...state,
        uploads: {
          ...state.uploads,
          [action.upload.id]: {
            ...action.upload,
            phase: "creating",
            percent: 0,
          },
        },
      };
    case "upload.proxy-started": {
      const upload = state.uploads[action.id];
      if (!upload) return state;
      return {
        ...state,
        uploads: {
          ...state.uploads,
          [action.id]: {
            ...upload,
            phase: "uploading",
            percent: 0,
          },
        },
      };
    }
    case "upload.progress": {
      const upload = state.uploads[action.id];
      if (!upload || upload.phase !== "uploading") return state;
      return {
        ...state,
        uploads: {
          ...state.uploads,
          [action.id]: {
            ...upload,
            percent: Math.max(upload.percent, Math.min(100, Math.round(action.percent))),
          },
        },
      };
    }
    case "upload.succeeded": {
      const upload = state.uploads[action.id];
      if (!upload) return state;
      const uploads = { ...state.uploads };
      delete uploads[action.id];
      return {
        ...state,
        assets: upsertAsset(state.assets, action.asset),
        generationDrafts: state.generationDrafts.map((draft) => {
          if (draft.id !== upload.draftId || draft.referenceAssetIds.includes(action.asset.id)) return draft;
          const ids = [...draft.referenceAssetIds];
          ids.splice(upload.referenceIndex ?? ids.length, 0, action.asset.id);
          return reconcileDraftReferences({ ...draft, referenceAssetIds: ids, revision: draft.revision + 1, phase: "idle", message: undefined }, [...state.assets, action.asset]);
        }),
        uploads,
      };
    }
    case "upload.failed": {
      const upload = state.uploads[action.id];
      if (!upload) return state;
      return { ...state, uploads: { ...state.uploads, [action.id]: { ...upload, phase: "failed", message: action.message } }, generationDrafts: state.generationDrafts.map((draft) => draft.id === upload.draftId
        ? { ...draft, phase: "error", message: action.message }
        : draft) };
    }
    case "upload.dismissed": {
      const uploads = { ...state.uploads };
      delete uploads[action.id];
      return { ...state, uploads };
    }
  }
}
