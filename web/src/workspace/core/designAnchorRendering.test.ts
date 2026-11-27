import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { createDesignPreviewDependencySelector } from "./designPreviewDependencies";
import { designMediaLoadReducer, initialDesignMediaLoadState } from "./designMediaResources";
import { decodeDesignFrameMessage, type DesignFrameOptions } from "../design/designRuntime";
import { designBoardProps } from "./designTweaks";
import { cleanDesignErrors } from "./designErrors";

test("real frame effects deliver anchors before/after ready, retain fragments and reject replaced-frame readiness", async t => {
  const { parseHTML } = await import("linkedom");
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const messages: Record<string, any>[] = [], configurations: DesignFrameOptions[] = [];
  const guest = { postMessage: (message: Record<string, any>) => messages.push(message) };
  Object.defineProperty(window.HTMLElement.prototype, "contentWindow", { configurable: true, get() { return this.tagName === "IFRAME" ? guest : undefined; } });
  const { act, createElement: h } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    await act(async () => root.unmount());
    delete (window.HTMLElement.prototype as unknown as { contentWindow?: unknown }).contentWindow;
    for (const key of Object.keys(globals)) { if (previous[key]) Object.defineProperty(globalThis, key, previous[key]); else Reflect.deleteProperty(globalThis, key); }
  });
  const dependencies: Record<string, unknown> = {
    "../core/designPreviewDependencies": { createDesignPreviewDependencySelector },
    "../core/designMediaResources": { designMediaLoadReducer, initialDesignMediaLoadState },
    "../core/designEditor": {}, "../core/designTweaks": { designBoardProps }, "../core/designErrors": { cleanDesignErrors }, "./DesignErrors": { DesignErrorNotice: () => null }, "./designVendor": { designVendorScripts: [] },
    "./designRuntime": { decodeDesignFrameMessage, createDesignFrameHtml: (_source: string, options: DesignFrameOptions) => { configurations.push(options); return "<html><body>Preview</body></html>"; } },
    "./designMedia": { getDesignMediaReferences: () => [], getDesignLocalMediaReferences: () => [] },
    "../../locale": { useLocale: () => ({ text: (_zh: string, en: string) => en }) }, "../../lib/spark": {},
  };
  const source = ts.transpileModule(readFileSync(new URL("../design/DesignArtboard.tsx", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const nativeRequire = createRequire(import.meta.url), exports: Record<string, any> = {};
  runInNewContext(source, { exports, window, document, crypto: globalThis.crypto, AbortController, require(name: string) {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    if (["react", "react/jsx-runtime", "@tabler/icons-react"].includes(name)) return nativeRequire(name);
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  const noop = () => {}, navigations: string[] = [], anchors: unknown[] = [];
  const props = { id: "Home.dc.html", source: "<x-dc>Home</x-dc>", files: {}, fontResources: { prepare: (files: Record<string, string>) => files, faces: () => [] }, mediaResources: {}, editing: false, onSelect: noop, onText: noop, onFrame: noop, onCanvasKey: noop, onNavigate: (_id: string, target: string) => navigations.push(target), onAnchor: (...values: unknown[]) => anchors.push(values), anchorRequest: { fragment: "features" } };
  const render = (patch = {}) => act(async () => root.render(h(exports.DesignFrame, { ...props, ...patch })));
  const receive = (type: string, fields = {}, configuration = configurations.at(-1)!) => act(async () => {
    const event = new window.Event("message");
    Object.defineProperties(event, { source: { value: guest }, data: { value: { type, channel: configuration.channel, editToken: configuration.editToken, boardId: configuration.boardId, ...fields } } });
    window.dispatchEvent(event);
  });
  const requests = () => messages.filter(message => message.command === "anchor");

  await render();
  assert.equal(requests().length, 0);
  await receive("spark:design-ready");
  assert.deepEqual(requests().map(message => message.fragment), ["features"]);
  await render();
  await receive("spark:design-ready");
  assert.equal(requests().length, 1, "ordinary ready/render must not repeat a consumed request");
  const nextRequest = { fragment: "plans" };
  await render({ anchorRequest: nextRequest });
  assert.deepEqual(requests().map(message => message.fragment), ["features", "plans"], "an already-ready destination must receive the next request immediately");
  await receive("spark:design-navigate", { file: "Other.dc.html", href: "Other.dc.html#pricing", fragment: "pricing" });
  assert.deepEqual(navigations, ["Other.dc.html#pricing"]);
  await receive("spark:design-anchor", { fragment: "plans", rect: { x: 0, y: 9000, w: 1440, h: 500 } });
  assert.deepEqual(anchors, [["Home.dc.html", "plans", { x: 0, y: 9000, w: 1440, h: 500 }, undefined]]);
  await receive("spark:design-anchor", { fragment: "missing", error: "The linked section is not available." });
  assert.deepEqual(anchors.at(-1), ["Home.dc.html", "missing", undefined, "The linked section is not available."]);

  const oldConfiguration = configurations.at(-1)!;
  const replaced = { source: "<x-dc>New Home</x-dc>", anchorRequest: nextRequest };
  await render(replaced);
  await receive("spark:design-ready", {}, oldConfiguration);
  assert.equal(requests().length, 2);
  await receive("spark:design-ready");
  assert.equal(requests().length, 3);
  assert.notEqual(requests().at(-1)?.channel, oldConfiguration.channel);
  await render({ ...replaced, scrollAnchors: true });
  assert.equal(configurations.at(-1)?.scrollAnchors, true);
  assert.equal(requests().length, 3);
  await receive("spark:design-ready");
  assert.equal(requests().length, 4);
  assert.equal(document.querySelector("iframe")?.getAttribute("sandbox"), "allow-scripts allow-modals");
});
