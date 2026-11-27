export interface DesignMediaConnection {
  assetId: string;
  objectId?: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
  pointerOrigin?: { x: number; y: number };
  /** Existing reference remains intact until its replacement is accepted. */
  reconnect?: { endpoint: "source" | "target"; draftId: string; assetId: string };
}

export type DesignMediaConnectionResult =
  | { kind: "connect"; draftId: string }
  | { kind: "reconnect"; sourceObjectId: string; draftId: string; previous: { draftId: string; assetId: string } }
  | { kind: "create" }
  | { kind: "cancel" };

/** A click creates a branch; dropping on a draft attaches a reference. Design
 * objects are never connection targets, nor a reason to create another card. */
export function finishDesignMediaConnection(link: DesignMediaConnection, targetId: string | undefined, point: { x: number; y: number }, cancelled = false): DesignMediaConnectionResult {
  if (cancelled) return { kind: "cancel" };
  if (link.reconnect) {
    const { endpoint, draftId, assetId } = link.reconnect;
    const sourceObjectId = endpoint === "source" ? targetId : link.objectId;
    const nextDraftId = endpoint === "target" ? targetId?.startsWith("draft:") ? targetId.slice(6) : undefined : draftId;
    if (!sourceObjectId?.startsWith("media:") || !nextDraftId) return { kind: "cancel" };
    return { kind: "reconnect", sourceObjectId, draftId: nextDraftId, previous: { draftId, assetId } };
  }
  if (targetId?.startsWith("draft:")) return { kind: "connect", draftId: targetId.slice(6) };
  const clicked = link.pointerOrigin && Math.hypot(point.x - link.pointerOrigin.x, point.y - link.pointerOrigin.y) <= 5;
  if (!targetId || targetId === link.objectId && clicked) return { kind: "create" };
  return { kind: "cancel" };
}
