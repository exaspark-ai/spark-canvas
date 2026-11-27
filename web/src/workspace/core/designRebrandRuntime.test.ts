import assert from "node:assert/strict";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { DOMParser, parseHTML } from "linkedom";
import { createDesignFrameHtml } from "../design/designRuntime";

async function render(source: string, files: Record<string, string>, standalone = false) {
  const { window: dom } = parseHTML('<html><head></head><body><div id="spark-design-root"></div></body></html>');
  const reports: Record<string, unknown>[] = [];
  const globals: Record<string, unknown> = {
    document: dom.document, navigator: { userAgent: "Preview runtime test" }, parent: { postMessage: (message: Record<string, unknown>) => reports.push(message) },
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, HTMLSelectElement: dom.HTMLSelectElement, HTMLTextAreaElement: dom.HTMLTextAreaElement,
    DOMParser, URL, Blob, setTimeout, clearTimeout, queueMicrotask, performance, addEventListener: dom.addEventListener.bind(dom), removeEventListener: dom.removeEventListener.bind(dom),
    getComputedStyle: () => ({ getPropertyValue: () => "", display: "block" }), innerHeight: 900,
  };
  globals.window = globals;
  const context = createContext(globals);
  const append = dom.document.head.appendChild.bind(dom.document.head);
  dom.document.head.appendChild = ((node: Node) => {
    const result = append(node);
    if (node instanceof dom.Element && node.tagName === "SCRIPT" && !node.getAttribute("type")) runInContext(node.textContent ?? "", context);
    return result;
  }) as typeof dom.document.head.appendChild;
  const html = createDesignFrameHtml(source, { boardId: "Home.dc.html", channel: "preview", editToken: "preview-test", editing: false, standalone, files });
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  runInContext(script, context);
  await new Promise(resolve => setTimeout(resolve, 0));
  return {
    document: dom.document, reports, html,
    click(selector: string) {
      const event = new dom.Event("click", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "isTrusted", { value: true });
      dom.document.querySelector(selector)!.dispatchEvent(event);
    },
  };
}

test("legacy authored IDs remain selectable and retain original DOM selectors in previews", async () => {
  Object.assign(globalThis, { DOMParser });
  const source = '<x-dc><p data-vv-node="title">Legacy</p><dc-import data-vv-node="card" name="Card"></dc-import></x-dc>';
  const preview = await render(source, {
    "Card.dc.html": '<x-dc><p id="card" data-vv-node="inner">{{props}}</p></x-dc><script data-dc-script>class Component extends DCLogic {renderVals(){return {props:Object.keys(this.props).join(",")}}}</script>',
  });
  assert.equal(preview.document.querySelector('[data-vv-node="title"]')?.getAttribute("data-spark-node"), "title");
  assert.equal(preview.document.querySelector("#card")?.getAttribute("data-spark-node"), "card");
  assert.equal(preview.document.querySelector("#card")?.getAttribute("data-vv-node"), "inner");
  assert.equal(preview.document.querySelector("#card")?.textContent, "");
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("saved design-system bundles and templates resolve either global name without replacing exports", async () => {
  const cases = [
    ['window.VvDesignSystem={label:"Legacy"}', "Legacy/Legacy"],
    ['window.SparkDesignSystem={label:"Current"}', "Current/Current"],
    ['window.VvDesignSystem={label:"Legacy"};window.SparkDesignSystem={label:"Current"}', "Legacy/Current"],
  ];
  for (const [script, expected] of cases) {
    const source = `<script>${script}</script><x-dc><p>{{label}}</p></x-dc><script data-dc-script>class Component extends DCLogic {renderVals(){return {label:window.VvDesignSystem.label+"/"+window.SparkDesignSystem.label}}}</script>`;
    const preview = await render(source, {});
    assert.equal(preview.document.querySelector("p")?.textContent, expected);
    assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
  }
});
