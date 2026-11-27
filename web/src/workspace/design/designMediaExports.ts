import { SPARK_DESIGN_CANVAS_MAX_BYTES, sparkDesignCanvasDependencies } from "@spark-canvas/contracts";
import { getDesignMediaReferences } from "./designMedia";
import { DESIGN_MEDIA_MAXIMUM_BYTES, DesignMediaResourceLimitError, resolveDesignMediaResource, type DesignMediaFetch, type DesignMediaResource } from "../core/designMediaResources";
import { DESIGN_ARCHIVE_MAXIMUM_BYTES, DesignExportBudget, designArchiveLimitMessage, designZipEntryBytes } from "../core/designExportBudget";
import { designLocalAssetPaths } from "../core/designExportAssets";
import { designLocalAssetMediaType } from "../core/designLocalAsset";

type ExportMediaOptions = { fetch: DesignMediaFetch; signal?: AbortSignal; apiBase?: string };
const requestTooLarge = () => new Error("画板与素材超过导出大小限制，请使用较小的素材，或下载 HTML。");
const emptyMediaDataUrl = "data:image/png;base64,";

/** Static renders only need this board's render graph. Portable HTML also follows links. */
export function designExportFiles(files: Record<string, string>, file: string, includeNavigation = false): Record<string, string> {
  const result: Record<string, string> = {}, pending = [file];
  while (pending.length) {
    const next = pending.pop()!;
    if (Object.prototype.hasOwnProperty.call(result, next) || !Object.prototype.hasOwnProperty.call(files, next)) continue;
    const source = files[next]!; result[next] = source;
    pending.push(...sparkDesignCanvasDependencies(next, source, { includeNavigation }));
  }
  return result;
}

function mediaDataUrl(resource: DesignMediaResource): string {
  const bytes = new Uint8Array(resource.bytes), parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
  return `data:${resource.mediaType};base64,${btoa(parts.join(""))}`;
}

/** Bound the actual request, including runtime, UTF-8 source, JSON escaping and base64. */
export async function prepareDesignExportRequest<T>(projectId: string, files: Record<string, string>, makeRequest: (media: Record<string, string>) => T, options: ExportMediaOptions): Promise<T> {
  const references = getDesignMediaReferences(files);
  // Valid empty placeholders let the runtime enforce that every managed asset is present.
  const media = Object.fromEntries(references.map(reference => [reference.reference, emptyMediaDataUrl]));
  const build = () => {
    options.signal?.throwIfAborted();
    const request = makeRequest(media), bytes = new TextEncoder().encode(JSON.stringify(request)).byteLength;
    if (bytes > SPARK_DESIGN_CANVAS_MAX_BYTES) throw requestTooLarge();
    return { request, bytes };
  };
  let current = build();
  for (const reference of references) {
    // Reject announced/streamed oversize media before allocating or base64-encoding it.
    const maxBytes = Math.floor((SPARK_DESIGN_CANVAS_MAX_BYTES - current.bytes) / 4) * 3;
    if (maxBytes <= 0) throw requestTooLarge();
    try {
      const resource = await resolveDesignMediaResource(projectId, reference, { ...options, maxBytes });
      media[reference.reference] = mediaDataUrl(resource);
    } catch (error) {
      if (error instanceof DesignMediaResourceLimitError) throw requestTooLarge();
      throw error;
    }
    current = build();
  }
  return current.request;
}

/** Snapshot the verified media bytes into an offline export; source references stay unchanged. */
export async function prepareDesignExportMedia(projectId: string, files: Record<string, string>, options: ExportMediaOptions): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  let totalBytes = 0;
  for (const reference of getDesignMediaReferences(files)) {
    const resource = await resolveDesignMediaResource(projectId, reference, { ...options, maxBytes: DESIGN_MEDIA_MAXIMUM_BYTES - totalBytes });
    totalBytes += resource.bytes.byteLength;
    if (totalBytes > DESIGN_MEDIA_MAXIMUM_BYTES) throw new Error("导出的素材过大，请减少画板数量或使用较小的素材。");
    result[reference.reference] = mediaDataUrl(resource);
    options.signal?.throwIfAborted();
  }
  return result;
}

/** One `assets/…` file from the local server, or undefined when it is not there: a preview shows a reference to a missing file as missing too. */
async function fetchDesignLocalAsset(projectId: string, path: string, options: ExportMediaOptions & { maxBytes: number }): Promise<DesignMediaResource | undefined> {
  if (options.maxBytes <= 0) throw new DesignMediaResourceLimitError(options.maxBytes);
  const url = `${options.apiBase ?? ""}/api/projects/${encodeURIComponent(projectId)}/design/resource/${path.split("/").map(encodeURIComponent).join("/")}`;
  const response = await options.fetch(url, { signal: options.signal, redirect: "error" });
  if (response.status === 404 || response.status === 400) { await response.body?.cancel(); return undefined; }
  if (response.status === 413) { await response.body?.cancel(); throw new DesignMediaResourceLimitError(options.maxBytes); }
  if (!response.ok) { await response.body?.cancel(); throw new Error("本地素材加载失败，请重试导出。"); }
  if (Number(response.headers.get("Content-Length")) > options.maxBytes) { await response.body?.cancel(); throw new DesignMediaResourceLimitError(options.maxBytes); }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > options.maxBytes) throw new DesignMediaResourceLimitError(options.maxBytes);
  return { reference: path, mediaType: designLocalAssetMediaType(path) ?? "application/octet-stream", bytes };
}

/** Everything a single-file export carries inside it: the managed media, then the local `assets/` files, within one budget. */
export async function prepareDesignExportEmbeds(projectId: string, files: Record<string, string>, options: ExportMediaOptions): Promise<{ media: Record<string, string>; assets: Record<string, string> }> {
  const media = await prepareDesignExportMedia(projectId, files, options);
  const assets: Record<string, string> = {};
  let totalBytes = Object.values(media).reduce((bytes, url) => bytes + Math.floor(url.length * 3 / 4), 0);
  for (const path of designLocalAssetPaths(files)) {
    options.signal?.throwIfAborted();
    let asset: DesignMediaResource | undefined;
    try { asset = await fetchDesignLocalAsset(projectId, path, { ...options, maxBytes: DESIGN_MEDIA_MAXIMUM_BYTES - totalBytes }); }
    catch (error) { if (error instanceof DesignMediaResourceLimitError) throw new Error("导出的素材过大，请减少画板数量或使用较小的素材。"); throw error; }
    if (!asset) continue;
    totalBytes += asset.bytes.byteLength;
    assets[path] = mediaDataUrl(asset);
  }
  return { media, assets };
}

export interface DesignArchivePreview {
  path: string;
  files: Record<string, string>;
  render: (media: Record<string, string>, assets: Record<string, string>) => string;
}

/** Preflight the whole archive, weighting each media asset by its preview occurrences. */
/** `assets: false` leaves the local files out, for a recovery copy that must not fail on their size. */
export async function prepareDesignExportArchive(projectId: string, sources: Record<string, string>, previews: DesignArchivePreview[], options: ExportMediaOptions & { maximumBytes?: number; assets?: boolean }): Promise<Record<string, string | Uint8Array<ArrayBuffer>>> {
  const budget = new DesignExportBudget(options.maximumBytes ?? DESIGN_ARCHIVE_MAXIMUM_BYTES, designArchiveLimitMessage);
  const encoder = new TextEncoder(), result: Record<string, string | Uint8Array<ArrayBuffer>> = { ...sources };
  budget.reserve(22);
  for (const [path, source] of Object.entries(sources)) budget.reserve(designZipEntryBytes(path, encoder.encode(source).byteLength));
  const references = new Map<string, { value: ReturnType<typeof getDesignMediaReferences>[number]; copies: number }>();
  for (const preview of previews) {
    options.signal?.throwIfAborted();
    const values = getDesignMediaReferences(preview.files);
    const emptyMedia = Object.fromEntries(values.map(reference => [reference.reference, emptyMediaDataUrl]));
    budget.reserve(designZipEntryBytes(preview.path, encoder.encode(preview.render(emptyMedia, {})).byteLength));
    for (const value of values) {
      const entry = references.get(value.reference);
      references.set(value.reference, { value, copies: (entry?.copies ?? 0) + 1 });
    }
  }
  const media: Record<string, string> = {};
  for (const { value, copies } of references.values()) {
    const maxBytes = Math.floor(budget.remainingBytes / copies / 4) * 3;
    if (maxBytes <= 0) throw new Error(designArchiveLimitMessage);
    try {
      const resource = await resolveDesignMediaResource(projectId, value, { ...options, maxBytes });
      // The runtime embeds each reference once. Data URL/base64 ASCII is unchanged
      // by its JSON serialization, so reserve every copy before allocating it.
      const dataUrlBytes = `data:${resource.mediaType};base64,`.length + Math.ceil(resource.bytes.byteLength / 3) * 4;
      budget.reserve((dataUrlBytes - emptyMediaDataUrl.length) * copies);
      media[value.reference] = mediaDataUrl(resource);
    } catch (error) {
      if (error instanceof DesignMediaResourceLimitError) throw new Error(designArchiveLimitMessage);
      throw error;
    }
  }
  // The local `assets/` files: the archive holds each one as a file, so the sources keep working, and every preview that uses it carries a copy as a data URI.
  const assets: Record<string, string> = {}, uses = new Map<string, number>(), packaged = options.assets === false ? new Set<string>() : new Set(designLocalAssetPaths(sources));
  if (options.assets !== false) for (const preview of previews) for (const path of designLocalAssetPaths(preview.files)) uses.set(path, (uses.get(path) ?? 0) + 1);
  for (const path of packaged) if (!uses.has(path)) uses.set(path, 0);
  for (const [path, copies] of uses) {
    options.signal?.throwIfAborted();
    let asset: DesignMediaResource | undefined;
    try { asset = await fetchDesignLocalAsset(projectId, path, { ...options, maxBytes: Math.floor(budget.remainingBytes / ((packaged.has(path) ? 1 : 0) + copies * 4 / 3)) }); }
    catch (error) { if (error instanceof DesignMediaResourceLimitError) throw new Error(designArchiveLimitMessage); throw error; }
    if (!asset) continue;
    const dataUrl = copies ? mediaDataUrl(asset) : "";
    budget.reserve((packaged.has(path) ? designZipEntryBytes(path, asset.bytes.byteLength) : 0) + dataUrl.length * copies);
    if (packaged.has(path)) result[path] = new Uint8Array(asset.bytes);
    if (copies) assets[path] = dataUrl;
  }
  for (const preview of previews) {
    options.signal?.throwIfAborted();
    result[preview.path] = preview.render(media, assets);
  }
  return result;
}
