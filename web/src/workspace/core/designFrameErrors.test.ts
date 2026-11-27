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

async function mountFrame(t: import("node:test").TestContext) {
  const { parseHTML } = await import("linkedom");
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const configurations: DesignFrameOptions[] = [];
  const guest = { postMessage: () => {} };
  Object.defineProperty(window.HTMLElement.prototype, "contentWindow", { configurable: true, get() { return this.tagName === "IFRAME" ? guest : undefined; } });
  const { act, createElement: h } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  t.after(async () => {
    delete (window.HTMLElement.prototype as unknown as { contentWindow?: unknown }).contentWindow;
    for (const key of Object.keys(globals)) { if (previous[key]) Object.defineProperty(globalThis, key, previous[key]); else Reflect.deleteProperty(globalThis, key); }
  });
  const notices: Record<string, any>[] = [];
  const dependencies: Record<string, unknown> = {
    "../core/designPreviewDependencies": { createDesignPreviewDependencySelector },
    "../core/designMediaResources": { designMediaLoadReducer, initialDesignMediaLoadState },
    "../core/designEditor": {}, "../core/designTweaks": { designBoardProps }, "../core/designErrors": { cleanDesignErrors },
    "./DesignErrors": { DesignErrorNotice: (props: Record<string, any>) => { notices.push(props); return null; } },
    "./designVendor": { designVendorScripts: [] },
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
  const noop = () => {}, reports: [string, readonly string[] | undefined][] = [], asked: string[] = [], measures: [string, Record<string, unknown>][] = [];
  const props = { id: "Home.dc.html", title: "Home page", source: "<x-dc>Home</x-dc>", files: {}, fontResources: { prepare: (files: Record<string, string>) => files, faces: () => [] }, mediaResources: {}, editing: false, onSelect: noop, onText: noop, onFrame: noop, onCanvasKey: noop, onNavigate: noop,
    onErrors: (id: string, messages: readonly string[] | undefined) => reports.push([id, messages]), onAskFix: (id: string) => asked.push(id), onMeasure: (id: string, measurement: Record<string, unknown>) => measures.push([id, measurement]) };
  const render = (patch = {}) => act(async () => root.render(h(exports.DesignFrame, { ...props, ...patch })));
  const receive = (type: string, fields = {}) => act(async () => {
    const configuration = configurations.at(-1)!, event = new window.Event("message");
    Object.defineProperties(event, { source: { value: guest }, data: { value: { type, channel: configuration.channel, editToken: configuration.editToken, boardId: configuration.boardId, ...fields } } });
    window.dispatchEvent(event);
  });
  const last = () => reports.at(-1)?.[1];

  return { render, receive, reports, asked, notices, measures, last, root, act, window, document };
}

test("a frame tells the editor its render errors, a failure to load as one message, and nothing once it is gone", async t => {
  const { render, receive, reports, asked, notices, root, act } = await mountFrame(t);
  const noop = () => {};
  const last = () => reports.at(-1)?.[1];
  await render();
  await receive("spark:design-ready");
  await receive("spark:design-errors", { errors: ["Home: x is not defined", "Home.renderVals(): boom", "Home: x is not defined"] });
  assert.deepEqual(last(), ["Home: x is not defined", "Home.renderVals(): boom"], "the host sees one cleaned list");
  assert.equal(reports.at(-1)?.[0], "Home.dc.html");
  // The runtime also keeps its banner alive with the same text; that is the list again, not a second problem.
  await receive("spark:design-error", { message: "Home: x is not defined\nHome.renderVals(): boom", error: "Home: x is not defined\nHome.renderVals(): boom" });
  assert.deepEqual(last(), ["Home: x is not defined", "Home.renderVals(): boom"]);
  const notice = notices.at(-1)!;
  assert.deepEqual([notice.title, notice.messages, notice.dismissed], ["Home page", ["Home: x is not defined", "Home.renderVals(): boom"], undefined]);
  notice.onAsk();
  assert.deepEqual(asked, ["Home.dc.html"], "the notice asks for this artboard only");
  assert.equal(notice.onDismiss, undefined, "no handler, no button");

  await receive("spark:design-errors", { errors: [] });
  await receive("spark:design-ready");
  assert.deepEqual(last(), [], "fixed artboards report an empty list");
  await receive("spark:design-error", { message: "The artboard failed" });
  assert.deepEqual(last(), ["Couldn't load this artboard: The artboard failed"], "a failure with no list is a message about loading it");
  await render({ errorsDismissed: true, onDismissErrors: noop });
  assert.equal(notices.at(-1)!.dismissed, true);

  // A new source is a new frame: the old frame's messages go before the new frame says anything.
  await render({ source: "<x-dc>Changed</x-dc>" });
  assert.equal(reports.some(([, messages], index) => messages === undefined && index > 0), true);
  await act(async () => root.unmount());
  assert.equal(reports.at(-1)?.[1], undefined, "an unmounted frame leaves no messages behind");
});

test("a frame hands the editor its measurements, matched by the request's token", async t => {
  const { render, receive, measures, root, act } = await mountFrame(t);
  await render();
  await receive("spark:design-ready");
  await receive("spark:design-measure", { token: "m1", height: 1182, content: 400, settled: true });
  await receive("spark:design-measure", { token: "m2", height: 900, settled: false });
  assert.deepEqual(JSON.parse(JSON.stringify(measures)), [["Home.dc.html", { token: "m1", height: 1182, content: 400, settled: true }], ["Home.dc.html", { token: "m2", height: 900, settled: false }]]);
  await receive("spark:design-measure", { token: "", height: 900, settled: true });
  assert.equal(measures.length, 2, "a reply outside the documented shape is ignored");
  await act(async () => root.unmount());
});
