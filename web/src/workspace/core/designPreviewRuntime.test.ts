import assert from "node:assert/strict";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { buildSync } from "esbuild";
import { createDesignFrameHtml } from "../design/designRuntime";
import { createDesignPreviewDependencySelector } from "./designPreviewDependencies";
import { render } from "./designRuntimeHarness";
import { DOMParser as HostDOMParser } from "linkedom";

test("a live preview renders its imports and delegates linked destinations absent from its iframe", async () => {
  const source = '<x-dc><dc-import name="Card"></dc-import></x-dc>';
  const files = {
    "Home.dc.html": source,
    "Card.dc.html": '<x-dc><p>Shared card</p><a href="Next.dc.html">Next</a></x-dc>',
    "Next.dc.html": '<script>throw new Error("A destination must not initialize inside another preview")</script><x-dc>Destination</x-dc>',
  };
  const selected = createDesignPreviewDependencySelector()("Home.dc.html", source, files);
  const preview = await render(source, selected);
  assert.equal(preview.document.querySelector("p")?.textContent, "Shared card");
  assert.equal(preview.html.includes("A destination must not initialize"), false);
  preview.click("a");
  assert.equal(preview.reports.find(message => message.type === "spark:design-navigate")?.file, "Next.dc.html");
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("portable previews keep navigation and return to a root embedded only once", async () => {
  const source = '<x-dc><p>Unique root text</p><a href="Next.dc.html">Next</a></x-dc>';
  const preview = await render(source, {
    "Home.dc.html": source,
    "Next.dc.html": '<x-dc><p>Destination</p><a href="Home.dc.html">Back</a></x-dc>',
  }, true);
  assert.equal(preview.html.split("Unique root text").length - 1, 1);
  preview.click("a");
  assert.equal(preview.document.querySelector("p")?.textContent, "Destination");
  preview.click("a");
  assert.equal(preview.document.querySelector("p")?.textContent, "Unique root text");
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("local images, fonts and inline backgrounds resolve within the preview asset directory", async () => {
  const source = '<x-dc><dc-import name="parts/Card"></dc-import><img id="unsafe" src="javascript:alert(1)"><img id="escape" src="../private.png"><img id="remote" src="https://example.com/cover.png"></x-dc>';
  const preview = await render(source, {
    "Home.dc.html": source,
    "parts/Card.dc.html": '<html><head><link rel="stylesheet" href="../fonts.css"></head><body><x-dc><img id="local" src="../assets/cover.webp"><div id="background" style="background-image:url(../assets/cover.webp)">Card</div></x-dc></body></html>',
    "fonts.css": '@font-face{font-family:Local;src:url(./assets/inter.woff2)}',
  }, false, "http://127.0.0.1:4318/api/projects/local/design/resource/");
  const image = "http://127.0.0.1:4318/api/projects/local/design/resource/assets/cover.webp";
  assert.equal(preview.document.querySelector("#local")?.getAttribute("src"), image);
  assert.ok(preview.document.querySelector("#background")?.getAttribute("style")?.includes(image));
  assert.ok(preview.document.head.textContent.includes("/design/resource/assets/inter.woff2"));
  assert.equal(preview.document.querySelector("#unsafe")?.hasAttribute("src"), false);
  assert.equal(preview.document.querySelector("#escape")?.hasAttribute("src"), false);
  assert.equal(preview.document.querySelector("#remote")?.getAttribute("src"), "https://example.com/cover.png");
});

test("live asset URLs use the same canonical paths as the server and portable exporter", async () => {
  const references = ["/assets/Brand Mark.svg", "../assets/封面.webp", "../assets/cover.png?variant=1", "../assets/%63over.png", "../assets/code.js"];
  const source = '<x-dc><dc-import name="parts/Card"></dc-import></x-dc>';
  const preview = await render(source, {
    "Home.dc.html": source,
    "parts/Card.dc.html": `<x-dc>${references.map((reference, index) => `<img id="asset-${index}" src="${reference}">`).join("")}</x-dc>`,
  }, false, "http://127.0.0.1:4318/api/projects/local/design/resource/");
  assert.equal(preview.document.querySelector("#asset-0")?.getAttribute("src"), "http://127.0.0.1:4318/api/projects/local/design/resource/assets/Brand%20Mark.svg");
  assert.equal(preview.document.querySelector("#asset-1")?.getAttribute("src"), "http://127.0.0.1:4318/api/projects/local/design/resource/assets/%E5%B0%81%E9%9D%A2.webp");
  for (const index of [2, 3, 4]) assert.equal(preview.document.querySelector(`#asset-${index}`)?.hasAttribute("src"), false);
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("portable exports embed local assets as data URIs and the preview uses them before any server URL", async () => {
  const png = "data:image/png;base64,iVBORw0KGgo=", woff = "data:font/woff2;base64,d09GMgABAAAAAA==", mp4 = "data:video/mp4;base64,AAAAIGZ0eXBpc29t";
  const source = '<x-dc><dc-import name="parts/Card"></dc-import><img id="logo" src="assets/logo.png"><video id="clip" src="assets/clip.mp4" poster="assets/logo.png"></video><img id="missing" src="assets/gone.png"><img id="spoofed" src="assets/spoof.png"></x-dc>';
  const files = {
    "Home.dc.html": source,
    "parts/Card.dc.html": '<html><head><link rel="stylesheet" href="../brand.css"></head><body><x-dc><div id="hero" style="background-image:url(../assets/logo.png)">Card</div></x-dc></body></html>',
    "brand.css": "@font-face{font-family:Brand;src:url(./assets/brand.woff2) format('woff2')}",
  };
  const embeddedAssets = { "assets/logo.png": png, "assets/brand.woff2": woff, "assets/clip.mp4": mp4, "assets/spoof.png": "data:text/html;base64,PHNjcmlwdD4=", "img/outside.png": png };
  const preview = await render(source, files, { standalone: true, embeddedAssets, assetBaseUrl: "http://127.0.0.1:4318/api/projects/local/design/resource/" });
  assert.equal(preview.document.querySelector("#logo")?.getAttribute("src"), png);
  assert.equal(preview.document.querySelector("#clip")?.getAttribute("src"), mp4);
  assert.equal(preview.document.querySelector("#clip")?.getAttribute("poster"), png);
  assert.ok(preview.document.querySelector("#hero")?.getAttribute("style")?.includes(png), "inline backgrounds");
  assert.ok(preview.document.head.textContent.includes(woff), "font files from stylesheets");
  assert.equal(preview.document.querySelector("#missing")?.getAttribute("src"), "http://127.0.0.1:4318/api/projects/local/design/resource/assets/gone.png", "what is not embedded still resolves as before");
  assert.equal(preview.document.querySelector("#spoofed")?.getAttribute("src"), "http://127.0.0.1:4318/api/projects/local/design/resource/assets/spoof.png", "only image, font, video and audio data URIs are embedded");
  assert.ok(!preview.html.includes("data:text/html;base64"), "rejected entries never reach the page");
  assert.ok(!preview.html.includes("img/outside.png"));
  const offline = await render('<x-dc><img id="logo" src="assets/logo.png"><img id="gone" src="assets/gone.png"></x-dc>', {}, { standalone: true, embeddedAssets: { "assets/logo.png": png } });
  assert.equal(offline.document.querySelector("#logo")?.getAttribute("src"), png);
  assert.equal(offline.document.querySelector("#gone")?.hasAttribute("src"), false, "without a server or an embedded file a local asset is dropped");
  assert.deepEqual(offline.reports.filter(message => message.type === "spark:design-error"), []);
});

test("local resource helpers remain isolated after production function minification", async () => {
  const bundle = buildSync({ entryPoints: [new URL("../design/designRuntime.ts", import.meta.url).pathname], bundle: true, minify: true, write: false, format: "iife", globalName: "PreviewRuntime", target: "es2022" });
  const module = createContext({});
  runInContext(bundle.outputFiles[0]!.text, module);
  const createHtml = (module.PreviewRuntime as { createDesignFrameHtml: typeof createDesignFrameHtml }).createDesignFrameHtml;
  const preview = await render('<x-dc><img src="/assets/cover.png"></x-dc>', {}, false, "http://127.0.0.1:4318/api/projects/local/design/resource/", createHtml);
  assert.equal(preview.document.querySelector("img")?.getAttribute("src"), "http://127.0.0.1:4318/api/projects/local/design/resource/assets/cover.png");
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("componentDidUpdate receives the previous props only", async () => {
  const source = `<x-dc><button onClick="{{bump}}">{{count}}</button><output>{{seen}}</output></x-dc><script type="text/x-dc" data-dc-script>
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { count: 0 }; this.seen = "none"; }
  componentDidUpdate(...args) { if (this.seen === "none") { this.seen = args.length + ":" + typeof args[0]; this.forceUpdate(); } }
  renderVals() { return { count: this.state.count, seen: this.seen, bump: () => this.setState({ count: this.state.count + 1 }) }; }
}
</script>`;
  const preview = await render(source, { "Home.dc.html": source });
  preview.click("button");
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(preview.document.querySelector("output")?.textContent, "1:object");
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("a live preview swaps local images and posters for copies the host reads, in case its own request is refused", async (t) => {
  // The host reads authored sources with DOMParser, which the browser supplies.
  const hadParser = Object.hasOwn(globalThis, "DOMParser");
  Object.assign(globalThis, { DOMParser: HostDOMParser });
  t.after(() => { if (!hadParser) Reflect.deleteProperty(globalThis, "DOMParser"); });
  const base = "http://127.0.0.1:4318/api/projects/local/design/resource/";
  const source = '<x-dc><img id="cover" src="assets/cover.webp"><video id="clip" src="assets/clip.mp4" poster="assets/cover.webp"></video><img id="remote" src="https://example.com/a.png"></x-dc>';
  const preview = await render(source, { "Home.dc.html": source }, false, base);
  assert.equal(preview.document.querySelector("#cover")?.getAttribute("src"), `${base}assets/cover.webp`);
  assert.equal(preview.document.querySelector("#remote")?.hasAttribute("data-spark-media-src"), false);
  preview.command({ command: "media-resource", resource: { reference: "assets/cover.webp", blob: new Blob(["webp"], { type: "image/webp" }), mediaType: "image/webp" } });
  const delivered = preview.document.querySelector("#cover")?.getAttribute("src") ?? "";
  assert.match(delivered, /^blob:/);
  assert.equal(preview.document.querySelector("#clip")?.getAttribute("poster"), delivered);
  assert.equal(preview.document.querySelector("#clip")?.getAttribute("src"), `${base}assets/clip.mp4`);
  preview.command({ command: "media-resource", resource: { reference: "assets/clip.mp4", blob: new Blob(["mp4"], { type: "video/mp4" }), mediaType: "video/mp4" } });
  assert.match(preview.document.querySelector("#clip")?.getAttribute("src") ?? "", /^blob:/);
  preview.command({ command: "media-resource", resource: { reference: "https://example.com/a.png", blob: new Blob(["png"], { type: "image/png" }), mediaType: "image/png" } });
  assert.equal(preview.document.querySelector("#remote")?.getAttribute("src"), "https://example.com/a.png");
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("an exported preview takes no host copies of local media", async (t) => {
  // The host reads authored sources with DOMParser, which the browser supplies.
  const hadParser = Object.hasOwn(globalThis, "DOMParser");
  Object.assign(globalThis, { DOMParser: HostDOMParser });
  t.after(() => { if (!hadParser) Reflect.deleteProperty(globalThis, "DOMParser"); });
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const source = '<x-dc><img id="logo" src="assets/logo.png"></x-dc>';
  const preview = await render(source, { "Home.dc.html": source }, { standalone: true, embeddedAssets: { "assets/logo.png": png }, assetBaseUrl: "http://127.0.0.1:4318/api/projects/local/design/resource/" });
  preview.command({ command: "media-resource", resource: { reference: "assets/logo.png", blob: new Blob(["png"], { type: "image/png" }), mediaType: "image/png" } });
  assert.equal(preview.document.querySelector("#logo")?.getAttribute("src"), png);
});
