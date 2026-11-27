import { z } from "zod";

import {
  SparkCreativeAssetDtoSchema,
  SparkCreativeIdSchema,
  SparkCreativeOperationDtoSchema,
} from "./creative.js";

/** Maximum media references carried by one Agent message across Web and server boundaries. */
export const SPARK_MAX_PROMPT_ATTACHMENTS = 8;

/** Model-facing media tools. */
export const SPARK_MEDIA_GENERATION_TOOL_NAMES = [
  "spark_image_create",
  "spark_video_create",
] as const;
export type SparkMediaGenerationToolName =
  (typeof SPARK_MEDIA_GENERATION_TOOL_NAMES)[number];

export const SparkMediaGenerationKindSchema = z.enum(["image", "video"]);
export type SparkMediaGenerationKind = z.infer<
  typeof SparkMediaGenerationKindSchema
>;

/**
 * Stable structured result consumed by the Agent transcript and Builder UI.
 * The current operation in Workspace state remains authoritative after this
 * initial accepted snapshot.
 */
export const SparkMediaGenerationToolOutputSchema = z
  .object({
    version: z.literal(1),
    kind: SparkMediaGenerationKindSchema,
    operation: SparkCreativeOperationDtoSchema,
    canvasNodeId: SparkCreativeIdSchema.optional(),
  })
  .strict();
export type SparkMediaGenerationToolOutput = z.infer<
  typeof SparkMediaGenerationToolOutputSchema
>;

export const SparkAssetImportToolOutputSchema = z
  .object({
    version: z.literal(1),
    asset: SparkCreativeAssetDtoSchema,
  })
  .strict();
export type SparkAssetImportToolOutput = z.infer<
  typeof SparkAssetImportToolOutputSchema
>;
