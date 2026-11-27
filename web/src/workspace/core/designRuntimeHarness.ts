import assert from "node:assert/strict";
import { createContext, runInContext } from "node:vm";
import { DOMParser, parseHTML } from "linkedom";
import { createDesignFrameHtml, type DesignFrameOptions } from "../design/designRuntime";

export interface PreviewOptions { standalone?: boolean; assetBaseUrl?: string; embeddedAssets?: Record<string, string>; /** Replaces browser globals the runtime reads, such as `getComputedStyle`, which linkedom has no layout for. */ globals?: Record<string, unknown>; createHtml?: typeof createDesignFrameHtml; props?: Record<string, unknown>; editing?: boolean }
/** Runs the artboard runtime the way the iframe does, in a vm over a linkedom document, and reports what it posted to the host. */
export async function render(source: string, files: Record<string, string>, standalone: boolean | PreviewOptions = false, assetBaseUrl?: string, createHtml = createDesignFrameHtml) {
  const options: PreviewOptions = typeof standalone === "object" ? standalone : { standalone, assetBaseUrl, createHtml };
  const { window: dom } = parseHTML('<html><head></head><body><div id="spark-design-root"></div></body></html>');
  const reports: Record<string, unknown>[] = [];
  const parent = { postMessage: (message: Record<string, unknown>) => reports.push(message) };
  const globals: Record<string, unknown> = {
    document: dom.document, navigator: { userAgent: "Preview runtime test" }, parent,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, HTMLSelectElement: dom.HTMLSelectElement, HTMLTextAreaElement: dom.HTMLTextAreaElement,
    DOMParser, URL, Blob, setTimeout, clearTimeout, queueMicrotask, performance, addEventListener: dom.addEventListener.bind(dom), removeEventListener: dom.removeEventListener.bind(dom),
    getComputedStyle: () => ({ getPropertyValue: () => "", display: "block" }), innerHeight: 900, scrollTo: () => undefined,
  };
  globals.window = globals;
  Object.assign(globals, options.globals ?? {});
  const context = createContext(globals);
  const append = dom.document.head.appendChild.bind(dom.document.head);
  dom.document.head.appendChild = ((node: Node) => {
    const result = append(node);
    if (node instanceof dom.Element && node.tagName === "SCRIPT" && !node.getAttribute("type")) runInContext(node.textContent ?? "", context);
    return result;
  }) as typeof dom.document.head.appendChild;
  const frame: DesignFrameOptions = { boardId: "Home.dc.html", channel: "preview", editToken: "preview-test", editing: options.editing ?? false, standalone: options.standalone ?? false, files, assetBaseUrl: options.assetBaseUrl, ...(options.embeddedAssets ? { embeddedAssets: options.embeddedAssets } : {}), ...(options.props ? { props: options.props } : {}) };
  const html = (options.createHtml ?? createDesignFrameHtml)(source, frame);
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  runInContext(script, context);
  await new Promise(resolve => setTimeout(resolve, 0));
  const fire = (selector: string, type: string, init: Record<string, unknown> = {}) => {
    const event = new dom.Event(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, "isTrusted", { value: true });
    dom.document.querySelector(selector)!.dispatchEvent(event);
  };
  return {
    document: dom.document, reports, html, fire,
    click(selector: string) { fire(selector, "click"); },
    /** A command from the host, as the editor sends it. */
    command(message: Record<string, unknown>) {
      const event = new dom.Event("message");
      for (const [key, value] of Object.entries({ isTrusted: true, source: parent, data: { type: "spark:design-command", channel: "preview", boardId: "Home.dc.html", ...message } })) Object.defineProperty(event, key, { value });
      dom.dispatchEvent(event);
    },
    /** Lets queued re-renders run. */
    async settle() { await new Promise(resolve => setTimeout(resolve, 0)); },
    text(selector: string) { return dom.document.querySelector(selector)?.textContent ?? undefined; },
    /** The latest list of render errors the runtime posted, or undefined if it posted none. */
    errors(): string[] | undefined { const list = reports.filter(message => message.type === "spark:design-errors").at(-1)?.errors as string[] | undefined; return list && Array.from(list, String); },
    errorReports() { return reports.filter(message => message.type === "spark:design-errors"); },
  };
}
