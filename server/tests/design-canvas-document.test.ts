import assert from "node:assert/strict";
import test from "node:test";
import { assertDesignCanvasPresentable, DESIGN_CANVAS_MAX_BYTES, DesignCanvasConflictError, DesignCanvasDocumentError, designCanvasScreens, emptyDesignCanvasManifest, publicDesignCanvas, readDesignCanvas, saveDesignCanvas } from "../src/design/canvas-document.js";

function fixture() {
  const manifest = emptyDesignCanvasManifest();
  manifest.boards["Home.dc.html"] = { x: 20, y: 40, w: 390, h: 844, page: "page-1", title: "Home", is_interactive: true };
  manifest.order = ["Home.dc.html"];
  const files = new Map([
    ["design/canvas.json", JSON.stringify(manifest)],
    ["design/Home.dc.html", '<x-dc><h1>Hello</h1><dc-import name="Card"></dc-import><a href="Checkout.dc.html">Continue</a></x-dc>'],
    ["design/Card.dc.html", "<x-dc><p>Reusable card</p></x-dc>"],
    ["design/Checkout.dc.html", "<x-dc><button>Checkout</button></x-dc>"],
  ]);
  const read = async (path: string) => files.get(path);
  const writes: string[] = [];
  let dirty = false;
  return { files, read, writes, dirty: () => dirty, deps: { read, assertCurrent: () => {}, beforeWrite: () => { dirty = true; }, write: async (path: string, content: string) => { files.set(path, content); writes.push(path); } } };
}

test("empty projects load a stable writable page without creating source files", async () => {
  const document = await readDesignCanvas(async () => undefined);
  assert.equal(document.exists, false);
  assert.equal(document.manifest.pages.length, 1);
  assert.deepEqual(document.files, {});
  assert.equal(document.revision, (await readDesignCanvas(async () => undefined)).revision);
});
test("a thousand-plus artboards and notes round-trip through real design validation and save/read without truncation", async (t) => {
  const f = fixture(); f.files.clear();
  const baseline = await readDesignCanvas(f.read);
  const manifest = emptyDesignCanvasManifest();
  manifest.pages.push({ id: "page-2", name: "Flows" }, { id: "page-3", name: "States" });
  const files: Record<string, string> = { "Shared.dc.html": "<x-dc><footer>Shared navigation</footer></x-dc>" };
  const boardCount = 1100, noteCount = 1200;
  const filename = (index: number) => `Screen-${String(index).padStart(4, "0")}.dc.html`;
  const paragraph = '<p class="description">保留每一页的内容、中文说明、引号与布局，用于设计评审和后续开发。</p>';
  for (let index = 0; index < boardCount; index++) {
    const file = filename(index), page = `page-${index % 3 + 1}`;
    manifest.order.push(file);
    manifest.boards[file] = { x: index % 20 * 510, y: Math.floor(index / 20) * 1000, w: 390, h: 844, title: `Screen ${index}`, page };
    files[file] = `<x-dc><main><h1>Screen ${index}</h1>${paragraph.repeat(20)}<dc-import name="Shared"></dc-import><a href="${filename((index + 1) % boardCount)}">Next</a></main></x-dc>`;
  }
  for (let index = 0; index < noteCount; index++) manifest.notes[`note-${index}`] = {
    x: index % 20 * 510, y: Math.floor(index / 20) * 1000 + 880, w: 390, h: 100, page: `page-${index % 3 + 1}`, type: "note", text: `设计备注 ${index}：保留交互要求和内容。`,
  };
  const input = { expectedRevision: baseline.revision, manifest, files };
  const bytes = Buffer.byteLength(JSON.stringify(input));
  assert.ok(bytes < DESIGN_CANVAS_MAX_BYTES);
  t.diagnostic(`${boardCount} artboards + ${noteCount} notes, ${bytes} UTF-8 JSON bytes`);
  const saved = await saveDesignCanvas(input, f.deps);
  assert.equal(saved.manifest.order.length, boardCount);
  assert.equal(Object.keys(saved.manifest.boards).length, boardCount);
  assert.equal(Object.keys(saved.manifest.notes).length, noteCount);
  assert.equal(Object.keys(saved.files).length, boardCount + 1);
  assert.equal(f.writes.at(-1), "design/canvas.json");
  assert.doesNotThrow(() => assertDesignCanvasPresentable(saved));

  const reads = new Map<string, number>();
  const reloaded = await readDesignCanvas(async path => { reads.set(path, (reads.get(path) ?? 0) + 1); return f.read(path); });
  assert.deepEqual(publicDesignCanvas(reloaded), saved);
  assert.equal(reads.get("design/Shared.dc.html"), 1, "shared dependencies are loaded once despite every artboard referencing them");
  assert.equal(reads.get(`design/${filename(boardCount - 1)}`), 1, "the final board is retained and prototype navigation cycles do not reread it");

  const changed = structuredClone(saved), last = filename(boardCount - 1);
  changed.files[last] = changed.files[last].replace("</main>", "<p>Updated final screen</p></main>");
  changed.manifest.notes[`note-${noteCount - 1}`]!.text = "Updated final note";
  const writesBeforeEdit = f.writes.length;
  const updated = await saveDesignCanvas({ ...changed, expectedRevision: saved.revision }, f.deps);
  assert.deepEqual(f.writes.slice(writesBeforeEdit), [`design/${last}`, "design/canvas.json"]);
  assert.notEqual(updated.revision, saved.revision);
  assert.equal(updated.manifest.notes[`note-${noteCount - 1}`]?.text, "Updated final note");
  assert.equal(updated.files[last], changed.files[last]);
  const writesBeforeRetry = f.writes.length;
  const retried = await saveDesignCanvas({ ...changed, expectedRevision: saved.revision }, f.deps);
  assert.equal(retried.revision, updated.revision);
  assert.equal(f.writes.length, writesBeforeRetry, "retrying a large saved document does not rewrite every source");
});
test("loaded source also fits the JSON save budget after escaping", async () => {
  const f = fixture();
  f.files.set("design/Home.dc.html", `<x-dc>${"\\".repeat(DESIGN_CANVAS_MAX_BYTES / 2)}</x-dc>`);
  await assert.rejects(readDesignCanvas(f.read), new RegExp(`${DESIGN_CANVAS_MAX_BYTES / (1024 * 1024)} MiB document limit`));
});
test("read follows reusable components and prototype links without scanning unrelated source", async () => {
  const f = fixture();
  f.files.set("design/unrelated.dc.html", "secret unused source");
  const document = await readDesignCanvas(f.read);
  assert.deepEqual(Object.keys(document.files).sort(), ["Card.dc.html", "Checkout.dc.html", "Home.dc.html"]);
  assert.equal(designCanvasScreens(document)[0]?.path, "/design/Home.dc.html");
  assert.doesNotThrow(() => assertDesignCanvasPresentable(document));
  assert.equal("manifestSource" in publicDesignCanvas(document), false);
});
test("a changed component also invalidates the document revision", async () => {
  const f = fixture(); const before = await readDesignCanvas(f.read);
  f.files.set("design/Card.dc.html", "<x-dc>New card</x-dc>");
  const after = await readDesignCanvas(f.read);
  assert.notEqual(before.revision, after.revision);
  await assert.rejects(saveDesignCanvas({ ...before, expectedRevision: before.revision }, f.deps), DesignCanvasConflictError);
  assert.equal(f.writes.length, 0);
});
test("layout and board content save as one editor revision, with the index committed last", async () => {
  const f = fixture(); const before = await readDesignCanvas(f.read);
  const next = structuredClone(before);
  next.manifest.boards["Home.dc.html"].x = 420;
  next.files["Card.dc.html"] = "<x-dc><p>User edit</p></x-dc>";
  const saved = await saveDesignCanvas({ ...next, expectedRevision: before.revision }, f.deps);
  assert.equal(f.dirty(), true);
  assert.deepEqual(f.writes, ["design/Card.dc.html", "design/canvas.json"]);
  assert.equal(saved.manifest.boards["Home.dc.html"].x, 420);
  assert.notEqual(saved.revision, before.revision);
});
test("failed index write restores changed existing files without overwriting a successor", async () => {
  for (const concurrent of [false, true]) {
    const f = fixture(); const before = await readDesignCanvas(f.read);
    before.manifest.title = "Revised design";
    const files = { ...before.files, "Card.dc.html": "<x-dc>User edit</x-dc>" };
    let firstFailure = true;
    await assert.rejects(saveDesignCanvas({ expectedRevision: before.revision, manifest: before.manifest, files }, {
      ...f.deps,
      write: async (path, content) => {
        if (path.endsWith("canvas.json") && firstFailure) {
          firstFailure = false;
          if (concurrent) f.files.set("design/Card.dc.html", "<x-dc>Successor edit</x-dc>");
          throw new Error("Connection lost");
        }
        await f.deps.write(path, content);
      },
    }), /Connection lost/);
    assert.equal(f.files.get("design/Card.dc.html"), concurrent ? "<x-dc>Successor edit</x-dc>" : before.files["Card.dc.html"]);
  }
});
test("save retries and unmodified documents do not rewrite sources or dirty a review", async () => {
  const f = fixture(); const before = await readDesignCanvas(f.read);
  await saveDesignCanvas({ ...before, expectedRevision: before.revision }, f.deps);
  assert.equal(f.dirty(), false); assert.equal(f.writes.length, 0);
  before.manifest.title = "Saved title";
  const saved = await saveDesignCanvas({ ...before, expectedRevision: before.revision }, f.deps);
  const writes = f.writes.length;
  const retry = await saveDesignCanvas({ ...before, expectedRevision: before.revision }, f.deps);
  assert.equal(retry.revision, saved.revision); assert.equal(f.writes.length, writes);
});
test("undo can reattach retained board source without treating it as a name collision", async () => {
  const f = fixture(); const initial = await readDesignCanvas(f.read);
  const removed = await saveDesignCanvas({ expectedRevision: initial.revision, manifest: emptyDesignCanvasManifest(), files: {} }, f.deps);
  assert.equal(f.files.has("design/Home.dc.html"), true);
  const restored = await saveDesignCanvas({ expectedRevision: removed.revision, manifest: initial.manifest, files: initial.files }, f.deps);
  assert.equal(restored.files["Home.dc.html"], initial.files["Home.dc.html"]);
  assert.deepEqual(f.writes, ["design/canvas.json", "design/canvas.json"]);
});
test("explicit design systems and their script, stylesheet and SVG dependencies are read", async () => {
  const f = fixture(); const manifest = emptyDesignCanvasManifest();
  manifest.designSystems = [{ id: "ui", files: ["systems/ui/tokens.json", "systems/ui/index.js", "systems/ui/style.css"] }];
  f.files.set("design/canvas.json", JSON.stringify(manifest));
  f.files.set("design/systems/ui/tokens.json", '{"colors":{"accent":"#08f"}}');
  f.files.set("design/systems/ui/index.js", 'export { Button } from "./button.js";');
  f.files.set("design/systems/ui/button.js", 'export const Button = () => null;');
  f.files.set("design/systems/ui/style.css", '.logo { background: url("./logo.svg"); }');
  f.files.set("design/systems/ui/logo.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const document = await readDesignCanvas(f.read);
  assert.equal(Object.keys(document.files).length, 5);
  assert.ok(document.files["systems/ui/button.js"]); assert.ok(document.files["systems/ui/logo.svg"]);
});
test("presentable designs reject malformed logic without executing authored JavaScript", async () => {
  const f = fixture(); const document = await readDesignCanvas(f.read);
  delete document.files["Card.dc.html"]; delete document.files["Checkout.dc.html"];
  document.files["Home.dc.html"] = '<x-dc><button>Continue</button></x-dc><script data-dc-script>class Component extends DCLogic { state = { count: 0 }; renderVals(){ return this.state; } }</script>';
  assert.doesNotThrow(() => assertDesignCanvasPresentable(document));
  document.files["Home.dc.html"] = '<x-dc>Broken</x-dc><script data-dc-script>class Component { renderVals( }</script>';
  assert.throws(() => assertDesignCanvasPresentable(document), /script error/);
  document.files["Home.dc.html"] = '<x-dc>Broken</x-dc><script data-dc-script>class Component {}';
  assert.throws(() => assertDesignCanvasPresentable(document), /unfinished script/);
  document.files["Home.dc.html"] = '<x-dc>Safe to inspect</x-dc><script data-dc-script>throw new Error("must not execute");</script>';
  assert.doesNotThrow(() => assertDesignCanvasPresentable(document));
});
test("new board names cannot overwrite unregistered authored files", async () => {
  const f = fixture(); const before = await readDesignCanvas(f.read);
  f.files.set("design/Other.dc.html", "<x-dc>Existing work</x-dc>");
  before.manifest.boards["Other.dc.html"] = { x: 0, y: 0, w: 200, h: 200 };
  before.manifest.order.push("Other.dc.html");
  before.files["Other.dc.html"] = "<x-dc>New board</x-dc>";
  await assert.rejects(saveDesignCanvas({ ...before, expectedRevision: before.revision }, f.deps), DesignCanvasConflictError);
  assert.equal(f.writes.length, 0);
});
test("malformed or traversing file references never become sandbox reads or writes", async () => {
  const f = fixture(); const before = await readDesignCanvas(f.read);
  before.manifest.boards["../outside.dc.html"] = { x: 0, y: 0, w: 100, h: 100 };
  before.manifest.order.push("../outside.dc.html");
  before.files["../outside.dc.html"] = "<x-dc>Escape</x-dc>";
  await assert.rejects(saveDesignCanvas({ ...before, expectedRevision: before.revision }, f.deps), DesignCanvasDocumentError);
  assert.equal(f.writes.length, 0);
});
test("a prototype link to a missing artboard is a dead link: the canvas still loads and saves", async () => {
  const f = fixture();
  f.files.set("design/Home.dc.html", '<x-dc><h1>Hello</h1><a href="Checkout.dc.html">Continue</a><a href="Gone.dc.html">Contact</a></x-dc>');
  const document = await readDesignCanvas(f.read);
  assert.deepEqual(Object.keys(document.files).sort(), ["Checkout.dc.html", "Home.dc.html"]);
  assert.equal(document.files["Gone.dc.html"], undefined);
  assert.doesNotThrow(() => assertDesignCanvasPresentable(document));
  document.manifest.title = "Still editable";
  const saved = await saveDesignCanvas({ ...document, expectedRevision: document.revision }, f.deps);
  assert.equal(saved.manifest.title, "Still editable");
  assert.deepEqual(f.writes, ["design/canvas.json"]);
});
test("a link to an artboard that exists only as someone else's missing import stays an error", async () => {
  const f = fixture();
  // The only path to Gone.dc.html is a prototype link: dead. A component import of the same file is a real hole.
  f.files.set("design/Home.dc.html", '<x-dc><a href="Gone.dc.html">Contact</a><dc-import name="Card"></dc-import></x-dc>');
  assert.ok(await readDesignCanvas(f.read));
  f.files.set("design/Card.dc.html", '<x-dc><dc-import name="Gone"></dc-import></x-dc>');
  await assert.rejects(readDesignCanvas(f.read), /Gone\.dc\.html is not available yet/);
  f.files.set("design/Home.dc.html", '<x-dc><a href="Gone.dc.html">Contact</a></x-dc><link rel="stylesheet" href="missing.css">');
  await assert.rejects(readDesignCanvas(f.read), /missing\.css is not available yet/);
});
