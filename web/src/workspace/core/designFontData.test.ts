import assert from "node:assert/strict";
import test from "node:test";
import { isDesignFontDataUrl } from "./designFontData";
import { DOMParser, parseHTML } from "linkedom";
import { createContext, runInContext } from "node:vm";
import { createDesignFrameHtml } from "../design/designRuntime";

test("portable fonts accept only base64 font data, without broadening script or document URLs", () => {
  for (const kind of ["woff", "woff2", "ttf", "otf"]) assert.equal(isDesignFontDataUrl(`data:font/${kind};base64,AAECAw==`), true);
  for (const value of ["data:text/html;base64,AAEC", "data:image/svg+xml;base64,AAEC", "javascript:alert(1)", "data:font/ttf;utf8,abc", "data:font/ttf;base64,", 'data:font/ttf;base64,AAEC\")', "https://example.com/font.woff2"]) {
    assert.equal(isDesignFontDataUrl(value), false, value);
  }
  assert.equal(isDesignFontDataUrl(`data:font/otf;base64,${"A".repeat(2_200_000)}==`), true);
});

test("the serialized iframe retains local fonts in CSS while rejecting HTML data URLs", async () => {
  const { window: dom } = parseHTML('<!doctype html><html><head></head><body><div id="spark-design-root"></div></body></html>');
  const reports: Record<string, unknown>[] = [];
  const globals: Record<string, unknown> = {
    document: dom.document, navigator: { userAgent: "Font runtime test" }, parent: { postMessage: (message: Record<string, unknown>) => reports.push(message) },
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, HTMLSelectElement: dom.HTMLSelectElement, HTMLTextAreaElement: dom.HTMLTextAreaElement,
    DOMParser, URL, Blob, setTimeout, clearTimeout, queueMicrotask, performance, addEventListener: dom.addEventListener.bind(dom), removeEventListener: dom.removeEventListener.bind(dom),
    getComputedStyle: () => ({ getPropertyValue: () => "", display: "block" }), innerHeight: 844,
  };
  globals.window = globals;
  const context = createContext(globals);
  const append = dom.document.head.appendChild.bind(dom.document.head);
  dom.document.head.appendChild = ((node: Node) => {
    const value = append(node);
    if (node instanceof dom.Element && node.tagName === "SCRIPT" && !node.getAttribute("type")) runInContext(node.textContent ?? "", context);
    return value;
  }) as typeof dom.document.head.appendChild;
  const source = '<x-dc><helmet><link rel="stylesheet" href="fonts.css"></helmet><p>Local typography</p></x-dc>';
  const html = createDesignFrameHtml(source, { boardId: "Main.dc.html", channel: "font", editToken: "font-test", editing: false, files: {
    "fonts.css": '@font-face{font-family:Local;src:url("data:font/woff2;base64,AAECAw==")}p{background-image:url("data:text/html;base64,AAEC")}',
  } });
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  runInContext(script, context);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(dom.document.querySelector("p")?.textContent, "Local typography");
  assert.ok(dom.document.head.textContent.includes('url("data:font/woff2;base64,AAECAw==")'));
  assert.ok(dom.document.head.textContent.includes("background-image:none"));
  assert.deepEqual(reports.filter(message => message.type === "spark:design-error"), []);
});
