export interface SparkCreativeNodeDimensions {
  width: number;
  height: number;
}

function positiveFinite(value: unknown): number | undefined {
  const number = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim()
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function boundedRatio(width: unknown, height: unknown): number | undefined {
  const safeWidth = positiveFinite(width);
  const safeHeight = positiveFinite(height);
  if (!safeWidth || !safeHeight) return undefined;
  const ratio = safeWidth / safeHeight;
  return ratio >= 0.05 && ratio <= 20 ? ratio : undefined;
}

function normalizedKey(value: string): string {
  return value.replace(/[^a-z]/giu, "").toLowerCase();
}

/** Accept provider-neutral ratios such as 9:16, 16/9, 1920x1080, or dimensions. */
export function parseSparkCreativeAspectRatio(value: unknown): number | undefined {
  if (typeof value === "number") {
    return value >= 0.05 && value <= 20 ? value : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    const pair = trimmed.match(
      /^(\d+(?:\.\d+)?)\s*(?::|\/|x|×)\s*(\d+(?:\.\d+)?)(?:\s*(?:px|pixels?))?$/iu,
    );
    if (pair) return boundedRatio(pair[1], pair[2]);
    const numeric = positiveFinite(trimmed);
    return numeric && numeric >= 0.05 && numeric <= 20 ? numeric : undefined;
  }
  if (Array.isArray(value) && value.length === 2) {
    return boundedRatio(value[0], value[1]);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  const byKey = (keys: readonly string[]) => entries.find(([key]) =>
    keys.includes(normalizedKey(key))
  )?.[1];
  const direct = byKey(["aspectratio", "ratio"]);
  if (direct !== undefined) {
    const parsed = parseSparkCreativeAspectRatio(direct);
    if (parsed) return parsed;
  }
  return boundedRatio(
    byKey(["width", "outputwidth", "imagewidth", "videowidth"]),
    byKey(["height", "outputheight", "imageheight", "videoheight"]),
  );
}

/** Canonical initial canvas footprint for generated or imported media. */
export function sparkCreativeNodeDimensionsForAspectRatio(
  aspectRatio: number,
): SparkCreativeNodeDimensions {
  const ratio = Number.isFinite(aspectRatio) && aspectRatio > 0
    ? aspectRatio
    : 1;
  if (ratio < 0.82) {
    const mediaHeight = 300;
    return {
      width: Math.max(1, Math.round(mediaHeight * ratio)),
      height: mediaHeight,
    };
  }
  const width = ratio > 1.4 ? 280 : 240;
  return {
    width,
    height: Math.round(width / ratio),
  };
}

/** A card's place on the canvas; the document stores this on every node. */
export interface SparkCreativeCanvasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Cards keep this much breathing room so their captions and handles stay clear. */
export const SPARK_CREATIVE_CANVAS_CARD_GAP = 40;

/**
 * A card that another card completely covers can no longer be picked with a
 * pointer, so every card is placed on a free spot. The preferred spot is kept
 * when nothing claims it; otherwise the card slides below the cards already
 * occupying that column, which is how a second branch from the same source
 * stays reachable. The browser and the Agent both place cards with this rule so
 * a canvas looks the same whoever started the generation.
 */
export function sparkCreativeCanvasFreePosition(
  occupied: readonly SparkCreativeCanvasBox[],
  preferred: { x: number; y: number },
  size: { width: number; height: number },
  gap: number = SPARK_CREATIVE_CANVAS_CARD_GAP,
): { x: number; y: number } {
  const x = Math.round(preferred.x);
  const column = occupied.filter((box) =>
    x < box.x + box.width + gap && box.x < x + size.width + gap
  );
  // Every card in the column is satisfied either by staying below it or by
  // sitting above it, and the preferred top already clears the ones above.
  const bottom = column.map((box) => box.y + box.height + gap);
  return { x, y: Math.round(Math.max(Math.round(preferred.y), ...bottom)) };
}
