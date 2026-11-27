import assert from "node:assert/strict";
import test from "node:test";
import { createDesignEditorState, designEditorReducer as reduce } from "./designEditor";

test("a page is marked adopted in the canvas and the mark can be taken back, as an undoable edit", () => {
  let state = createDesignEditorState({
    manifest: { v: 3, title: "Shop", pages: [{ id: "a", name: "Proposal A" }, { id: "b", name: "Proposal B" }], boards: {}, order: [], notes: {} },
    files: {}, revision: "r1",
  });
  state = reduce(state, { type: "page.adopt", id: "b", adopted: true });
  assert.deepEqual(state.document.manifest.pages, [{ id: "a", name: "Proposal A" }, { id: "b", name: "Proposal B", adopted: true }]);
  assert.equal(state.dirty, true);
  state = reduce(state, { type: "page.adopt", id: "b", adopted: false });
  assert.deepEqual(state.document.manifest.pages[1], { id: "b", name: "Proposal B" }, "taking the mark back leaves no field behind");
  state = reduce(state, { type: "undo" });
  assert.equal(state.document.manifest.pages[1]?.adopted, true);
});
