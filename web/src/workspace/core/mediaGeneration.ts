import {
  isToolUIPart,
  type DynamicToolUIPart,
  type ToolUIPart,
  type UIMessage,
} from "ai";
import {
  SparkMediaGenerationToolOutputSchema,
  type SparkCreativeAssetDto,
  type SparkCreativeOperationDto,
  type SparkMediaGenerationToolOutput,
} from "@spark-canvas/contracts";
import { isSparkCreativeVideoPosterAsset } from "./creativeAssetPresentation";

export function sparkCreativeErrorMessage(
  error: { code?: string; message?: string } | undefined,
  text: (zh: string, en: string) => string,
): string | undefined {
  switch (error?.code) {
    case "creative_asset_review_pending":
      return text(
        "参考素材尚在审核中，请等待审核结果。",
        "References are still in review. Please wait for the review result.",
      );
    case "creative_asset_review_failed":
      return text(
        "参考素材送审失败，请重试审核后继续生成。",
        "Reference review could not be submitted. Retry review to continue generating.",
      );
    case "creative_asset_review_rejected":
      return text(
        "有参考素材未通过审核或已不可用，请更换对应素材后生成。",
        "A reference was not approved or is unavailable. Replace it before generating.",
      );
    case "provider_copyright_rejected":
      return text(
        "生成结果触发了版权限制，请更换原创主题后再试。",
        "The generated result was blocked by a copyright restriction. Please try a different original subject.",
      );
    case "provider_http_error":
      return text(
        "生成服务返回错误，具体原因暂时无法确认。",
        "The generation service returned an error. The specific cause could not be confirmed.",
      );
    default:
      return error?.message;
  }
}

export function sparkToolPartName(part: ToolUIPart | DynamicToolUIPart): string {
  return part.type === "dynamic-tool"
    ? part.toolName
    : part.type.slice("tool-".length);
}

export function parseSparkMediaGenerationToolOutput(
  toolName: string,
  output: unknown,
): SparkMediaGenerationToolOutput | undefined {
  // Previous transcripts can still carry the former tool names.
  if (!["spark_image_create", "spark_video_create", "vv_image_create", "vv_video_create"].includes(toolName)) {
    return undefined;
  }
  const candidate = typeof output === "string"
    ? (() => {
        try {
          return JSON.parse(output) as unknown;
        } catch {
          return undefined;
        }
      })()
    : output;
  const parsed = SparkMediaGenerationToolOutputSchema.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Everything one generation produced that is worth showing, in provider order.
 * A single call can return a whole set — Lite's `maxImages`, Pro's layer
 * decomposition — while a video's poster derivative belongs to its video and
 * is never a result of its own.
 */
export function sparkCreativeReadyMediaAssets(
  operation: SparkCreativeOperationDto,
  assets: readonly SparkCreativeAssetDto[],
): SparkCreativeAssetDto[] {
  return (operation.result?.assetIds ?? []).flatMap((assetId) => {
    const asset = assets.find((candidate) => candidate.id === assetId);
    return asset
      && asset.status === "ready"
      && (asset.kind === "image" || asset.kind === "video")
      && !isSparkCreativeVideoPosterAsset(asset)
      ? [asset]
      : [];
  });
}

export function sparkMediaGenerationsInTranscript(
  messages: readonly UIMessage[],
): SparkMediaGenerationToolOutput[] {
  const output: SparkMediaGenerationToolOutput[] = [];
  const seen = new Set<string>();
  for (const message of messages) {
    for (const part of message.parts) {
      if (!isToolUIPart(part) || part.state !== "output-available") continue;
      const parsed = parseSparkMediaGenerationToolOutput(
        sparkToolPartName(part),
        part.output,
      );
      if (!parsed || seen.has(parsed.operation.id)) continue;
      seen.add(parsed.operation.id);
      output.push(parsed);
    }
  }
  return output;
}
