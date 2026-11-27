import type {
  SparkCreativeAssetDto,
  SparkCreativeCanvasBox,
  SparkCreativeCanvasDocument,
  SparkCreativeCanvasNode,
  SparkCreativeOperationDto,
} from "@spark-canvas/contracts";
import {
  parseSparkCreativeAspectRatio,
  sparkCreativeCanvasFreePosition,
  sparkCreativeNodeDimensionsForAspectRatio,
  type SparkCreativeNodeDimensions,
} from "@spark-canvas/contracts";
import { isSparkCreativeVideoPosterAsset } from "./creativeAssetPresentation";

export {
  parseSparkCreativeAspectRatio,
  sparkCreativeCanvasFreePosition,
  sparkCreativeNodeDimensionsForAspectRatio,
  type SparkCreativeNodeDimensions,
} from "@spark-canvas/contracts";

const DEFAULT_IMAGE_RATIO = 1;
const DEFAULT_VIDEO_RATIO = 16 / 9;
const DEFAULT_ASSET_RATIO = 1;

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

export function sparkCreativeAssetAspectRatio(
  asset: SparkCreativeAssetDto | undefined,
): number | undefined {
  return asset ? boundedRatio(asset.width, asset.height) : undefined;
}

export function sparkCreativeOperationRequestedAspectRatio(
  operation: SparkCreativeOperationDto | undefined,
): number | undefined {
  if (!operation) return undefined;
  const entries = Object.entries(operation.request.options);
  const byKey = (keys: readonly string[]) => entries.find(([key]) =>
    keys.includes(normalizedKey(key))
  )?.[1];
  const explicit = byKey(["aspectratio", "ratio"]);
  if (explicit !== undefined) {
    const parsed = parseSparkCreativeAspectRatio(explicit);
    if (parsed) return parsed;
  }
  const dimensions = boundedRatio(
    byKey(["width", "outputwidth", "imagewidth", "videowidth"]),
    byKey(["height", "outputheight", "imageheight", "videoheight"]),
  );
  if (dimensions) return dimensions;
  const sized = byKey(["resolution", "size", "dimensions", "outputsize"]);
  return parseSparkCreativeAspectRatio(sized);
}

export function sparkCreativeOperationAspectRatio(
  operation: SparkCreativeOperationDto | undefined,
  outputAsset?: SparkCreativeAssetDto,
): number {
  return sparkCreativeAssetAspectRatio(outputAsset) ??
    sparkCreativeOperationRequestedAspectRatio(operation) ??
    (operation?.kind === "creative_video"
      ? DEFAULT_VIDEO_RATIO
      : DEFAULT_IMAGE_RATIO);
}

export function sparkCreativeAssetPreviewAspectRatio(
  asset: SparkCreativeAssetDto,
): number {
  return sparkCreativeAssetAspectRatio(asset) ??
    (asset.kind === "video" ? DEFAULT_VIDEO_RATIO : DEFAULT_ASSET_RATIO);
}

const COMMON_RATIOS = [
  { value: 9 / 16, label: "9:16" },
  { value: 2 / 3, label: "2:3" },
  { value: 3 / 4, label: "3:4" },
  { value: 4 / 5, label: "4:5" },
  { value: 1, label: "1:1" },
  { value: 5 / 4, label: "5:4" },
  { value: 4 / 3, label: "4:3" },
  { value: 3 / 2, label: "3:2" },
  { value: 16 / 9, label: "16:9" },
  { value: 21 / 9, label: "21:9" },
] as const;

export function sparkCreativeAspectRatioLabel(
  aspectRatio: number | undefined,
): string | undefined {
  if (!aspectRatio || !Number.isFinite(aspectRatio)) return undefined;
  const common = COMMON_RATIOS.find(({ value }) =>
    Math.abs(value - aspectRatio) / value <= 0.012
  );
  if (common) return common.label;
  const trim = (value: number) => value.toFixed(2).replace(/\.00$/u, "").replace(/0$/u, "");
  return aspectRatio >= 1
    ? `${trim(aspectRatio)}:1`
    : `1:${trim(1 / aspectRatio)}`;
}

function dimensionsMatch(
  node: SparkCreativeCanvasNode,
  dimensions: SparkCreativeNodeDimensions,
): boolean {
  return Math.abs(node.width - dimensions.width) <= 1 &&
    Math.abs(node.height - dimensions.height) <= 1;
}

function resizeAroundCenter(
  node: SparkCreativeCanvasNode,
  dimensions: SparkCreativeNodeDimensions,
): SparkCreativeCanvasNode {
  if (dimensionsMatch(node, dimensions)) return node;
  return {
    ...node,
    x: Math.round(node.x + (node.width - dimensions.width) / 2),
    y: Math.round(node.y + (node.height - dimensions.height) / 2),
    ...dimensions,
  };
}

function ratioMatches(node: SparkCreativeCanvasNode, aspectRatio: number): boolean {
  const nodeRatio = node.width / node.height;
  return Math.abs(nodeRatio - aspectRatio) / aspectRatio < 0.02;
}

/** Correct legacy/distorted cards while leaving proportionally resized media alone. */
export function reconcileSparkCreativeCanvasMediaGeometry(
  document: SparkCreativeCanvasDocument,
  operations: readonly SparkCreativeOperationDto[],
  assets: readonly SparkCreativeAssetDto[],
): SparkCreativeCanvasDocument {
  const operationById = new Map(operations.map((operation) => [operation.id, operation]));
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  let changed = false;
  const nodes = document.nodes.map((node) => {
    if (node.type === "asset") {
      const asset = assetById.get(node.assetId);
      if (!asset) return node;
      const ratio = sparkCreativeAssetPreviewAspectRatio(asset);
      if (ratioMatches(node, ratio)) return node;
      const target = sparkCreativeNodeDimensionsForAspectRatio(ratio);
      const next = resizeAroundCenter(node, target);
      changed ||= next !== node;
      return next;
    }

    if (node.type !== "operation") return node;
    const operation = operationById.get(node.operationId);
    if (!operation) return node;
    const operationAssets = operation.result?.assetIds
      .map((assetId) => assetById.get(assetId))
      .filter((asset): asset is SparkCreativeAssetDto => !!asset) ?? [];
    const outputAsset = operationAssets.find(
      (asset) => !isSparkCreativeVideoPosterAsset(asset),
    ) ?? operationAssets[0];
    const ratio = sparkCreativeOperationAspectRatio(operation, outputAsset);
    if (ratioMatches(node, ratio)) return node;
    const target = sparkCreativeNodeDimensionsForAspectRatio(ratio);
    const next = resizeAroundCenter(node, target);
    changed ||= next !== node;
    return next;
  });
  return changed ? { ...document, nodes } : document;
}

type SparkCreativeCanvasStackCard = SparkCreativeCanvasBox & Pick<SparkCreativeCanvasNode, "id" | "zIndex">;

/**
 * Cards the user already stacked by hand hide each other completely, so only
 * the card React Flow elevates for the selection can be hit by a pointer.
 * Selecting walks down that stack in top-most-first order, which is what makes
 * a covered card reachable again.
 */
export function sparkCreativeCanvasStackOrder(
  cards: readonly SparkCreativeCanvasStackCard[],
  point: { x: number; y: number },
): string[] {
  return cards
    .filter((card) =>
      point.x >= card.x &&
      point.x <= card.x + card.width &&
      point.y >= card.y &&
      point.y <= card.y + card.height
    )
    .sort((left, right) =>
      right.zIndex - left.zIndex || left.id.localeCompare(right.id)
    )
    .map((card) => card.id);
}

/** The card a repeated click at the same point should reach. */
export function nextSparkCreativeCanvasStackSelection(
  order: readonly string[],
  current: string | undefined,
): string | undefined {
  if (order.length === 0) return undefined;
  const index = current ? order.indexOf(current) : -1;
  return order[(index + 1) % order.length];
}

/**
 * One call can return a whole set — Lite's `maxImages`, Pro's layer
 * decomposition — but the node placed when the operation was submitted is a
 * single card and can only show the first asset. Once the set is in, replace
 * that card with one card per output, anchored where the placeholder sat.
 */
export function sparkCreativeCanvasFanOutSet(
  document: SparkCreativeCanvasDocument,
  operation: SparkCreativeOperationDto,
  assetsById: ReadonlyMap<string, SparkCreativeAssetDto>,
): SparkCreativeCanvasDocument {
  const anchorIndex = document.nodes.findIndex(
    (node) => node.type === "operation" && node.operationId === operation.id,
  );
  if (anchorIndex < 0) return document;
  const outputs = (operation.result?.assetIds ?? []).flatMap((assetId) => {
    const asset = assetsById.get(assetId);
    return asset && !isSparkCreativeVideoPosterAsset(asset) ? [asset] : [];
  });
  if (outputs.length < 2) return document;
  const anchor = document.nodes[anchorIndex];
  const anchorGroup = document.groups?.find((group) => group.nodeIds.includes(anchor.id));
  const sceneGroupId = anchorGroup?.id ?? anchor.sceneGroupId;
  const columns = 3;
  // The anchor is replaced, so it must not block its own cards.
  const occupied: SparkCreativeCanvasBox[] = document.nodes.filter(
    (node, index) => index !== anchorIndex && node.pageId === anchor.pageId,
  );
  const replacements = outputs.map((asset, index): SparkCreativeCanvasNode => {
    const dimensions = sparkCreativeNodeDimensionsForAspectRatio(
      sparkCreativeAssetPreviewAspectRatio(asset),
    );
    const position = sparkCreativeCanvasFreePosition(occupied, {
      x: Math.round(anchor.x + (index % columns) * (anchor.width + 40)),
      y: Math.round(anchor.y + Math.floor(index / columns) * (anchor.height + 40)),
    }, dimensions);
    occupied.push({ ...position, ...dimensions });
    return {
      // Derived from the anchor so a second tab fanning out the same operation
      // produces the same ids instead of a duplicate set.
      id: `${anchor.id}_${index}`,
      type: "asset",
      assetId: asset.id,
      ...position,
      ...dimensions,
      zIndex: anchor.zIndex + index,
      ...(anchor.pageId !== undefined ? { pageId: anchor.pageId } : {}),
      ...(sceneGroupId !== undefined ? { sceneGroupId } : {}),
      ...(anchor.locked !== undefined ? { locked: anchor.locked } : {}),
      ...(anchor.hidden !== undefined ? { hidden: anchor.hidden } : {}),
      ...(anchor.rotation !== undefined ? { rotation: anchor.rotation } : {}),
      ...(anchor.positioning !== undefined ? { positioning: anchor.positioning } : {}),
      // A title the user typed belongs to the card they typed it on.
      ...(index === 0 && anchor.title ? { title: anchor.title } : {}),
    };
  });
  const nodes = [...document.nodes];
  nodes.splice(anchorIndex, 1, ...replacements);
  const groups = document.groups?.map((group) => {
    if (!group.nodeIds.includes(anchor.id)) return group;
    const x = Math.min(group.x, ...replacements.map((node) => node.x - 24));
    const y = Math.min(group.y, ...replacements.map((node) => node.y - 48));
    return { ...group, x, y,
      width: Math.max(group.x + group.width, ...replacements.map((node) => node.x + node.width + 24)) - x,
      height: Math.max(group.y + group.height, ...replacements.map((node) => node.y + node.height + 24)) - y,
      nodeIds: group.nodeIds.flatMap((id) => id === anchor.id ? replacements.map((node) => node.id) : [id]),
    };
  });
  return { ...document, nodes, ...(groups ? { groups } : {}) };
}

export function nextSparkCreativeCanvasPosition(
  nodes: readonly Pick<SparkCreativeCanvasNode, "x" | "y" | "width" | "height">[],
  size = { width: 280, height: 240 },
): { x: number; y: number } {
  const columns = 3;
  const index = nodes.length;
  const column = index % columns;
  const row = Math.floor(index / columns);
  const cellWidth = Math.max(320, ...nodes.map((node) => node.width + 40));
  let y = 48;
  for (let rowIndex = 0; rowIndex < row; rowIndex += 1) {
    const rowNodes = nodes.slice(rowIndex * columns, (rowIndex + 1) * columns);
    y += Math.max(240, ...rowNodes.map((node) => node.height + 40));
  }
  let x = 48 + column * cellWidth;
  const neighbours = nodes.filter((node) => node.y < y + size.height + 40 && y < node.y + node.height + 40);
  if (neighbours.some((node) => node.x < x + size.width + 40 && x < node.x + node.width + 40)) {
    x = Math.max(...neighbours.map((node) => node.x + node.width)) + 40;
  }
  return sparkCreativeCanvasFreePosition(nodes, { x, y }, size);
}

/** Canvas nodes scale; the editor keeps readable screen dimensions. */
export function sparkCreativeComposerViewport(
  canvas: { width: number; height: number; bottomInset?: number },
  draft: Pick<SparkCreativeCanvasNode, "x" | "y" | "width" | "height">,
  references: readonly Pick<SparkCreativeCanvasNode, "x" | "y" | "width" | "height">[],
  composer: { width: number; height: number },
): { x: number; y: number; zoom: number } {
  const boxes = [draft, ...references];
  const left = Math.min(...boxes.map((node) => node.x)), right = Math.max(...boxes.map((node) => node.x + node.width));
  const top = Math.min(...boxes.map((node) => node.y)), bottom = Math.max(...boxes.map((node) => node.y + node.height));
  const center = draft.x + draft.width / 2;
  const bottomInset = canvas.bottomInset ?? 86;
  const width = canvas.width - 32, height = canvas.height - 64 - bottomInset;
  const zoom = Math.max(.15, Math.min(1, width / (right - left),
    (width - composer.width / 2) / (center - left), (width - composer.width / 2) / (right - center),
    (height - composer.height - 14) / (draft.y + draft.height - top), height / (bottom - top)));
  const screenLeft = Math.min(left * zoom, center * zoom - composer.width / 2);
  const screenRight = Math.max(right * zoom, center * zoom + composer.width / 2);
  const screenTop = top * zoom - 64;
  const screenBottom = Math.max(bottom * zoom, (draft.y + draft.height) * zoom + 14 + composer.height) + bottomInset;
  return { x: (canvas.width - screenLeft - screenRight) / 2, y: (canvas.height - screenTop - screenBottom) / 2, zoom };
}

/**
 * Reading order for the media viewer's previous/next arrows: top to bottom,
 * then left to right, so cycling follows how the canvas is read rather than
 * the order cards happened to be added.
 */
export function sparkCreativeMediaReadingOrder(
  cards: readonly { id: string; x: number; y: number }[],
): string[] {
  return [...cards]
    .sort((left, right) =>
      left.y - right.y || left.x - right.x || left.id.localeCompare(right.id)
    )
    .map((card) => card.id);
}
