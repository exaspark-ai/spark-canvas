import { z } from "zod/v4";
import { decodeCanvasFileManifest, decodeCanvasFileNote } from "./design-canvas-file.js";

/** Maximum UTF-8 JSON body for design document and rendered export requests. A save sends the whole canvas,
 * so this is the canvas size limit; it is eight times the 16 MiB that a large design canvas outgrew. */
export const SPARK_DESIGN_CANVAS_MAX_BYTES = 128 * 1024 * 1024;
/** Single files: a board source, a resource, an image, font, audio or video asset, or an export. */
export const SPARK_DESIGN_CANVAS_MAX_FILE_BYTES = 64 * 1024 * 1024;
export const sparkMebibytes = (bytes: number) => `${bytes / (1024 * 1024)} MiB`;
/** Editable document bounds are independent from the rendered export budget. */
export const SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE = 1;
export const SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE = 8192;
/** Full website pages may extend beyond a single export viewport. */
export const SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT = 32768;
/** Shared with Creative's world-coordinate envelope. Bounds translation,
 * object extents and SVG point coordinates at every supported editor zoom. */
export const SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE = 1_000_000;

/** Durable design sources and layout. Coordinates are CSS pixels in world space. */
export interface SparkDesignCanvasPage { id: string; name: string; [key: string]: unknown }
export interface SparkDesignCanvasGuide {
  kind: "columns" | "rows" | "grid";
  count?: number | "auto";
  size?: number;
  gutter?: number;
  margin?: number;
  offset?: number;
  align?: "stretch" | "start" | "center" | "end";
  color?: string;
  hidden?: boolean;
  [key: string]: unknown;
}
export interface SparkDesignCanvasBoard {
  x: number; y: number; w: number; h: number;
  title?: string; page?: string;
  radius?: number | [number, number, number, number];
  is_interactive?: boolean; locked?: boolean; hidden?: boolean;
  rotation?: number; background?: string;
  guides?: SparkDesignCanvasGuide[];
  props?: Record<string, unknown>;
  [key: string]: unknown;
}
export type SparkDesignCanvasObjectType = "note" | "text" | "title" | "rect" | "ellipse" | "line" | "arrow" | "pen" | "image";
export interface SparkDesignCanvasNote {
  x: number; y: number; w: number; h?: number; maxW?: number; maxH?: number;
  textSizing?: "fixed";
  page?: string; text?: string; type?: SparkDesignCanvasObjectType;
  fill?: string; stroke?: string; strokeWidth?: number;
  size?: number; rotation?: number; locked?: boolean; hidden?: boolean;
  points?: [number, number][]; group?: string;
  src?: string; bold?: boolean; italic?: boolean;
  /** On-disk keys Spark carries as they are: arrowheads (a line's end head is its `type`), a freehand path, shape CSS and image options. */
  headStart?: "open" | "filled"; headEnd?: "open"; d?: string; css?: Record<string, string>;
  crop?: { zoom: number; x: number; y: number }; video?: string; flipX?: boolean; flipY?: boolean;
  [key: string]: unknown;
}
export interface SparkDesignCanvasManifest {
  v: 3; title: string;
  pages: SparkDesignCanvasPage[];
  launch?: { view: "canvas"; page?: string } | { view: "focused"; file: string };
  boards: Record<string, SparkDesignCanvasBoard>;
  order: string[];
  notes: Record<string, SparkDesignCanvasNote>;
  [key: string]: unknown;
}
export interface SparkDesignCanvasDocument {
  manifest: SparkDesignCanvasManifest;
  files: Record<string, string>;
  revision: string;
}
export interface SparkDesignCanvasSummary { manifest: SparkDesignCanvasManifest; revision: string }

/** UTF-8 canvas resources never leave the project design directory. */
export function isSparkDesignCanvasResourcePath(value: string): boolean {
  return /\.(?:html|js|mjs|jsx|tsx|ts|css|json|md|txt|svg)$/i.test(value) && !value.includes("\\") && !value.startsWith("/")
    && !/[\u0000-\u001f\u007f]/.test(value) && !/^[a-z][a-z0-9+.-]*:/i.test(value)
    && !/[?#]/.test(value) && !/%(?:2e|2f|5c|00)/i.test(value)
    && value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}
export function isSparkDesignCanvasFilePath(value: string): boolean {
  return value.endsWith(".dc.html") && isSparkDesignCanvasResourcePath(value);
}
export function resolveSparkDesignCanvasResource(from: string, reference: string): string | undefined {
  if (!reference || /[?#\\%]/.test(reference) || /^[a-z][a-z0-9+.-]*:/i.test(reference)) return undefined;
  const parts = reference.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const part of reference.replace(/^\//, "").split("/")) {
    if (part === "." || !part) continue;
    if (part === "..") { if (!parts.length) return undefined; parts.pop(); }
    else parts.push(part);
  }
  const result = parts.join("/");
  return isSparkDesignCanvasResourcePath(result) ? result : undefined;
}
export function resolveSparkDesignCanvasFile(from: string, reference: string): string | undefined {
  const path = resolveSparkDesignCanvasResource(from, reference);
  return path?.endsWith(".dc.html") ? path : undefined;
}
/** The installed-system inventory is explicit: no directory scans or remote fetches. */
export function sparkDesignCanvasResourceRoots(manifest: SparkDesignCanvasManifest): string[] {
  const roots = new Set(Object.keys(manifest.boards));
  if (Array.isArray(manifest.designSystems)) for (const system of manifest.designSystems) {
    if (!system || typeof system !== "object" || !Array.isArray(system.files)) continue;
    for (const file of system.files) if (typeof file === "string" && isSparkDesignCanvasResourcePath(file)) roots.add(file);
  }
  return [...roots];
}
/**
 * What a source file points at, from references visible in the source (HTTP assets are left to the browser).
 * `required` is what it needs to render: imported components, stylesheets, scripts, images, `url()` and imports.
 * `navigation` is where its prototype links lead; those artboards load when they exist, and a link to one that
 * does not is a dead link (Play does not navigate), not a broken canvas.
 */
export function sparkDesignCanvasReferences(file: string, source: string): { required: string[]; navigation: string[] } {
  const required = new Set<string>(), navigation = new Set<string>();
  const add = (reference: string | undefined, found: Set<string>, board = false) => {
    if (!reference || reference.includes("{{")) return;
    const resolved = resolveSparkDesignCanvasResource(file, board && !reference.endsWith(".dc.html") ? `${reference}.dc.html` : reference);
    // support.js is the injected runtime, not an authored dependency.
    if (resolved && !/(?:^|\/)support\.js$/.test(resolved)) found.add(resolved);
  };
  if (file.endsWith(".html") || file.endsWith(".svg")) {
    for (const tag of source.matchAll(/<(?:dc-import|a|script|link|img|image|use)\b[^>]*>/gi)) {
      const link = /^<a\b/i.test(tag[0]);
      const imported = /^<dc-import\b/i.test(tag[0]);
      const value = (imported ? /\bname\s*=\s*(["'])(.*?)\1/i : /\b(?:src|href|xlink:href)\s*=\s*(["'])(.*?)\1/i).exec(tag[0])?.[2];
      add(value, link ? navigation : required, imported);
    }
  }
  if (/\.(?:css|dc\.html|svg)$/.test(file)) {
    for (const match of source.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']|url\(\s*["']?([^\s)"']+)["']?\s*\)/gi)) add(match[1] ?? match[2], required);
  }
  if (/\.m?js$/.test(file)) {
    for (const match of source.matchAll(/\b(?:import\s*(?:[^;\n]*?\s+from\s*)?|export\s+[^;\n]*?\s+from\s*)["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\bnew\s+URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url\s*\)/g)) add(match[1] ?? match[2] ?? match[3], required);
  }
  return { required: [...required], navigation: [...navigation].filter((reference) => !required.has(reference)) };
}
export function sparkDesignCanvasDependencies(file: string, source: string, options: { includeNavigation?: boolean } = {}): string[] {
  const { required, navigation } = sparkDesignCanvasReferences(file, source);
  return options.includeNavigation === false ? required : [...required, ...navigation];
}
const number = z.number().finite();
const positive = number.positive();
const coordinate = number.min(-SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE).max(SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE);
const worldSize = positive.max(SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE);
const artboardSize = number.min(SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE).max(SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE);
const artboardHeight = number.min(SPARK_DESIGN_CANVAS_MIN_ARTBOARD_SIZE).max(SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT);
const path = z.string().refine(isSparkDesignCanvasFilePath, "Expected a safe relative .dc.html file path");
export const SparkDesignCanvasPageSchema = z.looseObject({ id: z.string().min(1), name: z.string() });
export const SparkDesignCanvasGuideSchema = z.looseObject({
  kind: z.enum(["columns", "rows", "grid"]), count: z.union([positive.int(), z.literal("auto")]).optional(),
  size: positive.optional(), gutter: number.nonnegative().optional(), margin: number.nonnegative().optional(),
  offset: number.optional(), align: z.enum(["stretch", "start", "center", "end"]).optional(),
  color: z.string().optional(), hidden: z.boolean().optional(),
});
export const SparkDesignCanvasBoardSchema = z.looseObject({
  x: coordinate, y: coordinate, w: artboardSize, h: artboardHeight, title: z.string().optional(), page: z.string().optional(),
  radius: z.union([number.nonnegative(), z.tuple([number.nonnegative(), number.nonnegative(), number.nonnegative(), number.nonnegative()])]).optional(),
  is_interactive: z.boolean().optional(), locked: z.boolean().optional(), hidden: z.boolean().optional(),
  rotation: number.optional(), background: z.string().optional(), guides: z.array(SparkDesignCanvasGuideSchema).optional(),
  props: z.record(z.string(), z.unknown()).optional(),
});
/** Notes are read in the on-disk shape or Spark's own and held in Spark's; see design-canvas-file.ts. */
export const SparkDesignCanvasNoteSchema = z.preprocess((input) => decodeCanvasFileNote(input) ?? input, z.looseObject({
  x: coordinate, y: coordinate, w: worldSize, h: number.nonnegative().max(SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE).optional(), maxW: worldSize.optional(), maxH: worldSize.optional(),
  textSizing: z.enum(["fixed"]).optional(),
  page: z.string().optional(), text: z.string().optional(), type: z.enum(["note", "text", "title", "rect", "ellipse", "line", "arrow", "pen", "image"]).optional(),
  fill: z.string().optional(), stroke: z.string().optional(), strokeWidth: number.nonnegative().optional(),
  size: positive.optional(), rotation: number.optional(), locked: z.boolean().optional(), hidden: z.boolean().optional(),
  points: z.array(z.tuple([coordinate, coordinate])).optional(), group: z.string().optional(), src: z.string().optional(),
  bold: z.boolean().optional(), italic: z.boolean().optional(),
}));
const SparkDesignCanvasManifestObjectSchema = z.looseObject({
  v: z.literal(3), title: z.string(), pages: z.array(SparkDesignCanvasPageSchema).default([]).transform((pages) => pages.length ? pages : [{ id: "page-1", name: "Page 1" }]),
  launch: z.union([z.looseObject({ view: z.literal("canvas"), page: z.string().optional() }), z.looseObject({ view: z.literal("focused"), file: path })]).optional(),
  boards: z.record(path, SparkDesignCanvasBoardSchema), order: z.array(path), notes: z.record(z.string(), SparkDesignCanvasNoteSchema),
}).superRefine((value, context) => {
  const pages = new Set(value.pages.map((page) => page.id));
  if (pages.size !== value.pages.length) context.addIssue({ code: "custom", path: ["pages"], message: "Page IDs must be unique" });
  const order = new Set(value.order);
  if (order.size !== value.order.length || Object.keys(value.boards).length !== order.size || value.order.some((file) => !Object.prototype.hasOwnProperty.call(value.boards, file))) {
    context.addIssue({ code: "custom", path: ["order"], message: "Every board must occur exactly once in order" });
  }
  for (const collection of ["boards", "notes"] as const) for (const [id, item] of Object.entries(value[collection])) {
    if (item.page !== undefined && !pages.has(item.page)) context.addIssue({ code: "custom", path: [collection, id, "page"], message: "Unknown page" });
  }
  if (value.launch?.view === "canvas" && value.launch.page !== undefined && !pages.has(value.launch.page)) context.addIssue({ code: "custom", path: ["launch"], message: "Unknown launch page" });
  if (value.launch?.view === "focused" && !Object.prototype.hasOwnProperty.call(value.boards, value.launch.file)) context.addIssue({ code: "custom", path: ["launch"], message: "Unknown launch artboard" });
});
/** Reads a canvas file that holds an empty `launch`, a board missing from `order` or an item on a page that is gone, instead of refusing it. */
export const SparkDesignCanvasManifestSchema = z.preprocess(decodeCanvasFileManifest, SparkDesignCanvasManifestObjectSchema);
export const SparkDesignCanvasDocumentSchema = z.object({
  manifest: SparkDesignCanvasManifestSchema, files: z.record(z.string().refine(isSparkDesignCanvasResourcePath, "Expected a safe relative UTF-8 design resource path"), z.string()), revision: z.string(),
}).superRefine((value, context) => {
  const roots = sparkDesignCanvasResourceRoots(value.manifest as SparkDesignCanvasManifest);
  const referenced = new Set(roots), required = new Set(roots);
  const queue = [...referenced];
  for (let index = 0; index < queue.length; index += 1) {
    const file = queue[index]!;
    const source = value.files[file];
    if (source === undefined) continue;
    const references = sparkDesignCanvasReferences(file, source);
    for (const dependency of references.required) required.add(dependency);
    for (const dependency of [...references.required, ...references.navigation]) if (!referenced.has(dependency)) {
      referenced.add(dependency); queue.push(dependency);
    }
  }
  // A prototype link to an artboard that is gone is dead, not a hole in the canvas; everything else must be there.
  for (const file of required) if (value.files[file] === undefined) context.addIssue({ code: "custom", path: ["files", file], message: "Referenced design file is missing" });
  for (const file of Object.keys(value.files)) if (!referenced.has(file)) context.addIssue({ code: "custom", path: ["files", file], message: "File is not referenced by this canvas" });
});
export const SparkDesignCanvasSummarySchema = z.object({ manifest: SparkDesignCanvasManifestSchema, revision: z.string() });
