import assert from "node:assert/strict";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { DOMParser, parseHTML } from "linkedom";
import { designAnchorCamera, resolveDesignNavigation } from "./designNavigation";
import { createDesignFrameHtml, decodeDesignFrameMessage, type DesignFrameOptions } from "../design/designRuntime";

test("prototype links preserve fragments without widening resource paths", () => {
  assert.deepEqual(resolveDesignNavigation("site/pricing.dc.html", "home.dc.html#features"), { file: "site/home.dc.html", fragment: "features" });
  assert.deepEqual(resolveDesignNavigation("site/home.dc.html", "#%E5%8A%9F%E8%83%BD"), { file: "site/home.dc.html", fragment: "%E5%8A%9F%E8%83%BD" });
  assert.deepEqual(resolveDesignNavigation("site/home.dc.html", "../index.dc.html#"), { file: "index.dc.html", fragment: "" });
  for (const href of ["../../private.dc.html#x", "//evil.test/a.dc.html#x", "javascript:alert(1)", "home.dc.html?x=1#x", "%2e%2e/a.dc.html#x", "home.dc.html#%00", "#%ZZ"]) assert.equal(resolveDesignNavigation("site/home.dc.html", href), undefined, href);
});

test("anchor camera reveals a long-page section at the existing zoom and rejects invalid geometry", () => {
  const board = { x: 100, y: 200, w: 1440, h: 12000 }, camera = { x: 0, y: 0, scale: .75 }, viewport = { width: 1200, height: 800 };
  const next = designAnchorCamera(board, { x: 0, y: 9000, w: 1440, h: 800 }, viewport, camera)!;
  assert.equal(next.scale, .75);
  assert.equal((board.y + 9000) * next.scale + next.y, 64);
  assert.equal((board.x + 720) * next.scale + next.x, 600);
  const rotated = designAnchorCamera({ ...board, rotation: 90 }, { x: 0, y: 6000, w: 1440, h: 0 }, viewport, camera)!;
  assert.equal((board.x + 720) * rotated.scale + rotated.x, 600);
  assert.equal((board.y + 6000) * rotated.scale + rotated.y, 64);
  assert.equal(designAnchorCamera(board, { x: 0, y: Infinity, w: 1, h: 1 }, viewport, camera), undefined);
  assert.equal(designAnchorCamera(board, { x: 0, y: 13000, w: 1, h: 1 }, viewport, camera), undefined);
});

async function preview(options: Partial<DesignFrameOptions> = {}) {
  const { window: dom } = parseHTML('<html><head></head><body><div id="spark-design-root"></div></body></html>');
  const reports: Record<string, any>[] = [], scrolls: string[] = [];
  const parent = { postMessage: (message: Record<string, any>) => reports.push(message) };
  const globals: Record<string, unknown> = {
    document: dom.document, navigator: { userAgent: "Anchor test" }, parent,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, HTMLSelectElement: dom.HTMLSelectElement, HTMLTextAreaElement: dom.HTMLTextAreaElement,
    DOMParser, URL, Blob, setTimeout, clearTimeout, queueMicrotask, performance,
    addEventListener: dom.addEventListener.bind(dom), removeEventListener: dom.removeEventListener.bind(dom),
    getComputedStyle: () => ({ getPropertyValue: () => "", display: "block" }), innerWidth: 1440, innerHeight: 12000, scrollX: 0, scrollY: 0,
    scrollTo: () => scrolls.push("top"),
  };
  globals.window = globals;
  const context = createContext(globals);
  const source = '<x-dc><a id="same" href="#features">Features</a><a id="other" href="Other.dc.html#plans">Plans</a><section id="features">Features section</section></x-dc>';
  const html = createDesignFrameHtml(source, { boardId: "Home.dc.html", channel: "anchor", editToken: "token", editing: false, ...options, files: { "Other.dc.html": '<x-dc><section id="plans">Plans section</section></x-dc>' } });
  runInContext(/<script>([\s\S]*)<\/script>/.exec(html)![1], context);
  await new Promise(resolve => setTimeout(resolve, 0));
  const section = dom.document.querySelector("#features")!;
  section.getBoundingClientRect = () => ({ x: 0, y: 9000, width: 1440, height: 800 } as DOMRect);
  section.scrollIntoView = () => scrolls.push("features");
  return {
    reports, scrolls, document: dom.document,
    click(selector: string) { const event = new dom.Event("click", { bubbles: true, cancelable: true }); Object.defineProperty(event, "isTrusted", { value: true }); dom.document.querySelector(selector)!.dispatchEvent(event); return event.defaultPrevented; },
    command(fragment: string, override: Record<string, unknown> = {}) { const event = new dom.Event("message"); Object.defineProperties(event, { isTrusted: { value: true }, source: { value: parent }, data: { value: { type: "spark:design-command", channel: "anchor", boardId: "Home.dc.html", command: "anchor", fragment, ...override } } }); dom.dispatchEvent(event); },
  };
}

test("live Play reports same-page section geometry and preserves a cross-page fragment", async () => {
  const frame = await preview();
  assert.equal(frame.click("#same"), true);
  const anchor = frame.reports.find(message => message.type === "spark:design-anchor");
  assert.ok(anchor);
  assert.deepEqual(JSON.parse(JSON.stringify(anchor.rect)), { x: 0, y: 9000, w: 1440, h: 800 });
  frame.click("#other");
  const navigation = frame.reports.find(message => message.type === "spark:design-navigate");
  assert.equal(navigation?.file, "Other.dc.html");
  assert.equal(navigation?.fragment, "plans");
  assert.deepEqual(frame.scrolls, []);
});

test("anchor commands honor channel identity and fullscreen keeps native fragment scrolling", async () => {
  const frame = await preview();
  frame.command("features", { channel: "stale" });
  assert.equal(frame.reports.some(message => message.type === "spark:design-anchor"), false);
  frame.command("features");
  assert.equal(frame.reports.filter(message => message.type === "spark:design-anchor").length, 1);
  const fullscreen = await preview({ scrollAnchors: true });
  assert.equal(fullscreen.click("#same"), true, "srcdoc inherits its parent's base URL; scroll locally instead of navigating that URL");
  assert.deepEqual(fullscreen.scrolls, ["features"]);
  fullscreen.command("features");
  assert.deepEqual(fullscreen.scrolls, ["features", "features"]);
});

test("a missing fragment reports completion so a later valid anchor can proceed", async () => {
  const frame = await preview();
  frame.command("missing");
  const missing = frame.reports.find(message => message.type === "spark:design-anchor");
  assert.equal(missing?.fragment, "missing");
  assert.equal(missing?.error, "The linked section is not available.");
  assert.equal(missing?.rect, undefined);
  frame.click("#same");
  assert.equal(frame.reports.at(-1)?.fragment, "features");
  assert.equal(frame.reports.at(-1)?.rect?.y, 9000);
});

test("host accepts anchor geometry only from the current validated frame", () => {
  const guest = {} as Window;
  const data = { type: "spark:design-anchor", channel: "c", boardId: "Home.dc.html", editToken: "e", fragment: "features", rect: { x: 0, y: 9000, w: 1440, h: 800 } };
  const decode = (patch = {}, source = guest) => decodeDesignFrameMessage({ source, data: { ...data, ...patch } } as MessageEvent, guest, "c", "Home.dc.html", "e");
  assert.ok(decode());
  assert.equal(decode({}, {} as Window), undefined);
  assert.equal(decode({ editToken: "stale" }), undefined);
  assert.equal(decode({ rect: undefined }), undefined);
  assert.equal(decode({ rect: { x: 0, y: NaN, w: 1, h: 1 } }), undefined);
  assert.equal(decode({ fragment: {} }), undefined);
});
