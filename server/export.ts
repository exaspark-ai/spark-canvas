// Rendered exports: draws artboards to PNG, JPEG or PDF in a local Chrome, Chromium or Edge through puppeteer-core,
// within a fixed pixel budget. HTML and ZIP exports are built in the editor and need no browser here.
import { access } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { z } from "zod/v4";
import puppeteer, { type Browser, type BrowserContext } from "puppeteer-core";
import { SPARK_DESIGN_CANVAS_MAX_FILE_BYTES, sparkMebibytes } from "@spark-canvas/contracts";
import { DESIGN_EXPORT_ASSET_BASE } from "../web/src/workspace/core/designExportAssets";

const viewportLimitMessage = "PNG, JPEG and PDF exports support up to 8192 px per side. Export this long page as HTML, or use a smaller artboard.";
export class DesignExportValidationError extends Error {}

export const ExportSchema = z.object({
  html: z.string().min(1), format: z.enum(["png", "jpeg", "pdf"]),
  width: z.number().int().positive().max(8192, viewportLimitMessage), height: z.number().int().positive().max(8192, viewportLimitMessage),
  scale: z.number().positive().default(1), print: z.literal("flow").optional(), paper: z.enum(["a4", "letter"]).optional(),
}).refine(value => value.width * value.height * value.scale ** 2 <= 16_777_216, "Export exceeds the 16 megapixel rendering budget. Use a lower export scale or export as HTML.");

export async function canvasChromePath(environment: NodeJS.ProcessEnv = process.env) {
  const configured = environment.SPARK_CANVAS_CHROME_PATH ?? environment.VV_CANVAS_CHROME_PATH;
  // Every Windows install has Edge, which the export renderer drives like Chrome.
  const windows = [environment.PROGRAMFILES, environment["PROGRAMFILES(X86)"], environment.LOCALAPPDATA].filter(Boolean).flatMap(base => [`${base}\\Google\\Chrome\\Application\\chrome.exe`, `${base}\\Microsoft\\Edge\\Application\\msedge.exe`]);
  for (const path of [configured, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", ...windows].filter((p): p is string => !!p)) {
    try { await access(path); return path; } catch { /* Try the next installed browser. */ }
  }
  throw new Error("PNG, JPEG and PDF export need Google Chrome or Chromium (Microsoft Edge on Windows). Install one, or set SPARK_CANVAS_CHROME_PATH. HTML and ZIP export work without a browser.");
}
/** Reads a design `assets/…` file; the renderer may fetch only these, never the local server itself. */
export type DesignExportAssetReader = (path: string) => Promise<{ bytes: Buffer; mediaType: string }>;
/**
 * What a rendered page may fetch besides the design's own `assets/…` files and data, blob and about URLs: any http(s)
 * resource (the editor's exports), Google Fonts only, or nothing. Outside "any", Chrome's resolver finds no host either,
 * so requests that never reach interception (prefetches, WebRTC) stay on the machine too.
 */
export type DesignExportNetwork = "any" | "fonts" | "none";
export interface DesignExportOptions {
  network?: DesignExportNetwork;
  /** A browser from launchExportBrowser, launched with the same network, that stays open for the next render. */
  browser?: Browser;
  /** Draw an artboard that reports render errors anyway, and return them, instead of failing the export. */
  keepErrors?: boolean;
  /** PNG and JPEG: capture only this rectangle of the page, in CSS pixels. */
  clip?: { x: number; y: number; width: number; height: number };
}
const googleFonts = /^https:\/\/(?:fonts\.googleapis\.com\/css2\?|fonts\.gstatic\.com\/)/i;
export async function launchExportBrowser(network: DesignExportNetwork = "any") {
  const offline = network === "any" ? [] : [
    `--host-resolver-rules=MAP * ~NOTFOUND${network === "fonts" ? ", EXCLUDE fonts.googleapis.com, EXCLUDE fonts.gstatic.com" : ""}`,
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
  ];
  return puppeteer.launch({ executablePath: await canvasChromePath(), headless: true, args: offline });
}
/** The rendered file, and the render errors the artboard reported, which fail the export unless `keepErrors`. */
export async function renderExport(raw: unknown, readAsset?: DesignExportAssetReader, options: DesignExportOptions = {}) {
  const parsed = ExportSchema.safeParse(raw);
  if (!parsed.success) throw new DesignExportValidationError([...new Set(parsed.error.issues.map(issue => issue.message))].join(" "));
  const input = parsed.data, network = options.network ?? "any";
  const remote = (url: string) => network === "any" ? /^https?:/i.test(url) : network === "fonts" && googleFonts.test(url);
  const browser = options.browser ?? await launchExportBrowser(network);
  let context: BrowserContext | undefined;
  try {
    context = await browser.createBrowserContext();
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    await page.setViewport({ width: input.width, height: input.height, deviceScaleFactor: input.scale });
    const target = `https://spark-canvas-export.invalid/${randomUUID()}`;
    const policy = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline' https: http:; img-src https: http: data:; font-src https: http: data:; media-src https: http: data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
    await page.setRequestInterception(true);
    let served = false;
    page.on("request", request => {
      if (!served && request.isNavigationRequest() && request.url() === target) {
        served = true;
        void request.respond({ status: 200, headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": policy, "cache-control": "no-store" }, body: input.html }).catch(() => {});
      } else if (readAsset && request.method() === "GET" && !request.isNavigationRequest() && request.url().startsWith(DESIGN_EXPORT_ASSET_BASE)) {
        void (async () => {
          try {
            const asset = await readAsset(decodeURIComponent(new URL(request.url()).pathname.slice("/resource/".length)));
            await request.respond({ status: 200, contentType: asset.mediaType, headers: { "access-control-allow-origin": "*", "cache-control": "no-store" }, body: asset.bytes });
          } catch { await request.respond({ status: 404, body: "" }); }
        })().catch(() => {});
      } else if (request.isNavigationRequest() || request.method() !== "GET" || !(/^(data:|blob:|about:)/i.test(request.url()) || remote(request.url()))) void request.abort().catch(() => {});
      else void request.continue().catch(() => {});
    });
    await page.evaluateOnNewDocument(() => {
      (window as unknown as { canvasExport: { status: string; error?: string; errors?: string[] } }).canvasExport = { status: "pending" };
      window.addEventListener("message", event => {
        if (event.source !== window) return;
        const state = (window as unknown as { canvasExport: { status: string; error?: string; errors?: string[] } }).canvasExport;
        if (event.data?.type === "spark:design-ready") state.status = "ready";
        if (event.data?.type === "spark:design-error") { state.status = "error"; state.error = event.data.error; }
        if (event.data?.type === "spark:design-errors" && Array.isArray(event.data.errors)) state.errors = event.data.errors.map(String);
      });
    });
    await page.goto(target, { waitUntil: "load" });
    await page.waitForFunction(() => !document.getElementById("spark-design-root") || (window as unknown as { canvasExport: { status: string } }).canvasExport.status !== "pending");
    const errors = await page.evaluate(async (keepErrors: boolean) => {
      const state = (window as unknown as { canvasExport: { status: string; error?: string; errors?: string[] } }).canvasExport;
      if (state.status === "error" && !keepErrors) throw new Error(state.error);
      await Promise.race([Promise.all([document.fonts.ready, ...Array.from(document.images).map(image => image.decode().catch(() => {}))]), new Promise(resolve => setTimeout(resolve, 5_000))]);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // The artboard's list of render errors, plus a failure outside that list, such as an uncaught exception.
      const listed = state.errors ?? [];
      return state.error && state.error !== listed.join("\n") && !listed.includes(state.error) ? [...listed, state.error] : listed;
    }, !!options.keepErrors);
    if (input.print === "flow") await page.addStyleTag({ content: "@media print{html,body,#spark-design-root{height:auto!important;max-height:none!important;overflow:visible!important}}" });
    const bytes = input.format === "pdf" ? await page.pdf({ ...(input.print === "flow" ? { format: input.paper === "letter" ? "Letter" as const : "A4" as const } : { width: `${input.width}px`, height: `${input.height}px` }), printBackground: true }) : await page.screenshot({ type: input.format, ...(input.format === "jpeg" ? { quality: 95 } : { omitBackground: true }), ...(options.clip ? { clip: options.clip } : {}) });
    if (bytes.byteLength > SPARK_DESIGN_CANVAS_MAX_FILE_BYTES) throw new Error(`The exported file exceeds ${sparkMebibytes(SPARK_DESIGN_CANVAS_MAX_FILE_BYTES)}.`);
    return { dataUrl: `data:${input.format === "pdf" ? "application/pdf" : `image/${input.format}`};base64,${Buffer.from(bytes).toString("base64")}`, errors };
  } finally { if (options.browser) await context?.close().catch(() => {}); else await browser.close(); }
}
