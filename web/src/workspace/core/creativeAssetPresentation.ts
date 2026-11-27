import type { SparkCreativeAssetDto } from "@spark-canvas/contracts";

export interface SparkCreativeAssetLibraryFilters {
  readonly query?: string;
  readonly kind?: SparkCreativeAssetDto["kind"];
  readonly source?: SparkCreativeAssetDto["source"];
  readonly categoryId?: string;
  readonly tagIds?: readonly string[];
}

function metadataString(
  asset: SparkCreativeAssetDto,
  key: string,
): string | undefined {
  const value = asset.metadata[key];
  return typeof value === "string" && value.trim()
    ? value.trim()
    : undefined;
}

/** Provider-generated poster derivatives support video presentation only. */
export function isSparkCreativeVideoPosterAsset(
  asset: SparkCreativeAssetDto,
): boolean {
  if (asset.kind !== "image" || !asset.parentAssetId) return false;
  const role = metadataString(asset, "role");
  const derivativeOf = metadataString(asset, "derivativeOfAssetId");
  return role === "poster" || derivativeOf === asset.parentAssetId;
}

/** Resolve the ready poster associated with a video without exposing it as a standalone asset. */
export function sparkCreativeVideoPosterAsset(
  asset: SparkCreativeAssetDto | undefined,
  assetsById: ReadonlyMap<string, SparkCreativeAssetDto>,
): SparkCreativeAssetDto | undefined {
  if (asset?.kind !== "video") return undefined;
  const explicitId = metadataString(asset, "thumbnailAssetId");
  const explicit = explicitId ? assetsById.get(explicitId) : undefined;
  if (
    explicit?.kind === "image" &&
    explicit.status === "ready" &&
    explicit.projectId === asset.projectId
  ) {
    return explicit;
  }
  for (const candidate of assetsById.values()) {
    if (
      candidate.status === "ready" &&
      candidate.projectId === asset.projectId &&
      candidate.parentAssetId === asset.id &&
      isSparkCreativeVideoPosterAsset(candidate)
    ) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Keep the Asset panel useful when its richer search request is unavailable.
 * The Workspace snapshot is still authoritative project state, so it can back
 * the same visible filters without inventing or fetching a second data source.
 */
export function filterSparkCreativeAssetLibraryFallback(
  assets: readonly SparkCreativeAssetDto[],
  filters: SparkCreativeAssetLibraryFilters,
): SparkCreativeAssetDto[] {
  const query = filters.query?.trim().toLocaleLowerCase() ?? "";
  const tagIds = new Set(filters.tagIds ?? []);
  return assets.filter((asset) => {
    if (asset.status !== "ready" || isSparkCreativeVideoPosterAsset(asset)) return false;
    if (filters.kind && asset.kind !== filters.kind) return false;
    if (filters.source && asset.source !== filters.source) return false;
    if (
      filters.categoryId === "uncategorized"
        ? asset.category != null
        : filters.categoryId && asset.category?.id !== filters.categoryId
    ) return false;
    if (
      tagIds.size > 0 &&
      !(asset.tags ?? []).some((tag) => tagIds.has(tag.id))
    ) return false;
    if (query) {
      const metadata = [asset.metadata.name, asset.metadata.description]
        .filter((value): value is string => typeof value === "string");
      const searchable = [
        asset.title,
        ...metadata,
        asset.category?.name,
        ...(asset.tags ?? []).map((tag) => tag.name),
      ].filter((value): value is string => typeof value === "string")
        .join("\n")
        .toLocaleLowerCase();
      if (!searchable.includes(query)) return false;
    }
    return true;
  });
}

/**
 * One line per asset for the Asset panel's membership signal. An asset counts
 * as changed when its status, folder, or labels change.
 */
export function sparkCreativeAssetRevisionSegment(
  asset: SparkCreativeAssetDto,
): string {
  return `${asset.id}:${asset.status}:${asset.folderId}:${asset.title}:${(asset.tags ?? []).map((tag) => tag.name).join(",")}`;
}

/** Record observed entity versions; paging calls this before dispatching its rows. */
export function recordSparkCreativeAssetVersions(
  assets: readonly SparkCreativeAssetDto[],
  observed: Map<string, string>,
): boolean {
  let changed = false;
  for (const asset of assets) {
    const revision = sparkCreativeAssetRevisionSegment(asset);
    if (observed.get(asset.id) !== revision) changed = true;
    observed.set(asset.id, revision);
  }
  return changed;
}
