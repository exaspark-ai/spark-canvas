// Spark Canvas's local server. It serves the editor and a JSON API on 127.0.0.1 only, reads and writes the bound
// workspace's canvas files, watches them for outside changes and rejects cross-origin writes. Start it with
// `npm start` or `npm run dev`; docs/configuration.md lists the options.
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createHash } from "node:crypto";
import { timingSafeEqual } from "node:crypto";
import { watch, type FSWatcher } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import {
  resolve,
  join,
  dirname,
  extname,
  relative,
  isAbsolute,
} from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  readDesignCanvas,
  saveDesignCanvas,
  publicDesignCanvas,
  DesignCanvasConflictError,
  DesignCanvasDocumentError,
} from "./src/design/canvas-document";
import { canonicalLocation, chooseProjectFolder, createProjectRegistry, defaultStatePath, ProjectError, type ProjectContext } from "./projects";
import { createCanvasSync } from "./sync";
import { createSettingsStore } from "./settings";
import { createProjectGit, GitError } from "./git";
import { DesignExportValidationError, renderExport } from "./export";
import { createDesignFontReader } from "./fonts";
import { createDesignAssetReader, DesignAssetError } from "./design-assets";
import {
  createDesignSystemStore,
  systemResourceType,
  type SystemUpload,
} from "./design-systems";
import { systemPreviewHtml, SYSTEM_PREVIEW_CSP } from "./design-system-preview";
import { transform } from "esbuild";
import { codexChatTarget, openCodexComposer } from "./codex";
import { desktopHost } from "./desktop-host";
import { SPARK_DESIGN_CANVAS_MAX_BYTES, sparkMebibytes } from "@spark-canvas/contracts";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const { values } = parseArgs({
  options: {
    workspace: { type: "string" },
    "canvas-directory": { type: "string" },
    port: { type: "string", default: "4317" },
    dev: { type: "boolean" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(
    "npm start -- --workspace /path/to/project --canvas-directory design/project --port 4317\nCanvas directory is detected automatically when omitted. Use npm run dev for source development.",
  );
  process.exit(0);
}
const projects = await createProjectRegistry(values.workspace ?? projectRoot, {
  canvasDirectory: values["canvas-directory"],
  allowedRoot: process.env.SPARK_CANVAS_HOSTED_ROOT,
});
const settings = await createSettingsStore(join(dirname(defaultStatePath()), "settings.json"));
const hosted = !!process.env.SPARK_CANVAS_HOSTED_ROOT;
const serviceToken = process.env.SPARK_CANVAS_SERVICE_TOKEN;
if (process.env.SPARK_CANVAS_HOSTED_ROOT && (!serviceToken || serviceToken.length < 32)) throw new Error('Hosted mode requires a private service token.');
const codexThreadId = codexChatTarget();
let mutation: Promise<unknown> = Promise.resolve();
let generation = 0;
let debounce: ReturnType<typeof setTimeout> | undefined;
function notify() {
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    generation++;
  }, 150);
}
function createRuntime(project: ProjectContext) {
  const { files, info } = project;
  let designWatch: FSWatcher | undefined;
  let parentWatch: FSWatcher | undefined;
  function watchDesign() {
    if (designWatch) return;
    parentWatch?.close(); parentWatch = undefined;
    // Watch one existing ancestor, narrowing the watch as missing directories
    // appear. This catches externally created nested bindings without watching
    // the rest of a repository recursively.
    let ancestor = resolve(info.canvasRoot, "..");
    while (true) {
      try {
        const child = relative(ancestor, info.canvasRoot).split(/[\\/]/)[0];
        const parentName = relative(files.root, ancestor).split(/[\\/]/).at(-1);
        const watcher = watch(ancestor, (_event, file) => {
          if (file && file !== child && file !== parentName) return;
          if (parentWatch !== watcher) return;
          designWatch?.close(); designWatch = undefined;
          watchDesign(); notify();
        });
        parentWatch = watcher;
        watcher.on("error", () => {
          watcher.close();
          if (parentWatch === watcher) { parentWatch = undefined; notify(); }
        });
        break;
      } catch { /* Walk toward the repository root until a parent exists. */ }
      if (ancestor === files.root) break;
      ancestor = resolve(ancestor, "..");
    }
    try {
      const watcher = watch(info.canvasRoot, { recursive: true }, (_event, file) => {
        if (!file?.includes(".spark-canvas-")) { notify(); sync.noteChange(); }
      });
      designWatch = watcher;
      watcher.on("error", () => {
        watcher.close();
        if (designWatch === watcher) { designWatch = undefined; watchDesign(); notify(); }
      });
    } catch { /* The first save creates the canvas directory. */ }
  }
  // The canvas keeps itself in sync with its repository; hosted canvases are kept by their host.
  const sync = createCanvasSync({
    root: files.root, canvasRoot: info.canvasRoot,
    enabled: () => !hosted && settings.syncEnabled(files.root, info.canvasDirectory),
    files: { read: (path) => files.read(path), write: (path, content) => files.write(path, content), remove: (path) => files.remove(path) },
    timers: !hosted,
  });
  watchDesign();
  if (!hosted) void sync.run();
  return {
    files, id: info.id, sync,
    systems: createDesignSystemStore(files),
    systemBase: `/api/projects/${info.id}/design-systems`,
    readFont: createDesignFontReader(files.read),
    readAsset: createDesignAssetReader(files.root, info.canvasDirectory),
    git: createProjectGit(files.root, info.canvasDirectory),
    watchDesign,
    close() { parentWatch?.close(); designWatch?.close(); sync.close(); },
  };
}
const runtimes = new Map<string, ReturnType<typeof createRuntime>>();
function runtimeFor(project: ProjectContext) {
  let runtime = runtimes.get(project.info.id);
  if (runtime && (runtime.files.root !== project.files.root || runtime.files.canvasDirectory !== project.files.canvasDirectory)) {
    runtime.close(); runtimes.delete(project.info.id); runtime = undefined;
  }
  if (!runtime) { runtime = createRuntime(project); runtimes.set(project.info.id, runtime); }
  return runtime;
}
runtimeFor(projects.initial);
function workspaceInfo(project: ProjectContext) {
  return { ...project.info, ...(codexThreadId ? { codex: { threadId: codexThreadId, mode: "composer" } } : {}) };
}
async function body(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > SPARK_DESIGN_CANVAS_MAX_BYTES)
      throw new DesignCanvasDocumentError(`The document exceeds ${sparkMebibytes(SPARK_DESIGN_CANVAS_MAX_BYTES)}.`);
    chunks.push(chunk);
  }
  try {
    const input: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new Error("Expected a JSON object.");
    return input;
  } catch {
    throw new DesignCanvasDocumentError("Invalid JSON object request.");
  }
}
function json(response: ServerResponse, value: unknown, status = 200) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(value));
}
const mime: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const vite = values.dev
  ? await (
      await import("vite")
    ).createServer({
      configFile: join(projectRoot, "vite.config.ts"),
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    })
  : undefined;
const dist = join(projectRoot, "dist");
if (!vite) {
  try {
    await stat(join(dist, "index.html"));
  } catch {
    throw new Error("The editor is not built yet. Run npm run build before npm start.");
  }
}
const server = createServer(async (request, response) => {
  try {
    if (serviceToken) {
      const expected = Buffer.from('Bearer ' + serviceToken);
      const supplied = Buffer.from(request.headers.authorization ?? '');
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return json(response, { error: 'Private service authentication required.' }, 401);
    }
    const host = request.headers.host;
    if (!host || !/^127\.0\.0\.1:\d+$/.test(host))
      return json(response, { error: "Invalid local host." }, 403);
    const url = new URL(request.url ?? "/", `http://${host}`);
    const pathname = url.pathname;
    if (pathname === '/api/host/health' && request.method === 'GET') return json(response, { ok: true });
    if (pathname.startsWith('/api/host/contexts/') && request.method === 'GET') {
      const selected = projects.get(pathname.slice('/api/host/contexts/'.length));
      return json(response, { available: !!selected });
    }
    // Every request captures its project. Switching another tab cannot redirect
    // an in-flight save or a delayed resource request to a different directory.
    const projectRoute = /^\/api\/projects\/([^/]+)(?:\/|$)/.exec(pathname);
    const project = projectRoute ? projects.get(projectRoute[1]) : projects.initial;
    const { files, id, systems, systemBase, readFont, readAsset, git, watchDesign, sync } = runtimeFor(project ?? projects.initial);
    const assetBase = `/api/projects/${id}/design/resource/`;
    if (pathname.startsWith(assetBase) && request.method === "GET") {
      const origin = request.headers.origin;
      if (origin && origin !== "null" && origin !== `http://${host}`)
        return json(response, { error: "Cross-origin access is not allowed." }, 403);
      let path: string;
      try { path = decodeURIComponent(pathname.slice(assetBase.length)); }
      catch { throw new DesignAssetError("Invalid design asset reference.", 400); }
      const asset = await readAsset(path);
      const etag = `"${createHash("sha256").update(asset.bytes).digest("hex")}"`;
      const headers = {
        "Content-Type": asset.mediaType,
        "Cache-Control": "private, no-cache",
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        Vary: "Origin",
        ...(origin === "null" ? { "Access-Control-Allow-Origin": "null" } : {}),
      };
      const matches = request.headers["if-none-match"]?.split(",").some(value => value.trim() === "*" || value.trim().replace(/^W\//, "") === etag);
      if (matches) {
        response.writeHead(304, headers);
        response.end();
        return;
      }
      response.writeHead(200, { ...headers, "Content-Length": asset.bytes.length });
      response.end(asset.bytes);
      return;
    }
    // Opaque preview iframes have Origin: null. Grant only this immutable font GET,
    // while every document endpoint and all writes retain the original origin guard.
    if (
      pathname === `/api/projects/${id}/design/font` &&
      request.method === "GET"
    ) {
      const origin = request.headers.origin;
      if (origin && origin !== "null" && origin !== `http://${host}`)
        return json(
          response,
          { error: "Cross-origin access is not allowed." },
          403,
        );
      const font = await readFont(
        url.searchParams.get("file") ?? "",
        url.searchParams.get("index") ?? "",
        url.searchParams.get("sha") ?? "",
      );
      response.writeHead(200, {
        "Content-Type": font.mediaType,
        "Content-Length": font.bytes.length,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        Vary: "Origin",
        ...(origin === "null" ? { "Access-Control-Allow-Origin": "null" } : {}),
      });
      response.end(font.bytes);
      return;
    }
    const resourceRoute = pathname.startsWith(`${systemBase}/`)
      ? /^([^/]+)\/resource\/(.+)$/.exec(pathname.slice(systemBase.length + 1))
      : null;
    if (resourceRoute && request.method === "GET") {
      const origin = request.headers.origin;
      if (origin && origin !== "null" && origin !== `http://${host}`)
        return json(
          response,
          { error: "Cross-origin access is not allowed." },
          403,
        );
      const path = decodeURIComponent(resourceRoute[2]),
        raw = await systems.resource(resourceRoute[1], path),
        mediaType = systemResourceType(path);
      const rendered =
        /\.html$/i.test(path) && url.searchParams.get("raw") !== "1"
          ? Buffer.from(
              await systemPreviewHtml(
                raw.toString("utf8"),
                url.searchParams.get("theme") ?? "light",
              ),
            )
          : /\.(jsx|tsx)$/i.test(path) && url.searchParams.get("raw") !== "1"
            ? Buffer.from(
                (
                  await transform(raw.toString("utf8"), {
                    loader: path.endsWith("tsx") ? "tsx" : "jsx",
                    target: "es2022",
                  })
                ).code,
              )
            : raw;
      response.writeHead(200, {
        "Content-Type": /\.(jsx|tsx)$/i.test(path)
          ? "text/javascript; charset=utf-8"
          : mediaType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": SYSTEM_PREVIEW_CSP,
        Vary: "Origin",
        ...(origin === "null" ? { "Access-Control-Allow-Origin": "null" } : {}),
      });
      response.end(rendered);
      return;
    }
    if (request.headers.origin && request.headers.origin !== `http://${host}`)
      return json(
        response,
        { error: "Cross-origin access is not allowed." },
        403,
      );
    if (pathname.startsWith("/api/")) {
      if (!["GET", "PUT", "POST"].includes(request.method ?? ""))
        return json(response, { error: "Method not allowed." }, 405);
      if (
        request.method !== "GET" &&
        ((request.headers["x-spark-canvas"] ?? request.headers["x-vv-canvas"]) !== "local" ||
          !request.headers["content-type"]?.startsWith("application/json"))
      )
        return json(
          response,
          { error: "Canvas JSON mutations require a local request." },
          403,
        );
      if (pathname === "/api/workspace" && request.method === "GET")
        return json(response, workspaceInfo(projects.initial));
      if (pathname === "/api/projects" && request.method === "GET")
        return json(response, { projects: await projects.list() });
      if (pathname === "/api/projects/library" && request.method === "GET")
        return json(response, await projects.library());
      if (pathname === "/api/projects/choose" && request.method === "POST")
        return json(response, { root: await chooseProjectFolder() });
      if (pathname === "/api/projects/forget" && request.method === "POST") {
        const input = await body(request) as { bindings?: unknown };
        if (!Array.isArray(input.bindings) || input.bindings.some(binding => !binding || typeof binding !== "object" || typeof binding.root !== "string" || typeof binding.canvasDirectory !== "string"))
          throw new DesignCanvasDocumentError("Choose the recent canvas locations to remove.");
        await projects.forget(input.bindings);
        // The list answers with the library, so a removed repository's canvases leave with its recents.
        return json(response, await projects.library());
      }
      if ((pathname === "/api/projects/inspect" || pathname === "/api/projects/open") && request.method === "POST") {
        const input = (await body(request)) as { root?: unknown; canvasDirectory?: unknown; exact?: unknown };
        if (typeof input.root !== "string" || (input.canvasDirectory !== undefined && typeof input.canvasDirectory !== "string"))
          throw new DesignCanvasDocumentError("A project folder and optional canvas directory are required.");
        if (pathname.endsWith("/inspect")) return json(response, await projects.inspect(input.root));
        const place = typeof input.canvasDirectory === "string" && !hosted && !settings.get().showCopies && input.exact !== true
          ? await canonicalLocation(input.root, input.canvasDirectory)
          : { root: input.root, canvasDirectory: input.canvasDirectory as string | undefined };
        const opened = await projects.open(place.root, place.canvasDirectory);
        runtimeFor(opened);
        return json(response, workspaceInfo(opened));
      }
      if (projectRoute && !project) return json(response, { error: "Open this project before accessing it." }, 404);
      if (pathname === `/api/projects/${id}` && request.method === "GET")
        return json(response, workspaceInfo(project!));
      if (pathname === "/api/events" && request.method === "GET")
        return json(response, { generation });
      if (pathname === "/api/context" && request.method === "PUT") {
        const input = (await body(request)) as { prompt?: unknown; projectId?: unknown };
        if (typeof input.prompt !== "string")
          throw new DesignCanvasDocumentError("A text request is required.");
        const target = input.projectId === undefined ? projects.initial : typeof input.projectId === "string" ? projects.get(input.projectId) : undefined;
        if (!target) return json(response, { error: "Project not found." }, 404);
        await target.files.write(".spark-canvas/request.md", `${input.prompt}\n`);
        return json(response, { saved: true });
      }
      if (pathname === "/api/view" && request.method === "PUT") {
        // What the viewer is looking at, for the agent: written while the canvas is open, removed when it closes.
        const input = (await body(request)) as { view?: unknown; projectId?: unknown };
        const target = input.projectId === undefined ? projects.initial : typeof input.projectId === "string" ? projects.get(input.projectId) : undefined;
        if (!target) return json(response, { error: "Project not found." }, 404);
        if (input.view === null) {
          await target.files.remove(".spark-canvas/view.json").catch(error => { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; });
          return json(response, { saved: true });
        }
        if (!input.view || typeof input.view !== "object" || Array.isArray(input.view))
          throw new DesignCanvasDocumentError("A view context object, or null to clear it, is required.");
        const text = `${JSON.stringify(input.view, null, 2)}\n`;
        if (Buffer.byteLength(text) > 16 * 1024) throw new DesignCanvasDocumentError("The view context exceeds 16 KiB.");
        await target.files.write(".spark-canvas/view.json", text);
        return json(response, { saved: true });
      }
      if (pathname === "/api/codex/chat" && request.method === "POST") {
        if (!codexThreadId)
          return json(
            response,
            {
              error:
                "Start the canvas from a local Codex session to connect its conversation.",
            },
            503,
          );
        const input = (await body(request)) as { prompt?: unknown; projectId?: unknown };
        if (
          typeof input.prompt !== "string" ||
          !input.prompt.trim() ||
          input.prompt.length > 24_000
        )
          throw new DesignCanvasDocumentError(
            "A text request of up to 24,000 characters is required.",
          );
        const target = input.projectId === undefined ? projects.initial : typeof input.projectId === "string" ? projects.get(input.projectId) : undefined;
        if (!target) return json(response, { error: "Project not found." }, 404);
        await target.files.write(".spark-canvas/request.md", `${input.prompt}\n`);
        await openCodexComposer(codexThreadId, input.prompt);
        return json(response, { opened: true, mode: "composer" });
      }
      if (pathname === "/api/settings" && request.method === "GET") return json(response, settings.get());
      if (pathname === "/api/settings" && request.method === "PUT") {
        const next = await settings.update(await body(request));
        return json(response, next);
      }
      const syncBase = `/api/projects/${id}/sync`;
      if (pathname === syncBase && request.method === "GET") return json(response, await sync.status());
      if (pathname === syncBase && request.method === "POST") return json(response, await sync.run());
      if (pathname === `${syncBase}/resolve` && request.method === "POST") {
        const input = (await body(request)) as { id?: unknown; choice?: unknown };
        if (typeof input.id !== "string" || !["mine", "other", "both", "dismiss", "off"].includes(String(input.choice)))
          throw new DesignCanvasDocumentError("Choose an answer to the notice.");
        if (input.choice === "off") {
          const key = JSON.stringify([files.root, files.canvasDirectory]);
          await settings.update({ syncOff: [...new Set([...settings.get().syncOff, key])] });
        }
        return json(response, await sync.resolve(input.id, input.choice === "off" ? "dismiss" : input.choice as "mine" | "other" | "both" | "dismiss"));
      }
      const historyBase = `/api/projects/${id}/history`;
      if (pathname === historyBase && request.method === "GET")
        return json(response, { entries: await sync.history(Number(url.searchParams.get("limit") ?? 40)) });
      if (pathname === `${historyBase}/restore` && request.method === "POST") {
        const input = (await body(request)) as { commit?: unknown; file?: unknown };
        if (typeof input.commit !== "string" || typeof input.file !== "string") throw new DesignCanvasDocumentError("Choose a board and a change from the history.");
        await sync.restore(input.commit, input.file);
        notify();
        return json(response, { restored: true });
      }
      const gitBase = `/api/projects/${id}/git`;
      if (pathname === gitBase && request.method === "GET") return json(response, await git.status());
      if (pathname === `${gitBase}/diff` && request.method === "GET") return json(response, await git.diff(url.searchParams.get("path") ?? ""));
      if (["commit", "pull", "push"].some(action => pathname === `${gitBase}/${action}`) && request.method === "POST") {
        const input = (await body(request)) as { expectedRevision: string; message: string; paths: string[] };
        const action = pathname.slice(gitBase.length + 1);
        const operation = mutation.catch(() => {}).then(() => action === "commit" ? git.commit(input) : action === "pull" ? git.pull(input) : git.push(input));
        mutation = operation;
        const result = await operation;
        notify(); watchDesign();
        return json(response, result);
      }
      if (pathname === systemBase && request.method === "GET")
        return json(response, await systems.list());
      const systemRoute = pathname.startsWith(`${systemBase}/`)
        ? /^([^/]+)(?:\/(compile|bind|remove|restore))?$/.exec(
            pathname.slice(systemBase.length + 1),
          )
        : null;
      if (systemRoute) {
        const systemId = systemRoute[1],
          action = systemRoute[2];
        if (request.method === "GET" && !action)
          return json(response, await systems.read(systemId));
        if (request.method !== "GET") {
          const input = (await body(request)) as {
            expectedRevision: string | null;
            files: SystemUpload[];
            paths: string[];
            starter?: string;
            compile?: boolean;
            recovery: string;
            path: string;
          };
          const operation = mutation
            .catch(() => {})
            .then<unknown>(() =>
              action === "compile"
                ? systems.compile(systemId, String(input.expectedRevision))
                : action === "bind"
                  ? systems.bind(
                      systemId,
                      String(input.expectedRevision),
                      input.starter,
                    )
                  : action === "remove"
                    ? systems.remove(
                        systemId,
                        String(input.expectedRevision),
                        input.paths,
                      )
                    : action === "restore"
                      ? systems.restore(
                          systemId,
                          String(input.expectedRevision),
                          input.recovery,
                          input.path,
                        )
                      : systems
                          .write(systemId, input.expectedRevision, input.files)
                          .then((doc) =>
                            input.compile === true
                              ? systems.compile(systemId, doc.revision)
                              : doc,
                          ),
            );
          mutation = operation;
          const result = await operation;
          notify();
          watchDesign();
          return json(response, result);
        }
      }
      const base = `/api/projects/${id}/design`;
      if (pathname === base && request.method === "GET") {
        const document = await readDesignCanvas(files.read);
        return json(response, {
          environmentId: id,
          generation,
          canvas: { manifest: document.manifest, revision: document.revision },
          diagnostics: [],
          session: {
            environmentId: id,
            goal: "design",
            status: "draft",
            revision: generation,
          },
        });
      }
      if (pathname === `${base}/canvas` && request.method === "GET")
        return json(
          response,
          publicDesignCanvas(await readDesignCanvas(files.read)),
        );
      if (pathname === `${base}/canvas` && request.method === "PUT") {
        const input = (await body(request)) as Parameters<
          typeof saveDesignCanvas
        >[0];
        const operation = mutation
          .catch(() => {})
          .then(() =>
            saveDesignCanvas(input, {
              ...files,
              assertCurrent() {},
              beforeWrite() {},
            }),
          );
        mutation = operation;
        const document = await operation;
        notify();
        watchDesign();
        return json(response, document);
      }
      if (pathname === `${base}/export` && request.method === "POST") {
        const input = await body(request);
        const operation = mutation
          .catch(() => {})
          .then(() => renderExport(input, readAsset));
        mutation = operation;
        return json(response, await operation);
      }
      return json(response, { error: "Endpoint not found." }, 404);
    }
    if (vite)
      return vite.middlewares(request, response, () => {
        response.writeHead(404);
        response.end();
      });
    const asset = resolve(dist, `.${decodeURIComponent(pathname)}`);
    const rel = relative(dist, asset);
    if (isAbsolute(rel) || rel.startsWith("..")) {
      response.writeHead(403);
      response.end();
      return;
    }
    let file = asset;
    try {
      if (!(await stat(file)).isFile()) file = join(dist, "index.html");
    } catch {
      if (extname(pathname)) {
        response.writeHead(404);
        response.end();
        return;
      }
      file = join(dist, "index.html");
    }
    response.writeHead(200, {
      "Content-Type": `${mime[extname(file)] ?? "application/octet-stream"}${[".html", ".js", ".css"].includes(extname(file)) ? "; charset=utf-8" : ""}`,
      "Cache-Control": extname(file) === ".html" ? "no-store" : "no-cache",
    });
    response.end(await readFile(file));
  } catch (error) {
    if (response.headersSent) {
      response.end();
      return;
    }
    json(
      response,
      { error: error instanceof Error ? error.message : String(error) },
      error instanceof ProjectError || error instanceof GitError
        ? error.status
        : error instanceof DesignAssetError
        ? error.status
        : error instanceof DesignCanvasConflictError
        ? 409
        : error instanceof DesignCanvasDocumentError ||
            error instanceof DesignExportValidationError ||
            (error as { name?: string }).name === "ZodError"
          ? 400
          : 500,
    );
  }
});
const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw new Error("Invalid port.");
server.listen(port, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string") {
    console.log(
      `Spark Canvas: http://127.0.0.1:${address.port}\nWorkspace: ${projects.initial.info.root}\nCanvas: ${projects.initial.info.canvasRoot}`,
    );
    desktopHost?.listening(address.port);
  }
});
async function stop() {
  clearTimeout(debounce);
  for (const runtime of runtimes.values()) runtime.close();
  await vite?.close();
  server.close(() => process.exit(0));
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
