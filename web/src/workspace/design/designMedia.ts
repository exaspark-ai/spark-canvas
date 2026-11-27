import type { SparkCreativeAssetDto } from "@spark-canvas/contracts";
import { ensureDesignNodeIds, getDesignElement, getDesignLayers, pasteDesignElement, updateDesignElement, type DesignElementNode } from "./designDocument";
import { designLocalAssetMediaType, resolveDesignLocalAsset } from "../core/designLocalAsset";

export const DESIGN_MEDIA_DRAG_TYPE = "application/x-spark-creative-asset";
export type DesignMediaAsset = Pick<SparkCreativeAssetDto, "id" | "status" | "digest" | "mediaType" | "title" | "width" | "height">;
export type DesignMediaAction = "insert" | "replace" | "poster";
export interface DesignMediaReference { assetId: string; digest: string; reference: string }

/** Reused by source edits and the isolated frame's drag target feedback. */
export function designMediaTargetAction(tagName: string, kind: "image" | "video", intent: "auto" | DesignMediaAction = "auto"): DesignMediaAction | undefined {
  const tag = tagName.toLowerCase();
  if (intent === "poster") return tag === "video" && kind === "image" ? "poster" : undefined;
  if (tag === "img") return kind === "image" && intent !== "insert" ? "replace" : undefined;
  if (tag === "video") return intent === "insert" ? undefined : kind === "video" ? "replace" : "poster";
  if (intent === "replace") return undefined;
  // These HTML content models cannot contain an image/video child, or are managed templates.
  if (/^(area|base|br|col|embed|hr|input|link|meta|param|source|track|wbr|audio|iframe|object|canvas|script|style|textarea|title|select|optgroup|option|datalist|table|thead|tbody|tfoot|tr|colgroup|ul|ol|dl|svg|path|rect|circle|ellipse|line|polyline|polygon|text|tspan|dc-import|x-import|sc-for|sc-if|helmet)$/.test(tag)) return undefined;
  return "insert";
}

/** Persist an asset identity and verified version, never an expiring access grant. */
export function designMediaReference(projectId: string, asset: DesignMediaAsset): DesignMediaReference {
  if (asset.status !== "ready" || !asset.digest) throw new Error("素材尚未准备完成，请稍后重试。");
  const query = new URLSearchParams({ projectId, v: asset.digest });
  return { assetId: asset.id, digest: asset.digest, reference: `/api/creative/assets/${encodeURIComponent(asset.id)}/content?${query}` };
}
function assetKind(asset: DesignMediaAsset): "image" | "video" {
  if (asset.mediaType.startsWith("image/")) return "image";
  if (asset.mediaType.startsWith("video/")) return "video";
  throw new Error("请选择图片或视频素材。");
}
function findPath(nodes: DesignElementNode[], id: string, ancestors: DesignElementNode[] = []): DesignElementNode[] | undefined {
  for (const node of nodes) {
    const path = [...ancestors, node];
    if (node.id === id) return path;
    const child = findPath(node.children, id, path); if (child) return child;
  }
  return undefined;
}
const escapeAttribute = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function applyDesignMediaAsset(source: string, input: { projectId: string; asset: DesignMediaAsset; targetId?: string; intent?: "auto" | DesignMediaAction; artboardSize?: { width: number; height: number } }): { source: string; nodeId: string; action: DesignMediaAction } {
  const stable = ensureDesignNodeIds(source), reference = designMediaReference(input.projectId, input.asset), kind = assetKind(input.asset);
  const layers = getDesignLayers(stable);
  // A board-level insertion belongs inside its page root, not after a full-height page.
  const roots = layers.filter(node => node.editable && designMediaTargetAction(node.tagName, kind, input.intent));
  const mainRoots = roots.filter(node => node.tagName === "main");
  const defaultTarget = mainRoots.length === 1 ? mainRoots[0] : roots.length === 1 ? roots[0] : undefined;
  const target = input.targetId ? getDesignElement(stable, input.targetId) : defaultTarget;
  if (input.targetId && !target) throw new Error("选中的元素已变化，请重新选择。");
  if (!target && layers.length) throw new Error("请选择页面中的图片、视频或容器放入素材。");
  const path = target ? findPath(layers, target.id) : undefined;
  if (path?.some(node => !node.editable || ["dc-import", "x-import"].includes(node.tagName))) throw new Error("此元素由组件或模板管理，请选择可编辑的容器。");
  const action = target ? designMediaTargetAction(target.tagName, kind, input.intent) : !input.intent || input.intent === "auto" || input.intent === "insert" ? "insert" : undefined;
  if (!action) throw new Error("这个元素不能使用所选素材，请选择图片、视频或容器。");
  const prefix = action === "poster" ? "data-spark-poster-asset" : "data-spark-asset";
  const attributes: Record<string, string | null> = { [action === "poster" ? "poster" : "src"]: reference.reference, [`${prefix}-id`]: reference.assetId, [`${prefix}-digest`]: reference.digest };
  if (action !== "insert") {
    let result = stable;
    if (target!.tagName === "img") {
      // Responsive candidates take precedence over src; replacement must select the new image.
      attributes.srcset = null; attributes.sizes = null;
      const picture = path?.at(-2);
      if (picture?.tagName === "picture") for (const candidate of picture.children) if (candidate.tagName === "source") result = updateDesignElement(result, candidate.id, { attributes: { srcset: null, sizes: null } });
    }
    return { source: updateDesignElement(result, target!.id, { attributes }), nodeId: target!.id, action };
  }
  const tag = kind === "image" ? "img" : "video";
  if (tag === "img") attributes.alt = input.asset.title ?? "";
  else { attributes.controls = ""; attributes.playsinline = ""; attributes.preload = "metadata"; }
  attributes.style = "display: block; max-width: 100%; height: auto; object-fit: cover";
  let placementSource = stable;
  if (!input.targetId && input.artboardSize) {
    const { width: boardWidth, height: boardHeight } = input.artboardSize;
    if (![boardWidth, boardHeight].every(value => Number.isFinite(value) && value > 0)) throw new Error("画板尺寸无效，请重新选择画板。");
    const knownSize = !!input.asset.width && !!input.asset.height && input.asset.width > 0 && input.asset.height > 0;
    const ratio = knownSize ? input.asset.width! / input.asset.height! : kind === "video" ? 16 / 9 : 1;
    const width = Math.min(boardWidth * .6, boardHeight * .6 * ratio, knownSize ? input.asset.width! : Infinity), height = width / ratio;
    const px = (value: number) => `${Math.round(value * 100) / 100}px`;
    attributes.style = `display: block; position: absolute; left: ${px((boardWidth - width) / 2)}; top: ${px((boardHeight - height) / 2)}; width: ${px(width)}; height: ${px(height)}; max-width: 100%; object-fit: cover`;
    if (target) {
      const position = target.styles.position?.replace(/\s*!important\s*$/i, "").trim();
      if (!position || position === "static") placementSource = updateDesignElement(stable, target.id, { styles: { position: target.styles.position?.includes("!important") ? "relative !important" : "relative" } });
    }
  }
  if (input.asset.width && input.asset.height) { attributes.width = String(input.asset.width); attributes.height = String(input.asset.height); }
  const markup = `<${tag}${Object.entries(attributes).map(([key, value]) => value === null ? "" : ` ${key}="${escapeAttribute(value)}"`).join("")}>${tag === "video" ? "</video>" : ""}`;
  const existingIds = new Set<string>();
  const collectIds = (nodes: DesignElementNode[]) => { for (const node of nodes) { existingIds.add(node.id); collectIds(node.children); } }; collectIds(getDesignLayers(stable));
  const result = pasteDesignElement(placementSource, markup, target?.id);
  let insertedId: string | undefined;
  const findInserted = (nodes: DesignElementNode[]) => { for (const node of nodes) { if (!existingIds.has(node.id)) insertedId = node.id; findInserted(node.children); } }; findInserted(getDesignLayers(result));
  if (!insertedId) throw new Error("素材未能插入，请重新选择容器。");
  return { source: result, nodeId: insertedId, action };
}

/** Only inspect authored src/poster references; no signed URL or guest-provided request is fetched. */
export function getDesignMediaReferences(files: Record<string, string>): DesignMediaReference[] {
  const references = new Map<string, DesignMediaReference>();
  for (const [file, source] of Object.entries(files)) {
    if (!file.endsWith(".dc.html")) continue;
    const visit = (nodes: DesignElementNode[]) => { for (const node of nodes) {
      for (const property of ["src", "poster"] as const) {
        const prefix = property === "poster" ? "data-spark-poster-asset" : "data-spark-asset";
        const assetId = node.attributes[`${prefix}-id`], digest = node.attributes[`${prefix}-digest`], reference = node.attributes[property];
        if (assetId && digest && reference) {
          // Reconstruct the authorized content route. Other attributes cannot smuggle arbitrary fetches.
          try {
            const url = new URL(reference, "https://design.invalid");
            if (reference.startsWith("/api/creative/assets/") && url.pathname === `/api/creative/assets/${encodeURIComponent(assetId)}/content` && url.searchParams.get("v") === digest && url.searchParams.get("projectId") && /^sha256:[0-9a-f]{64}$/.test(digest)) references.set(reference, { assetId, digest, reference });
          } catch { /* Unrecognized authored resources retain normal URL rendering. */ }
        }
      }
      visit(node.children);
    } }; visit(getDesignLayers(source));
  }
  return [...references.values()];
}

export interface DesignLocalMediaReference { reference: string; asset: string; mediaType: string }

/**
 * The design's own `assets/…` images and videos that artboards show through src or poster, with the file each reference
 * resolves to. A sandboxed preview frame can be refused requests to the local server, so the host reads these files and
 * hands them to the frame the way it hands over creative media.
 */
export function getDesignLocalMediaReferences(files: Record<string, string>): DesignLocalMediaReference[] {
  const references = new Map<string, DesignLocalMediaReference>();
  for (const [file, source] of Object.entries(files)) {
    if (!file.endsWith(".dc.html")) continue;
    const visit = (nodes: DesignElementNode[]) => { for (const node of nodes) {
      for (const property of ["src", "poster"] as const) {
        const reference = node.attributes[property], asset = reference ? resolveDesignLocalAsset(file, reference) : undefined;
        const mediaType = asset ? designLocalAssetMediaType(asset) : undefined;
        if (reference && asset && mediaType && /^(?:image|video)\//.test(mediaType)) references.set(reference, { reference, asset, mediaType });
      }
      visit(node.children);
    } }; visit(getDesignLayers(source));
  }
  return [...references.values()];
}
