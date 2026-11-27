import type { SparkCreativeAssetUploadIntentRequest } from "@spark-canvas/contracts";
import {
  SPARK_CREATIVE_UPLOAD_KIND_BY_MEDIA_TYPE,
  SPARK_CREATIVE_UPLOAD_MAX_BYTES_BY_KIND,
} from "@spark-canvas/contracts";

export { SPARK_CREATIVE_UPLOAD_MAX_BYTES_BY_KIND } from "@spark-canvas/contracts";

export const SPARK_CREATIVE_UPLOAD_ACCEPT = Object.keys(
  SPARK_CREATIVE_UPLOAD_KIND_BY_MEDIA_TYPE,
).join(",");

export type SparkCreativeUploadValidationError =
  | "empty_file"
  | "image_too_large"
  | "video_too_large"
  | "audio_too_large"
  | "invalid_name"
  | "unsupported_type";

export type SparkCreativeUploadValidationResult =
  | { ok: true; input: SparkCreativeAssetUploadIntentRequest }
  | { ok: false; code: SparkCreativeUploadValidationError };

export function validateSparkCreativeUploadCandidate(candidate: {
  name: string;
  type: string;
  size: number;
}): SparkCreativeUploadValidationResult {
  const name = candidate.name.trim();
  if (!name || name.length > 255) return { ok: false, code: "invalid_name" };
  if (!Number.isSafeInteger(candidate.size) || candidate.size < 1) {
    return { ok: false, code: "empty_file" };
  }
  let mediaType = candidate.type.trim().toLowerCase();
  // Desktop file transfers sometimes omit MIME. The upload service still
  // verifies the bytes; the extension supplies the transport content type.
  if (!mediaType || mediaType === "application/octet-stream") {
    mediaType = ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav" } as Record<string, string>)[name.split(".").at(-1)!.toLowerCase()] ?? mediaType;
  }
  const kind = SPARK_CREATIVE_UPLOAD_KIND_BY_MEDIA_TYPE[mediaType];
  if (!kind) return { ok: false, code: "unsupported_type" };
  if (candidate.size > SPARK_CREATIVE_UPLOAD_MAX_BYTES_BY_KIND[kind]) {
    return { ok: false, code: `${kind}_too_large` };
  }
  return {
    ok: true,
    input: {
      kind,
      mediaType,
      sizeBytes: candidate.size,
      metadata: { name },
    },
  };
}

/**
 * A pasted link is the other way media arrives. Recognize the shape only; the
 * server decides whether the link is reachable and holds usable media.
 */
export function sparkCreativeTransferMediaUrl(value: string): string | undefined {
  const candidate = value.trim();
  if (!candidate || /\s/u.test(candidate) || candidate.length > 8_192) return undefined;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Both clipboard images and desktop file drops use the same upload path. */
export function sparkCreativeTransferFiles(transfer: Pick<DataTransfer, "files" | "items">): File[] {
  if (transfer.files.length) return Array.from(transfer.files);
  return Array.from(transfer.items).flatMap((item) => {
    const file = item.kind === "file" ? item.getAsFile() : null;
    return file ? [file] : [];
  });
}
