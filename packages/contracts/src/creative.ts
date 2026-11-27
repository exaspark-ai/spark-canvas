import { z } from "zod";

// JSON-only extension points let the model catalog evolve without admitting
// Dates, functions, class instances, NaN, or other non-wire values.
export type SparkJsonValue =
  | null
  | boolean
  | number
  | string
  | SparkJsonValue[]
  | { [key: string]: SparkJsonValue };

export const SparkJsonValueSchema: z.ZodType<SparkJsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.boolean(),
    z.number(),
    z.string(),
    z.array(SparkJsonValueSchema),
    z.record(z.string(), SparkJsonValueSchema),
  ]),
);

export const SparkJsonObjectSchema = z.record(z.string(), SparkJsonValueSchema);
export type SparkJsonObject = z.infer<typeof SparkJsonObjectSchema>;

export const SparkCreativeIdSchema = z.string().trim().min(1).max(200);
export type SparkCreativeId = z.infer<typeof SparkCreativeIdSchema>;
const CreativeIdSchema = SparkCreativeIdSchema;
export const SparkAssetFolderIdSchema = z.string().uuid();
const CreativeModelIdSchema = z
  .string()
  .trim()
  .min(5)
  .max(200)
  .regex(/^(?:spark|vv)\/[a-z0-9][a-z0-9._/-]*$/u);
const CreativeTimestampSchema = z.string().datetime({ offset: true });
const CreativeNonNegativeIntegerSchema = z.number().int().safe().nonnegative();
const CreativeDigestSchema = z
  .string()
  .regex(/^sha256:[0-9a-f]{64}$/u);

export const SparkCreativeModelKindSchema = z.enum(["image", "video"]);
export type SparkCreativeModelKind = z.infer<
  typeof SparkCreativeModelKindSchema
>;

export const SPARK_CREATIVE_TASK_TYPES = [
  "text_to_image",
  "image_edit",
  "text_to_video",
  "image_to_video",
  "reference_to_video",
  "mixed_reference_video",
] as const;

export const SparkCreativeTaskTypeSchema = z.enum(SPARK_CREATIVE_TASK_TYPES);
export type SparkCreativeTaskType = z.infer<
  typeof SparkCreativeTaskTypeSchema
>;

/** Wire model returned by the control-plane creative catalog. */
export const SparkCreativeModelDtoSchema = z.object({
    id: CreativeModelIdSchema,
    displayName: z.string().trim().min(1).max(120),
    kind: SparkCreativeModelKindSchema,
    providerLabel: z.string().trim().min(1).max(120),
    taskTypes: z.array(SparkCreativeTaskTypeSchema).min(1).max(32),
    capabilities: SparkJsonObjectSchema,
    defaults: SparkJsonObjectSchema,
    options: SparkJsonObjectSchema.optional(),
    pricing: z.array(z.object({
      sku: z.string(), unit: z.enum(["image", "second", "token"]),
      when: SparkJsonObjectSchema, creditsPerUnit: z.number().nullable(),
      estimatedUnitsByDuration: z.record(z.string(), z.number().nonnegative()).optional(),
    })).optional(),
    available: z.boolean(),
  });
export type SparkCreativeModelDto = z.infer<
  typeof SparkCreativeModelDtoSchema
>;
export type SparkCreativeModel = SparkCreativeModelDto;

export const SparkCreativeGenerationRequestSchema = z
  .object({
    modelId: CreativeModelIdSchema,
    taskType: SparkCreativeTaskTypeSchema,
    prompt: z.string().trim().min(1).max(8_000),
    inputAssetIds: z.array(CreativeIdSchema).max(50).default([]),
    options: SparkJsonObjectSchema.default({}),
    selectionReason: z.string().trim().min(1).max(1_000).optional(),
    clientRequestId: z.string().trim().min(8).max(200),
    canvasId: z.string().uuid().optional(),
  })
  .strict();
export type SparkCreativeGenerationRequest = z.infer<
  typeof SparkCreativeGenerationRequestSchema
>;

export const SparkCreativeOperationKindSchema = z.enum([
  "creative_image",
  "creative_video",
]);
export type SparkCreativeOperationKind = z.infer<
  typeof SparkCreativeOperationKindSchema
>;

export const SparkCreativeOperationStatusSchema = z.enum([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
]);
export type SparkCreativeOperationStatus = z.infer<
  typeof SparkCreativeOperationStatusSchema
>;

export const SparkCreativeOperationErrorSchema = z.object({
    code: z.string().trim().min(1).max(100),
    message: z.string().trim().min(1).max(1_000),
    retryable: z.boolean().optional(),
  });
export type SparkCreativeOperationError = z.infer<
  typeof SparkCreativeOperationErrorSchema
>;

export const SparkCreativeOperationResultSchema = z.object({
    assetIds: z.array(CreativeIdSchema).max(100),
    assets: z.array(z.lazy(() => SparkCreativeAssetDtoSchema)).max(100).optional(),
  });
export type SparkCreativeOperationResult = z.infer<
  typeof SparkCreativeOperationResultSchema
>;

/** Safe, immutable generation intent persisted with each public operation. */
export const SparkCreativeOperationRequestSchema = z.object({
    prompt: z.string().trim().min(1).max(8_000),
    inputAssetIds: z.array(CreativeIdSchema).max(50),
    options: SparkJsonObjectSchema,
    selectionReason: z.string().trim().min(1).max(1_000).optional(),
  });
export type SparkCreativeOperationRequest = z.infer<
  typeof SparkCreativeOperationRequestSchema
>;

/**
 * Control-plane wire operation. Provider values are normalized labels/states;
 * provider request IDs, raw responses and provider URLs are never public.
 */
export const SparkCreativeOperationDtoSchema = z
  .object({
    id: CreativeIdSchema,
    projectId: CreativeIdSchema,
    canvasId: z.string().uuid().optional(),
    kind: SparkCreativeOperationKindSchema,
    status: SparkCreativeOperationStatusSchema,
    phase: z.string().trim().min(1).max(120),
    modelId: CreativeModelIdSchema,
    taskType: SparkCreativeTaskTypeSchema,
    request: SparkCreativeOperationRequestSchema,
    progress: z.object({
        percent: z.number().min(0).max(100),
        message: z.string().trim().min(1).max(500),
      }),
    attempt: CreativeNonNegativeIntegerSchema,
    maxAttempts: z.number().int().safe().min(1).max(100),
    result: SparkCreativeOperationResultSchema.optional(),
    error: SparkCreativeOperationErrorSchema.optional(),
    clientRequestId: z.string().trim().min(8).max(200),
    checkpointSeq: CreativeNonNegativeIntegerSchema,
    provider: z.string().trim().min(1).max(120).optional(),
    providerState: z.string().trim().min(1).max(120).optional(),
    createdAt: CreativeTimestampSchema,
    updatedAt: CreativeTimestampSchema,
    cancelRequestedAt: CreativeTimestampSchema.nullable().optional(),
    retryOfOperationId: CreativeIdSchema.nullable().optional(),
  });
export type SparkCreativeOperationDto = z.infer<
  typeof SparkCreativeOperationDtoSchema
>;
export type SparkCreativeOperation = SparkCreativeOperationDto;

export const SparkCreativeGenerationResponseSchema = z
  .object({ operation: SparkCreativeOperationDtoSchema });
export type SparkCreativeGenerationResponse = z.infer<
  typeof SparkCreativeGenerationResponseSchema
>;

export const SparkCreativeOperationResponseSchema = z
  .object({ operation: SparkCreativeOperationDtoSchema });
export type SparkCreativeOperationResponse = z.infer<
  typeof SparkCreativeOperationResponseSchema
>;

export const SparkCreativeOperationListResponseSchema = z.object({
    operations: z.array(SparkCreativeOperationDtoSchema),
    nextCursor: z.string().min(1).max(1_000).nullable().optional(),
  });
export type SparkCreativeOperationListResponse = z.infer<
  typeof SparkCreativeOperationListResponseSchema
>;

export const SparkCreativeAssetKindSchema = z.enum(["image", "video", "audio"]);
export type SparkCreativeAssetKind = z.infer<typeof SparkCreativeAssetKindSchema>;

export const SparkCreativeAssetSourceSchema = z.enum(["generated", "upload"]);
export type SparkCreativeAssetSource = z.infer<
  typeof SparkCreativeAssetSourceSchema
>;

export const SparkCreativeAssetStatusSchema = z.enum([
  "uploading",
  "ready",
  "quarantined",
  "failed",
  "deleted",
]);
export type SparkCreativeAssetStatus = z.infer<
  typeof SparkCreativeAssetStatusSchema
>;

export const SparkCreativeAssetLabelSchema = z.object({
  id: CreativeIdSchema,
  name: z.string().trim().min(1).max(60),
});
export type SparkCreativeAssetLabel = z.infer<typeof SparkCreativeAssetLabelSchema>;

export const SparkCreativeAssetCategoryDtoSchema = SparkCreativeAssetLabelSchema.extend({
  assetCount: CreativeNonNegativeIntegerSchema,
  createdAt: CreativeTimestampSchema,
  updatedAt: CreativeTimestampSchema,
});
export type SparkCreativeAssetCategoryDto = z.infer<typeof SparkCreativeAssetCategoryDtoSchema>;

export const SparkCreativeAssetTagDtoSchema = SparkCreativeAssetLabelSchema.extend({
  assetCount: CreativeNonNegativeIntegerSchema,
  createdAt: CreativeTimestampSchema,
  updatedAt: CreativeTimestampSchema,
});
export type SparkCreativeAssetTagDto = z.infer<typeof SparkCreativeAssetTagDtoSchema>;

/** Asset wire DTO. Public media URLs are distinct from private access grants. */
export const SparkCreativeAssetDtoSchema = z.object({
    id: CreativeIdSchema,
    projectId: CreativeIdSchema,
    originProjectId: CreativeIdSchema.nullable().optional(),
    folderId: SparkAssetFolderIdSchema.nullable().optional(),
    contentUrl: z.string().startsWith("/api/creative/assets/").optional(),
    review: z.object({
      id: CreativeIdSchema,
      status: z.enum(["queued", "submitting", "processing", "active", "rejected", "failed", "deleting", "deleted"]),
      errorCode: z.string().nullable(),
      updatedAt: CreativeTimestampSchema,
    }).optional(),
    sourceOperationId: CreativeIdSchema.optional(),
    parentAssetId: CreativeIdSchema.optional(),
    kind: SparkCreativeAssetKindSchema,
    source: SparkCreativeAssetSourceSchema,
    status: SparkCreativeAssetStatusSchema,
    mediaType: z.string().trim().min(1).max(255),
    publicUrl: z.string().url().max(8_192).optional(),
    sizeBytes: z.number().int().safe().positive().nullable(),
    digest: CreativeDigestSchema.nullable(),
    width: z.number().int().safe().positive().optional(),
    height: z.number().int().safe().positive().optional(),
    durationMs: CreativeNonNegativeIntegerSchema.optional(),
    metadata: SparkJsonObjectSchema,
    title: z.string().trim().min(1).max(200).nullable().optional(),
    category: SparkCreativeAssetLabelSchema.nullable().optional(),
    tags: z.array(SparkCreativeAssetLabelSchema).max(20).optional(),
    createdAt: CreativeTimestampSchema,
    updatedAt: CreativeTimestampSchema,
  });
export type SparkCreativeAssetDto = z.infer<typeof SparkCreativeAssetDtoSchema>;
export type SparkCreativeAsset = SparkCreativeAssetDto;

/**
 * What a person changed about an asset rather than what generated it. A
 * favourite is a tag and a rename is a title, and the control plane keeps both
 * in the organization tables without moving `updated_at`, so two copies that
 * differ only here still carry the same timestamp.
 */
function organizationKey(asset: SparkCreativeAssetDto): string {
  return JSON.stringify([
    asset.title ?? null,
    asset.category ?? null,
    asset.folderId ?? null,
    (asset.tags ?? []).map((tag) => tag.name).sort(),
  ]);
}

/** Asset metadata and review state have independent revisions. */
export function mergeSparkCreativeAsset(current: SparkCreativeAssetDto, incoming: SparkCreativeAssetDto): SparkCreativeAssetDto {
  const rank: Record<SparkCreativeAssetDto["status"], number> = { uploading: 0, ready: 1, quarantined: 1, failed: 1, deleted: 2 };
  const incomingTime = Date.parse(incoming.updatedAt);
  const currentTime = Date.parse(current.updatedAt);
  // An organization change is a real change even when the timestamp cannot say
  // so: without this a star never flips, because the server's answer looks
  // older than the copy it is answering.
  const reorganized = incomingTime === currentTime && organizationKey(incoming) !== organizationKey(current);
  const newer = incomingTime > currentTime || reorganized ||
    (incomingTime === currentTime && rank[incoming.status] > rank[current.status]);
  const review = incoming.review && (!current.review || Date.parse(incoming.review.updatedAt) > Date.parse(current.review.updatedAt))
    ? incoming.review : current.review;
  if (!newer && review === current.review) return current;
  return { ...current, ...(newer ? incoming : {}), ...(review ? { review } : {}) };
}

export const SparkAssetReviewOperationSchema = SparkCreativeAssetDtoSchema.shape.review.unwrap().extend({
  assetId: CreativeIdSchema,
  createdAt: CreativeTimestampSchema,
});
export const SparkAssetReviewResponseSchema = z.object({
  operation: SparkAssetReviewOperationSchema,
  asset: SparkCreativeAssetDtoSchema.nullable(),
});
export type SparkAssetReviewResponse = z.infer<typeof SparkAssetReviewResponseSchema>;

export const SparkAssetFolderSchema = z.object({
  id: SparkAssetFolderIdSchema,
  name: z.string(),
  parentId: SparkAssetFolderIdSchema.nullable(),
  projectId: CreativeIdSchema.nullable(),
  assetCount: z.number().int().nonnegative(),
  createdAt: CreativeTimestampSchema,
  updatedAt: CreativeTimestampSchema,
});
export type SparkAssetFolder = z.infer<typeof SparkAssetFolderSchema>;
export const SparkAssetFoldersResponseSchema = z.object({ folders: z.array(SparkAssetFolderSchema) });
export const SparkAssetFolderResponseSchema = z.object({ folder: SparkAssetFolderSchema });
export const SparkAssetFolderInputSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  parentId: SparkAssetFolderIdSchema.optional(),
}).strict();
export type SparkAssetFolderInput = z.infer<typeof SparkAssetFolderInputSchema>;
export const SparkLibraryAssetInputSchema = z.object({
  title: z.string().trim().min(1).max(200).nullable().optional(),
  folderId: SparkAssetFolderIdSchema.optional(),
}).strict();
export type SparkLibraryAssetInput = z.infer<typeof SparkLibraryAssetInputSchema>;

export const SparkCreativeAssetResponseSchema = z.object({
    asset: SparkCreativeAssetDtoSchema,
    /** Present on Builder uploads when the backing TOS object is public. */
    publicUrl: z.string().url().max(8_192).optional(),
  });
export type SparkCreativeAssetResponse = z.infer<
  typeof SparkCreativeAssetResponseSchema
>;

export const SparkCreativeAssetListResponseSchema = z.object({
    assets: z.array(SparkCreativeAssetDtoSchema),
    nextCursor: z.string().min(1).max(1_000).nullable().optional(),
    categories: z.array(SparkCreativeAssetCategoryDtoSchema).optional(),
    tags: z.array(SparkCreativeAssetTagDtoSchema).optional(),
  });
export type SparkCreativeAssetListResponse = z.infer<
  typeof SparkCreativeAssetListResponseSchema
>;

export const SparkCreativeAssetTaxonomyResponseSchema = z.object({
  categories: z.array(SparkCreativeAssetCategoryDtoSchema),
  tags: z.array(SparkCreativeAssetTagDtoSchema),
});
export type SparkCreativeAssetTaxonomyResponse = z.infer<typeof SparkCreativeAssetTaxonomyResponseSchema>;

export const SparkCreativeAssetCategoryResponseSchema = z.object({
  category: SparkCreativeAssetCategoryDtoSchema,
});
export type SparkCreativeAssetCategoryResponse = z.infer<typeof SparkCreativeAssetCategoryResponseSchema>;

export const PatchSparkCreativeAssetOrganizationRequestSchema = z.object({
  title: z.string().trim().min(1).max(200).nullable().optional(),
  categoryId: CreativeIdSchema.nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
export type PatchSparkCreativeAssetOrganizationRequest = z.infer<typeof PatchSparkCreativeAssetOrganizationRequestSchema>;

export const BatchSparkCreativeAssetOrganizationRequestSchema = z.object({
  assetIds: z.array(CreativeIdSchema).min(1).max(100),
  categoryId: CreativeIdSchema.nullable().optional(),
  addTags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  removeTags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
}).strict();
export type BatchSparkCreativeAssetOrganizationRequest = z.infer<typeof BatchSparkCreativeAssetOrganizationRequestSchema>;

export const BatchSparkCreativeAssetOrganizationResponseSchema = z.object({
  assets: z.array(SparkCreativeAssetDtoSchema).max(100),
});
export type BatchSparkCreativeAssetOrganizationResponse = z.infer<typeof BatchSparkCreativeAssetOrganizationResponseSchema>;

/** A media link the user brought from somewhere else, for Builder to fetch. */
export const SparkCreativeAssetImportRequestSchema = z
  .object({
    sourceUrl: z.string().trim().min(1).max(8_192),
    folderId: SparkAssetFolderIdSchema.optional(),
  })
  .strict();
export type SparkCreativeAssetImportRequest = z.infer<
  typeof SparkCreativeAssetImportRequestSchema
>;

/**
 * Builder-to-control-plane upload negotiation. The control plane owns the
 * storage reference and returns one short-lived, object-scoped signed PUT
 * grant to Builder; this response must never cross the browser boundary.
 */
export const SparkCreativeAssetUploadIntentRequestSchema = z
  .object({
    folderId: SparkAssetFolderIdSchema.optional(),
    kind: SparkCreativeAssetKindSchema,
    mediaType: z.string().trim().min(1).max(255),
    sizeBytes: z.number().int().safe().positive(),
    metadata: z
      .object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(255)
          .regex(/^[^\u0000-\u001f\u007f-\u009f]+$/u),
      })
      .strict(),
  })
  .strict();
export type SparkCreativeAssetUploadIntentRequest = z.infer<
  typeof SparkCreativeAssetUploadIntentRequestSchema
>;

/** Public upload policy shared by the browser validator and Builder proxy. */
export const SPARK_CREATIVE_UPLOAD_MAX_BYTES_BY_KIND: Readonly<
  Record<SparkCreativeAssetKind, number>
> = Object.freeze({
  image: 100 * 1024 * 1024,
  video: 100 * 1024 * 1024,
  audio: 15 * 1024 * 1024,
});

export const SPARK_CREATIVE_UPLOAD_KIND_BY_MEDIA_TYPE: Readonly<
  Record<string, SparkCreativeAssetKind>
> = Object.freeze({
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/webm": "video",
  "audio/mpeg": "audio",
  "audio/wav": "audio",
  "audio/x-wav": "audio",
});

export const SparkCreativeAssetUploadGrantSchema = z.object({
    method: z.literal("PUT"),
    url: z.string().url().max(8_192),
    headers: z.record(z.string(), z.string().max(8_192)),
    expiresAt: CreativeTimestampSchema,
  });
export type SparkCreativeAssetUploadGrant = z.infer<
  typeof SparkCreativeAssetUploadGrantSchema
>;

export const SparkCreativeAssetUploadIntentResponseSchema = z.object({
    asset: SparkCreativeAssetDtoSchema,
    upload: SparkCreativeAssetUploadGrantSchema,
  });
export type SparkCreativeAssetUploadIntentResponse = z.infer<
  typeof SparkCreativeAssetUploadIntentResponseSchema
>;

export const SparkPromptAttachmentKindSchema = z.enum([
  "image",
  "video",
  "document",
]);
type PromptAttachmentKind = z.infer<
  typeof SparkPromptAttachmentKindSchema
>;

export const SPARK_PROMPT_ATTACHMENT_MAX_BYTES_BY_KIND: Readonly<
  Record<PromptAttachmentKind, number>
> = Object.freeze({
  image: 32 * 1024 * 1024,
  video: 50 * 1024 * 1024,
  document: 50 * 1024 * 1024,
});

export const SPARK_PROMPT_ATTACHMENT_KIND_BY_MEDIA_TYPE: Readonly<
  Record<string, PromptAttachmentKind>
> = Object.freeze({
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/webm": "video",
  "application/pdf": "document",
});

export const SparkPromptAttachmentUploadIntentRequestSchema = z
  .object({
    kind: SparkPromptAttachmentKindSchema,
    mediaType: z.string().trim().min(1).max(255),
    sizeBytes: z.number().int().safe().positive(),
    metadata: z
      .object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(255)
          .regex(/^[^\u0000-\u001f\u007f-\u009f]+$/u),
      })
      .strict(),
  })
  .strict();
export type SparkPromptAttachmentUploadIntentRequest = z.infer<
  typeof SparkPromptAttachmentUploadIntentRequestSchema
>;

/**
 * Project-independent media uploaded only for an Agent prompt. These objects
 * use the storage upload lifecycle and never create Creative Asset rows.
 */
export const SparkPromptAttachmentUploadIntentResponseSchema = z.object({
    uploadId: CreativeIdSchema,
    kind: SparkPromptAttachmentKindSchema,
    mediaType: z.string().trim().min(1).max(255),
    sizeBytes: z.number().int().safe().positive(),
    upload: SparkCreativeAssetUploadGrantSchema,
  });
export type SparkPromptAttachmentUploadIntentResponse = z.infer<
  typeof SparkPromptAttachmentUploadIntentResponseSchema
>;

export const CompleteSparkPromptAttachmentUploadRequestSchema = z
  .object({
    kind: SparkPromptAttachmentKindSchema,
    mediaType: z.string().trim().min(1).max(255),
    sizeBytes: z.number().int().safe().positive(),
  })
  .strict();
export type CompleteSparkPromptAttachmentUploadRequest = z.infer<
  typeof CompleteSparkPromptAttachmentUploadRequestSchema
>;

export const SparkPromptAttachmentUploadCompletionSchema = z.object({
    uploadId: CreativeIdSchema,
    kind: SparkPromptAttachmentKindSchema,
    mediaType: z.string().trim().min(1).max(255),
    sizeBytes: z.number().int().safe().positive(),
  });
export type SparkPromptAttachmentUploadCompletion = z.infer<
  typeof SparkPromptAttachmentUploadCompletionSchema
>;

export const SparkPromptAttachmentUploadResponseSchema = z.object({
    url: z.string().url().max(8_192),
    kind: SparkPromptAttachmentKindSchema,
    mediaType: z.string().trim().min(1).max(255),
    sizeBytes: z.number().int().safe().positive(),
    name: z.string().trim().min(1).max(255),
  });
export type SparkPromptAttachmentUploadResponse = z.infer<
  typeof SparkPromptAttachmentUploadResponseSchema
>;

export const CompleteSparkCreativeAssetUploadRequestSchema = z
  .object({ digest: CreativeDigestSchema })
  .strict();
export type CompleteSparkCreativeAssetUploadRequest = z.infer<
  typeof CompleteSparkCreativeAssetUploadRequestSchema
>;

export const SparkCreativeAssetMaterializationRequestSchema = z
  .object({ assetId: CreativeIdSchema })
  .strict();
export type SparkCreativeAssetMaterializationRequest = z.infer<
  typeof SparkCreativeAssetMaterializationRequestSchema
>;

/**
 * Short-lived Builder-mediated access grant used by the authenticated canvas
 * or by server-side sandbox materialization. It is never embedded in an asset
 * DTO or returned to a model tool.
 */
export const SparkCreativeAssetMaterializationSchema = z.object({
    assetId: CreativeIdSchema,
    accessUrl: z.union([
      z.string().url().max(8_192),
      z.string().startsWith("/api/").max(8_192),
    ]),
    expiresAt: CreativeTimestampSchema,
  });
export type SparkCreativeAssetMaterialization = z.infer<
  typeof SparkCreativeAssetMaterializationSchema
>;

const CanvasCoordinateSchema = z.number().min(-1_000_000).max(1_000_000);
const CanvasDimensionSchema = z.number().positive().max(1_000_000);

const SparkCreativeCanvasNodeBaseSchema = z.object({
  id: CreativeIdSchema,
  x: CanvasCoordinateSchema,
  y: CanvasCoordinateSchema,
  width: CanvasDimensionSchema,
  height: CanvasDimensionSchema,
  zIndex: z.number().int().safe().min(-1_000_000).max(1_000_000),
  title: z.string().trim().min(1).max(200).optional(),
  positioning: z.enum(["auto", "manual"]).optional(),
  /** Shared scene geometry; assets and operations retain their own authorities. */
  pageId: CreativeIdSchema.optional(),
  sceneGroupId: CreativeIdSchema.optional(),
  locked: z.boolean().optional(),
  hidden: z.boolean().optional(),
  rotation: CanvasCoordinateSchema.optional(),
});

const DesignCanvasNodeSchemas = [
  SparkCreativeCanvasNodeBaseSchema.extend({
    type: z.literal("design-system"), environmentId: z.string().uuid(), documentPath: z.literal("DESIGN.md"),
  }),
  SparkCreativeCanvasNodeBaseSchema.extend({
    type: z.literal("app-screen"), environmentId: z.string().uuid(), documentPath: z.literal("PRODUCT.md"), screenId: CreativeIdSchema,
    viewport: z.object({ width: CanvasDimensionSchema.int(), height: CanvasDimensionSchema.int() }).strict().optional(),
  }),
  SparkCreativeCanvasNodeBaseSchema.extend({
    type: z.literal("product-spec"), environmentId: z.string().uuid(), documentPath: z.literal("PRODUCT.md"), fragmentId: CreativeIdSchema.optional(),
  }),
] as const;

export const SparkCreativeCanvasNodeSchema = z.discriminatedUnion("type", [
  ...DesignCanvasNodeSchemas,
  SparkCreativeCanvasNodeBaseSchema.extend({
    type: z.literal("asset"),
    assetId: CreativeIdSchema,
  }),
  SparkCreativeCanvasNodeBaseSchema.extend({
    type: z.literal("operation"),
    operationId: CreativeIdSchema,
  }),
]);
export type SparkCreativeCanvasNode = z.infer<
  typeof SparkCreativeCanvasNodeSchema
>;

export const SparkCreativeCanvasGroupKindSchema = z.enum(["group", "storyboard"]);
export type SparkCreativeCanvasGroupKind = z.infer<
  typeof SparkCreativeCanvasGroupKindSchema
>;

/**
 * A frame drawn around canvas nodes. `nodeIds` lists the members in display
 * order; for a storyboard group that order is the shot order the storyboard
 * view follows. Member node coordinates stay absolute in the document.
 */
const SparkCreativeCanvasGroupFields = {
  id: CreativeIdSchema,
  kind: SparkCreativeCanvasGroupKindSchema,
  title: z.string().trim().min(1).max(200).optional(),
  color: z.string().regex(/^#[0-9a-f]{6}$/iu).optional(),
  x: CanvasCoordinateSchema,
  y: CanvasCoordinateSchema,
  width: CanvasDimensionSchema,
  height: CanvasDimensionSchema,
  nodeIds: z.array(CreativeIdSchema).min(1).max(10_000),
};
export const SparkCreativeCanvasGroupSchema = z.object(SparkCreativeCanvasGroupFields);
export type SparkCreativeCanvasGroup = z.infer<
  typeof SparkCreativeCanvasGroupSchema
>;
const SparkCreativeCanvasGroupInputSchema = z.object(SparkCreativeCanvasGroupFields).strict();
export const SPARK_CREATIVE_CANVAS_MAX_GROUPS = 1_000;

/**
 * Storage invariant shared by the browser, Builder and the control plane:
 * every group member is a node of the same document, and a node sits in at
 * most one group. Returns the first violation, or undefined when consistent.
 */
export function sparkCreativeCanvasGroupProblem(document: {
  readonly nodes: readonly { readonly id: string }[];
  readonly groups?: readonly { readonly id: string; readonly nodeIds: readonly string[] }[] | undefined;
}): { path: (string | number)[]; message: string } | undefined {
  const nodeIds = new Set(document.nodes.map((node) => node.id));
  const groupIds = new Set<string>();
  const owners = new Map<string, string>();
  for (const [groupIndex, group] of (document.groups ?? []).entries()) {
    if (groupIds.has(group.id)) {
      return { path: ["groups", groupIndex, "id"], message: "Canvas group ids must be unique" };
    }
    groupIds.add(group.id);
    for (const [memberIndex, nodeId] of group.nodeIds.entries()) {
      const path = ["groups", groupIndex, "nodeIds", memberIndex];
      if (!nodeIds.has(nodeId)) return { path, message: "Canvas group member is not a node of this document" };
      const owner = owners.get(nodeId);
      if (owner === group.id) return { path, message: "A canvas node is listed in a group once" };
      if (owner) return { path, message: "A canvas node belongs to at most one group" };
      owners.set(nodeId, group.id);
    }
  }
  return undefined;
}

export const SparkCreativeCanvasDocumentSchema = z.object({
    version: z.union([z.literal(1), z.literal(2)]),
    registeredDesignRefs: z.array(z.string().min(1).max(512)).max(10_000).optional(),
    nodes: z.array(SparkCreativeCanvasNodeSchema).max(10_000),
    groups: z.array(SparkCreativeCanvasGroupSchema).max(SPARK_CREATIVE_CANVAS_MAX_GROUPS).optional(),
  });
export type SparkCreativeCanvasDocument = z.infer<
  typeof SparkCreativeCanvasDocumentSchema
>;

/** Control-plane canvas wire DTO. Nodes plus optional group frames; edges stay derived from generation references. */
export const SparkCreativeCanvasDtoSchema = z.object({
    id: CreativeIdSchema.optional(),
    projectId: CreativeIdSchema,
    title: z.string().optional(),
    revision: CreativeNonNegativeIntegerSchema,
    document: SparkCreativeCanvasDocumentSchema,
    createdAt: CreativeTimestampSchema,
    updatedAt: CreativeTimestampSchema,
  });
export type SparkCreativeCanvasDto = z.infer<
  typeof SparkCreativeCanvasDtoSchema
>;

export const SparkCreativeCanvasSummarySchema = SparkCreativeCanvasDtoSchema.omit({ document: true });
export type SparkCreativeCanvasSummary = z.infer<typeof SparkCreativeCanvasSummarySchema>;
export const SparkCreativeCanvasListResponseSchema = z.object({ canvases: z.array(SparkCreativeCanvasSummarySchema) });
export type SparkCreativeCanvasListResponse = z.infer<typeof SparkCreativeCanvasListResponseSchema>;
export const CreateSparkCreativeCanvasRequestSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  sourceCanvasId: z.string().uuid().optional(),
  expectedRevision: CreativeNonNegativeIntegerSchema.optional(),
}).strict().refine((value) => Boolean(value.sourceCanvasId) === (value.expectedRevision !== undefined), "A copy requires sourceCanvasId and expectedRevision");
export type CreateSparkCreativeCanvasRequest = z.infer<typeof CreateSparkCreativeCanvasRequestSchema>;
export const MutateSparkCreativeCanvasRequestSchema = z.object({
  expectedRevision: CreativeNonNegativeIntegerSchema,
  title: z.string().trim().min(1).max(200).optional(),
}).strict();
export type MutateSparkCreativeCanvasRequest = z.infer<typeof MutateSparkCreativeCanvasRequestSchema>;

export type SparkCreativeCanvas = SparkCreativeCanvasDto;

const SparkCreativeCanvasNodeInputSchema = z.discriminatedUnion("type", [
  DesignCanvasNodeSchemas[0].strict(),
  DesignCanvasNodeSchemas[1].strict(),
  DesignCanvasNodeSchemas[2].strict(),
  SparkCreativeCanvasNodeBaseSchema.extend({
    type: z.literal("asset"),
    assetId: CreativeIdSchema,
  }).strict(),
  SparkCreativeCanvasNodeBaseSchema.extend({
    type: z.literal("operation"),
    operationId: CreativeIdSchema,
  }).strict(),
]);

const SparkCreativeCanvasDocumentInputSchema = z
  .object({
    version: z.union([z.literal(1), z.literal(2)]),
    registeredDesignRefs: z.array(z.string().min(1).max(512)).max(10_000).optional(),
    nodes: z.array(SparkCreativeCanvasNodeInputSchema).max(10_000),
    groups: z.array(SparkCreativeCanvasGroupInputSchema).max(SPARK_CREATIVE_CANVAS_MAX_GROUPS).optional(),
  })
  .strict()
  .superRefine((document, context) => {
    if (document.version === 1 && (document.registeredDesignRefs !== undefined || document.nodes.some((node) => node.type !== "asset" && node.type !== "operation"))) {
      context.addIssue({ code: "custom", path: ["version"], message: "Design references require canvas version 2" });
    }
    const problem = sparkCreativeCanvasGroupProblem(document);
    if (problem) context.addIssue({ code: "custom", path: problem.path, message: problem.message });
  });

export const PutSparkCreativeCanvasRequestSchema = z
  .object({
    canvasId: z.string().uuid().optional(),
    expectedRevision: CreativeNonNegativeIntegerSchema,
    document: SparkCreativeCanvasDocumentInputSchema,
  })
  .strict();
export type PutSparkCreativeCanvasRequest = z.infer<
  typeof PutSparkCreativeCanvasRequestSchema
>;

export const PutSparkCreativeCanvasResponseSchema = z
  .object({ canvas: SparkCreativeCanvasDtoSchema });
export type PutSparkCreativeCanvasResponse = z.infer<
  typeof PutSparkCreativeCanvasResponseSchema
>;

const SparkCreativeBrandKitDocumentFields = {
    enabled: z.boolean(),
    name: z.string().trim().max(80),
    colors: z
      .array(z.string().regex(/^#[0-9a-f]{6}$/iu))
      .max(6),
    typography: z.string().trim().max(160),
    guidance: z.string().trim().max(1_200),
    assetIds: z.array(CreativeIdSchema).max(6),
};

export const SparkCreativeBrandKitDocumentSchema = z.object(
  SparkCreativeBrandKitDocumentFields,
);
export type SparkCreativeBrandKitDocument = z.infer<
  typeof SparkCreativeBrandKitDocumentSchema
>;

export const SparkCreativeBrandKitDtoSchema = z.object({
    projectId: CreativeIdSchema,
    revision: CreativeNonNegativeIntegerSchema,
    brandKit: SparkCreativeBrandKitDocumentSchema,
    createdAt: CreativeTimestampSchema,
    updatedAt: CreativeTimestampSchema,
  });
export type SparkCreativeBrandKitDto = z.infer<
  typeof SparkCreativeBrandKitDtoSchema
>;

export const SparkCreativeBrandKitResponseSchema = z
  .object({ brandKit: SparkCreativeBrandKitDtoSchema });
export type SparkCreativeBrandKitResponse = z.infer<
  typeof SparkCreativeBrandKitResponseSchema
>;

export const PutSparkCreativeBrandKitRequestSchema = z
  .object({
    expectedRevision: CreativeNonNegativeIntegerSchema,
    brandKit: z.object(SparkCreativeBrandKitDocumentFields).strict(),
  })
  .strict();
export type PutSparkCreativeBrandKitRequest = z.infer<
  typeof PutSparkCreativeBrandKitRequestSchema
>;

export const SparkCreativeCanvasPatchSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("node.upsert"), node: SparkCreativeCanvasNodeInputSchema }).strict(),
  z.object({ op: z.literal("node.remove"), nodeId: CreativeIdSchema }).strict(),
  z
    .object({
      op: z.literal("node.move"),
      nodeId: CreativeIdSchema,
      x: CanvasCoordinateSchema,
      y: CanvasCoordinateSchema,
    })
    .strict(),
  z
    .object({
      op: z.literal("node.resize"),
      nodeId: CreativeIdSchema,
      width: CanvasDimensionSchema,
      height: CanvasDimensionSchema,
    })
    .strict(),
  z
    .object({
      op: z.literal("node.reorder"),
      nodeId: CreativeIdSchema,
      zIndex: z.number().int().safe().min(-1_000_000).max(1_000_000),
    })
    .strict(),
  z
    .object({
      op: z.literal("node.rename"),
      nodeId: CreativeIdSchema,
      title: z.string().trim().min(1).max(200).nullable(),
    })
    .strict(),
  z.object({ op: z.literal("group.upsert"), group: SparkCreativeCanvasGroupInputSchema }).strict(),
  z.object({ op: z.literal("group.remove"), groupId: CreativeIdSchema }).strict(),
]);
export type SparkCreativeCanvasPatch = z.infer<
  typeof SparkCreativeCanvasPatchSchema
>;

export const PatchSparkCreativeCanvasRequestSchema = z
  .object({
    canvasId: z.string().uuid().optional(),
    expectedRevision: CreativeNonNegativeIntegerSchema,
    patches: z.array(SparkCreativeCanvasPatchSchema).min(1).max(500),
  })
  .strict();
export type PatchSparkCreativeCanvasRequest = z.infer<
  typeof PatchSparkCreativeCanvasRequestSchema
>;

export const SparkCreativeModelCatalogResponseSchema = z
  .object({ models: z.array(SparkCreativeModelDtoSchema) });
export type SparkCreativeModelCatalogResponse = z.infer<
  typeof SparkCreativeModelCatalogResponseSchema
>;

export const SparkCreativeSnapshotDtoSchema = z.object({
    models: z.array(SparkCreativeModelDtoSchema),
    operations: z.array(SparkCreativeOperationDtoSchema),
    assets: z.array(SparkCreativeAssetDtoSchema),
    canvas: SparkCreativeCanvasDtoSchema,
  });
export type SparkCreativeSnapshotDto = z.infer<
  typeof SparkCreativeSnapshotDtoSchema
>;

export type SparkCreativeSnapshot = SparkCreativeSnapshotDto;

export const SparkCreativeEventSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("operation.updated"),
      operation: SparkCreativeOperationDtoSchema,
    }),
  z
    .object({
      type: z.literal("asset.created"),
      asset: SparkCreativeAssetDtoSchema,
    }),
  z
    .object({
      type: z.literal("canvas.updated"),
      canvas: SparkCreativeCanvasDtoSchema,
    }),
]);
export type SparkCreativeEvent = z.infer<typeof SparkCreativeEventSchema>;
