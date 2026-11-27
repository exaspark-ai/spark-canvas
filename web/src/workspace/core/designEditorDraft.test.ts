import test from "node:test";
import assert from "node:assert/strict";
import { SparkDesignCanvasDocumentSchema, type SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { createDesignEditorState, designEditorReducer } from "./designEditor";
import { designEditorWithDraftReducer, hasDesignDraftChanges, type DesignEditorDraft } from "./designEditorDraft";
const remote: SparkDesignCanvasDocument = { revision: "base", manifest: { v: 3, title: "Remote", pages: [{ id: "page-1", name: "Page" }], boards: { "Main.dc.html": { x: 0, y: 0, w: 390, h: 844 } }, order: ["Main.dc.html"], notes: {} }, files: { "Main.dc.html": "<x-dc>Remote</x-dc>" } };
const draft: DesignEditorDraft = { version: 1, projectId: "project-a", token: "edit-1", baselineRevision: "base", updatedAt: 1, document: { ...remote, files: { "Main.dc.html": "<x-dc>Unsaved</x-dc>" } } };
function pending() { return designEditorReducer(createDesignEditorState(), { type: "load.begin", requestId: "load" }); }
test("same-baseline recovery restores dirty sources and permits versioned saving", () => {
  const state = designEditorWithDraftReducer(pending(), { type: "draft.restore", requestId: "load", draft, remote });
  assert.equal(state.document.files["Main.dc.html"], "<x-dc>Unsaved</x-dc>"); assert.equal(state.document.revision, "base"); assert.equal(state.dirty, true); assert.equal(state.save.status, "idle"); assert.equal(state.savedEpoch, 0);
});
test("recovery without a known baseline keeps the local edits and asks for review", () => {
  const updated = { ...remote, revision: "agent-update" };
  const state = designEditorWithDraftReducer(pending(), { type: "draft.restore", requestId: "load", draft, remote: updated });
  assert.equal(state.document.revision, "agent-update"); assert.equal(state.baseline, updated); assert.equal(state.document.files["Main.dc.html"], draft.document.files["Main.dc.html"]); assert.equal(state.save.status, "conflict"); assert.equal(state.save.remote?.revision, "agent-update"); assert.equal(state.dirty, true);
});
test("stale requests and already-edited state cannot be overwritten by recovery", () => {
  const initial = designEditorReducer(createDesignEditorState(remote), { type: "load.begin", requestId: "load" });
  assert.equal(designEditorWithDraftReducer(initial, { type: "draft.restore", requestId: "old", draft, remote }), initial);
  const changed = designEditorReducer(initial, { type: "document.edit", files: { "Main.dc.html": "<x-dc>New current edit</x-dc>" } });
  assert.equal(SparkDesignCanvasDocumentSchema.safeParse(changed.document).success, true);
  const recovered = designEditorWithDraftReducer(changed, { type: "draft.restore", requestId: "load", draft, remote });
  assert.equal(recovered.document.files["Main.dc.html"], "<x-dc>New current edit</x-dc>"); assert.equal(recovered.save.status, "idle");
});
test("an already-saved recovery record does not resurrect a dirty draft", () => {
  const saved = { ...draft.document, revision: "saved" };
  assert.equal(hasDesignDraftChanges(draft, saved), false);
  const state = designEditorWithDraftReducer(pending(), { type: "draft.restore", requestId: "load", draft, remote: saved });
  assert.equal(state.dirty, false); assert.equal(state.document.revision, "saved");
});

test("source object key order does not turn a lost successful save into a conflict", () => {
  const local = { ...draft, document: { ...draft.document, files: { "B.dc.html": "B", "A.dc.html": "A" } } };
  const saved = { ...local.document, revision: "saved", files: { "A.dc.html": "A", "B.dc.html": "B" }, manifest: { ...local.document.manifest, boards: { ...local.document.manifest.boards } } };
  assert.equal(hasDesignDraftChanges(local, saved), false);
  assert.equal(hasDesignDraftChanges(local, { ...saved, files: { ...saved.files, "A.dc.html": "Changed" } }), true);
  assert.equal(hasDesignDraftChanges(local, { ...saved, manifest: { ...saved.manifest, order: [...saved.manifest.order, "Another.dc.html"] } }), true);
});
