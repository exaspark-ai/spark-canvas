// Rendering for the MCP server, done the editor's way: the page is the editor's own standalone artboard frame
// (createDesignFrameHtml, given the files, props, design-system tokens and React runtime the editor gives it) drawn by
// server/export.ts in a local Chrome; HTML, ZIP and multi-page PDF files come from the editor's export builders.
// Nothing is served over HTTP: `assets/…` files are read straight from the canvas, and the page reaches no network
// unless remote fonts were allowed.
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import type { Browser } from "puppeteer-core";
import type { SparkDesignCanvasBoard, SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { canvasChromePath, launchExportBrowser, renderExport, type DesignExportNetwork } from "../export";
import { DesignAssetError } from "../design-assets";
import { createDesignFrameHtml } from "../../web/src/workspace/design/designRuntime";
import { designExportFiles, prepareDesignExportArchive, prepareDesignExportEmbeds, prepareDesignExportRequest } from "../../web/src/workspace/design/designMediaExports";
import { designFilesZip } from "../../web/src/workspace/design/designEditorExports";
import { createDesignPdfExport } from "../../web/src/workspace/design/designPdfExports";
import { designTokenCss, readDesignTokenSystems } from "../../web/src/workspace/design/designSystemTokens";
import { designBoardProps } from "../../web/src/workspace/core/designTweaks";
import { DESIGN_EXPORT_ASSET_BASE } from "../../web/src/workspace/core/designExportAssets";
import { designArchiveLimitMessage, designPdfLimitMessage } from "../../web/src/workspace/core/designExportBudget";
import { cleanDesignErrors } from "../../web/src/workspace/core/designErrors";
import { designObjectPage } from "../../web/src/workspace/core/designEditor";
import { ToolError, errorText, guarded, previewSize, type CanvasHandle, type Workspace } from "./canvas";

type Canvas = Pick<SparkDesignCanvasDocument, "manifest" | "files">;
export type Theme = "light" | "dark";
/** The project id in the editor's asset route, which assetFetch answers locally. */
const PROJECT = "mcp";
/** Vision models read images at up to about 1568 px on the longest side; clients scale larger ones down anyway. */
const SCREENSHOT_EDGE = 1568;
const RENDER_LIMIT = 8192, PIXEL_BUDGET = 16_777_216;

const require = createRequire(import.meta.url);
let vendor: Promise<string[]> | undefined;
/** React and ReactDOM's UMD builds: the editor's designVendorScripts, which design-system components render with. */
function vendorScripts(): Promise<string[]> {
  return vendor ??= Promise.all(["react", "react-dom"].map((name) =>
    readFile(join(dirname(require.resolve(`${name}/package.json`)), "umd", `${name}.production.min.js`), "utf8")));
}

/** The frame a rendering uses: the artboard's entry, or for an imported component without one, its $preview. */
export function renderFrame(canvas: CanvasHandle, document: Canvas, file: string): SparkDesignCanvasBoard {
  const board = document.manifest.boards[file];
  if (board) return board;
  const source = document.files[file], size = source === undefined ? undefined : previewSize(source);
  if (!size) throw new ToolError(`${canvas.label(file)} is not on the canvas${source === undefined ? "" : " and declares no $preview size"}. get_canvas lists the artboards that can be rendered.`);
  return { x: 0, y: 0, w: size.width, h: size.height };
}

/** The editor's standalone frame for one artboard (DesignEditor's export `render`), and the files it carries. */
async function exportFrame(document: Canvas, file: string, options: { theme?: Theme; navigation?: boolean; background?: string } = {}) {
  const board = document.manifest.boards[file], source = document.files[file] ?? "";
  const files = designExportFiles(document.files, file, options.navigation ?? false);
  const props = designBoardProps(source, board?.props);
  const boardTheme = typeof props.theme === "string" ? props.theme : undefined;
  const vendorScriptsLoaded = await vendorScripts();
  const channel = randomUUID(), editToken = randomUUID();
  return {
    files,
    render: (embeddedMedia: Record<string, string>, embeddedAssets?: Record<string, string>) => createDesignFrameHtml(source, {
      channel, editToken, boardId: file, editing: false, standalone: true, previewTheme: options.theme, embeddedMedia,
      ...(embeddedAssets ? { embeddedAssets } : { assetBaseUrl: DESIGN_EXPORT_ASSET_BASE }),
      files, vendorScripts: vendorScriptsLoaded,
      designSystemCss: designTokenCss(readDesignTokenSystems(document as SparkDesignCanvasDocument, options.theme ?? boardTheme)),
      props, background: options.background ?? board?.background,
    }),
  };
}

/** The editor's asset route (`/api/projects/<id>/design/resource/…`), answered from the canvas for the export builders. */
function assetFetch(canvas: CanvasHandle) {
  const prefix = `/api/projects/${PROJECT}/design/resource/`;
  return async (url: string): Promise<Response> => {
    const { pathname } = new URL(url, "http://canvas.invalid");
    if (!pathname.startsWith(prefix)) return new Response(null, { status: 404 });
    let path: string;
    try { path = pathname.slice(prefix.length).split("/").map(decodeURIComponent).join("/"); }
    catch { return new Response(null, { status: 400 }); }
    try {
      const asset = await canvas.readAsset(path);
      return new Response(new Uint8Array(asset.bytes), { status: 200, headers: { "Content-Type": asset.mediaType, "Content-Length": String(asset.bytes.length) } });
    } catch (error) { return new Response(null, { status: error instanceof DesignAssetError ? error.status : 500 }); }
  };
}

// A few of the editor's export builders report their limits in Chinese only; this server answers in English.
const builderMessages = new Map<string, string>([
  [designArchiveLimitMessage, "The export is larger than the 256 MiB archive limit. Export fewer artboards, or use smaller assets."],
  [designPdfLimitMessage, "The combined PDF is larger than 64 MiB. Export the artboards in smaller groups."],
  ["画板与素材超过导出大小限制，请使用较小的素材，或下载 HTML。", "The artboard and its assets exceed the 128 MiB export limit. Use smaller assets, or export HTML."],
  ["导出的素材过大，请减少画板数量或使用较小的素材。", "The embedded assets exceed the 256 MiB export limit. Export fewer artboards, or use smaller assets."],
  ["本地素材加载失败，请重试导出。", "A file under assets/ could not be read. Check that it is a readable file, then retry."],
  ["导出的文件数量超过 ZIP 格式限制，请分批导出。", "The canvas has more files than a ZIP archive can hold (65,535)."],
]);
export function englishExportError(error: unknown): unknown {
  const message = errorText(error), known = builderMessages.get(message);
  if (known) return new ToolError(known);
  if (/[\u3400-\u9fff]/.test(message)) return new ToolError("The export builder stopped on a limit or an unreadable asset. Run check_canvas, then retry.");
  return error;
}
const failedRender = (error: unknown) => (error as { name?: string }).name === "TimeoutError"
  ? "did not finish rendering within 20 seconds. Look for a script that never returns or a resource that never loads."
  : errorText(error);

interface RenderOptions {
  format: "png" | "jpeg" | "pdf"; scale: number; network: DesignExportNetwork;
  theme?: Theme; height?: number; background?: string; clip?: { x: number; y: number; width: number; height: number }; browser?: Browser;
}
/** One artboard drawn as the editor's PNG, JPEG or PDF export draws it, keeping the render errors it reports. */
async function renderArtboard(canvas: CanvasHandle, document: Canvas, file: string, options: RenderOptions) {
  const board = renderFrame(canvas, document, file);
  const frame = await exportFrame(document, file, { theme: options.theme, background: options.background });
  const request = await prepareDesignExportRequest(PROJECT, frame.files, (media) => ({
    html: frame.render(media), format: options.format, width: Math.ceil(board.w), height: options.height ?? Math.ceil(board.h), scale: options.scale,
    ...(board.print === "flow" ? { print: "flow" as const, paper: board.paper === "letter" ? "letter" as const : "a4" as const } : {}),
  }), { fetch: assetFetch(canvas) });
  const result = await renderExport(request, canvas.readAsset, { network: options.network, browser: options.browser, keepErrors: true, clip: options.clip });
  return { bytes: Buffer.from(result.dataUrl.slice(result.dataUrl.indexOf(",") + 1), "base64"), errors: cleanDesignErrors(result.errors) };
}

const round = (value: number) => Math.round(value * 1000) / 1000;
/** An artboard as the canvas shows it, scaled to fit an image a model can read, with the render errors it reports. */
export async function screenshotArtboard(canvas: CanvasHandle, document: Canvas, input: { file: string; theme?: Theme; scale?: number; top?: number; height?: number; format?: "png" | "jpeg" }, network: DesignExportNetwork) {
  const board = renderFrame(canvas, document, input.file);
  const width = Math.ceil(board.w), fullHeight = Math.ceil(board.h), height = Math.min(fullHeight, RENDER_LIMIT);
  const top = input.top ?? 0;
  if (top >= height) throw new ToolError(`top ${top} is below the rendered part of ${canvas.label(input.file)}, which is ${height} px tall${fullHeight > height ? ` (the renderer draws at most ${RENDER_LIMIT} px of its ${fullHeight})` : ""}.`);
  const regionHeight = Math.min(input.height ?? height - top, height - top);
  const clip = top > 0 || regionHeight < height ? { x: 0, y: top, width, height: regionHeight } : undefined;
  const scale = input.scale ?? round(Math.max(0.1, Math.min(1, SCREENSHOT_EDGE / Math.max(width, regionHeight), Math.sqrt(PIXEL_BUDGET / (width * height)))));
  const format = input.format ?? "png";
  // The canvas draws artboards on white; the image does too, rather than on transparency.
  const result = await renderArtboard(canvas, document, input.file, { format, scale, network, theme: input.theme, height, background: board.background ?? "#ffffff", clip });
  return {
    image: result.bytes, mimeType: format === "png" ? "image/png" : "image/jpeg", errors: result.errors,
    info: {
      file: input.file, frame: { x: board.x, y: board.y, w: board.w, h: board.h },
      image: { width: Math.round((clip?.width ?? width) * scale), height: Math.round((clip?.height ?? height) * scale), scale, ...(clip ? { region: { top, height: regionHeight } } : {}) },
      ...(fullHeight > height ? { clipped: `The artboard is ${fullHeight} px tall; the renderer draws its top ${RENDER_LIMIT} px.` } : {}),
    },
  };
}

/** One artboard as a PNG, JPEG, PDF or standalone HTML file, built the way the editor's export menu builds it. */
export async function exportArtboard(canvas: CanvasHandle, document: Canvas, input: { file: string; format: "png" | "jpeg" | "pdf" | "html"; scale?: number; theme?: Theme }, network: DesignExportNetwork): Promise<Uint8Array> {
  if (!document.manifest.boards[input.file]) throw new ToolError(`${canvas.label(input.file)} is not on the canvas; only artboards listed in canvas.json are exported.`);
  if (input.format === "html") {
    const frame = await exportFrame(document, input.file, { theme: input.theme, navigation: true });
    const embeds = await prepareDesignExportEmbeds(PROJECT, frame.files, { fetch: assetFetch(canvas) });
    return Buffer.from(frame.render(embeds.media, embeds.assets));
  }
  const result = await renderArtboard(canvas, document, input.file, { format: input.format, scale: input.scale ?? 1, network, theme: input.theme });
  // Like the editor, an artboard that reports errors is not exported.
  if (result.errors.length) throw new ToolError(`${canvas.label(input.file)} reports render errors, so it was not exported: ${result.errors.join(" | ")}. These come from the artboard's own code: fix them (screenshot_artboard shows it with its errors), then export again.`);
  return result.bytes;
}

/** The visible artboards of a page, top to bottom and left to right, as the editor's page PDF orders them. */
export function pageArtboards(document: Canvas, page: string): string[] {
  const { manifest } = document;
  return Object.keys(manifest.boards).filter((file) => !manifest.boards[file].hidden && designObjectPage(manifest, manifest.boards[file]) === page)
    .sort((a, b) => manifest.boards[a].y - manifest.boards[b].y || manifest.boards[a].x - manifest.boards[b].x);
}
/** One page's artboards as a single PDF, merged by the editor's PDF builder. */
export async function exportPagePdf(canvas: CanvasHandle, document: Canvas, input: { page: string; theme?: Theme }, network: DesignExportNetwork) {
  const files = pageArtboards(document, input.page);
  if (!files.length) throw new ToolError(`Page "${input.page}" of ${canvas.label()} has no visible artboards to export.`);
  const combined = await createDesignPdfExport();
  const browser = await launchExportBrowser(network);
  try {
    for (const file of files) {
      const result = await renderArtboard(canvas, document, file, { format: "pdf", scale: 1, network, theme: input.theme, browser });
      if (result.errors.length) throw new ToolError(`${canvas.label(file)} reports render errors, so the page was not exported: ${result.errors.join(" | ")}. Fix them, then export again.`);
      await combined.append(`data:application/pdf;base64,${result.bytes.toString("base64")}`);
    }
  } finally { await browser.close(); }
  return { bytes: await combined.save(), artboards: files };
}
/** The whole canvas as the editor's ZIP: canvas.json, every source, the files under assets/, and an HTML preview per artboard. */
export async function exportCanvasZip(canvas: CanvasHandle, document: Canvas & { manifestSource?: string }, input: { theme?: Theme }) {
  const sources: Record<string, string> = { ...(document.manifestSource === undefined ? {} : { "canvas.json": document.manifestSource }), ...document.files };
  const previews = await Promise.all(document.manifest.order.map(async (file) => {
    const frame = await exportFrame(document, file, { theme: input.theme, navigation: true });
    return { path: `preview/${file.replace(/\.dc\.html$/, ".html")}`, files: frame.files, render: (media: Record<string, string>, assets: Record<string, string>) => frame.render(media, assets) };
  }));
  const archive = await prepareDesignExportArchive(PROJECT, sources, previews, { fetch: assetFetch(canvas), assets: true });
  return new Uint8Array(await designFilesZip(archive).arrayBuffer());
}

/**
 * Renders artboards to collect the errors the canvas would show for them, in one browser, within a time budget so a
 * large canvas still answers; what the budget leaves out is reported as skipped.
 */
export async function renderCheck(canvas: CanvasHandle, document: Canvas, files: string[], network: DesignExportNetwork, budget = 40_000) {
  if (!files.length) return { results: [], skipped: [] };
  try { await canvasChromePath(); }
  catch { return { results: [], skipped: files, reason: "no Chrome, Chromium or Edge was found (set SPARK_CANVAS_CHROME_PATH to one)" }; }
  const started = Date.now(), results: { file: string; errors: string[] }[] = [], skipped: string[] = [];
  const browser = await launchExportBrowser(network);
  try {
    for (const file of files) {
      if (Date.now() - started > budget) { skipped.push(file); continue; }
      const board = renderFrame(canvas, document, file);
      const width = Math.ceil(board.w), height = Math.min(Math.ceil(board.h), RENDER_LIMIT);
      try {
        const result = await renderArtboard(canvas, document, file, { format: "png", scale: round(Math.min(0.25, Math.sqrt(PIXEL_BUDGET / (width * height)))), network, height, browser });
        results.push({ file, errors: result.errors });
      } catch (error) { results.push({ file, errors: [failedRender(englishExportError(error))] }); }
    }
  } finally { await browser.close(); }
  return { results, skipped, ...(skipped.length ? { reason: `the ${Math.round(budget / 1000)} s render budget ran out; check those artboards with the artboards or page option` } : {}) };
}

const extensions = { png: /\.png$/i, jpeg: /\.jpe?g$/i, pdf: /\.pdf$/i, html: /\.html?$/i, zip: /\.zip$/i } as const;
/**
 * Writes an export inside the workspace through the canvas filesystem, bound to the file's folder: the same path
 * authorization (no `..`, no Git or Spark metadata folders, no symbolic link out of the folder) and atomic write.
 */
export async function writeExport(workspace: Workspace, requested: string, format: keyof typeof extensions, bytes: Uint8Array, overwrite = false) {
  const path = workspace.relativePath(requested.trim());
  const slash = path.lastIndexOf("/"), folder = slash > 0 ? path.slice(0, slash) : "", name = path.slice(slash + 1);
  if (!name || name === "." || name === ".." || /[\\\u0000-\u001f\u007f]/.test(name)) throw new ToolError(`"${requested}" does not name a file. Pass a path such as exports/Main.${format === "jpeg" ? "jpg" : format}.`);
  if (!extensions[format].test(name) || /\.dc\.html$/i.test(name)) throw new ToolError(`"${requested}" does not end in ${format === "jpeg" ? ".jpg or .jpeg" : format === "html" ? ".html (and not .dc.html, which is an artboard)" : `.${format}`}. Use the extension of the format.`);
  if (!folder) throw new ToolError(`Write exports into a folder inside the workspace, such as exports/${name}.`);
  let files;
  try { files = await workspace.createFilesystem(workspace.root, folder); }
  catch (error) { throw new ToolError(`Cannot write to ${folder}: ${errorText(error)} Choose a folder inside the workspace, outside .git and .spark-canvas.`); }
  const handle = { workspace, directory: folder, files, label: (file?: string) => file ? `${folder}/${file}` : folder } as CanvasHandle;
  const target = await guarded(handle, name, () => files.pathFor(`design/${name}`));
  const existing = await stat(target).catch(() => undefined);
  if (existing?.isDirectory()) throw new ToolError(`${path} is a folder. Choose a file name.`);
  if (existing && !overwrite) throw new ToolError(`${path} already exists. Pass overwrite: true to replace it, or choose another path.`);
  await guarded(handle, name, () => files.writeBytes(`design/${name}`, bytes));
  return { path, bytes: bytes.byteLength };
}
