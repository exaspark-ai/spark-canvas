import assert from "node:assert/strict";
import test from "node:test";
import { createContext, runInContext } from "node:vm";
import { DOMParser, parseHTML } from "linkedom";
import { createDesignFrameHtml, type DesignFrameOptions } from "../design/designRuntime";

const source = `<script>
document.documentElement.setAttribute("data-theme", "authored");
document.documentElement.className = "dark authored-root";
document.documentElement.style.setProperty("color-scheme", "dark light");
document.body.className = "authored-body";
document.body.style.setProperty("padding", "7px");
window.mounts = 0;
</script>
<x-dc><main id="page" data-theme="{{theme}}"><p id="details">{{details}}</p><button onclick="{{increment}}">{{count}}</button><a href="Next.dc.html">Next</a></main></x-dc>
<script data-dc-script>
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { count: 0 }; window.mounts += 1; }
  renderVals() { return { theme: this.props.theme || "dark", details: JSON.stringify(this.props), count: this.state.count, increment: () => this.setState({ count: this.state.count + 1 }) }; }
}
</script>`;

async function render(options: Partial<DesignFrameOptions> = {}) {
  const { window: dom } = parseHTML('<html><head></head><body><div id="spark-design-root"></div></body></html>');
  const reports: Record<string, unknown>[] = [];
  const parent = { postMessage: (message: Record<string, unknown>) => reports.push(message) };
  const globals: Record<string, unknown> = {
    document: dom.document, navigator: { userAgent: "Theme runtime test" }, parent,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, HTMLSelectElement: dom.HTMLSelectElement, HTMLTextAreaElement: dom.HTMLTextAreaElement,
    DOMParser, URL, Blob, setTimeout, clearTimeout, queueMicrotask, performance, addEventListener: dom.addEventListener.bind(dom), removeEventListener: dom.removeEventListener.bind(dom),
    getComputedStyle: () => ({ getPropertyValue: () => "", display: "block" }), innerHeight: 900, scrollTo: () => undefined,
  };
  globals.window = globals;
  const context = createContext(globals);
  const append = dom.document.head.appendChild.bind(dom.document.head);
  dom.document.head.appendChild = ((node: Node) => {
    const result = append(node);
    if (node instanceof dom.Element && node.tagName === "SCRIPT" && !node.getAttribute("type")) runInContext(node.textContent ?? "", context);
    return result;
  }) as typeof dom.document.head.appendChild;
  const html = createDesignFrameHtml(source, { boardId: "Home.dc.html", channel: "theme-test", editToken: "theme-token", editing: false, ...options });
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  runInContext(script, context);
  await new Promise(resolve => setTimeout(resolve, 0));
  return {
    document: dom.document, reports, globals,
    command(message: Record<string, unknown>, eventOptions: Record<string, unknown> = {}) {
      const event = new dom.Event("message");
      for (const [key, value] of Object.entries({ isTrusted: true, source: parent, data: { type: "spark:design-command", channel: "theme-test", boardId: "Home.dc.html", ...message }, ...eventOptions })) Object.defineProperty(event, key, { value });
      dom.dispatchEvent(event);
    },
    async click(selector: string) {
      const event = new dom.Event("click", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "isTrusted", { value: true });
      dom.document.querySelector(selector)!.dispatchEvent(event);
      await new Promise(resolve => setTimeout(resolve, 0));
    },
  };
}

test("page theme overrides preserve authored props, root attributes, and interaction state", async () => {
  const originalProps = { theme: "dark", label: "Untouched", settings: { density: "compact" } };
  const preview = await render({ props: originalProps, designSystemCss: ":root{--preview-token:initial}" });
  const { document } = preview;
  const pageTheme = () => document.querySelector("#page")?.getAttribute("data-theme");
  const props = () => JSON.parse(document.querySelector("#details")!.textContent!);
  assert.equal(pageTheme(), "dark");
  assert.equal(document.documentElement.getAttribute("data-theme"), "authored");
  await preview.click("button");
  assert.equal(document.querySelector("button")?.textContent, "1");

  preview.command({ command: "theme", previewTheme: "light", designSystemCss: ":root{--preview-token:day}" });
  assert.equal(pageTheme(), "light");
  assert.deepEqual(props(), { ...originalProps, theme: "light" });
  for (const element of [document.documentElement, document.body]) {
    assert.equal(element.getAttribute("data-theme"), "light");
    assert.equal(element.classList.contains("light"), true);
    assert.equal(element.classList.contains("dark"), false);
    assert.equal(element.style.getPropertyValue("color-scheme"), "light");
  }
  assert.equal(document.documentElement.classList.contains("authored-root"), true);
  assert.equal(document.body.classList.contains("authored-body"), true);
  assert.equal(document.body.style.getPropertyValue("padding"), "7px");
  assert.equal(document.querySelector("button")?.textContent, "1");
  assert.equal(preview.globals.mounts, 1);
  assert.equal(document.head.textContent.includes("--preview-token:initial"), false);
  assert.equal(document.head.textContent.includes("--preview-token:day"), true);

  preview.command({ command: "theme", previewTheme: "dark" });
  assert.equal(pageTheme(), "dark");
  assert.equal(document.documentElement.classList.contains("dark"), true);
  assert.equal(document.documentElement.classList.contains("light"), false);
  preview.command({ command: "theme", designSystemCss: "" });
  assert.equal(pageTheme(), "dark");
  assert.deepEqual(props(), originalProps);
  assert.equal(document.documentElement.getAttribute("data-theme"), "authored");
  assert.deepEqual([...document.documentElement.classList].sort(), ["authored-root", "dark"]);
  assert.equal(document.documentElement.style.getPropertyValue("color-scheme"), "dark light");
  assert.equal(document.body.hasAttribute("data-theme"), false);
  assert.equal(document.body.className, "authored-body");
  assert.equal(document.body.style.getPropertyValue("color-scheme") || "", "");
  assert.equal(document.head.textContent.includes("--preview-token"), false);
  assert.equal(document.querySelector("button")?.textContent, "1");
  assert.equal(preview.globals.mounts, 1);
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});

test("props updated during a theme override are restored without retaining the preview theme", async () => {
  const preview = await render({ previewTheme: "light", props: { label: "First" } });
  const nextProps = { theme: "dark", label: "Updated", extra: [1, 2] };
  preview.command({ command: "props", props: nextProps });
  assert.equal(preview.document.querySelector("#page")?.getAttribute("data-theme"), "light");
  preview.command({ command: "theme" });
  assert.deepEqual(JSON.parse(preview.document.querySelector("#details")!.textContent!), nextProps);
  assert.deepEqual(nextProps, { theme: "dark", label: "Updated", extra: [1, 2] });
  preview.command({ command: "props", props: { label: "Default" } });
  preview.command({ command: "theme", previewTheme: "light" });
  preview.command({ command: "theme" });
  assert.equal(preview.document.querySelector("#page")?.getAttribute("data-theme"), "dark");
  assert.deepEqual(JSON.parse(preview.document.querySelector("#details")!.textContent!), { label: "Default" });
});

test("only valid theme commands from the authenticated host can update the preview", async () => {
  const preview = await render();
  const change = { command: "theme", previewTheme: "light", designSystemCss: "SHOULD-NOT-APPLY" };
  preview.command(change, { isTrusted: false });
  preview.command(change, { source: {} });
  preview.command({ ...change, channel: "wrong" });
  preview.command({ ...change, boardId: "Other.dc.html" });
  preview.command({ ...change, previewTheme: "invalid" });
  assert.equal(preview.document.querySelector("#page")?.getAttribute("data-theme"), "dark");
  assert.equal(preview.document.documentElement.getAttribute("data-theme"), "authored");
  assert.equal(preview.document.head.textContent.includes("SHOULD-NOT-APPLY"), false);
  preview.command(change);
  assert.equal(preview.document.querySelector("#page")?.getAttribute("data-theme"), "light");
});

test("portable navigation retains the preview theme and preserves the existing page instance", async () => {
  const preview = await render({ standalone: true, previewTheme: "light", files: {
    "Next.dc.html": '<x-dc><main id="next" data-theme="{{theme}}"><a href="Home.dc.html">Back</a></main></x-dc><script data-dc-script>class Component extends DCLogic { renderVals() { return { theme: this.props.theme || "dark" }; } }</script>',
  } });
  await preview.click("button");
  await preview.click("a");
  assert.equal(preview.document.querySelector("#next")?.getAttribute("data-theme"), "light");
  await preview.click("a");
  assert.equal(preview.document.querySelector("#page")?.getAttribute("data-theme"), "light");
  assert.equal(preview.document.querySelector("button")?.textContent, "1");
  assert.equal(preview.globals.mounts, 1);
  assert.deepEqual(preview.reports.filter(message => message.type === "spark:design-error"), []);
});
