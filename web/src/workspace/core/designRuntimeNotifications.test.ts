import assert from "node:assert/strict";
import test from "node:test";
import { render } from "./designRuntimeHarness";

test("browser ResizeObserver delivery notifications do not fail a rendered artboard, while real errors remain visible", async () => {
  const preview = await render('<x-dc><p>Rendered content</p></x-dc>', {});
  const dom = preview.document.defaultView!;
  const notify = (message: string, error?: Error) => {
    const event = new dom.Event("error");
    Object.defineProperties(event, { message: { value: message }, error: { value: error } });
    dom.dispatchEvent(event);
  };
  notify("ResizeObserver loop completed with undelivered notifications.");
  notify("ResizeObserver loop limit exceeded");
  assert.equal(preview.text("p"), "Rendered content");
  assert.deepEqual(preview.reports.filter(report => report.type === "spark:design-error"), []);
  notify("Uncaught ReferenceError: missing is not defined", new Error("missing is not defined"));
  notify("ResizeObserver loop completed with undelivered notifications.", new Error("an authored failure"));
  const failures = preview.reports.filter(report => report.type === "spark:design-error");
  assert.equal(failures.length, 2);
  assert.match(String(failures[0].message), /missing is not defined/);
  assert.match(String(failures[1].message), /an authored failure/);
});

test("selection resize notifications coalesce in the next animation frame and unchanged geometry is not reported again", async () => {
  const frames: FrameRequestCallback[] = [];
  let resize: () => void = () => {};
  const preview = await render('<x-dc><p id="target" data-spark-node="target">Selected content</p></x-dc>', {}, {
    editing: true,
    globals: {
      requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
      ResizeObserver: class { constructor(callback: () => void) { resize = callback; } observe() {} disconnect() {} },
    },
  });
  const flush = () => frames.splice(0).forEach(callback => callback(0));
  flush();
  let width = 40;
  const element = preview.document.getElementById("target")!;
  Object.defineProperty(element, "getBoundingClientRect", { value: () => ({ x: 0, y: 0, width, height: 20 }) });
  preview.command({ command: "select", nodeId: element.getAttribute("data-spark-node") });
  const selections = () => preview.reports.filter(report => report.type === "spark:design-select");
  const before = selections().length;
  assert.equal(before, 1);
  width = 80; resize(); resize();
  await preview.settle();
  assert.equal(selections().length, before, "do not feed host layout updates into ResizeObserver's delivery cycle");
  assert.equal(frames.length, 1);
  flush();
  assert.equal(selections().length, before + 1);
  assert.equal((selections().at(-1)?.rect as { w: number }).w, 80);
  resize(); flush();
  assert.equal(selections().length, before + 1);
});
