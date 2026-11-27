import assert from "node:assert/strict";
import test from "node:test";
import { SPARK_DESIGN_CANVAS_MAX_BYTES, SparkDesignCanvasDocumentSchema, type SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { createDesignEditorState, designEditorReducer } from "./designEditor";
import { createDesignSceneState, designSceneReducer, type DesignSceneState } from "./designScene";
import { boundDesignHistory, DESIGN_HISTORY_MAX_BYTES, DESIGN_HISTORY_MAX_STEPS, shareDesignValue } from "./designHistory";

function document(count = 1000): SparkDesignCanvasDocument {
  const value = createDesignEditorState().document;
  for (let index = 0; index < count; index++) {
    const file = `Screen-${index}.dc.html`;
    value.manifest.order.push(file);
    value.manifest.boards[file] = { x: index % 40 * 500, y: Math.floor(index / 40) * 1000, w: 390, h: 844, page: "page-1" };
    value.files[file] = `<x-dc><h1>Screen ${index}</h1><p>${"Review the screen. ".repeat(5)}</p></x-dc>`;
  }
  return value;
}
function save(state: DesignSceneState, id: number): DesignSceneState {
  state = designSceneReducer(state, { type: "save.begin", requestId: String(id) });
  const response = JSON.parse(JSON.stringify(state.document)) as SparkDesignCanvasDocument;
  response.revision = `revision-${id}`;
  return designSceneReducer(state, { type: "save.success", requestId: String(id), revision: response.revision, document: response });
}
function usage(state: ReturnType<typeof createDesignSceneState>): number {
  assert.equal(state.historyUsage?.past ?? 0, state.past.reduce((bytes, entry) => bytes + (entry.retainedBytes ?? 0), 0));
  assert.equal(state.historyUsage?.future ?? 0, state.future.reduce((bytes, entry) => bytes + (entry.retainedBytes ?? 0), 0));
  const bytes = (state.historyUsage?.past ?? 0) + (state.historyUsage?.future ?? 0);
  assert.ok(bytes >= 0 && bytes <= DESIGN_HISTORY_MAX_BYTES);
  return bytes;
}

test("server save values regain structural sharing without losing normalization or extension fields", () => {
  const before = document(2);
  before.manifest.extension = { items: [{ title: "Old" }, { title: "Unchanged" }], removed: true };
  const response = JSON.parse(JSON.stringify(before));
  response.revision = "next";
  response.manifest.extension.items[0].title = "Normalized";
  delete response.manifest.extension.removed;
  response.manifest.extension.added = true;
  const shared = shareDesignValue(before, response);
  assert.deepEqual(shared, response);
  assert.equal(shared.files, before.files);
  assert.equal(shared.manifest.boards, before.manifest.boards);
  assert.equal((shared.manifest.extension as typeof response.manifest.extension).items[1], (before.manifest.extension as typeof response.manifest.extension).items[1]);
  assert.notEqual(shared.manifest.extension, before.manifest.extension);
  assert.equal(Object.prototype.hasOwnProperty.call(shared.manifest.extension, "removed"), false);
});

test("a thousand-artboard long editing session retains 1200 geometry undos across real JSON save responses", () => {
  let state = createDesignSceneState(document());
  const sources = state.document.files, unchanged = state.document.manifest.boards["Screen-999.dc.html"];
  state = designSceneReducer(state, { type: "selection.set", selection: ["board:Screen-0.dc.html"] });
  for (let index = 1; index <= 1200; index++) {
    state = designSceneReducer(state, { type: "selection.move", dx: 1, dy: 0 });
    state = save(state, index);
    assert.ok(state.document.files === sources, "saving geometry must not retain fresh copies of every HTML source");
    assert.equal(state.document.manifest.boards["Screen-999.dc.html"], unchanged);
  }
  assert.equal(state.past.length, 1200);
  assert.ok(usage(state) < DESIGN_HISTORY_MAX_BYTES / 2, "unchanged sources are not charged per history entry");
  assert.equal(state.document.manifest.order.length, 1000);
  for (let index = 0; index < 100; index++) state = designSceneReducer(state, { type: "undo" });
  assert.equal(state.document.manifest.boards["Screen-0.dc.html"]?.x, 1100);
  usage(state);
  for (let index = 0; index < 100; index++) state = designSceneReducer(state, { type: "redo" });
  assert.equal(state.document.manifest.boards["Screen-0.dc.html"]?.x, 1200);
  assert.equal(state.document.revision, "revision-1200");
  usage(state);
});

test("large source revisions stay within the retained-data budget without dropping nodes or recent undo/redo", () => {
  let state = createDesignSceneState(document());
  for (let index = 1; index <= 140; index++) {
    const source = `<x-dc><h1>Version ${index}</h1><p>${"x".repeat(512 * 1024)}</p></x-dc>`;
    state = designSceneReducer(state, { type: "document.edit", files: { "Screen-0.dc.html": source } });
    usage(state);
  }
  assert.ok(state.past.length > 100 && state.past.length < 140);
  assert.equal(state.document.manifest.order.length, 1000);
  assert.equal(Object.keys(state.document.files).length, 1000);
  for (let index = 0; index < 20; index++) state = designSceneReducer(state, { type: "undo" });
  assert.match(state.document.files["Screen-0.dc.html"]!, /Version 120/);
  usage(state);
  for (let index = 0; index < 20; index++) state = designSceneReducer(state, { type: "redo" });
  assert.match(state.document.files["Screen-0.dc.html"]!, /Version 140/);
  usage(state);
});

test("author-defined extension keys count toward the history budget as well as their values", () => {
  let state = createDesignSceneState(document(1));
  for (let index = 0; index < 70; index++) {
    const manifest = { ...state.document.manifest, extension: { [`${"界".repeat(1024 * 1024)}${index}`]: index } };
    if (!index) {
      assert.equal(SparkDesignCanvasDocumentSchema.safeParse({ ...state.document, manifest }).success, true);
      assert.ok(Buffer.byteLength(JSON.stringify({ ...state.document, manifest })) < SPARK_DESIGN_CANVAS_MAX_BYTES);
    }
    state = designSceneReducer(state, { type: "document.edit", manifest });
    usage(state);
  }
  assert.ok(state.past.length < 70 && state.past.length > 50);
  assert.ok(state.historyUsage!.past > 100 * 1024 * 1024);
  state = designSceneReducer(state, { type: "undo" });
  assert.equal(Object.values(state.document.manifest.extension as Record<string, number>)[0], 68);
  usage(state);
});

test("gesture moves do not rescan history and cancelling preserves redo and accounting", () => {
  let state = createDesignSceneState(document());
  state = designSceneReducer(state, { type: "selection.set", selection: ["board:Screen-0.dc.html"] });
  for (let index = 0; index < 10; index++) state = designSceneReducer(state, { type: "selection.move", dx: 1, dy: 0 });
  state = designSceneReducer(state, { type: "undo" });
  const history = state.historyUsage, future = state.future;
  state = designSceneReducer(state, { type: "gesture.begin" });
  for (let index = 0; index < 100; index++) {
    state = designSceneReducer(state, { type: "selection.move", dx: 1, dy: 0 });
    assert.equal(state.historyUsage?.past, history?.past);
    assert.equal(state.past.length, 9);
  }
  state = designSceneReducer(state, { type: "gesture.cancel" });
  assert.equal(state.document.manifest.boards["Screen-0.dc.html"]?.x, 9);
  assert.equal(state.future, future);
  assert.deepEqual(state.historyUsage, history);
  usage(state);
  // Accessing a distant snapshot would expose an accidental O(history * nodes)
  // scan on an ordinary edit. The current document and tail remain valid.
  Object.defineProperty(state.past[0], "document", { get() { throw new Error("Old history was rescanned"); } });
  assert.doesNotThrow(() => { state = designSceneReducer(state, { type: "selection.move", dx: 1, dy: 0 }); });
});

test("committing a new gesture releases the abandoned redo branch instead of nesting it in undo", () => {
  for (const reducer of [designEditorReducer, designSceneReducer] as const) {
    let state = createDesignSceneState(document(1));
    state = reducer(state, { type: "selection.set", selection: ["board:Screen-0.dc.html"] }) as DesignSceneState;
    state = reducer(state, { type: "selection.move", dx: 1, dy: 0 }) as DesignSceneState;
    state = reducer(state, { type: "undo" }) as DesignSceneState;
    assert.equal(state.future.length, 1);
    state = reducer(state, { type: "gesture.begin" }) as DesignSceneState;
    state = reducer(state, { type: "selection.move", dx: 3, dy: 0 }) as DesignSceneState;
    state = reducer(state, { type: "gesture.commit" }) as DesignSceneState;
    assert.equal(state.future.length, 0);
    assert.equal(state.past.length, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(state.past[0]!, "future"), false);
    assert.equal(Object.prototype.hasOwnProperty.call(state.past[0]!, "wasDirty"), false);
    usage(state);
  }
});

test("merged edits replace the cost of one entry and new edits discard redo costs", () => {
  let state = createDesignSceneState(document(2));
  for (let index = 0; index < 20; index++) state = designSceneReducer(state, { type: "board.patch", file: "Screen-0.dc.html", patch: { title: `A${index}` }, mergeKey: "title" });
  assert.equal(state.past.length, 1); usage(state);
  state = designSceneReducer(state, { type: "undo" });
  assert.equal(state.past.length, 0); assert.equal(state.future.length, 1); usage(state);
  state = designSceneReducer(state, { type: "board.patch", file: "Screen-1.dc.html", patch: { title: "New branch" } });
  assert.equal(state.future.length, 0); assert.equal(state.historyUsage?.future, 0); usage(state);
});

test("very small edits have a generous step bound as well as a byte budget, without changing the document", () => {
  const before = createDesignSceneState(document(1));
  const past = Array.from({ length: DESIGN_HISTORY_MAX_STEPS + 5 }, (_, index) => ({ document: before.document, selection: [], page: "page-1", label: String(index), designChanged: true, mediaEdits: [] }));
  const after = boundDesignHistory(before, { ...before, past });
  assert.equal(after.past.length, DESIGN_HISTORY_MAX_STEPS);
  assert.equal(after.past[0]?.label, "5");
  assert.equal(after.past.at(-1)?.label, String(DESIGN_HISTORY_MAX_STEPS + 4));
  assert.equal(after.document, before.document);
  assert.equal(before.past.length, 0);
  usage(after);
});
