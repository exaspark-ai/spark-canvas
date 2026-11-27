// Design-system packages under `<canvas directory>/ds/<id>/`: bounded package reads and writes and component
// compilation with esbuild. The workbench and the design-system CLI share this store.
import { createHash } from "node:crypto";
import { posix, relative, resolve, isAbsolute, extname } from "node:path";
import { realpath } from "node:fs/promises";
import { build } from "esbuild";
import {
  isSparkSystemFile,
  isSparkSystemId,
  isSparkSystemTextFile,
  normalizeSystemTokens,
  compileSystemCss,
  systemRecord,
  type SparkSystemDocument,
  type SparkSystemFile,
  type SparkDesignCanvasManifest,
  isSparkDesignCanvasResourcePath,
  sparkDesignCanvasResourceRoots,
  sparkDesignCanvasDependencies,
} from "@spark-canvas/contracts";
import type { createCanvasFilesystem } from "./filesystem";
import {
  readDesignCanvas,
  saveDesignCanvas,
  DesignCanvasConflictError,
  DesignCanvasDocumentError,
} from "./src/design/canvas-document";
type Filesystem = Awaited<ReturnType<typeof createCanvasFilesystem>>;
export interface SystemUpload {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
}
const sha = (source: string | Uint8Array) =>
  createHash("sha256").update(source).digest("hex");
const rootFor = (id: string) => {
  if (!isSparkSystemId(id))
    throw new DesignCanvasDocumentError("Invalid design system ID.");
  return `design/ds/${id}`;
};
const kind = (file: string): SparkSystemFile["kind"] =>
  /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(file)
    ? "image"
    : /\.(ttf|otf|woff2?)$/i.test(file)
      ? "font"
      : /\.(md|txt)$/i.test(file)
        ? "document"
        : /\.json$/i.test(file)
          ? "data"
          : "source";
export function createDesignSystemStore(fs: Filesystem) {
  async function inventory(id: string) {
    const root = rootFor(id),
      result: { path: string; bytes: Buffer }[] = [];
    let size = 0;
    async function walk(directory: string, depth = 0) {
      if (depth > 12)
        throw new DesignCanvasDocumentError(
          "Design system folders are too deeply nested.",
        );
      for (const entry of await fs.list(`${root}/${directory || "."}`)) {
        if (
          entry.name.startsWith(".") ||
          ["node_modules", "canvas-snapshot"].includes(entry.name)
        )
          continue;
        const file = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.isSymbolicLink())
          throw new DesignCanvasDocumentError(
            "Design system packages cannot contain symlinks.",
          );
        if (entry.isDirectory()) await walk(file, depth + 1);
        else if (entry.isFile() && isSparkSystemFile(file)) {
          const bytes = await fs.readBytes(`${root}/${file}`);
          size += bytes.length;
          if (size > 32 * 1024 * 1024 || result.length >= 1500)
            throw new DesignCanvasDocumentError(
              "Design system exceeds 32 MiB or 1,500 files.",
            );
          result.push({ path: file, bytes });
        }
      }
    }
    await walk("");
    return result.sort((a, b) => a.path.localeCompare(b.path));
  }
  async function read(id: string): Promise<SparkSystemDocument> {
    const files = await inventory(id),
      sources = Object.fromEntries(
        files
          .filter((f) => isSparkSystemTextFile(f.path))
          .map((f) => [f.path, f.bytes.toString("utf8")]),
      );
    if (!sources["tokens.json"])
      throw new DesignCanvasDocumentError(
        "The design system needs tokens.json.",
      );
    let tokens;
    try {
      tokens = normalizeSystemTokens(JSON.parse(sources["tokens.json"]));
    } catch (e) {
      throw new DesignCanvasDocumentError(String(e));
    }
    const warnings: string[] = [];
    try {
      compileSystemCss(tokens);
    } catch (e) {
      warnings.push(String(e));
    }
    const components = files
      .filter(
        (f) =>
          /\.html$/.test(f.path) &&
          (/\bcomponents\//.test(f.path) ||
            /@dsCard[^\n]*group="Components"/.test(sources[f.path] ?? "")),
      )
      .map((f) => {
        const source = sources[f.path],
          view = /viewport="(\d+)x(\d+)"/.exec(source),
          name =
            /@dsCard[^\n]*name="([^"]+)"/.exec(source)?.[1] ??
            f.path.split("/").slice(-2, -1)[0] ??
            f.path;
        return {
          name,
          preview: f.path,
          width: Number(view?.[1] ?? 700),
          height: Number(view?.[2] ?? 300),
          notes: sources[f.path.replace(/[^/]+$/, `${name}.prompt.md`)] ?? "",
        };
      });
    const paths = new Set(files.map((f) => f.path));
    for (const [path, source] of Object.entries(sources)) {
      const references = /\.html$/.test(path)
        ? [...source.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map(
            (m) => m[1],
          )
        : /\.css$/.test(path)
          ? [
              ...source.matchAll(
                /(?:url\(\s*|@import\s+)["']?([^"'()\s;]+)["']?/g,
              ),
            ].map((m) => m[1])
          : [];
      for (const ref of references) {
        if (/^(?:data:|#)/.test(ref)) continue;
        if (/^(?:https?:|\/\/)/.test(ref)) {
          warnings.push(`${path}: external preview resource ${ref}`);
          continue;
        }
        // Package paths are always "/"-separated, also on Windows.
        const target = posix.relative(
          "/",
          posix.resolve("/", path, "..", ref.split(/[?#]/)[0]),
        );
        if (!paths.has(target)) warnings.push(`${path}: missing ${ref}`);
      }
    }
    const revision = sha(
      JSON.stringify(files.map((f) => [f.path, sha(f.bytes)])),
    );
    return {
      id,
      name: tokens.name,
      tokens,
      readme: sources["README.md"] ?? sources["readme.md"] ?? "",
      revision,
      components,
      files: files.map((f) => ({
        path: f.path,
        size: f.bytes.length,
        kind: kind(f.path),
        sha: sha(f.bytes),
      })),
      warnings: [...new Set(warnings)],
    };
  }
  async function list() {
    const result: {
      id: string;
      name: string;
      files: number;
      warning?: string;
    }[] = [];
    for (const entry of await fs.list("design/ds/.")) {
      if (!entry.isDirectory() || !isSparkSystemId(entry.name)) continue;
      try {
        const doc = await read(entry.name);
        result.push({ id: doc.id, name: doc.name, files: doc.files.length });
      } catch (e) {
        result.push({
          id: entry.name,
          name: entry.name,
          files: 0,
          warning: String(e),
        });
      }
    }
    return result;
  }
  async function write(
    id: string,
    expectedRevision: string | null,
    uploads: SystemUpload[],
  ) {
    const root = rootFor(id),
      exists = (await fs.list("design/ds/.")).some((e) => e.name === id);
    const before = exists ? await read(id) : undefined;
    if ((before?.revision ?? null) !== expectedRevision)
      throw new DesignCanvasConflictError(
        "The design system changed. Download your draft before loading the latest version.",
      );
    if (!Array.isArray(uploads) || uploads.length > 1500)
      throw new DesignCanvasDocumentError("Invalid design system package.");
    const seen = new Set<string>();
    let size = 0;
    const writes = await Promise.all(
      uploads.map(async (f) => {
        if (
          !f ||
          typeof f.path !== "string" ||
          !isSparkSystemFile(f.path) ||
          f.path.split("/").length > 13 ||
          f.path.startsWith("canvas-snapshot/") ||
          seen.has(f.path) ||
          typeof f.content !== "string" ||
          (f.encoding && !["utf8", "base64"].includes(f.encoding))
        )
          throw new DesignCanvasDocumentError(
            "Unsupported or duplicate package path.",
          );
        seen.add(f.path);
        if (
          f.encoding === "base64" &&
          (!/^[\w+/]*={0,2}$/.test(f.content) || f.content.length % 4)
        )
          throw new DesignCanvasDocumentError("Invalid binary resource.");
        const after = Buffer.from(
          f.content,
          f.encoding === "base64" ? "base64" : "utf8",
        );
        size += after.length;
        if (size > 12 * 1024 * 1024)
          throw new DesignCanvasDocumentError(
            "Import at most 12 MiB per request.",
          );
        return {
          path: f.path,
          after,
          before:
            exists && before?.files.some((v) => v.path === f.path)
              ? await fs.readBytes(`${root}/${f.path}`)
              : undefined,
        };
      }),
    );
    const tokenSource =
      writes.find((f) => f.path === "tokens.json")?.after.toString("utf8") ??
      (await fs.read(`${root}/tokens.json`));
    if (!tokenSource)
      throw new DesignCanvasDocumentError("The package needs tokens.json.");
    const tokens = normalizeSystemTokens(JSON.parse(tokenSource)),
      css = compileSystemCss(tokens);
    if (!seen.has("tokens.css"))
      writes.push({
        path: "tokens.css",
        after: Buffer.from(css),
        before: await fs
          .read(`${root}/tokens.css`)
          .then((v) => (v === undefined ? undefined : Buffer.from(v))),
      });
    // Generated token CSS is always synchronized with the editable JSON.
    else writes.find((f) => f.path === "tokens.css")!.after = Buffer.from(css);
    const projected = new Map(
      (before?.files ?? []).map((f) => [f.path, f.size]),
    );
    for (const f of writes) projected.set(f.path, f.after.length);
    if (
      projected.size > 1500 ||
      [...projected.values()].reduce((a, b) => a + b, 0) > 32 * 1024 * 1024
    )
      throw new DesignCanvasDocumentError(
        "Design system exceeds 32 MiB or 1,500 files.",
      );
    const completed: typeof writes = [];
    if (before && (await read(id)).revision !== before.revision)
      throw new DesignCanvasConflictError(
        "The design system changed while preparing the save.",
      );
    try {
      for (const f of writes) {
        const actual = await fs.readBytes(`${root}/${f.path}`).catch((e) => {
          if (e.code === "ENOENT") return undefined;
          throw e;
        });
        if (
          (actual === undefined) !== (f.before === undefined) ||
          (actual && f.before && sha(actual) !== sha(f.before))
        )
          throw new DesignCanvasConflictError(
            "A design system file changed while saving.",
          );
        completed.push(f);
        await fs.writeBytes(`${root}/${f.path}`, f.after);
      }
      return await read(id);
    } catch (e) {
      for (const f of completed.reverse()) {
        const current = await fs
          .readBytes(`${root}/${f.path}`)
          .catch(() => undefined);
        if (current && sha(current) === sha(f.after)) {
          if (f.before) await fs.writeBytes(`${root}/${f.path}`, f.before);
          else await fs.remove(`${root}/${f.path}`);
        }
      }
      throw e;
    }
  }
  async function resource(id: string, path: string) {
    if (
      !isSparkSystemFile(path) ||
      path
        .split("/")
        .some((part) =>
          ["canvas-snapshot", "node_modules", "recovery"].includes(part),
        )
    )
      throw new DesignCanvasDocumentError("Invalid resource path.");
    const full = await fs.pathFor(`${rootFor(id)}/${path}`),
      actual = await realpath(full);
    if (actual !== full)
      throw new DesignCanvasDocumentError(
        "Design system resources cannot contain symlinks.",
      );
    return fs.readBytes(`${rootFor(id)}/${path}`);
  }
  async function compile(id: string, expectedRevision: string) {
    const doc = await read(id);
    if (doc.revision !== expectedRevision)
      throw new DesignCanvasConflictError(
        "The design system changed before compilation.",
      );
    const components = doc.files.filter(
      (f) =>
        /\.(jsx|tsx)$/.test(f.path) && /^[A-Z]/.test(f.path.split("/").at(-1)!),
    );
    if (!components.length)
      throw new DesignCanvasDocumentError(
        "Add named JSX/TSX components before compiling.",
      );
    const root = await fs.pathFor(`${rootFor(id)}/.`),
      namespace = `SparkDesign_${id.replace(/-/g, "_")}`;
    const bundle = await build({
      absWorkingDir: root,
      stdin: {
        contents: components
          .map((f) => `export * from ${JSON.stringify(`./${f.path}`)};`)
          .join("\n"),
        resolveDir: root,
        sourcefile: "system-entry.js",
      },
      bundle: true,
      write: false,
      outfile: `${root}/components/bundle.js`,
      format: "iife",
      globalName: namespace,
      platform: "browser",
      target: "es2022",
      logLevel: "silent",
      jsx: "transform",
      loader: {
        ".svg": "dataurl",
        ".png": "dataurl",
        ".jpg": "dataurl",
        ".jpeg": "dataurl",
        ".webp": "dataurl",
        ".woff2": "dataurl",
        ".woff": "dataurl",
        ".ttf": "dataurl",
        ".otf": "dataurl",
      },
      plugins: [
        {
          name: "system-scope",
          setup(b) {
            b.onResolve(
              { filter: /^react(?:-dom(?:\/client)?)?$/ },
              (args) => ({ path: args.path, namespace: "runtime" }),
            );
            b.onLoad({ filter: /.*/, namespace: "runtime" }, (args) => ({
              contents: `module.exports=window.${args.path === "react" ? "React" : "ReactDOM"};`,
              loader: "js",
            }));
            b.onResolve({ filter: /.*/ }, async (args) => {
              if (args.namespace === "runtime") return;
              if (args.kind === "url-token" && /^(?:data:|#)/.test(args.path))
                return { path: args.path, external: true };
              if (!args.path.startsWith("."))
                throw new Error(
                  "Components may import only React or local source files.",
                );
              let full = resolve(args.resolveDir, args.path);
              if (!doc.files.some((f) => resolve(root, f.path) === full)) {
                const candidate = [
                  ".tsx",
                  ".jsx",
                  ".ts",
                  ".js",
                  "/index.tsx",
                  "/index.jsx",
                  "/index.ts",
                  "/index.js",
                ]
                  .map((ext) => full + ext)
                  .find((path) =>
                    doc.files.some((f) => resolve(root, f.path) === path),
                  );
                if (candidate) full = candidate;
              }
              const rel = relative(root, full);
              if (isAbsolute(rel) || rel.startsWith(".."))
                throw new Error("Component import escapes the system.");
              const real = await realpath(full);
              if (relative(root, real).startsWith(".."))
                throw new Error("Component symlink escapes the system.");
              if (!doc.files.some((f) => resolve(root, f.path) === real))
                throw new Error(
                  "Component import is not in the resource inventory.",
                );
              return { path: real };
            });
          },
        },
      ],
    });
    const manifest = {
      name: doc.name,
      version: 1,
      namespace,
      components: components.map((f) => ({
        path: f.path,
        name: f.path
          .split("/")
          .at(-1)!
          .replace(/\.(jsx|tsx)$/, ""),
      })),
      files: doc.files.map((f) => f.path),
    };
    const javascript = bundle.outputFiles.find((f) => f.path.endsWith(".js"))!;
    const css = bundle.outputFiles
      .filter((f) => f.path.endsWith(".css"))
      .map((f) => f.text)
      .join("\n");
    return write(id, expectedRevision, [
      {
        path: "components/bundle.js",
        content:
          javascript.text +
          `\nwindow.SparkDesignSystem = window.VvDesignSystem = ${namespace};\n` +
          (css
            ? `if(typeof document!=="undefined"){const style=document.createElement("style");style.textContent=${JSON.stringify(css).replace(/<\/script/gi, "<\\/script")};document.head.appendChild(style);}\n`
            : ""),
      },
      { path: "manifest.json", content: JSON.stringify(manifest, null, 2) },
    ]);
  }
  async function bind(id: string, expectedRevision: string, starter?: string) {
    const doc = await read(id),
      current = await readDesignCanvas(fs.read);
    if (current.revision !== expectedRevision)
      throw new DesignCanvasConflictError(
        "The canvas changed. Load its latest version before applying the design system.",
      );
    const prefix = `ds/${id}/canvas-snapshot/`;
    const resources = doc.files
        .filter((f) => isSparkDesignCanvasResourcePath(f.path))
        .map((f) => `${prefix}${f.path}`),
      files = { ...current.files };
    const contents = new Map<string, Buffer>();
    for (const f of doc.files)
      contents.set(f.path, await fs.readBytes(`${rootFor(id)}/${f.path}`));
    const rebase = (source: string, from: string, board = false) =>
      source.replace(
        /((?:src|href)=["']|url\(\s*["']?)([^"'()\s]+)(["']?\)?)/gi,
        (match, attributePrefix, url, suffix) => {
          if (/^(?:[a-z]+:|\/|#)/i.test(url)) return match;
          const target = posix.relative(
              "/",
              posix.resolve("/", from, "..", url.split(/[?#]/)[0]),
            ),
            bytes = contents.get(target);
          if (!bytes) return match;
          const value = isSparkSystemTextFile(target)
            ? board
              ? `${prefix}${target}`
              : url
            : `data:${systemResourceType(target)};base64,${bytes.toString("base64")}`;
          return attributePrefix + value + suffix;
        },
      );
    for (const path of resources)
      files[path] = rebase(
        contents.get(path.slice(prefix.length))!.toString("utf8"),
        path.slice(prefix.length),
      );
    const systems = Array.isArray(current.manifest.designSystems)
      ? current.manifest.designSystems.filter(systemRecord)
      : [];
    const prior = systems.find((s) => s.namespace === id);
    const manifest = {
      ...current.manifest,
      designSystems: [
        ...systems.filter((s) => s.namespace !== id),
        {
          ...prior,
          title: doc.name,
          namespace: id,
          version: doc.tokens.version,
          files: resources,
        },
      ],
    } as SparkDesignCanvasManifest;
    let boardFile: string | undefined;
    if (starter) {
      const component = doc.components.find((c) => c.preview === starter);
      if (!component)
        throw new DesignCanvasDocumentError(
          "Choose an existing component preview.",
        );
      let markup = (await resource(id, starter)).toString("utf8");
      const explicitTemplate =
        /<template\b[^>]*data-(?:spark|vv)-canvas[^>]*>([\s\S]*?)<\/template>/i.exec(
          markup,
        );
      if (explicitTemplate) {
        const head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(markup)?.[1] ?? "";
        const scripts = [
          ...markup.matchAll(
            /<script\b[^>]*src=["'][^"']+["'][^>]*><\/script>/gi,
          ),
        ]
          .map((match) => match[0])
          .join("\n");
        markup = `<!doctype html><html><head>${head}${scripts}</head><body>${explicitTemplate[1]}</body></html>`;
      } else if (
        /ReactDOM\s*\.\s*(?:createRoot|render)|createRoot\s*\(/.test(markup)
      ) {
        throw new DesignCanvasDocumentError(
          "This dynamic preview needs a <template data-spark-canvas> with its component props and canvas logic before it can be used on the canvas. Its workbench preview remains available.",
        );
      }
      let source = rebase(markup, starter, true).replace(/<base\b[^>]*>/gi, "");
      const shared = `<style>${compileSystemCss(doc.tokens).replace(/<\/style/gi, "")}</style>`;
      source = source.replace(/<head([^>]*)>/i, `<head$1>${shared}`);
      if (!/<x-dc\b/.test(source))
        source = source.replace(
          /<body([^>]*)>([\s\S]*?)<\/body>/i,
          (_whole, attributes, body) => {
            const scripts: string[] = [];
            const content = body.replace(
              /<script\b[\s\S]*?<\/script>/gi,
              (script: string) => {
                scripts.push(script);
                return "";
              },
            );
            return `<body${attributes}><x-dc>${content}</x-dc>${scripts.join("\n")}</body>`;
          },
        );
      const activePage =
        current.manifest.launch?.view === "canvas"
          ? current.manifest.launch.page
          : undefined;
      const page = activePage ?? manifest.pages[0].id;
      const boards = Object.values(manifest.boards).filter(
        (b) => b.page === page,
      );
      const x = boards.length
        ? Math.max(...boards.map((b) => b.x + b.w)) + 80
        : 0;
      boardFile = `${id}-${component.name.replace(/[^a-zA-Z0-9-]/g, "-")}-${Date.now()}.dc.html`;
      files[boardFile] = source;
      manifest.boards = {
        ...manifest.boards,
        [boardFile]: {
          x,
          y: 0,
          w: Math.min(8192, Math.max(1, component.width)),
          h: Math.min(8192, Math.max(1, component.height)),
          title: component.name,
          page,
          is_interactive: true,
        },
      };
      manifest.order = [...manifest.order, boardFile];
    }
    const needed = new Set(sparkDesignCanvasResourceRoots(manifest)),
      queue = [...needed];
    for (let index = 0; index < queue.length; index++)
      for (const dependency of sparkDesignCanvasDependencies(
        queue[index],
        files[queue[index]] ?? "",
      ))
        if (!needed.has(dependency)) {
          needed.add(dependency);
          queue.push(dependency);
        }
    for (const file of Object.keys(files))
      if (!needed.has(file)) delete files[file];
    const result = await saveDesignCanvas(
      { expectedRevision, manifest, files },
      { ...fs, assertCurrent() {}, beforeWrite() {} },
    );
    return { canvas: result, boardFile };
  }
  async function remove(id: string, expectedRevision: string, paths: string[]) {
    const doc = await read(id);
    if (doc.revision !== expectedRevision)
      throw new DesignCanvasConflictError("The design system changed.");
    if (
      !Array.isArray(paths) ||
      paths.length !== 1 ||
      paths.some(
        (path) =>
          !isSparkSystemFile(path) ||
          path === "tokens.json" ||
          path === "tokens.css" ||
          !doc.files.some((f) => f.path === path),
      )
    )
      throw new DesignCanvasDocumentError(
        "Choose one existing optional resource to remove.",
      );
    const recovery = `${Date.now()}-${sha(paths[0]).slice(0, 12)}`,
      path = paths[0],
      bytes = await resource(id, path);
    await fs.writeBytes(
      `${rootFor(id)}/.spark-recovery/${recovery}/${path}`,
      bytes,
    );
    await fs.remove(`${rootFor(id)}/${path}`);
    return { document: await read(id), recovery, path };
  }
  async function restore(
    id: string,
    expectedRevision: string,
    recovery: string,
    path: string,
  ) {
    const doc = await read(id);
    if (doc.revision !== expectedRevision)
      throw new DesignCanvasConflictError("The design system changed.");
    if (!/^\d+-[a-f0-9]{12}$/.test(recovery) || !isSparkSystemFile(path))
      throw new DesignCanvasDocumentError("Invalid recovery resource.");
    if (doc.files.some((f) => f.path === path))
      throw new DesignCanvasConflictError(
        "A replacement file exists. Keep it before restoring the removed file.",
      );
    let bytes: Buffer;
    try {
      bytes = await fs.readBytes(
        `${rootFor(id)}/.spark-recovery/${recovery}/${path}`,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      bytes = await fs.readBytes(
        `${rootFor(id)}/.vv-recovery/${recovery}/${path}`,
      );
    }
    return write(id, expectedRevision, [
      {
        path,
        content: bytes.toString(isSparkSystemTextFile(path) ? "utf8" : "base64"),
        encoding: isSparkSystemTextFile(path) ? "utf8" : "base64",
      },
    ]);
  }
  return { read, list, write, resource, compile, bind, remove, restore };
}
export const systemResourceType = (path: string) =>
  ({
    ".html": "text/html",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".avif": "image/avif",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
  })[extname(path).toLowerCase()] ?? "text/plain";
