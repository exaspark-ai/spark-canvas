import { z } from "zod";
import { SparkJsonObjectSchema, type SparkCreativeOperationDto } from "@spark-canvas/contracts";
import type { SparkCreativeGenerationDraft } from "./creativeWorkspace";
import { readSparkStorage } from "../../lib/sparkStorage";

export type CreativeDraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// The prompt prefix is cleared by the existing account/logout storage policy.
export function creativeDraftStorageKey(projectId: string, canvasId: string): string {
  return `spark:prompt:creative-drafts:${encodeURIComponent(projectId)}:${encodeURIComponent(canvasId)}`;
}

// This validates recovery data's shape, not generation provider constraints.
// Incomplete prompts/model choices are intentionally valid editable inputs.
const draftSchema = z.object({
  id: z.string(), kind: z.enum(["image", "video"]),
  pageId: z.string().optional(), sceneGroupId: z.string().optional(), title: z.string().optional(),
  locked: z.boolean().optional(), hidden: z.boolean().optional(), rotation: z.number().optional(),
  x: z.number(), y: z.number(), width: z.number(), height: z.number(), zIndex: z.number(),
  prompt: z.string(), modelId: z.string().optional(), aspectRatio: z.string(),
  referenceAssetIds: z.array(z.string()), options: SparkJsonObjectSchema.optional(),
  applyBrandKit: z.boolean().optional(), count: z.number().optional(), imageReferencesOnly: z.boolean().optional(),
  revision: z.number(), phase: z.enum(["idle", "error"]), message: z.string().optional(),
  // Pending/review intents must never become resubmittable forms on reload.
  reviewRequest: z.undefined().optional(), reviewErrorCode: z.undefined().optional(),
});

export function recoverableCreativeDrafts(
  drafts: readonly SparkCreativeGenerationDraft[],
  operations: readonly Pick<SparkCreativeOperationDto, "clientRequestId">[] = [],
): SparkCreativeGenerationDraft[] {
  const acceptedRequests = new Set(operations.map(operation => operation.clientRequestId));
  const ids = new Set<string>();
  return drafts.flatMap(draft => {
    const parsed = draftSchema.safeParse(draft);
    if (!parsed.success || ids.has(draft.id) || acceptedRequests.has(`canvas_draft_${draft.id}_r${draft.revision}`)) return [];
    ids.add(draft.id);
    return [parsed.data];
  });
}

/** Only editable generation inputs are cached; Operations remain server-owned. */
export function writeCreativeDrafts(
  storage: CreativeDraftStorage, projectId: string, canvasId: string,
  drafts: readonly SparkCreativeGenerationDraft[],
): void {
  const inputs = recoverableCreativeDrafts(drafts);
  const key = creativeDraftStorageKey(projectId, canvasId);
  // An empty envelope also records a deliberate clear, so legacy drafts stay cleared.
  storage.setItem(key, JSON.stringify({ version: 1, projectId, canvasId, drafts: inputs }));
}

export function readCreativeDrafts(storage: CreativeDraftStorage, projectId: string, canvasId: string): SparkCreativeGenerationDraft[] {
  const raw = readSparkStorage(storage, creativeDraftStorageKey(projectId, canvasId));
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("Saved generation drafts could not be read."); }
  const envelope = z.object({ version: z.literal(1), projectId: z.literal(projectId), canvasId: z.literal(canvasId), drafts: z.array(z.unknown()) }).safeParse(parsed);
  if (!envelope.success) throw new Error("Saved generation drafts do not match this canvas.");
  return envelope.data.drafts.flatMap(value => {
    // Pending entries are deliberately ignored, even from an older cache.
    if (value && typeof value === "object" && "phase" in value && (value.phase === "submitting" || value.phase === "waiting_review")) return [];
    if (value && typeof value === "object" && ("reviewRequest" in value && value.reviewRequest !== undefined || "reviewErrorCode" in value && value.reviewErrorCode !== undefined)) return [];
    const draft = draftSchema.safeParse(value);
    if (!draft.success) throw new Error("A saved generation draft could not be recovered.");
    return [draft.data];
  });
}

export function removeCreativeDrafts(storage: CreativeDraftStorage, projectId: string, canvasId: string): void {
  writeCreativeDrafts(storage, projectId, canvasId, []);
}
