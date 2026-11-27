import type { SparkCreativeAssetDto, SparkCreativeCanvasGroup, SparkCreativeCanvasNode, SparkCreativeOperationDto } from "@spark-canvas/contracts";
import type { SparkCreativeGenerationDraft, SparkCreativeWorkspaceAction } from "./creativeWorkspace";
import { isSparkCreativeVideoPosterAsset } from "./creativeAssetPresentation";
import { recoverableCreativeDrafts } from "./creativeDraftStorage";
import type { DesignSceneMedia, DesignSceneMediaChange, DesignSceneMediaPatch } from "./designScene";

type Placement = Pick<SparkCreativeCanvasNode, "id" | "x" | "y" | "width" | "height" | "zIndex" | "title" | "pageId" | "sceneGroupId" | "locked" | "hidden" | "rotation">;
type OwnerPatch = Extract<SparkCreativeWorkspaceAction, { type: "canvas.node.scene" }>["patch"];
const fieldNames = { x: "x", y: "y", w: "width", h: "height", zIndex: "zIndex", title: "title", page: "pageId", group: "sceneGroupId", locked: "locked", hidden: "hidden", rotation: "rotation" } as const;
function normalize(placement: Placement, kind: DesignSceneMedia["kind"], source: unknown): DesignSceneMedia {
  return { id: `${kind === "draft" ? "draft" : "media"}:${placement.id}`, kind, x: placement.x, y: placement.y, w: placement.width, h: placement.height, zIndex: placement.zIndex, title: placement.title, page: placement.pageId, group: placement.sceneGroupId, locked: placement.locked, hidden: placement.hidden, rotation: placement.rotation, source };
}
/** Both owners already store absolute world pixels; no camera or group offset belongs here. */
export function normalizeDesignSceneMedia(nodes: readonly SparkCreativeCanvasNode[], drafts: readonly SparkCreativeGenerationDraft[], groups: readonly SparkCreativeCanvasGroup[] = [], operations: readonly SparkCreativeOperationDto[] = []): Record<string, DesignSceneMedia> {
  const result: Record<string, DesignSceneMedia> = {};
  const memberships = new Map(groups.flatMap((group) => group.nodeIds.map((id) => [id, group] as const)));
  const operationsById = new Map(operations.map(operation => [operation.id, operation]));
  const outputOperations = new Map(operations.flatMap(operation => (operation.result?.assetIds ?? []).map(id => [id, operation] as const)));
  for (const node of nodes) if (node.type === "asset" || node.type === "operation") {
    const media = normalize(node, node.type, node), group = memberships.get(node.id);
    const operation = node.type === "operation" ? operationsById.get(node.operationId) : outputOperations.get(node.assetId);
    if (node.type === "operation") media.operationId = node.operationId;
    if (operation) { media.requestId = operation.clientRequestId; media.operationId = operation.id; }
    if (group) { media.group = group.id; media.groupSource = group; }
    result[media.id] = media;
  }
  for (const draft of drafts) {
    const media = normalize(draft, "draft", draft);
    media.requestId = `canvas_draft_${draft.id}_r${draft.revision}`;
    if (draft.phase === "submitting" || draft.phase === "waiting_review") media.locked = true;
    result[media.id] = media;
  }
  return result;
}
/** Preserve own undefined properties: these clear persisted optional geometry fields. */
export function designSceneOwnerPatch(patch: DesignSceneMediaPatch): OwnerPatch {
  const result: OwnerPatch = {};
  for (const key of Object.keys(fieldNames) as (keyof typeof fieldNames)[]) if (Object.prototype.hasOwnProperty.call(patch, key)) Object.assign(result, { [fieldNames[key]]: patch[key] });
  return result;
}
export interface DesignSceneMediaOwner {
  nodes: readonly SparkCreativeCanvasNode[];
  drafts: readonly SparkCreativeGenerationDraft[];
  operations: readonly SparkCreativeOperationDto[];
  assets: readonly SparkCreativeAssetDto[];
  groups?: readonly SparkCreativeCanvasGroup[];
}
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
export type DesignSceneOwnerAction = Extract<SparkCreativeWorkspaceAction, { type: "draft.dismissed" | "draft.scene" | "draft.restored" | "canvas.node.remove" | "canvas.node.scene" | "canvas.node.add" | "canvas.group.create" | "canvas.group.remove" }>;
/**
 * Translate a queued scene transaction against the owner's current snapshot.
 * Missing geometry targets stay missing. Restore affects placement/configuration
 * only and never rewinds an existing draft or creates/retries an Operation.
 */
export function designSceneMediaActions(changes: readonly DesignSceneMediaChange[], owner: DesignSceneMediaOwner): DesignSceneOwnerAction[] {
  const nodes = new Map(owner.nodes.map((node) => [node.id, node])), drafts = new Map(owner.drafts.map((draft) => [draft.id, draft]));
  const actions: DesignSceneOwnerAction[] = [];
  const groups = owner.groups ?? [], metadata = new Map(groups.map((group) => [group.id, group]));
  const membership = new Map(owner.nodes.flatMap((node) => node.sceneGroupId ? [[node.id, node.sceneGroupId] as const] : []));
  for (const group of groups) for (const id of group.nodeIds) membership.set(id, group.id);
  const touchedGroups = new Set<string>();
  const frameBases = new Map<string, { bounds: ReturnType<typeof placementBounds>; frame: Pick<SparkCreativeCanvasGroup, "x" | "y" | "width" | "height"> }>();
  function groupIds(groupId: string): string[] {
    return [...new Set([...(metadata.get(groupId)?.nodeIds ?? []), ...nodes.keys()])].filter(id => nodes.has(id) && membership.get(id) === groupId);
  }
  function groupGeometry(groupId: string, bounds: ReturnType<typeof placementBounds>) {
    const previous = groups.find(group => group.id === groupId), template = metadata.get(groupId);
    const base = frameBases.get(groupId), frame = base?.frame ?? previous;
    const before = base?.bounds ?? (previous && placementBounds(previous.nodeIds.flatMap(id => { const node = owner.nodes.find(node => node.id === id); return node ? [node] : []; })));
    return before && frame ? {
      x: bounds.x - (before.x - frame.x), y: bounds.y - (before.y - frame.y),
      width: Math.max(1, bounds.width + frame.width - before.width), height: Math.max(1, bounds.height + frame.height - before.height),
    } : template ? { x: template.x, y: template.y, width: template.width, height: template.height } : {
      x: bounds.x - 24, y: bounds.y - 48, width: bounds.width + 48, height: bounds.height + 72,
    };
  }
  function updateMembership(id: string, group: string | undefined, source?: SparkCreativeCanvasGroup) {
    const previous = membership.get(id);
    if (previous) touchedGroups.add(previous);
    if (group) { membership.set(id, group); touchedGroups.add(group); if (source?.id === group && !metadata.has(group)) metadata.set(group, source); }
    else membership.delete(id);
  }
  // Acceptance may win the race with the effect flushing scene edits. Follow
  // the exact request to its live placement; never replay submission itself.
  const currentChanges = changes.flatMap((change): DesignSceneMediaChange[] => {
    if (!change.id.startsWith("draft:") || drafts.has(change.id.slice(6)) || !change.requestId) return [change];
    const operation = owner.operations.find(operation => operation.clientRequestId === change.requestId);
    if (!operation) return [change];
    const targets = owner.nodes.filter(node => node.type === "operation" && node.operationId === operation.id);
    if (!targets.length) return [change];
    if (change.type === "patch") return targets.map(node => ({ ...change, id: `media:${node.id}` }));
    if (change.type === "remove" && change.fallbackPage !== undefined) return targets.map(node => ({ ...change, id: `media:${node.id}`, type: "patch", patch: { page: change.fallbackPage } }));
    return [];
  });
  for (const change of currentChanges) {
    if (change.type === "group.patch") {
      const id = change.id.slice(6), source = metadata.get(id), ids = groupIds(id);
      if (!source || !ids.length) continue;
      const bounds = placementBounds(ids.map(id => nodes.get(id)!));
      const next = { ...source, ...groupGeometry(id, bounds), ...change.patch };
      metadata.set(id, next); frameBases.set(id, { bounds, frame: next }); touchedGroups.add(id);
      continue;
    }
    const isDraft = change.id.startsWith("draft:");
    if (!isDraft && !change.id.startsWith("media:")) continue;
    const id = change.id.slice(6);
    const existingDraft = drafts.get(id), existingNode = nodes.get(id);
    if (change.type === "remove") {
      if (isDraft) {
        if (!existingDraft) continue;
        if (existingDraft.phase === "submitting" || existingDraft.phase === "waiting_review") {
          // The request may have become active after the scene snapshot used
          // to delete its page. Preserve it on the scene's surviving page.
          if (change.fallbackPage !== undefined && existingDraft.pageId !== change.fallbackPage) {
            const patch = { pageId: change.fallbackPage };
            actions.push({ type: "draft.scene", draftId: id, patch }); drafts.set(id, { ...existingDraft, ...patch });
          }
          continue;
        }
        actions.push({ type: "draft.dismissed", draftId: id }); drafts.delete(id);
      } else if (existingNode) { actions.push({ type: "canvas.node.remove", nodeId: id }); nodes.delete(id); updateMembership(id, undefined); }
      continue;
    }
    const patch = designSceneOwnerPatch(change.type === "patch" ? change.patch : change.media);
    if (isDraft && existingDraft) {
      if (Object.keys(patch).length) { actions.push({ type: "draft.scene", draftId: id, patch }); drafts.set(id, { ...existingDraft, ...patch }); }
      continue;
    }
    if (!isDraft && existingNode) {
      if (Object.keys(patch).length) { actions.push({ type: "canvas.node.scene", nodeId: id, patch }); nodes.set(id, { ...existingNode, ...patch }); }
      if (Object.prototype.hasOwnProperty.call(patch, "sceneGroupId")) updateMembership(id, patch.sceneGroupId, change.groupSource);
      else if (membership.has(id) && ["x", "y", "width", "height"].some((key) => Object.prototype.hasOwnProperty.call(patch, key))) touchedGroups.add(membership.get(id)!);
      continue;
    }
    if (change.type !== "restore" || !record(change.media.source)) continue;
    const source = change.media.source;
    if (isDraft) {
      const draft = recoverableCreativeDrafts([{ ...source as unknown as SparkCreativeGenerationDraft, ...patch, id }], owner.operations)[0];
      if (!draft) continue;
      actions.push({ type: "draft.restored", drafts: [draft] }); drafts.set(id, draft);
    } else {
      if (source.type !== "asset" && source.type !== "operation") continue;
      let node = { ...source as unknown as SparkCreativeCanvasNode, ...patch, id };
      if (node.type === "operation") {
        const operationId = node.operationId;
        const operation = owner.operations.find((item) => item.id === operationId);
        // Restore a completed result as media instead of recreating its fan-out anchor.
        if (operation?.status === "succeeded") {
          const output = (operation.result?.assetIds ?? []).map((assetId) => owner.assets.find((asset) => asset.id === assetId)).find((asset) => asset?.status === "ready" && !isSparkCreativeVideoPosterAsset(asset));
          if (!output) continue;
          const { operationId: _operationId, ...placement } = node;
          node = { ...placement, type: "asset", assetId: output.id };
        }
      }
      actions.push({ type: "canvas.node.add", node }); nodes.set(id, node);
      updateMembership(id, node.sceneGroupId, change.groupSource ?? change.media.groupSource);
    }
  }
  // Nodes keep absolute coordinates. Replacing a frame after placement changes
  // avoids canvas.group.update's deliberate "carry children" translation.
  for (const groupId of touchedGroups) {
    const previous = groups.find((group) => group.id === groupId), template = metadata.get(groupId);
    const ids = groupIds(groupId);
    if (!ids.length) { if (previous) actions.push({ type: "canvas.group.remove", groupId }); continue; }
    const bounds = placementBounds(ids.map((id) => nodes.get(id)!));
    const geometry = groupGeometry(groupId, bounds);
    const group: SparkCreativeCanvasGroup = { ...template, id: groupId, kind: template?.kind ?? "group", ...geometry, nodeIds: ids };
    if (JSON.stringify(previous) !== JSON.stringify(group)) actions.push({ type: "canvas.group.create", group });
  }
  return actions;
}

function placementBounds(nodes: readonly SparkCreativeCanvasNode[]) {
  const x = Math.min(...nodes.map((node) => node.x)), y = Math.min(...nodes.map((node) => node.y));
  return { x, y, width: Math.max(...nodes.map((node) => node.x + node.width)) - x, height: Math.max(...nodes.map((node) => node.y + node.height)) - y };
}
