import assert from "node:assert/strict";
import test from "node:test";
import type { SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { createDesignEditorState, designEditorReducer as reduce, type DesignEditorState } from "./designEditor";
import { designEditorCanSave, designReloadStep, isCanvasReloadShortcut } from "./designEditorSync";
import { designEditorWithDraftReducer } from "./designEditorDraft";
import { designProjectionNeedsRead } from "./designEditorSync";
import { createDesignSceneState, designSceneReducer } from "./designScene";

const base: SparkDesignCanvasDocument = {
  revision: "r1", manifest: { v: 3, title: "Project", pages: [{ id: "page", name: "Page" }],
    boards: { "A.dc.html": { x: 0, y: 0, w: 390, h: 800 }, "B.dc.html": { x: 450, y: 0, w: 390, h: 800 } },
    order: ["A.dc.html", "B.dc.html"], notes: {} },
  files: { "A.dc.html": "A", "B.dc.html": "B" },
};
function load(state: DesignEditorState, document: SparkDesignCanvasDocument) {
  return reduce(reduce(state, { type: "load.begin", requestId: "refresh" }), { type: "load.success", requestId: "refresh", document });
}
function edited() { return reduce(createDesignEditorState(base), { type: "document.edit", files: { "A.dc.html": "My edit" } }); }

test("refreshing the unchanged remote preserves local work without a false conflict", () => {
  const local = { ...edited(), camera: { x: 44, y: -20, scale: .77 }, selection: ["board:A.dc.html"] };
  const result = load(local, base);
  assert.equal(result.document.files["A.dc.html"], "My edit");
  assert.equal(result.save.status, "idle");
  assert.equal(result.dirty, true);
  assert.deepEqual(result.camera, local.camera);
  assert.deepEqual(result.selection, local.selection);
});

test("an AI update to another file merges, while overlapping source edits require review", () => {
  const remote = { ...base, revision: "r2", files: { ...base.files, "B.dc.html": "AI edit" } };
  const merged = load(edited(), remote);
  assert.deepEqual(merged.document.files, { "A.dc.html": "My edit", "B.dc.html": "AI edit" });
  assert.equal(merged.document.revision, "r2");
  assert.equal(merged.baseline, remote);
  assert.equal(merged.save.status, "idle");
  const overlap = load(edited(), { ...remote, files: { ...remote.files, "A.dc.html": "AI changed the same file" } });
  assert.equal(overlap.document.files["A.dc.html"], "My edit");
  assert.equal(overlap.document.revision, "r2");
  assert.equal(overlap.save.status, "conflict");
  assert.equal(overlap.save.remote?.revision, "r2");
});

test("a queued refresh is consumed by one read; failures retain the previous canvas", () => {
  let state = reduce(createDesignEditorState(base), { type: "load.queue" });
  assert.equal(state.load.queued, true);
  state = reduce(state, { type: "load.begin", requestId: "refresh" });
  assert.equal(state.load.queued, undefined);
  state = reduce(state, { type: "load.error", requestId: "refresh", error: "Offline" });
  assert.equal(state.document, base);
  assert.equal(state.load.status, "error");
  assert.equal(state.load.queued, undefined, "an error does not start a retry loop");
});

test("a no-op refresh retains undo, while a real remote merge cannot undo remote work", () => {
  let state = designSceneReducer(createDesignSceneState(base), { type: "document.edit", files: { "A.dc.html": "My edit" } });
  const past = state.past;
  state = designSceneReducer(state, { type: "load.begin", requestId: "read" });
  state = designSceneReducer(state, { type: "load.success", requestId: "read", document: { ...base, revision: "r2" } });
  assert.equal(state.past.length, past.length);
  assert.equal(state.past[0].document, past[0].document);
  state = designSceneReducer(state, { type: "load.begin", requestId: "new" });
  state = designSceneReducer(state, { type: "load.success", requestId: "new", document: { ...base, revision: "r3", files: { ...base.files, "B.dc.html": "Remote change" } } });
  assert.equal(state.past.length, 0);
  assert.equal(state.document.files["B.dc.html"], "Remote change");
  const unchanged = load(createDesignEditorState(base), base);
  assert.equal(unchanged.document, base);
});

test("a successful in-flight save records its snapshot, never the newer local edit", () => {
  let state = reduce(edited(), { type: "save.begin", requestId: "save" });
  state = reduce(state, { type: "document.edit", files: { "B.dc.html": "New local edit" } });
  state = reduce(state, { type: "save.success", requestId: "save", revision: "r2" });
  assert.equal(state.baseline?.files["B.dc.html"], "B");
  assert.equal(state.document.files["B.dc.html"], "New local edit");
  assert.equal(state.dirty, true);
});

test("recovering a new draft uses its baseline to merge independent AI changes", () => {
  const remote = { ...base, revision: "r2", files: { ...base.files, "B.dc.html": "AI edit" } };
  const pending = reduce(createDesignEditorState(), { type: "load.begin", requestId: "restore" });
  const result = designEditorWithDraftReducer(pending, { type: "draft.restore", requestId: "restore", remote,
    draft: { version: 1, projectId: "project", token: "draft", baselineRevision: "r1", baseline: base, document: edited().document, updatedAt: 1 } });
  assert.deepEqual(result.document.files, { "A.dc.html": "My edit", "B.dc.html": "AI edit" });
  assert.equal(result.save.status, "idle");
  assert.equal(result.dirty, true);
});


test("a read overtaken by a gesture keeps the gesture intact and queues a fresh read", () => {
  let state = designSceneReducer(createDesignSceneState(base), { type: "load.begin", requestId: "read" });
  state = designSceneReducer(state, { type: "selection.set", selection: ["board:A.dc.html"] });
  state = designSceneReducer(state, { type: "gesture.begin", label: "Move" });
  state = designSceneReducer(state, { type: "selection.move", dx: 50, dy: 0 });
  state = designSceneReducer(state, { type: "load.defer", requestId: "read" });
  assert.equal(state.document.manifest.boards["A.dc.html"].x, 50);
  assert.ok(state.gesture);
  assert.equal(state.load.queued, true);
  state = designSceneReducer(state, { type: "gesture.commit" });
  state = designSceneReducer(state, { type: "load.begin", requestId: "after-edit" });
  state = designSceneReducer(state, { type: "load.success", requestId: "after-edit", document: { ...base, revision: "r2", files: { ...base.files, "B.dc.html": "External change" } } });
  assert.equal(state.document.manifest.boards["A.dc.html"].x, 50);
  assert.equal(state.document.files["B.dc.html"], "External change");
  assert.equal(state.load.queued, undefined);
});

test("a manual refresh retries a failed first read, waits for an edit, settles a conflict, saves edits, then reads", () => {
  const open = { opened: true, reading: false };
  assert.equal(designReloadStep({ ...open, editing: true, dirty: true, conflict: true }), "wait");
  assert.equal(designReloadStep({ ...open, editing: false, dirty: true, conflict: true }), "resolve");
  assert.equal(designReloadStep({ ...open, editing: false, dirty: true, conflict: false }), "save");
  assert.equal(designReloadStep({ ...open, editing: false, dirty: false, conflict: false }), "read");
  // Before the canvas opens: its first read brings the latest; one that failed is read again, so a refresh recovers.
  assert.equal(designReloadStep({ opened: false, reading: true, editing: false, dirty: false, conflict: false }), "skip");
  assert.equal(designReloadStep({ opened: false, reading: false, editing: false, dirty: false, conflict: false }), "open");
});

test("⌘R, Ctrl+R and F5 refresh the canvas; R alone stays the rectangle tool", () => {
  const key = (value: string, extra: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {}) =>
    isCanvasReloadShortcut({ key: value, metaKey: false, ctrlKey: false, altKey: false, ...extra });
  assert.equal(key("r", { metaKey: true }), true);
  assert.equal(key("R", { ctrlKey: true }), true);
  assert.equal(key("F5"), true);
  assert.equal(key("r"), false);
  assert.equal(key("r", { metaKey: true, altKey: true }), false);
  assert.equal(key("s", { metaKey: true }), false);
});
