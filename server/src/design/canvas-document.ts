// A canvas as one editable document: reads `canvas.json` with the files it lists, checks the revision on save so a
// newer file is never overwritten, and writes the manifest last so a running canvas never reads half a design.
import { createHash } from "node:crypto";
import { Script } from "node:vm";
import { isDeepStrictEqual } from "node:util";
import {
  SparkDesignCanvasDocumentSchema, SparkDesignCanvasManifestSchema, SPARK_DESIGN_CANVAS_MAX_BYTES, sparkMebibytes,
  canvasFileUnloadedNotes, encodeCanvasFileManifest, serializeCanvasFile,
  sparkDesignCanvasReferences, sparkDesignCanvasResourceRoots, resolveSparkDesignCanvasResource,
  type SparkDesignCanvasDocument, type SparkDesignCanvasManifest, type SparkDesignScreen,
} from "@spark-canvas/contracts";

/** Bounds one editable document's JSON request/response and in-memory source snapshot. */
export const DESIGN_CANVAS_MAX_BYTES = SPARK_DESIGN_CANVAS_MAX_BYTES;
export const DESIGN_CANVAS_PATH = "design/canvas.json";
export type DesignCanvasRead = (path: string) => Promise<string | undefined>;
export class DesignCanvasConflictError extends Error {}
export class DesignCanvasDocumentError extends Error {}

export function emptyDesignCanvasManifest(): SparkDesignCanvasManifest {
  return { v: 3, title: "Untitled design", pages: [{ id: "page-1", name: "Page 1" }], launch: { view: "canvas", page: "page-1" }, boards: {}, order: [], notes: {} };
}
function fingerprint(manifestSource: string | undefined, files: Record<string, string>): string {
  const hash = createHash("sha256");
  hash.update(JSON.stringify(manifestSource ?? null));
  for (const file of Object.keys(files).sort()) hash.update(JSON.stringify([file, files[file]]));
  return hash.digest("hex");
}
function assertSize(size: number): void {
  if (size > DESIGN_CANVAS_MAX_BYTES) throw new DesignCanvasDocumentError(`The design exceeds the ${sparkMebibytes(DESIGN_CANVAS_MAX_BYTES)} document limit. Use linked images instead of embedding large images.`);
}
function parseManifest(source: string): SparkDesignCanvasManifest {
  try { return SparkDesignCanvasManifestSchema.parse(JSON.parse(source)) as SparkDesignCanvasManifest; }
  catch (error) { throw new DesignCanvasDocumentError(`The canvas layout is incomplete: ${error instanceof Error ? error.message : "Invalid document"}`); }
}

/** A bounded source closure, never a workspace scan or an executable preview. */
export async function readDesignCanvas(read: DesignCanvasRead): Promise<SparkDesignCanvasDocument & { exists: boolean; manifestSource?: string }> {
  // Bound the entire source walk as well as each provider read. Once expired,
  // no subsequent dependency batches are dispatched by this request.
  const deadline = Date.now() + 30_000;
  const boundedRead: DesignCanvasRead = async (path) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new DesignCanvasDocumentError("The design took too long to load. Reduce its linked resources and retry.");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([read(path), new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new DesignCanvasDocumentError("The design took too long to load. Try again shortly.")), remaining);
      })]);
    } finally { clearTimeout(timer); }
  };
  const manifestSource = await boundedRead(DESIGN_CANVAS_PATH);
  if (manifestSource === undefined) return { exists: false, manifest: emptyDesignCanvasManifest(), files: {}, revision: fingerprint(undefined, {}) };
  let bytes = Buffer.byteLength(manifestSource);
  assertSize(bytes);
  const manifest = parseManifest(manifestSource);
  const files: Record<string, string> = Object.create(null);
  const visited = new Set<string>();
  const queue = sparkDesignCanvasResourceRoots(manifest);
  // A prototype link to an artboard that is gone is a dead link: the canvas still loads and
  // Play does not navigate. Boards, imports, stylesheets, scripts and images are needed to render, so those must exist.
  const required = new Set(queue), missing = new Set<string>();
  while (queue.length) {
    // Keep Sandbox requests bounded even on a large multi-page document.
    const batch = queue.splice(0, 8).filter((file) => {
      if (visited.has(file)) return false;
      visited.add(file); return true;
    });
    const results = await Promise.all(batch.map(async (file) => ({ file, source: await boundedRead(`design/${file}`) })));
    for (const { file, source } of results) {
      if (source === undefined) { missing.add(file); continue; }
      bytes += Buffer.byteLength(source); assertSize(bytes);
      files[file] = source;
      const references = sparkDesignCanvasReferences(file, source);
      for (const dependency of references.required) required.add(dependency);
      queue.push(...[...references.required, ...references.navigation].filter((dependency) => !visited.has(dependency)));
    }
  }
  for (const file of missing) if (required.has(file)) throw new DesignCanvasDocumentError(`The artboard ${file} is not available yet.`);
  // A changed layout during a streaming Agent write must not produce a mixed version.
  if (await boundedRead(DESIGN_CANVAS_PATH) !== manifestSource) throw new DesignCanvasConflictError("The design is being updated. Reload when the current changes finish.");
  const document = { exists: true, manifestSource, manifest, files, revision: fingerprint(manifestSource, files) };
  // The same document must fit the save endpoint after JSON escaping, too.
  assertSize(Buffer.byteLength(JSON.stringify(publicDesignCanvas(document))));
  return document;
}
export function publicDesignCanvas(document: SparkDesignCanvasDocument): SparkDesignCanvasDocument {
  return { manifest: document.manifest, files: document.files, revision: document.revision };
}
export function designCanvasScreens(document: Pick<SparkDesignCanvasDocument, "manifest">): SparkDesignScreen[] {
  return document.manifest.order.filter((file) => !document.manifest.boards[file].hidden).map((file) => {
    const board = document.manifest.boards[file];
    return { id: file, title: board.title || file.replace(/\.dc\.html$/u, ""), path: `/design/${file}`, viewport: { width: Math.ceil(board.w), height: Math.ceil(board.h) } };
  });
}
export function assertDesignCanvasPresentable(document: SparkDesignCanvasDocument): void {
  SparkDesignCanvasDocumentSchema.parse(document);
  if (!designCanvasScreens(document).length) throw new DesignCanvasDocumentError("Add at least one visible artboard before presenting the design.");
  for (const [file, source] of Object.entries(document.files)) {
    if (!file.endsWith(".dc.html")) continue;
    if (!/<x-dc(?:\s|>)/iu.test(source) || !/<\/x-dc\s*>/iu.test(source)) throw new DesignCanvasDocumentError(`${file} needs a complete <x-dc> design component.`);
    // Compile the same classic scripts that the iframe executes, without ever
    // evaluating authored code in the Builder process. HTML treats script as
    // raw text, so advance past its closing tag before looking for the next one.
    const start = /<script\b([^>]*)>/giu;
    let match: RegExpExecArray | null;
    while ((match = start.exec(source))) {
      const closing = /<\/script\s*>/giu; closing.lastIndex = start.lastIndex;
      const end = closing.exec(source);
      if (!end) throw new DesignCanvasDocumentError(`${file} contains an unfinished script.`);
      const attributes = match[1];
      const type = /\btype\s*=\s*(["'])(.*?)\1/iu.exec(attributes)?.[2] ?? "";
      const logic = /\bdata-dc-script(?:\s|=|$)/iu.test(attributes);
      const src = /\bsrc\s*=\s*(["'])(.*?)\1/iu.exec(attributes)?.[2];
      const resource = src ? resolveSparkDesignCanvasResource(file, src) : undefined;
      const script = src ? resource && document.files[resource] : source.slice(start.lastIndex, end.index);
      if (script && (logic || ["", "text/javascript", "application/javascript"].includes(type))) {
        try { new Script(logic ? `(function(DCLogic){"use strict";\n${script}\n;return typeof Component === 'function' ? Component : DCLogic;})` : script, { filename: resource ?? file }); }
        catch (error) { throw new DesignCanvasDocumentError(`${resource ?? file} has a script error: ${error instanceof Error ? error.message : "Invalid JavaScript"}`); }
      }
      start.lastIndex = closing.lastIndex;
    }
  }
}

/**
 * Caller owns the existing project mutation queue and verifies no Agent/PTY writer.
 * Compare each source again, commit the index last, and conditionally restore prior
 * sources if a write fails. Never overwrite a newer independently changed source.
 * Removed boards leave source files intact, so undo and imported component references
 * cannot destroy authored work. Only the manifest determines visible artboards.
 */
export async function saveDesignCanvas(input: {
  expectedRevision: string; manifest: unknown; files: unknown;
}, deps: {
  read: DesignCanvasRead;
  write(path: string, content: string): Promise<void>;
  assertCurrent(): void;
  beforeWrite(): void;
  /** Stamps a canvas that has no `createdOnFiles` yet. */
  now?: () => Date;
}): Promise<SparkDesignCanvasDocument> {
  const parsed = SparkDesignCanvasDocumentSchema.safeParse({ ...input, revision: input.expectedRevision });
  if (!parsed.success) throw new DesignCanvasDocumentError(parsed.error.message);
  const next = parsed.data as SparkDesignCanvasDocument;
  assertSize(Buffer.byteLength(JSON.stringify(next)));
  const current = await readDesignCanvas(deps.read);
  deps.assertCurrent();
  // The index is written in its canonical on-disk form (see design-canvas-file.ts in the contracts package).
  // Entries Spark could not load (a kind it does not know) stay as they were.
  const manifestSource = serializeCanvasFile(encodeCanvasFileManifest(next.manifest as unknown as Record<string, unknown>, { unloadedNotes: canvasFileUnloadedNotes(current.manifestSource), previous: current.manifest as unknown as Record<string, unknown>, now: deps.now }));
  const sameManifest = isDeepStrictEqual(current.manifest, next.manifest) || manifestSource === current.manifestSource;
  // A lost response may be retried with its original baseline. If the complete
  // requested document is already saved, acknowledge it without another write
  // or invalidating its published review state.
  if (sameManifest && Object.keys(current.files).length === Object.keys(next.files).length
    && Object.entries(next.files).every(([file, source]) => current.files[file] === source)) return publicDesignCanvas(current);
  if (current.revision !== input.expectedRevision) throw new DesignCanvasConflictError("The design has changed since you opened it. Keep your edits and review the latest version before saving.");
  const writes: { path: string; before: string | undefined; after: string }[] = [];
  for (const [file, after] of Object.entries(next.files)) {
    const before = current.files[file];
    if (after !== before) writes.push({ path: `design/${file}`, before, after });
  }
  if (!sameManifest) writes.push({ path: DESIGN_CANVAS_PATH, before: current.manifestSource, after: manifestSource });
  // Check every file before performing the first write, including newly named files.
  for (let index = writes.length - 1; index >= 0; index -= 1) {
    const write = writes[index];
    const actual = await deps.read(write.path);
    // Undo can reattach a deliberately retained source without rewriting it.
    if (actual === write.after) { writes.splice(index, 1); continue; }
    if (actual !== write.before) throw new DesignCanvasConflictError("A design file changed while saving. Reload the latest version before retrying.");
    deps.assertCurrent();
  }
  const completed: typeof writes = [];
  try {
    if (writes.length) deps.beforeWrite();
    for (const write of writes) {
      deps.assertCurrent();
      // Record before awaiting: an outcome-unknown write may already have completed.
      completed.push(write);
      await deps.write(write.path, write.after);
      deps.assertCurrent();
    }
  } catch (error) {
    for (const write of completed.reverse()) {
      try {
        deps.assertCurrent();
        if (write.before !== undefined && await deps.read(write.path) === write.after) await deps.write(write.path, write.before);
      } catch { /* Ownership changed: do not let a retired writer roll back the successor. */ }
    }
    throw error;
  }
  const saved = await readDesignCanvas(deps.read);
  deps.assertCurrent();
  return publicDesignCanvas(saved);
}
