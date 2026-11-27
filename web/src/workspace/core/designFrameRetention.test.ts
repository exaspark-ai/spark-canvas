import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { createDesignPreviewDependencySelector } from "./designPreviewDependencies";
import { createDesignFrameMountSelector } from "./designFrameMounts";
import { designSceneIntersectsViewport } from "./designSceneViewport";
import { designMediaLoadReducer, initialDesignMediaLoadState } from "./designMediaResources";
import { designBoardProps } from "./designTweaks";
import { cleanDesignErrors } from "./designErrors";

test("short viewport round trips preserve real iframe nodes, while LRU pressure and page changes reclaim them", async (t) => {
  const { parseHTML } = await import("linkedom");
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const messages: { boardId: string; command: string; editing?: boolean; scale?: number }[] = [];
  const guest = { postMessage: (message: typeof messages[number]) => messages.push(message) };
  Object.defineProperty(window.HTMLElement.prototype, "contentWindow", { configurable: true, get() { return this.tagName === "IFRAME" ? guest : undefined; } });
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
  const ids = ["A.dc.html", "B.dc.html", "C.dc.html", "D.dc.html"];
  const files = Object.fromEntries(ids.map(id => [id, "<x-dc>Preview</x-dc>"]));
  const bounds = Object.fromEntries(ids.map((id, index) => [id, { x: index * 1000, y: 0, w: 300, h: 300, title: id }]));
  const noop = () => {}, fontResources = { prepare: (files: Record<string, string>) => files }, mediaResources = {};
  const props = Object.fromEntries(ids.map(id => [id, { id, board: bounds[id], source: files[id], files, fontResources, mediaResources, scale: 1, guides: false, dragging: false, editing: false, selected: false, playing: false, onSelect: noop, onText: noop, onNavigate: noop, onFrame: noop, onCanvasKey: noop, onLoad: noop, onPlay: noop, onMenu: noop, onPointerDown: noop, onRename: noop }]));
  const viewport = { width: 400, height: 400 }, select = createDesignFrameMountSelector();
  const render = async (x: number, page = "first", order = ids) => {
    const camera = { x, y: 0, scale: 1 };
    const mounted = select({ page, ids: order, boards: bounds, camera, viewport, selected: [], playing: [], limit: 2 }, false);
    // Match the editor's visibility boundary: retained frames must still appear
    // in the rendered board list, even beyond its normal overscan.
    const visibleIds = order.filter(id => designSceneIntersectsViewport(bounds[id], camera, viewport) || mounted.has(id));
    await act(async () => root.render(h(Fragment, null, visibleIds.map(id => h(exports.DesignArtboard, { ...props[id], key: id, mounted: mounted.has(id) })))));
    assert.ok(document.querySelectorAll("iframe").length <= 2);
  };
  const frame = (id: string) => document.querySelector(`iframe[title="${id}.dc.html"]`);
  await render(0);
  const originalA = frame("A");
  assert.ok(originalA);
  assert.equal(constructions, 1);
  for (let visit = 0; visit < 5; visit++) {
    await render(650); // A has left the viewport and the 200 px preload margin.
    assert.ok(frame("A") === originalA);
    await render(0);
    assert.ok(frame("A") === originalA);
  }
  assert.equal(constructions, 1, "crossing the boundary must not rebuild the guest document");
  await render(-1000);
  const originalB = frame("B");
  assert.equal(constructions, 2);
  await render(0);
  await render(-2000);
  assert.equal(frame("B"), null, "least recently visited B is reclaimed at the fixed two-frame budget");
  assert.ok(frame("A") === originalA);
  assert.equal(constructions, 3);
  await render(0, "first", [...ids].reverse());
  assert.ok(frame("A") === originalA, "reordered ids on the same page retain guest identity");
  await render(-1000);
  assert.ok(frame("B") !== originalB, "an evicted guest is rebuilt when revisited");
  assert.equal(constructions, 4);
  await render(-3000, "second");
  assert.equal(frame("A"), null);
  assert.equal(frame("B"), null);
  assert.equal(document.querySelectorAll("iframe").length, 1, "switching pages reclaims the old page's guests");
});
