import test from "node:test";
import assert from "node:assert/strict";
import { mergeSparkDesignManifest, SparkDesignCanvasDocumentSchema, type SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { createDesignEditorState, designEditorReducer as reduce } from "./designEditor";

const base: SparkDesignCanvasDocument = { revision: "v1", files: { "A.dc.html": "<x-dc>A</x-dc>", "B.dc.html": "<x-dc>B</x-dc>" }, manifest: {
  v: 3, title: "Canvas", pages: [{ id: "p", name: "Page" }], notes: {}, order: ["A.dc.html", "B.dc.html"], boards: {
    "A.dc.html": { x: 0, y: 0, w: 300, h: 400, page: "p" }, "B.dc.html": { x: 400, y: 0, w: 300, h: 400, page: "p" },
  },
} };
function load(state: ReturnType<typeof createDesignEditorState>, document: SparkDesignCanvasDocument) {
  return reduce(reduce(state, { type: "load.begin", requestId: "load" }), { type: "load.success", requestId: "load", document });
}
test("using the published version resolves only that resource and preserves later local edits", () => {
  let state = reduce(createDesignEditorState(base), { type: "document.edit", files: { "A.dc.html": "mine", "B.dc.html": "mine B" } });
  state = load(state, { ...base, revision: "v2", files: { ...base.files, "A.dc.html": "AI" } });
  state = reduce(state, { type: "conflict.resolve", id: state.conflicts![0]!.id, choice: "theirs" });
  assert.deepEqual(state.document.files, { "A.dc.html": "AI", "B.dc.html": "mine B" });
  assert.equal(state.dirty, true);
  assert.equal(state.conflicts?.length, 0);
});
test("a deleted artboard and an edited source are one valid, reversible resource conflict", () => {
  const removed: SparkDesignCanvasDocument = { ...base, revision: "v2", files: { "B.dc.html": base.files["B.dc.html"]! }, manifest: { ...base.manifest, boards: { "B.dc.html": base.manifest.boards["B.dc.html"]! }, order: ["B.dc.html"] } };
  const modified: SparkDesignCanvasDocument = { ...base, files: { ...base.files, "A.dc.html": "<x-dc>Edited</x-dc>" } };
  for (const [mine, remote] of [[modified, removed], [removed, modified]] as const) {
    let state = reduce(createDesignEditorState(base), { type: "document.edit", manifest: mine.manifest, files: Object.fromEntries(Object.keys(base.files).map(file => [file, mine.files[file] ?? null])) });
    state = load(state, remote);
    assert.equal(state.conflicts?.length, 1);
    assert.ok(state.document.manifest.boards["A.dc.html"], "the unresolved board stays visible");
    assert.equal(SparkDesignCanvasDocumentSchema.safeParse(state.document).success, true);
    state = load(state, remote);
    assert.equal(state.conflicts?.length, 1, "a refresh must not erase the pending deletion choice");
    assert.equal(state.dirty, true);
    for (const choice of ["mine", "theirs"] as const) {
      const resolved = reduce(state, { type: "conflict.resolve", id: state.conflicts![0]!.id, choice });
      const expected = choice === "mine" ? mine : remote;
      assert.equal(!!resolved.document.manifest.boards["A.dc.html"], !!expected.manifest.boards["A.dc.html"]);
      assert.equal(resolved.document.files["A.dc.html"], expected.files["A.dc.html"]);
      assert.equal(SparkDesignCanvasDocumentSchema.safeParse(resolved.document).success, true);
    }
  }
});
test("keeping a board from a removed page restores its page and dependencies together", () => {
  const before: SparkDesignCanvasDocument = { ...base, manifest: { ...base.manifest, pages: [...base.manifest.pages, { id: "q", name: "Other" }], boards: { ...base.manifest.boards, "B.dc.html": { ...base.manifest.boards["B.dc.html"]!, page: "q" } } }, files: { ...base.files, "A.dc.html": '<x-dc><helmet><link rel="stylesheet" href="a.css"></helmet>A</x-dc>', "a.css": "h1{color:red}" } };
  const removed: SparkDesignCanvasDocument = { ...before, revision: "v2", manifest: { ...before.manifest, pages: [{ id: "q", name: "Other" }], boards: { "B.dc.html": before.manifest.boards["B.dc.html"]! }, order: ["B.dc.html"] }, files: { "B.dc.html": before.files["B.dc.html"]! } };
  let state = reduce(createDesignEditorState(before), { type: "board.patch", file: "A.dc.html", patch: { x: 25 } });
  state = load(state, removed);
  assert.equal(state.conflicts?.length, 1);
  assert.equal(SparkDesignCanvasDocumentSchema.safeParse(state.document).success, true);
  assert.equal(state.document.files["a.css"], before.files["a.css"]);
  const accepted = reduce(state, { type: "conflict.resolve", id: state.conflicts![0]!.id, choice: "theirs" });
  assert.equal(SparkDesignCanvasDocumentSchema.safeParse(accepted.document).success, true);
  assert.equal(accepted.document.manifest.pages.some(page => page.id === "p"), false);
  assert.equal(accepted.document.files["a.css"], undefined);
});
test("restoring a removed board preserves the independently merged shared dependencies", () => {
  const before: SparkDesignCanvasDocument = { ...base, files: {
    "A.dc.html": '<x-dc><helmet><link rel="stylesheet" href="shared.css"></helmet>A</x-dc>',
    "B.dc.html": '<x-dc><helmet><link rel="stylesheet" href="shared.css"></helmet>B</x-dc>',
    "shared.css": "h1{color:red}",
  } };
  const remote: SparkDesignCanvasDocument = { ...before, revision: "v2",
    manifest: { ...before.manifest, boards: { "B.dc.html": before.manifest.boards["B.dc.html"]! }, order: ["B.dc.html"] },
    files: { "B.dc.html": before.files["B.dc.html"]!, "shared.css": "h1{color:blue}" } };
  let state = reduce(createDesignEditorState(before), { type: "document.edit", files: { "A.dc.html": before.files["A.dc.html"]!.replace(">A<", ">Mine<") } });
  state = load(state, remote);
  assert.equal(state.conflicts?.length, 1);
  assert.equal(state.document.files["shared.css"], "h1{color:blue}");
  for (const choice of ["mine", "theirs"] as const) {
    const resolved = reduce(state, { type: "conflict.resolve", id: state.conflicts![0]!.id, choice });
    assert.equal(resolved.document.files["shared.css"], "h1{color:blue}");
    assert.equal(SparkDesignCanvasDocumentSchema.safeParse(resolved.document).success, true);
  }
});
test("simultaneous new pages, boards and order entries merge without replacing the other addition", () => {
  const mine = { ...base.manifest, pages: [...base.manifest.pages, { id: "mine", name: "Mine" }], boards: { ...base.manifest.boards, "C.dc.html": { x: 0, y: 0, w: 300, h: 400, page: "mine" } }, order: [...base.manifest.order, "C.dc.html"] };
  const remote = { ...base.manifest, pages: [...base.manifest.pages, { id: "remote", name: "Remote" }], boards: { ...base.manifest.boards, "D.dc.html": { x: 0, y: 0, w: 300, h: 400, page: "remote" } }, order: [...base.manifest.order, "D.dc.html"] };
  const merged = mergeSparkDesignManifest(base.manifest, mine, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(new Set(merged.manifest.order), new Set(["A.dc.html", "B.dc.html", "C.dc.html", "D.dc.html"]));
  assert.deepEqual(new Set(merged.manifest.pages.map(page => page.id)), new Set(["p", "mine", "remote"]));
});
test("different geometry fields merge, same field conflicts, and remote insertions survive local reorder", () => {
  const mine = { ...base.manifest, boards: { ...base.manifest.boards, "A.dc.html": { ...base.manifest.boards["A.dc.html"]!, x: 30 } }, order: ["B.dc.html", "A.dc.html"] };
  const remote = { ...base.manifest, boards: { ...base.manifest.boards, "A.dc.html": { ...base.manifest.boards["A.dc.html"]!, y: 50 } }, order: ["A.dc.html", "B.dc.html", "C.dc.html"] };
  const merged = mergeSparkDesignManifest(base.manifest, mine, remote);
  assert.deepEqual(merged.conflicts, []); assert.equal(merged.manifest.boards["A.dc.html"]!.x, 30); assert.equal(merged.manifest.boards["A.dc.html"]!.y, 50);
  assert.equal(merged.manifest.order.includes("C.dc.html"), true);
  assert.deepEqual(mergeSparkDesignManifest(base.manifest, mine, { ...remote, boards: { ...remote.boards, "A.dc.html": { ...remote.boards["A.dc.html"]!, x: 40 } } }).conflicts, [["boards", "A.dc.html", "x"]]);
});

test("only the first read shows loading; a background read keeps the canvas quiet", () => {
  let state = reduce(createDesignEditorState(base), { type: "load.begin", requestId: "first" });
  assert.equal(state.load.background, undefined);
  state = reduce(state, { type: "load.success", requestId: "first", document: base });
  state = reduce(state, { type: "load.begin", requestId: "again", background: true });
  assert.deepEqual(state.load, { status: "pending", requestId: "again", background: true });
  state = reduce(state, { type: "load.success", requestId: "again", document: base });
  assert.equal(state.load.background, undefined);
});
test("a publication received during another read remains queued after that read completes", () => {
  let state = reduce(createDesignEditorState(base), { type: "load.begin", requestId: "first" });
  state = reduce(state, { type: "load.queue" });
  state = reduce(state, { type: "load.success", requestId: "first", document: { ...base, revision: "first" } });
  assert.equal(state.load.queued, true);
  state = reduce(state, { type: "load.begin", requestId: "second" });
  assert.equal(state.load.queued, undefined);
});
