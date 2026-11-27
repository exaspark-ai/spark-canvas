import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { createDesignPreviewDependencySelector } from "./designPreviewDependencies";
import { designMediaLoadReducer, initialDesignMediaLoadState } from "./designMediaResources";
import { designBoardProps } from "./designTweaks";
import { cleanDesignErrors } from "./designErrors";

test("zoom does not broadcast to preview guests; the active editor still receives each scale and mode transition", async (t) => {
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
  const dependencies: Record<string, unknown> = {
    "../core/designPreviewDependencies": { createDesignPreviewDependencySelector },
    "../core/designMediaResources": { designMediaLoadReducer, initialDesignMediaLoadState },
    "../core/designEditor": {}, "../core/designTweaks": { designBoardProps }, "../core/designErrors": { cleanDesignErrors }, "./DesignErrors": { DesignErrorNotice: () => null },
    "./designVendor": { designVendorScripts: [] },
    "./designRuntime": { createDesignFrameHtml: () => "<html><body>Preview</body></html>", decodeDesignFrameMessage: () => undefined },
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
  const files = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`Board${index}.dc.html`, "<x-dc>Preview</x-dc>"]));
  const noop = () => {}, fontResources = { prepare: (files: Record<string, string>) => files }, mediaResources = {};
  const boards = Object.keys(files).map(id => ({ id, board: { x: 0, y: 0, w: 1440, h: 900, title: id }, source: files[id], files, fontResources, mediaResources, mounted: true, guides: false, dragging: false, onSelect: noop, onText: noop, onNavigate: noop, onFrame: noop, onCanvasKey: noop, onLoad: noop, onPlay: noop, onMenu: noop, onPointerDown: noop, onRename: noop }));
  const render = (scale: number, editing = false, playing = false) => act(async () => root.render(h(Fragment, null, boards.map((props, index) => h(exports.DesignArtboard, { ...props, key: props.id, scale, selected: index === 0 && editing, editing: index === 0 && editing, playing })))));
  await render(1);
  messages.length = 0;
  for (let frame = 1; frame <= 60; frame++) await render(1 + frame / 100);
  assert.equal(document.querySelectorAll("iframe").length, 10);
  assert.equal(messages.length, 0, "preview-only frames must not receive per-zoom mode messages");
  await render(1.6, true);
  assert.deepEqual(messages.filter(message => message.command === "mode").map(({ boardId, editing, scale }) => ({ boardId, editing, scale })), [{ boardId: "Board0.dc.html", editing: true, scale: 1.6 }]);
  messages.length = 0;
  for (let frame = 1; frame <= 60; frame++) await render(1.6 + frame / 100, true);
  assert.equal(messages.length, 60);
  assert.ok(messages.every(message => message.boardId === "Board0.dc.html" && message.editing));
  assert.equal(messages.at(-1)?.scale, 2.2);
  messages.length = 0;
  await render(2.2, true, true);
  assert.equal(messages.filter(message => message.command === "mode" && message.editing === false).length, 1);
  messages.length = 0;
  await render(2.5, true, true);
  assert.equal(messages.length, 0, "playing prototypes also remain independent of canvas scale");
});
