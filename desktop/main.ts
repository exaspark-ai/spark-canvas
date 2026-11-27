// The macOS app: one window on the local server, which runs in an Electron utility process on Electron's own Node.js.
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  session,
  shell,
  utilityProcess,
  type MenuItemConstructorOptions,
  type OpenDialogOptions,
  type UtilityProcess,
} from "electron";
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { DesktopCanvas } from "../web/src/lib/desktop";
import {
  candidatePorts,
  canvasFolder,
  commandLineRequests,
  DEFAULT_PORT,
  forwardedRequests,
  MINIMUM_SIZE,
  pageQueue,
  restoredBounds,
  workspaceAccess,
  type OpenRequest,
} from "./launch";

// A second, separate instance (a test on another port, say) sets SPARK_CANVAS_USER_DATA for the app's own data and
// log, SPARK_CANVAS_WORKSPACE and SPARK_CANVAS_PORT; the server reads SPARK_CANVAS_STATE_PATH for its recents.
const userData = process.env.SPARK_CANVAS_USER_DATA;
if (userData) app.setPath("userData", userData);
const logFile = userData ? join(userData, "Spark Canvas.log") : join(homedir(), "Library", "Logs", "Spark Canvas.log");
const workspace = resolve(process.env.SPARK_CANVAS_WORKSPACE || join(app.getPath("documents"), "Spark Canvas"));
const appRoot = app.getAppPath();
mkdirSync(dirname(logFile), { recursive: true });
const logStream = createWriteStream(logFile, { flags: "a" });
const log = (message: string) => logStream.write(`${new Date().toISOString()} Spark Canvas app: ${message}\n`);
const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

let origin: string | undefined;
const fromApp = (url: string) => { try { return !!origin && new URL(url).origin === origin; } catch { return false; } };
let appWindow: BrowserWindow | undefined;
let server: UtilityProcess | undefined;
let quitting = false;
const pending: OpenRequest[] = [];
let opening = false;
// Canvases for the window wait here until its page listens (preload.ts says when): sent while the window reloads,
// they would reach the page that is going away.
const pageCanvases = pageQueue<DesktopCanvas>((canvas) => appWindow?.webContents.send("spark-canvas:open", canvas));
ipcMain.on("spark-canvas:ready", (event) => { if (event.sender === appWindow?.webContents) pageCanvases.ready(); });

// `open -a "Spark Canvas" <path>`, a folder dropped on the Dock icon: macOS hands the path to the running app, or to
// the one it is launching, before it is ready.
app.on("open-file", (event, path) => {
  event.preventDefault();
  request([{ path }]);
});

function request(requests: OpenRequest[]) {
  pending.push(...requests);
  void openPending();
}

/** Opens what was asked, one at a time, then brings the window forward; with nothing asked, it shows the project list. */
async function openPending() {
  if (!origin || opening) return;
  opening = true;
  try {
    while (pending.length) await open(pending.shift()!);
  } finally {
    opening = false;
  }
  // A window made just now shows itself once it has drawn.
  if (appWindow) {
    if (appWindow.isMinimized()) appWindow.restore();
    appWindow.show();
  } else createWindow("/");
  app.focus({ steal: true });
}

/** Binds the canvas on the server, which records it among the recents, then shows it in a tab of the window. */
async function open(request: OpenRequest) {
  const where = "path" in request ? request.path : join(request.root, request.canvasDirectory);
  try {
    const response = await fetch(`${origin}/api/projects/open`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Spark-Canvas": "local" },
      body: JSON.stringify("path" in request ? { root: canvasFolder(request.path) } : request),
    });
    const info = (await response.json().catch(() => ({}))) as { id?: unknown; root?: unknown; canvasDirectory?: unknown; error?: unknown };
    if (!response.ok || typeof info.id !== "string" || typeof info.root !== "string" || typeof info.canvasDirectory !== "string")
      throw new Error(typeof info.error === "string" ? info.error : `The server answered ${response.status}.`);
    if (!appWindow) createWindow(`/?project=${info.id}`);
    else pageCanvases.send({ root: info.root, canvasDirectory: info.canvasDirectory });
  } catch (error) {
    log(`could not open ${where}: ${describe(error)}`);
    void dialog.showMessageBox({ type: "warning", message: "Spark Canvas could not open this folder", detail: `${where}\n\n${describe(error)}` });
  }
}

function windowState() {
  return join(app.getPath("userData"), "window-state.json");
}

function createWindow(path: string): BrowserWindow {
  let saved: unknown;
  try { saved = JSON.parse(readFileSync(windowState(), "utf8")); } catch { /* The first window takes the default size. */ }
  const area = screen.getPrimaryDisplay().workArea;
  const bounds = restoredBounds(saved, screen.getAllDisplays().map((display) => display.workArea)) ?? {
    width: Math.max(MINIMUM_SIZE.width, Math.min(1440, area.width - 80)),
    height: Math.max(MINIMUM_SIZE.height, Math.min(940, area.height - 60)),
  };
  const created = new BrowserWindow({
    ...bounds,
    minWidth: MINIMUM_SIZE.width,
    minHeight: MINIMUM_SIZE.height,
    show: false,
    title: "Spark Canvas",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1d1d1c" : "#fafaf8",
    webPreferences: { preload: join(appRoot, "desktop", "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  appWindow = created;
  const remember = () => {
    try { writeFileSync(windowState(), JSON.stringify(created.getNormalBounds())); }
    catch (error) { log(`could not save the window position: ${describe(error)}`); }
  };
  created.on("resized", remember);
  created.on("moved", remember);
  created.on("close", remember);
  created.on("closed", () => {
    if (appWindow !== created) return;
    appWindow = undefined;
    pageCanvases.reset();
  });
  created.once("ready-to-show", () => created.show());
  created.webContents.once("did-fail-load", () => created.show());
  // A new page (a reload, a navigation) listens anew, so canvases wait from the moment one starts. A navigation can
  // also end without a new page (guard() turns it away only after it has started): once loading stops, the page
  // there is asked whether it listens.
  created.webContents.on("did-start-navigation", pageCanvases.navigating);
  created.webContents.on("did-stop-loading", () => {
    if (!pageCanvases.listening) created.webContents.send("spark-canvas:ready?");
  });
  created.webContents.on("render-process-gone", () => pageCanvases.reset());
  guard(created);
  created.loadURL(`${origin}${path}`).catch((error: unknown) => log(`could not load the window: ${describe(error)}`));
  return created;
}

/** Only the local server's pages load in the window; links elsewhere open in the default browser. */
function guard(target: BrowserWindow) {
  const contents = target.webContents;
  const elsewhere = (url: string) => { if (/^(https?|mailto):/i.test(url) && !fromApp(url)) void shell.openExternal(url); };
  contents.setWindowOpenHandler(({ url }) => { elsewhere(url); return { action: "deny" }; });
  contents.on("will-navigate", (event) => {
    if (fromApp(event.url)) return;
    event.preventDefault();
    elsewhere(event.url);
  });
  // The editor asks before a close or reload drops unsaved edits; Electron leaves the question to the app.
  contents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(target, {
      type: "warning",
      buttons: ["Leave", "Cancel"],
      defaultId: 1,
      cancelId: 1,
      message: "Leave with unsaved changes?",
      detail: "Changes that have not been saved yet may be lost.",
    });
    if (choice === 0) event.preventDefault();
  });
  // Text fields get the usual editing menu, with spelling suggestions; the canvas shows its own menu.
  contents.on("context-menu", (_event, params) => {
    const items: MenuItemConstructorOptions[] = params.dictionarySuggestions.slice(0, 5)
      .map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) }));
    if (items.length) items.push({ type: "separator" });
    if (params.isEditable) {
      items.push(
        { role: "cut", enabled: params.editFlags.canCut },
        { role: "copy", enabled: params.editFlags.canCopy },
        { role: "paste", enabled: params.editFlags.canPaste },
        { type: "separator" },
        { role: "selectAll" },
      );
    } else if (params.selectionText.trim()) items.push({ role: "copy" });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: target });
  });
}

/**
 * Every shortcut here includes ⌘. AppKit gives such a key to the page first, and the menu acts only on a key the page
 * leaves alone (no preventDefault): the canvas keeps ⌘Z, ⌘C, ⌘A, ⌘0 and the rest for itself, while text fields, which
 * the canvas leaves alone, get native undo, cut, copy, paste and select all. A menu shortcut without ⌘ would reach the
 * menu before the page, so there is none.
 */
function menu() {
  return Menu.buildFromTemplate([
    { role: "appMenu" },
    { role: "fileMenu" },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
  ]);
}

const portFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });

/**
 * The window's own storage belongs to the server's origin, so the usual port comes first. Another program on it, an
 * earlier version's server for instance, is left alone: the app uses the next free port rather than a server it
 * would neither own nor stop. A port set with SPARK_CANVAS_PORT is used as given.
 */
async function choosePort(): Promise<number> {
  const ports = candidatePorts(process.env.SPARK_CANVAS_PORT);
  for (const port of ports) {
    if (await portFree(port)) {
      if (port !== ports[0]) log(`port ${ports[0]} is in use; using ${port}`);
      return port;
    }
  }
  throw new Error(ports.length === 1 ? `Port ${ports[0]} is in use.` : `Ports ${DEFAULT_PORT}–${ports.at(-1)} are in use.`);
}

/** Starts the server and resolves once it listens. */
function startServer(port: number): Promise<void> {
  const child = utilityProcess.fork(join(appRoot, "server", "local.mjs"), ["--workspace", workspace, "--port", String(port)], {
    serviceName: "Spark Canvas Server",
    stdio: "pipe",
  });
  server = child;
  child.stdout?.pipe(logStream, { end: false });
  child.stderr?.pipe(logStream, { end: false });
  child.on("message", (message: { type?: unknown; id?: unknown }) => {
    if (message?.type === "choose-folder" && typeof message.id === "number") void chooseFolder(child, message.id);
  });
  return new Promise((resolve, reject) => {
    const notStarted = (error: Error) => {
      clearTimeout(timer);
      child.off("exit", exited);
      if (server === child) server = undefined;
      reject(error);
    };
    const exited = (code: number) => notStarted(new Error(`The server stopped (exit code ${code}).`));
    const timer = setTimeout(() => { notStarted(new Error("The server did not start within 30 seconds.")); child.kill(); }, 30_000);
    child.once("exit", exited);
    child.on("message", (message: { type?: unknown }) => {
      if (message?.type !== "listening") return;
      clearTimeout(timer);
      child.off("exit", exited);
      child.once("exit", (code) => void stopped(child, port, code));
      resolve();
    });
  });
}

const restarts: number[] = [];
/** A server that stops on its own starts again on the same port, so the window reconnects; it gets three tries a minute. */
async function stopped(child: UtilityProcess, port: number, code: number) {
  if (quitting || server !== child) return;
  server = undefined;
  log(`the server stopped (exit code ${code})`);
  const now = Date.now();
  restarts.push(now);
  while (restarts[0]! < now - 60_000) restarts.shift();
  if (restarts.length <= 3) {
    try { await startServer(port); log("the server started again"); return; }
    catch (error) { log(`the server could not start again: ${describe(error)}`); }
  }
  await failed("Spark Canvas stopped working", "Its server stopped and could not start again.");
}

async function chooseFolder(child: UtilityProcess, id: number) {
  const options: OpenDialogOptions = { properties: ["openDirectory", "createDirectory"] };
  const result = appWindow ? await dialog.showOpenDialog(appWindow, options) : await dialog.showOpenDialog(options);
  child.postMessage({ id, result: result.canceled ? undefined : result.filePaths[0] });
}

async function failed(message: string, detail: string) {
  if (quitting) return;
  const { response } = await dialog.showMessageBox({ type: "error", message, detail: `${detail}\n\nThe log is ${logFile.replace(homedir(), "~")}.`, buttons: ["Quit", "Show Log"], defaultId: 0 });
  if (response === 1) shell.showItemInFolder(logFile);
  app.quit();
}

// The app keeps running without a window, as Mac apps do; the Dock icon brings one back.
app.on("window-all-closed", () => {});
app.on("activate", () => { if (origin && !appWindow && !opening) createWindow("/"); });
// Quitting stops the server, and waits a moment for it to finish what it is writing.
app.on("will-quit", (event) => {
  const child = server;
  quitting = true;
  if (!child) return;
  event.preventDefault();
  log("quitting");
  server = undefined;
  const done = () => { clearTimeout(timer); app.quit(); };
  const timer = setTimeout(done, 5_000);
  child.once("exit", done);
  child.kill();
});

app.whenReady().then(async () => {
  // Another instance hands over what it was asked to open, including paths macOS gave it while launching.
  const requests = [...commandLineRequests(process.argv.slice(process.defaultApp ? 2 : 1), process.cwd()), ...pending.splice(0)];
  if (!app.requestSingleInstanceLock({ requests })) {
    app.quit();
    return;
  }
  pending.push(...requests);
  app.on("second-instance", (_event, argv, cwd, data) => request(forwardedRequests(data) ?? commandLineRequests(argv.slice(1), cwd)));
  Menu.setApplicationMenu(menu());
  // Only the app's own pages get the clipboard and full screen; designs in their isolated frames get no permissions.
  const permitted = new Set(["clipboard-read", "clipboard-sanitized-write", "fullscreen"]);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => callback(permitted.has(permission) && fromApp(details.requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => permitted.has(permission) && fromApp(requestingOrigin));
  session.defaultSession.on("will-download", (_event, item) => {
    item.once("done", (_done, state) => {
      if (state === "completed") app.dock?.downloadFinished(item.getSavePath());
      else if (state === "interrupted") log(`the download of ${item.getFilename()} was interrupted`);
    });
  });
  log(`starting ${app.getVersion()} (Electron ${process.versions.electron}, Node.js ${process.versions.node})`);
  try {
    // Coding agents find the bundled skills through links that follow the app when it moves.
    const { linkSkills } = (await import(pathToFileURL(join(appRoot, "scripts", "link-skills.mjs")).href)) as { linkSkills(skills: string): string[] };
    for (const failure of linkSkills(join(appRoot, ".agents", "skills"))) log(`could not link a skill: ${failure}`);
  } catch (error) {
    log(`could not link the skills: ${describe(error)}`);
  }
  try {
    // macOS may first ask whether Spark Canvas may open the workspace, and waits for the answer; the server's 30
    // seconds to start begin after it.
    const asking = setTimeout(() => log(`waiting for access to ${workspace}`), 2_000);
    try { await workspaceAccess(workspace); } finally { clearTimeout(asking); }
    // The first launch starts from the bundled examples.
    if (!existsSync(workspace)) {
      mkdirSync(workspace, { recursive: true });
      cpSync(join(appRoot, "design"), join(workspace, "design"), { recursive: true });
    }
    const port = await choosePort();
    await startServer(port);
    origin = `http://127.0.0.1:${port}`;
  } catch (error) {
    log(`could not start: ${describe(error)}`);
    await failed("Spark Canvas could not start", describe(error));
    return;
  }
  log(`serving ${origin} for ${workspace}`);
  void openPending();
});
