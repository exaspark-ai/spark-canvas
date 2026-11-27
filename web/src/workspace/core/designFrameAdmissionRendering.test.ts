import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { createDesignPreviewDependencySelector } from "./designPreviewDependencies";
import { createDesignFrameMountSelector } from "./designFrameMounts";
import { designFrameBudget } from "./designFrameBudget";
import { createDesignFrameAdmission } from "./designFrameAdmission";
import { designSceneIntersectsViewport } from "./designSceneViewport";
import { designMediaLoadReducer, initialDesignMediaLoadState } from "./designMediaResources";
import { designBoardProps } from "./designTweaks";
import { cleanDesignErrors } from "./designErrors";

test("real artboards fill a 38-board overview one idle frame at a time, pause for gestures and display queue or capacity states", async (t) => {
  const { parseHTML } = await import("linkedom");
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const messages: { boardId: string; command: string; editing?: boolean; scale?: number }[] = [];
  const guest = { postMessage: (message: typeof messages[number]) => messages.push(message) };
  Object.defineProperty(window.HTMLElement.prototype, "contentWindow", { configurable: true, get() { return this.tagName === "IFRAME" ? guest : undefined; } });
  const { act, createElement: h, Fragment, StrictMode } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    if (document.getElementById("root")?.hasChildNodes()) await act(async () => root.unmount());
    delete (window.HTMLElement.prototype as unknown as { contentWindow?: unknown }).contentWindow;
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const text = (_zh: string, en: string) => en;
  let constructions = 0;
  const dependencies: Record<string, unknown> = {
    "../core/designPreviewDependencies": { createDesignPreviewDependencySelector },
    "../core/designMediaResources": { designMediaLoadReducer, initialDesignMediaLoadState },
    "../core/designEditor": {}, "../core/designTweaks": { designBoardProps }, "../core/designErrors": { cleanDesignErrors }, "./DesignErrors": { DesignErrorNotice: () => null },
    "./designVendor": { designVendorScripts: [] },
    "./designRuntime": { createDesignFrameHtml: () => { constructions++; return "<html><body>Preview</body></html>"; }, decodeDesignFrameMessage: () => undefined },
    "./designMedia": { getDesignMediaReferences: () => [], getDesignLocalMediaReferences: () => [] },
    "../../locale": { useLocale: () => ({ text }) },
    "../../lib/spark": {},
  };
  // Render the actual memoized artboard and frame components. Only guest HTML
  // construction is replaced; real effects publish to observable frame windows.
  const source = ts.transpileModule(readFileSync(new URL("../design/DesignArtboard.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const nativeRequire = createRequire(import.meta.url), exports: Record<string, any> = {};
  runInNewContext(source, { exports, window, document, crypto: globalThis.crypto, AbortController, require(name: string) {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (["react", "react/jsx-runtime", "@tabler/icons-react"].includes(name)) return nativeRequire(name);
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  const frames = new Map<number, FrameRequestCallback>(), idle = new Map<number, () => void>();
  let token = 0;
  window.requestAnimationFrame = callback => { frames.set(++token, callback); return token; };
  window.cancelAnimationFrame = id => { frames.delete(id); };
  window.requestIdleCallback = callback => { idle.set(++token, callback as () => void); return token; };
  window.cancelIdleCallback = id => { idle.delete(id); };
  const hookSource = ts.transpileModule(readFileSync(new URL("../design/useDesignFrameAdmission.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const hooks: Record<string, any> = {};
  runInNewContext(hookSource, { exports: hooks, window, require(name: string) {
    if (name === "react") return nativeRequire(name);
    if (name === "../core/designFrameAdmission") return { createDesignFrameAdmission };
    throw new Error(`Unexpected hook dependency: ${name}`);
  } });
  const ids = Array.from({ length: 43 }, (_, i) => `${i}.dc.html`);
  const files = Object.fromEntries(ids.map(id => [id, "<x-dc>Preview</x-dc>"]));
  const bounds = Object.fromEntries(ids.map((id, index) => [id, { x: index % 10 * 100, y: Math.floor(index / 10) * 100, w: 80, h: 80, title: id }]));
  const noop = () => {}, fontResources = { prepare: (files: Record<string, string>) => files, faces: () => [], localFaces: () => [] }, mediaResources = {};
  const props = Object.fromEntries(ids.map(id => [id, { id, board: bounds[id], source: files[id], files, fontResources, mediaResources, scale: 1, guides: false, dragging: false, editing: false, selected: false, playing: false, onSelect: noop, onText: noop, onNavigate: noop, onFrame: noop, onCanvasKey: noop, onLoad: noop, onPlay: noop, onMenu: noop, onPointerDown: noop, onRename: noop }]));
  const viewport = { width: 1000, height: 500 }, camera = { x: 0, y: 0, scale: 1 }, select = createDesignFrameMountSelector();
  function Gallery({ target, moving, scope, order }: { target: Set<string>; moving: boolean; scope: string; order: string[] }) {
    const mounted = hooks.useDesignFrameAdmission(target, moving, scope) as Set<string>;
    return h(Fragment, null, order.filter(id => designSceneIntersectsViewport(bounds[id], camera, viewport) || mounted.has(id))
      .map(id => h(exports.DesignArtboard, { ...props[id], key: id, mounted: mounted.has(id), queued: target.has(id) && !mounted.has(id) })));
  }
  const render = async (order: string[], moving = false, scope = "first") => {
    const input = { scope, ids: order, boards: bounds, camera, viewport, selected: [], playing: [], coarse: false, screenWidth: 1440 };
    const target = select({ ...input, page: scope, limit: designFrameBudget(input) }, moving);
    await act(async () => root.render(h(StrictMode, null, h(Gallery, { target, moving, scope, order }))));
  };
  const tick = async () => {
    assert.equal(frames.size, 1, "only one frame opportunity is pending");
    const [id, callback] = [...frames][0];
    frames.delete(id);
    await act(async () => callback(0));
    assert.equal(idle.size, 1);
    const [idleId, work] = [...idle][0];
    idle.delete(idleId);
    await act(async () => work());
  };
  const overview = ids.slice(0, 38);
  await render(overview);
  assert.equal(document.querySelectorAll("iframe").length, 0, "StrictMode mounts do not eagerly construct guests");
  assert.equal(document.querySelectorAll('.spark-dc-board-placeholder[aria-busy="true"]').length, 38);
  assert.ok(document.body.textContent.includes("Preparing preview…"));
  for (let i = 1; i <= 3; i++) { await tick(); assert.equal(document.querySelectorAll("iframe").length, i); }
  const firstFrame = document.querySelector('iframe[title="0.dc.html"]');
  assert.ok(firstFrame);
  await render(overview, true);
  assert.equal(frames.size, 0);
  assert.equal(idle.size, 0);
  assert.equal(document.querySelectorAll("iframe").length, 3);
  await render(overview);
  for (let i = 4; i <= 38; i++) { await tick(); assert.equal(document.querySelectorAll("iframe").length, i); }
  assert.equal(frames.size, 0);
  assert.equal(document.querySelectorAll('.spark-dc-board-placeholder[aria-busy="true"]').length, 0);
  assert.ok(document.querySelector('iframe[title="0.dc.html"]') === firstFrame, "admissions preserve already-live guest identity");
  await render(ids, false, "second");
  assert.equal(document.querySelectorAll("iframe").length, 0, "page changes release old guests before admitting new ones");
  assert.equal(document.querySelectorAll('.spark-dc-board-placeholder[aria-busy="true"]').length, 40);
  assert.equal([...document.querySelectorAll('.spark-dc-board-placeholder button')].filter(node => node.textContent === "Click to load artboard").length, 3);
  for (let i = 1; i <= 40; i++) { await tick(); assert.equal(document.querySelectorAll("iframe").length, i); }
  assert.equal(frames.size, 0);
  assert.equal(idle.size, 0);
  await act(async () => root.unmount());
  assert.equal(frames.size, 0);
});

test("page theme changes reach live artboards without rebuilding their guests or replacing authored props", async (t) => {
  const { parseHTML } = await import("linkedom");
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  type Message = { boardId: string; channel: string; command: string; previewTheme?: string; designSystemCss?: string; props?: Record<string, unknown> };
  type Guest = { messages: Message[]; postMessage: (message: Message) => void };
  const guests = new WeakMap<object, Guest>();
  Object.defineProperty(window.HTMLElement.prototype, "contentWindow", { configurable: true, get() {
    if (this.tagName !== "IFRAME") return undefined;
    let guest = guests.get(this);
    if (!guest) {
      const messages: Message[] = [];
      guest = { messages, postMessage: message => messages.push(message) };
      guests.set(this, guest);
    }
    return guest;
  } });
  const { act, createElement: h, Fragment } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    await act(async () => root.unmount());
    delete (window.HTMLElement.prototype as unknown as { contentWindow?: unknown }).contentWindow;
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  type Construction = { boardId: string; channel: string; previewTheme?: string; designSystemCss?: string; props?: Record<string, unknown> };
  const constructions: Construction[] = [], registrations: { id: string; channel?: string }[] = [];
  const text = (_zh: string, en: string) => en;
  const dependencies: Record<string, unknown> = {
    "../core/designPreviewDependencies": { createDesignPreviewDependencySelector },
    "../core/designMediaResources": { designMediaLoadReducer, initialDesignMediaLoadState },
    "../core/designEditor": {}, "../core/designTweaks": { designBoardProps }, "../core/designErrors": { cleanDesignErrors }, "./DesignErrors": { DesignErrorNotice: () => null },
    "./designVendor": { designVendorScripts: [] },
    "./designRuntime": {
      createDesignFrameHtml: (_source: string, options: Construction) => {
        constructions.push(options);
        return `<html><body>Guest ${constructions.length}</body></html>`;
      },
      decodeDesignFrameMessage: (event: MessageEvent, guest: unknown, channel: string, boardId: string) =>
        event.source === guest && event.data.channel === channel && event.data.boardId === boardId ? event.data : undefined,
    },
    "./designMedia": { getDesignMediaReferences: () => [], getDesignLocalMediaReferences: () => [] },
    "../../locale": { useLocale: () => ({ text }) },
    "../../lib/spark": {},
  };
  const source = ts.transpileModule(readFileSync(new URL("../design/DesignArtboard.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const nativeRequire = createRequire(import.meta.url), exports: Record<string, any> = {};
  runInNewContext(source, { exports, window, document, crypto: globalThis.crypto, AbortController, require(name: string) {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (["react", "react/jsx-runtime", "@tabler/icons-react"].includes(name)) return nativeRequire(name);
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  const authoredProps = Object.freeze({ theme: "dark", label: "Authored title", count: 3 });
  const files = { "First.dc.html": "<x-dc>First</x-dc>", "Later.dc.html": "<x-dc>Later</x-dc>" };
  const noop = () => {}, fontResources = { prepare: (files: Record<string, string>) => files, faces: () => [], localFaces: () => [] }, mediaResources = {};
  const common = { files, fontResources, mediaResources, scale: 1, guides: false, dragging: false, editing: false, selected: false, playing: true, mounted: true,
    onSelect: noop, onText: noop, onNavigate: noop, onFrame: (id: string, handle?: { channel: string }) => registrations.push({ id, channel: handle?.channel }),
    onCanvasKey: noop, onLoad: noop, onPlay: noop, onMenu: noop, onPointerDown: noop, onRename: noop };
  const boards = Object.fromEntries(Object.keys(files).map(id => [id, { x: 0, y: 0, w: 320, h: 240, title: id, props: authoredProps }]));
  const render = async (previewTheme: "light" | "dark" | undefined, designSystemCss: string, includeLater = false) => {
    const children = Object.entries(files).filter(([id]) => id === "First.dc.html" || includeLater)
      .map(([id, source]) => h(exports.DesignArtboard, { ...common, key: id, id, source, board: boards[id], previewTheme, designSystemCss }));
    await act(async () => root.render(h(Fragment, null, children)));
  };
  await render(undefined, ":root{--surface:#111}");
  const first = document.querySelector('iframe[title="First.dc.html"]')!;
  const guest = guests.get(first)!;
  const initialSource = first.getAttribute("srcDoc"), initialChannel = constructions[0].channel;
  assert.ok(initialSource);
  assert.equal(constructions[0].props, authoredProps);
  const ready = new window.Event("message");
  Object.assign(ready, { source: guest, data: { type: "spark:design-ready", channel: initialChannel, boardId: "First.dc.html" } });
  await act(async () => { window.dispatchEvent(ready); });
  assert.equal(registrations.at(-1)?.channel, initialChannel);
  const registrationCount = registrations.length;
  const assertLiveTheme = (previewTheme: string | undefined, css: string) => {
    assert.equal(document.querySelector('iframe[title="First.dc.html"]'), first, "the interactive guest stays mounted");
    assert.equal(first.getAttribute("srcDoc"), initialSource, "changing preview appearance does not navigate srcDoc");
    assert.equal(constructions.length, 1, "guest HTML is not reconstructed for theme or token changes");
    assert.equal(registrations.length, registrationCount, "the frame channel remains registered");
    const theme = guest.messages.filter(message => message.command === "theme").at(-1)!;
    assert.equal(theme.previewTheme, previewTheme);
    assert.equal(theme.designSystemCss, css);
    assert.equal(theme.channel, initialChannel);
    assert.equal(guest.messages.filter(message => message.command === "props").at(-1)?.props, authoredProps);
  };
  await render("light", ":root{--surface:#fff}");
  assertLiveTheme("light", ":root{--surface:#fff}");
  await render("light", ":root{--surface:#fafafa}");
  assertLiveTheme("light", ":root{--surface:#fafafa}");
  await render("dark", ":root{--surface:#181818}");
  assertLiveTheme("dark", ":root{--surface:#181818}");
  await render(undefined, "");
  assertLiveTheme(undefined, "");

  await render("light", ":root{--surface:#fff}", true);
  assert.equal(constructions.length, 2);
  assert.equal(constructions[1].boardId, "Later.dc.html");
  assert.equal(constructions[1].previewTheme, "light", "a newly admitted artboard starts in the current mode");
  assert.equal(constructions[1].designSystemCss, ":root{--surface:#fff}");
  assert.equal(constructions[1].props, authoredProps);
  const later = document.querySelector('iframe[title="Later.dc.html"]')!, laterGuest = guests.get(later)!;
  await render("dark", ":root{--surface:#181818}", true);
  guest.messages.length = 0; laterGuest.messages.length = 0;
  await act(async () => { first.dispatchEvent(new window.Event("load")); later.dispatchEvent(new window.Event("load")); });
  for (const current of [guest, laterGuest]) {
    assert.equal(current.messages.find(message => message.command === "theme")?.previewTheme, "dark", "load uses the latest preview mode");
    assert.equal(current.messages.find(message => message.command === "theme")?.designSystemCss, ":root{--surface:#181818}");
    assert.equal(current.messages.find(message => message.command === "props")?.props, authoredProps);
  }
  assert.equal(constructions.length, 2);
  assert.equal(first.getAttribute("srcDoc"), initialSource);
  assert.deepEqual(authoredProps, { theme: "dark", label: "Authored title", count: 3 });
});
