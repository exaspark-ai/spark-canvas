import assert from "node:assert/strict";
import test from "node:test";
import type { SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { createDesignSceneState, designSceneReducer as reduce, type DesignSceneState } from "./designScene";
import { designEditorCanSave } from "./designEditorSync";
import type { DesignEditorDraft } from "./designEditorDraft";

const page = [{ id: "page", name: "Page" }];
/** What this browser read on the last visit. */
const copy: SparkDesignCanvasDocument = {
  revision: "copy", manifest: { v: 3, title: "Shop", pages: page, boards: { "Home.dc.html": { x: 0, y: 0, w: 390, h: 844 } }, order: ["Home.dc.html"], notes: {} },
  files: { "Home.dc.html": "<x-dc>Home</x-dc>" },
};
/** What the canvas holds now: the Agent added a board while the project was idle. */
const latest: SparkDesignCanvasDocument = {
  revision: "latest", manifest: { ...copy.manifest, boards: { ...copy.manifest.boards, "Cart.dc.html": { x: 450, y: 0, w: 390, h: 844 } }, order: ["Home.dc.html", "Cart.dc.html"] },
  files: { ...copy.files, "Cart.dc.html": "<x-dc>Cart</x-dc>" },
};
/** Each visit resets the editor and begins the read that opens the canvas. */
function opening(): DesignSceneState {
  const reset = reduce(createDesignSceneState(), { type: "document.replace", document: createDesignSceneState().document });
  return reduce(reset, { type: "load.begin", requestId: "open" });
}
function canSave(state: DesignSceneState) {
  return !!state.baseline && designEditorCanSave({ dirty: state.dirty, editing: false, saveStatus: state.save.status, loadStatus: state.load.status, refreshQueued: state.load.queued });
}

test("the copy shows while the opening read is pending, then the read replaces it", () => {
  const shown = reduce(opening(), { type: "load.local", requestId: "open", document: copy });
  assert.equal(shown.localCopy, true);
  assert.deepEqual(shown.document.manifest.order, ["Home.dc.html"]);
  assert.equal(shown.load.status, "pending");
  assert.equal(shown.baseline, undefined, "nothing in the copy can be published");
  assert.equal(shown.dirty, false);
  assert.equal(canSave(shown), false);
  for (const edit of [
    { type: "document.edit", files: { "Home.dc.html": "<x-dc>Mine</x-dc>" } },
    { type: "selection.delete" },
    { type: "page.add", id: "page-2", name: "Page 2" },
    { type: "save.begin", requestId: "save" },
    { type: "media.add", media: { id: "media:1", kind: "asset", x: 0, y: 0, w: 10, h: 10 } },
  ] as const) assert.deepEqual(reduce(shown, edit), shown, `${edit.type} must not change the copy`);
  const viewed = reduce(reduce(shown, { type: "camera.set", camera: { x: 4, y: 5, scale: .5 } }), { type: "selection.set", selection: ["board:Home.dc.html"] });
  assert.deepEqual(viewed.camera, { x: 4, y: 5, scale: .5 });
  assert.deepEqual(viewed.selection, ["board:Home.dc.html"]);

  const read = reduce(viewed, { type: "load.success", requestId: "open", document: latest });
  assert.equal(read.localCopy, undefined);
  assert.equal(read.document, latest);
  assert.equal(read.baseline, latest);
  assert.equal(read.load.status, "idle");
  assert.equal(read.dirty, false);
  assert.deepEqual(read.camera, viewed.camera, "the view the person is looking at stays");
  const edited = reduce(read, { type: "document.edit", files: { "Cart.dc.html": "<x-dc>My cart</x-dc>" } });
  assert.equal(edited.dirty, true);
  assert.equal(canSave(edited), true, "the read canvas is editable and saves again");
});

test("a read with the copy's content keeps the shown document and confirms it", () => {
  const shown = reduce(opening(), { type: "load.local", requestId: "open", document: copy });
  const read = reduce(shown, { type: "load.success", requestId: "open", document: { ...copy, files: { ...copy.files } } });
  assert.equal(read.localCopy, undefined);
  assert.equal(read.document.files, shown.document.files, "unchanged boards are not redrawn");
  assert.equal(read.baseline?.revision, "copy");
  assert.equal(read.dirty, false);
});

test("a failed read keeps the copy shown, unsynced, with an error the person can retry", () => {
  const shown = reduce(opening(), { type: "load.local", requestId: "open", document: copy });
  const failed = reduce(shown, { type: "load.error", requestId: "open", error: "Service temporarily unavailable" });
  assert.equal(failed.localCopy, true);
  assert.equal(failed.document, shown.document);
  assert.deepEqual(failed.load, { status: "error", requestId: "open", error: "Service temporarily unavailable" });
  assert.equal(failed.baseline, undefined);
  assert.equal(canSave(failed), false, "an error never makes the copy savable");
  assert.deepEqual(reduce(failed, { type: "document.edit", files: { "Home.dc.html": "<x-dc>Mine</x-dc>" } }), failed);

  const retrying = reduce(failed, { type: "load.begin", requestId: "retry" });
  assert.equal(retrying.localCopy, true);
  assert.equal(retrying.load.status, "pending");
  const read = reduce(retrying, { type: "load.success", requestId: "retry", document: latest });
  assert.equal(read.localCopy, undefined);
  assert.equal(read.document, latest);
});

test("a copy found after the opening read failed still shows, with that error", () => {
  const failed = reduce(opening(), { type: "load.error", requestId: "open", error: "Offline" });
  const shown = reduce(failed, { type: "load.local", requestId: "open", document: copy });
  assert.equal(shown.localCopy, true);
  assert.deepEqual(shown.document.manifest.order, ["Home.dc.html"]);
  assert.equal(shown.load.status, "error");
  assert.equal(shown.load.error, "Offline");
});

test("unsaved edits recovered on opening replace the copy together with the read", () => {
  const shown = reduce(opening(), { type: "load.local", requestId: "open", document: copy });
  const draft: DesignEditorDraft = { version: 1, projectId: "project", token: "draft", baselineRevision: "latest", baseline: latest, updatedAt: 1, document: { ...latest, files: { ...latest.files, "Home.dc.html": "<x-dc>My home</x-dc>" } } };
  const restored = reduce(shown, { type: "draft.restore", requestId: "open", draft, remote: latest });
  assert.equal(restored.localCopy, undefined);
  assert.equal(restored.dirty, true);
  assert.equal(restored.baseline, latest);
  assert.equal(restored.document.files["Home.dc.html"], "<x-dc>My home</x-dc>");
  assert.equal(restored.document.files["Cart.dc.html"], "<x-dc>Cart</x-dc>");
});
