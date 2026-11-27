import type { SparkCreativeAssetDto } from "@spark-canvas/contracts";

export interface CreativeMediaSource {
  phase: "ready" | "error";
  identity: string;
  url: string;
  failures: number;
  attempt: number;
}

/** A content address on the authenticated Builder origin, never a storage grant. */
export function creativeMediaSource(projectId: string, asset: SparkCreativeAssetDto): CreativeMediaSource | undefined {
  if (asset.status !== "ready") return undefined;
  const query = new URLSearchParams({ projectId, v: asset.digest ?? asset.updatedAt });
  const identity = `/api/creative/assets/${encodeURIComponent(asset.id)}/content?${query}`;
  return { phase: "ready", identity, url: identity, failures: 0, attempt: 0 };
}

/** Bound automatic retries per content identity; explicit retry starts a new attempt. */
export function retryCreativeMediaSource(source: CreativeMediaSource, manual = false, failedAttempt = source.attempt): CreativeMediaSource {
  if (!manual && source.attempt !== failedAttempt) return source;
  const failures = manual ? 0 : source.failures + 1;
  if (failures > 2) return { ...source, phase: "error", failures };
  const attempt = source.attempt + 1;
  return { ...source, phase: "ready", failures, attempt, url: `${source.identity}&retry=${attempt}` };
}
