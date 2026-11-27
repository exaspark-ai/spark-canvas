import type {
  SparkCreativeAssetDto,
  SparkCreativeBrandKitDocument,
} from "@spark-canvas/contracts";

export type SparkCreativeBrandKit = SparkCreativeBrandKitDocument;

export const EMPTY_SPARK_CREATIVE_BRAND_KIT: SparkCreativeBrandKit = {
  enabled: false,
  name: "",
  colors: [],
  typography: "",
  guidance: "",
  assetIds: [],
};

export function sparkCreativeBrandReferenceAssetIds(
  kit: SparkCreativeBrandKit,
  assets: readonly SparkCreativeAssetDto[],
): string[] {
  if (!kit.enabled) return [];
  const available = new Set(
    assets.flatMap((asset) =>
      asset.status === "ready" && asset.kind === "image" ? [asset.id] : []
    ),
  );
  return kit.assetIds.filter((assetId) => available.has(assetId)).slice(0, 6);
}

export function applySparkCreativeBrandKit(
  prompt: string,
  kit: SparkCreativeBrandKit,
): string {
  const brief = prompt.trim();
  if (!kit.enabled) return brief;
  const requirements = [
    kit.name ? `Brand: ${kit.name}` : "",
    kit.colors.length > 0 ? `Palette: ${kit.colors.join(", ")}` : "",
    kit.typography ? `Typography: ${kit.typography}` : "",
    kit.guidance ? `Design guidance: ${kit.guidance}` : "",
  ].filter(Boolean);
  if (requirements.length === 0) return brief;
  return [
    "Follow this brand kit consistently:",
    ...requirements.map((requirement) => `- ${requirement}`),
    "",
    "Creative brief:",
    brief,
  ].join("\n");
}
