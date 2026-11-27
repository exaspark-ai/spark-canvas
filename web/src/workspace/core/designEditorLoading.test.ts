import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import type { SparkDesignCanvasDocument } from "@spark-canvas/contracts";

const copy: SparkDesignCanvasDocument = { revision: "copy", manifest: { v: 3, title: "Synthetic", pages: [{ id: "page", name: "Page" }], boards: { "Main.dc.html": { x: 0, y: 0, w: 400, h: 600 } }, order: ["Main.dc.html"], notes: {} }, files: { "Main.dc.html": "<x-dc>Copy</x-dc>" } };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

test("the editor shows its copy without writing, then reads an update received during opening", async t => {
  const { parseHTML } = await import("linkedom");
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  const { act, createElement: h, Fragment } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const storageReads: string[] = [], storageWrites: string[] = [];
  const storage = { getItem: (key: string) => { storageReads.push(key); return null; }, setItem(key: string) { storageWrites.push(key); }, removeItem() {} };
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  Object.assign(window, { innerWidth: 1200, innerHeight: 800, localStorage: { ...storage, getItem: () => "en" }, sessionStorage: storage,
    matchMedia: () => ({ matches: false }), requestAnimationFrame: (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; }, cancelAnimationFrame: (id: number) => frames.delete(id) });
  Object.defineProperty(document, "fonts", { value: { addEventListener() {}, removeEventListener() {}, check: () => true } });
  Object.defineProperties(window.HTMLElement.prototype, {
    clientWidth: { configurable: true, get: () => 1000 }, clientHeight: { configurable: true, get: () => 800 },
    offsetHeight: { configurable: true, get() { return this.classList.contains("spark-dc-toolbar-row") ? 88 : 0; } },
  });
  const ResizeObserver = class { observe() {} disconnect() {} };
  const globals = { window, document, HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
    IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver, sessionStorage: storage, location: { origin: "http://127.0.0.1:4317" },
    getComputedStyle: () => ({ fontFamily: "sans-serif" }) };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    await act(async () => root.unmount());
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]); else Reflect.deleteProperty(globalThis, key);
    }
  });
  const first = deferred<SparkDesignCanvasDocument>(), second = deferred<SparkDesignCanvasDocument>();
  const reads = [first.promise, second.promise];
  let readCount = 0, writes = 0, systemOpens = 0, recoveryReads = 0, recoveryWrites = 0;
  let revision: string | undefined;
  const savedCopies: SparkDesignCanvasDocument[] = [];
  const text = (_zh: string, en: string) => en;
  const empty = () => null;
  const mocks: Record<string, unknown> = {
    "../../locale": { useLocale: () => ({ text }) },
    "../../lib/spark": { SPARK_API: "", jsonRequest: () => { const read = reads[readCount++]; assert.ok(read, "only the opening and queued refresh are read"); return read; }, jsonMutation: () => { writes++; throw new Error("No writes expected"); } },
    "./useDesignProjection": { useDesignProjection: () => ({ projection: revision ? { canvas: { revision }, session: {} } : undefined }) },
    "./designDraftStorage": { readDesignCanvasCopy: async () => { recoveryReads++; return copy; }, readDesignEditorDraft: async () => { recoveryReads++; return undefined; },
      writeDesignCanvasCopy: async (_id: string, document: SparkDesignCanvasDocument) => { savedCopies.push(document); }, writeDesignEditorDraft: async () => { recoveryWrites++; }, removeDesignEditorDraft: async () => { recoveryWrites++; } },
    "./useDesignErrors": { useDesignErrors: () => ({ summary: { total: 0, entries: [] }, isDismissed: () => false }) },
    "./useDesignViewContext": { useDesignViewContext() {} },
    "./useDesignFind": { useDesignFind: () => ({ state: { open: false } }) },
    "./useDesignFrameAdmission": { useDesignFrameAdmission: () => new Set<string>() },
    "./designNoteMeasurement": { createDesignNoteMeasurement: () => ({ clear() {}, measure() {} }) },
    "./designVendor": { designVendorScripts: [] }, "./designRuntime": {}, "./designMediaExports": {}, "./designPdfExports": {}, "./designEditorExports": {},
    "./DesignArtboard": { DesignArtboard: (props: { source: string }) => h("div", { "data-preview": true }, props.source), DesignFrame: empty },
    "./DesignTooltip": { DesignTooltip: ({ children }: { children: unknown }) => h(Fragment, null, children as never) },
    "./DesignSceneGroup": { DesignSceneGroup: empty }, "./DesignSceneMinimap": { DesignSceneMinimap: empty },
    "./DesignSceneMedia": { DesignSceneMediaCard: empty, DesignSceneConnections: empty },
    "./DesignSelectionToolbar": { DesignSelectionToolbar: empty }, "./DesignInspector": { DesignInspector: (props: any) => h("div", null,
      h("button", { "data-edit-preview": true, onClick: () => { props.onSource("Main.dc.html", "<x-dc>Temporary edit</x-dc>"); props.onBoard("Main.dc.html", { background: "#ff0000" }); } }, "Edit preview"),
      h("pre", { "data-preview-document": true }, JSON.stringify(props.document))) },
    "./DesignMediaControls": { DesignMediaControls: empty }, "./DesignFindBar": { DesignFindBar: empty },
    "./DesignPageThemeControl": { DesignPageThemeControl: empty }, "./DesignErrors": { DesignErrorPill: empty, DesignErrorPopover: empty },
    "../components/CreativeGenerationForm": { GenerationPopover: empty }, "../components/CreativeMediaInspector": {},
  };
  const source = ts.transpileModule(readFileSync(new URL("../design/DesignEditor.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const nativeRequire = createRequire(new URL("../design/DesignEditor.tsx", import.meta.url)), exports: Record<string, any> = {};
  const { LocaleProvider } = nativeRequire("../../locale");
  runInNewContext(source, { exports, ...globals, crypto: globalThis.crypto, URL, AbortController, performance, Blob, navigator: {},
    require(name: string) { if (name.endsWith(".css")) return {}; return Object.hasOwn(mocks, name) ? mocks[name] : nativeRequire(name); } });
  const props = { projectId: "synthetic", workspace: { state: { gateway: { phase: "online" } } }, onDesignSystems: () => { systemOpens++; } };
  const render = (extra: { readOnly?: boolean; interactionsBlocked?: boolean; persistence?: "auto" | "memory"; key?: string } = {}) => act(async () => root.render(h(LocaleProvider, { children: h(exports.DesignEditor, { ...props, ...extra }) })));
  await render();
  assert.equal(readCount, 1);
  assert.ok(document.body.textContent.includes("Not synced yet"));
  assert.ok(document.body.textContent.includes("<x-dc>Copy</x-dc>"));
  const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  assert.equal(button("Text").disabled, true, "cached source cannot be edited");
  assert.ok(document.querySelector(".spark-dc-dock")?.parentElement === document.querySelector(".spark-dc-stage"), "the drawing tools float in a dock on the canvas");
  assert.ok(document.querySelector(".spark-dc-page-group")?.parentElement === document.querySelector(".spark-dc-toolbar-row"), "the page sits at the top left");
  assert.ok(document.querySelector(".spark-dc-view-tools")?.parentElement === document.querySelector(".spark-dc-toolbar-row"), "the view tools sit at the top right");
  assert.equal(document.querySelector<HTMLElement>(".spark-design-editor")?.style.getPropertyValue("--spark-dc-bar"), "88px");
  revision = "newest";
  await render();
  assert.equal(readCount, 1, "an update received during the opening read waits for it");
  const initial = { ...copy, revision: "first", files: { "Main.dc.html": "<x-dc>First read</x-dc>" } };
  await act(async () => first.resolve(initial));
  assert.equal(readCount, 2, "the revision is reconsidered when opening finishes");
  assert.equal(button("Text").disabled, false);
  assert.ok(!document.body.textContent.includes("Loading…"), "a background refresh keeps the loaded canvas quiet");
  const latest = { ...copy, revision: "newest", files: { "Main.dc.html": "<x-dc>Latest read</x-dc>" } };
  await act(async () => second.resolve(latest));
  assert.ok(document.body.textContent.includes("<x-dc>Latest read</x-dc>"));
  assert.deepEqual(savedCopies.map(value => value.revision), ["first", "newest"]);
  await act(async () => button("Choose page").click());
  const systems = [...document.querySelectorAll<HTMLButtonElement>("button")].find(control => control.textContent === "Design system")!;
  await act(async () => systems.click());
  assert.equal(systemOpens, 1);
  assert.equal(writes, 0, "neither showing a copy nor navigating writes design files");

  // A repository preview is source-read-only, but its viewport remains usable.
  await render({ readOnly: true });
  const stage = document.querySelector<HTMLElement>(".spark-dc-stage")!;
  const world = document.querySelector<HTMLElement>(".spark-dc-world")!;
  Object.defineProperty(stage, "getBoundingClientRect", { value: () => ({ left: 0, top: 0, width: 1000, height: 800 }) });
  Object.assign(stage, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => true });
  Object.defineProperty(document, "activeElement", { configurable: true, get: () => document.querySelector(".spark-dc-stage") });
  const emit = (target: EventTarget, type: string, fields: Record<string, unknown>) => {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, fields); target.dispatchEvent(event); return event;
  };
  const flushFrames = () => act(async () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback(performance.now())); });
  const wheel = (fields: Record<string, unknown> = {}) => emit(stage, "wheel", { deltaX: 0, deltaY: 90, deltaMode: 0, clientX: 300, clientY: 300, ...fields });
  assert.equal(button("Text").disabled, true);
  assert.equal(button("Hand").disabled, false);
  const initialView = world.style.transform;
  await act(async () => wheel()); await flushFrames();
  assert.notEqual(world.style.transform, initialView, "a normal wheel pans a source-read-only preview");
  const panned = world.style.transform;
  await act(async () => wheel({ ctrlKey: true, deltaY: -80 })); await flushFrames();
  assert.notEqual(world.style.transform, panned, "trackpad pinch / Ctrl+wheel zooms the preview");
  const zoomed = world.style.transform;
  await act(async () => emit(window, "keydown", { key: "+", code: "Equal", ctrlKey: true }));
  assert.notEqual(world.style.transform, zoomed, "the zoom shortcut remains active");
  const pointer = (type: string, x: number, y: number, id = 1) => emit(stage, type, { pointerId: id, pointerType: id === 1 ? "mouse" : "touch", button: 0, clientX: x, clientY: y });
  const beforeDrag = world.style.transform;
  await act(async () => pointer("pointerdown", 100, 100));
  await act(async () => pointer("pointermove", 160, 140));
  await act(async () => pointer("pointerup", 160, 140));
  assert.notEqual(world.style.transform, beforeDrag, "dragging pans without moving source objects");
  const beforePinch = world.style.transform;
  await act(async () => { pointer("pointerdown", 100, 100, 2); pointer("pointerdown", 200, 100, 3); });
  await act(async () => pointer("pointermove", 300, 100, 3));
  await act(async () => { pointer("pointerup", 100, 100, 2); pointer("pointerup", 300, 100, 3); });
  assert.notEqual(world.style.transform, beforePinch, "two-finger pinch remains available");
  await act(async () => emit(window, "keydown", { key: "t", code: "KeyT" }));
  assert.equal(stage.dataset.tool, "hand", "editing shortcuts cannot enable a source tool");
  await render({ readOnly: true, interactionsBlocked: true });
  const beforeModal = world.style.transform;
  await act(async () => wheel({ ctrlKey: true })); await flushFrames();
  assert.equal(world.style.transform, beforeModal, "an actual modal still blocks the viewport");
  assert.ok(document.body.textContent.includes("Saved"));
  assert.equal(writes, 0, "pan, pinch, wheel and shortcuts never save the source");

  const beforeMemory = { reads: recoveryReads, writes: recoveryWrites, copies: savedCopies.length, storageReads: storageReads.length, storageWrites: storageWrites.length };
  reads.push(Promise.resolve(latest));
  await render({ key: "temporary-preview", persistence: "memory" });
  assert.equal(readCount, 3, "opening a temporary preview reads the repository source");
  assert.equal(button("Text").disabled, false);
  assert.equal(recoveryReads, beforeMemory.reads, "temporary previews do not restore cached design copies or drafts");
  await act(async () => button("Toggle inspector").click());
  await act(async () => document.querySelector<HTMLButtonElement>("[data-edit-preview]")!.click());
  const edited = () => JSON.parse(document.querySelector("[data-preview-document]")!.textContent!);
  assert.equal(edited().files["Main.dc.html"], "<x-dc>Temporary edit</x-dc>");
  assert.equal(edited().manifest.boards["Main.dc.html"].background, "#ff0000");
  assert.ok(document.body.textContent.includes("Temporary changes · Not saved"));
  await act(async () => emit(window, "keydown", { key: "s", code: "KeyS", ctrlKey: true }));
  await act(async () => new Promise(resolve => setTimeout(resolve, 900)));
  assert.equal(writes, 0, "neither autosave nor Cmd/Ctrl+S writes temporary edits remotely");
  assert.equal(recoveryWrites, beforeMemory.writes, "temporary edits are not persisted as recovery drafts");
  assert.equal(savedCopies.length, beforeMemory.copies, "temporary documents are not written to browser source cache");
  assert.deepEqual(storageReads.slice(beforeMemory.storageReads).filter(key => key.includes("code-drafts")), []);
  assert.deepEqual(storageWrites.slice(beforeMemory.storageWrites).filter(key => key.includes("code-drafts")), []);
  revision = "new-upstream-commit";
  await render({ key: "temporary-preview", persistence: "memory" });
  assert.equal(readCount, 3, "background upstream updates cannot replace temporary edits");
  assert.equal(edited().files["Main.dc.html"], "<x-dc>Temporary edit</x-dc>");
  const reopened = { ...latest, revision: "reopened-latest", files: { "Main.dc.html": "<x-dc>Newest repository content</x-dc>" } };
  reads.push(Promise.resolve(reopened));
  await render({ key: "reopened-preview", persistence: "memory" });
  assert.equal(readCount, 4);
  assert.ok(document.body.textContent.includes("<x-dc>Newest repository content</x-dc>"));
  assert.ok(!document.body.textContent.includes("<x-dc>Temporary edit</x-dc>"));
  assert.equal(recoveryWrites, beforeMemory.writes, "unmount does not persist temporary design edits either");
});
