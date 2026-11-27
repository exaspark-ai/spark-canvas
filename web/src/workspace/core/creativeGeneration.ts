import type { SparkCreativeModelDto, SparkCreativeGenerationRequest, SparkJsonValue } from "@spark-canvas/contracts";
import type { SparkCreativeGenerationDraft } from "./creativeWorkspace";

/** Capture the source canvas once; review retries retain that original target. */
export function creativeGenerationForCanvas(request: SparkCreativeGenerationRequest, canvasId?: string): SparkCreativeGenerationRequest {
  return request.canvasId || !canvasId ? request : { ...request, canvasId };
}

export function creativeOptionSchema(model: SparkCreativeModelDto | undefined, key: string): Record<string, SparkJsonValue> {
  const value = model?.options?.[key];
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function creativeOptionChoices(model: SparkCreativeModelDto | undefined, key: string): string[] {
  const schema = creativeOptionSchema(model, key);
  const values = schema.enum ?? schema.levels;
  return Array.isArray(values) ? values.filter((value): value is string => typeof value === "string") : [];
}

/**
 * Video editing and extension consume a reference video, so the API refuses either
 * action when the request carries only images. One rule for the composer's choices
 * and for the options the composer submits.
 */
export function creativeReferenceActionNeedsVideo(action: SparkJsonValue | undefined): boolean {
  return action === "edit" || action === "extend";
}

/** Keep choices valid when switching models or modes; the API validates the request. */
export function creativeGenerationOptions(model: SparkCreativeModelDto, values: SparkCreativeGenerationRequest["options"], hasVideoInput?: boolean): SparkCreativeGenerationRequest["options"] {
  const options = { ...model.defaults };
  for (const [key, value] of Object.entries(values)) {
    if (!model.options?.[key]) continue;
    const schema = creativeOptionSchema(model, key);
    if (Array.isArray(schema.enum) && !schema.enum.includes(value)) continue;
    if (typeof value === "number") {
      if (Array.isArray(schema.specialValues) && schema.specialValues.includes(value)) {
        options[key] = value;
        continue;
      }
      options[key] = Math.min(typeof schema.maximum === "number" ? schema.maximum : value,
        Math.max(typeof schema.minimum === "number" ? schema.minimum : value, value));
    } else {
      options[key] = value;
    }
  }
  // A reference set with no video cannot edit or extend one. Dropping the stale
  // action here, before it forces the ratio and duration it implies, keeps the
  // submitted request inside the API's contract instead of failing it.
  if (hasVideoInput === false && creativeReferenceActionNeedsVideo(options.omniReferenceTaskType)) delete options.omniReferenceTaskType;
  if (model.capabilities.firstFrameAdaptiveRatio && (
    options.referenceMode === "first_frame" || options.referenceMode === "first_last_frames" ||
    creativeReferenceActionNeedsVideo(options.omniReferenceTaskType)
  )) options.aspectRatio = "adaptive";
  if (options.omniReferenceTaskType === "edit") options.durationSeconds = -1;
  if (options.referenceMode === "first_frame" || options.referenceMode === "first_last_frames") delete options.omniReferenceTaskType;
  if (model.options?.watermark) options.watermark = false;
  const levels = creativeOptionSchema(model, "size").levels;
  if (Array.isArray(levels) && typeof options.size === "string" && !options.size.includes("x") && !levels.includes(options.size)) options.size = model.defaults.size;
  if (options.size === "auto" && !options.layerDecomposition) options.size = model.defaults.size;
  return options;
}

export type CreativeVideoMode = "text" | "references" | "first_frame" | "first_last_frames" | "image_references";

export function creativeVideoMode(draft: Pick<SparkCreativeGenerationDraft, "referenceAssetIds" | "options" | "imageReferencesOnly">): CreativeVideoMode {
  const mode = draft.options?.referenceMode;
  if (mode === "first_frame" || mode === "first_last_frames") return mode;
  if (draft.imageReferencesOnly === true) return "image_references";
  return draft.referenceAssetIds.length || mode === "references" ? "references" : "text";
}

/** Separate durable operations give every requested variation its own retry and billing identity. */
export function creativeGenerationBatch(draft: SparkCreativeGenerationDraft): SparkCreativeGenerationDraft[] {
  return Array.from({ length: draft.count ?? 1 }, (_, index) => ({
    ...draft,
    id: index === 0 ? draft.id : `${draft.id}_r${draft.revision}_${index}`,
    count: 1,
    x: draft.x + index * (draft.width + 40),
    zIndex: draft.zIndex + index,
    phase: "submitting",
    message: undefined,
  }));
}

/** Poll only the server's pre-generation review gate, preserving the accepted click's intent. */
export function scheduleCreativeReviewRetry(
  drafts: readonly SparkCreativeGenerationDraft[],
  submit: (draft: SparkCreativeGenerationDraft, request: SparkCreativeGenerationRequest) => void,
): (() => void) | undefined {
  const waiting = drafts.filter((draft) => draft.phase === "waiting_review" && draft.reviewRequest);
  if (!waiting.length) return;
  const timer = setTimeout(() => {
    for (const draft of waiting) submit(draft, draft.reviewRequest!);
  }, 5000);
  return () => clearTimeout(timer);
}

export function creativeGenerationTaskType(kind: "image" | "video", hasReferences: boolean, options: SparkCreativeGenerationRequest["options"]): SparkCreativeGenerationRequest["taskType"] {
  if (kind === "image") return hasReferences ? "image_edit" : "text_to_image";
  if (options.referenceMode === "first_frame") return "image_to_video";
  return hasReferences || options.referenceMode === "first_last_frames" ? "mixed_reference_video" : "text_to_video";
}

/** Token estimates come from the API's reservation bounds, never a browser rate table. */
export function creativeGenerationEstimate(model: SparkCreativeModelDto | undefined, options: SparkCreativeGenerationRequest["options"], hasVideoInput: boolean, count: number): number | undefined {
  const row = model?.pricing?.find((price) => Object.entries(price.when).every(([key, value]) => (key === "hasVideoInput" ? hasVideoInput : options[key]) === value));
  if (row?.creditsPerUnit == null) return undefined;
  const units = row.unit === "token" ? row.estimatedUnitsByDuration?.[String(options.durationSeconds)]
    : row.unit === "second" ? Number(options.durationSeconds === -1 ? creativeOptionSchema(model, "durationSeconds").maximum : options.durationSeconds)
    : Number(options.maxImages ?? 1);
  return units == null || !Number.isFinite(units) || units < 0 ? undefined : Math.ceil(row.creditsPerUnit * units) * count;
}

export type CreativeGenerationPanel = "model" | "mode" | "settings" | "reference-source" | "references" | "mentions" | "style" | "effects" | "camera" | "characters";
type FormUi = { panel?: CreativeGenerationPanel; expanded: boolean; query: string };
export function creativeFormUi(state: FormUi, action: { type: "panel"; panel?: CreativeGenerationPanel } | { type: "expand" } | { type: "query"; query: string }): FormUi {
  if (action.type === "expand") return { ...state, expanded: !state.expanded, panel: undefined };
  if (action.type === "query") return { ...state, query: action.query };
  return { ...state, panel: state.panel === action.panel ? undefined : action.panel, query: "" };
}

export type CreativeReferenceLibrary = { phase: "idle" | "loading" | "loading-more" | "error"; nextCursor?: string; message?: string };

/** Reference-library paging. The last verified cursor survives a failed page so
 *  the list can retry it, and only a completed page moves the cursor forward. */
export function creativeReferenceLibrary(state: CreativeReferenceLibrary, action: { type: "start" } | { type: "more" } | { type: "page"; nextCursor?: string } | { type: "error"; message: string }): CreativeReferenceLibrary {
  if (action.type === "start") return { phase: "loading" };
  if (action.type === "more") return { phase: "loading-more", ...(state.nextCursor ? { nextCursor: state.nextCursor } : {}) };
  if (action.type === "page") return action.nextCursor ? { phase: "idle", nextCursor: action.nextCursor } : { phase: "idle" };
  return { ...state, phase: "error", message: action.message };
}
