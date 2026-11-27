import assert from "node:assert/strict";
import test from "node:test";
import { createDesignEditorState, designEditorReducer, fitDesignCamera, zoomDesignCamera } from "./designEditor";
import { createDesignSceneState, designSceneReducer } from "./designScene";
import { createDesignFrameMountSelector } from "./designFrameMounts";

for (const kind of ["editor", "scene"] as const) test(`${kind} edits and undo preserve complete long-page height while width and world bounds stay unchanged`, () => {
  const reduce = kind === "scene" ? designSceneReducer : designEditorReducer;
  let state = createDesignSceneState(createDesignEditorState().document);
  const step = (action: Parameters<typeof designSceneReducer>[1]) => { state = (reduce as typeof designSceneReducer)(state, action); };
  step({ type: "board.add", file: "Page.dc.html", board: { x: 0, y: 0, w: 390, h: 8992 }, source: "<x-dc>Complete page</x-dc>" });
  assert.equal(state.document.manifest.boards["Page.dc.html"].h, 8992);
  step({ type: "board.patch", file: "Page.dc.html", patch: { title: "Renamed" } });
  assert.equal(state.document.manifest.boards["Page.dc.html"].h, 8992, "unrelated edits must not shorten a long page");
  step({ type: "board.patch", file: "Page.dc.html", patch: { h: 40000, w: 9000, x: 1e8 } });
  assert.equal(state.document.manifest.boards["Page.dc.html"].h, 32768);
  assert.equal(state.document.manifest.boards["Page.dc.html"].w, 8192);
  assert.equal(state.document.manifest.boards["Page.dc.html"].x, 1_000_000);
  step({ type: "undo" });
  assert.equal(state.document.manifest.boards["Page.dc.html"].h, 8992);
  step({ type: "redo" });
  assert.equal(state.document.manifest.boards["Page.dc.html"].h, 32768);
});

test("fit, wheel zoom and committed camera agree below five percent for long pages", () => {
  const bounds = { x: 0, y: 0, w: 1440, h: 32768 }, viewport = { width: 1200, height: 700 };
  const camera = fitDesignCamera(bounds, viewport);
  assert.ok(camera.scale >= .01 && camera.scale < .05);
  assert.ok(camera.y >= 64 - 1e-6);
  assert.ok(camera.y + bounds.h * camera.scale <= viewport.height - 64 + 1e-6);
  const committed = designEditorReducer(createDesignEditorState(), { type: "camera.set", camera });
  assert.deepEqual(committed.camera, camera);
  const zoomed = zoomDesignCamera(camera, .001, { x: 600, y: 350 });
  assert.equal(zoomed.scale, .01);
  assert.deepEqual(designEditorReducer(committed, { type: "camera.set", camera: zoomed }).camera, zoomed);
});

test("a long iframe remains mounted while the viewport moves from its header to footer", () => {
  const board = { x: 0, y: 0, w: 390, h: 8992 }, select = createDesignFrameMountSelector();
  const input = { page: "website", ids: ["Page.dc.html"], boards: { "Page.dc.html": board }, viewport: { width: 900, height: 700 }, selected: [], playing: [], limit: 10 };
  for (const y of [0, -4000, -8292]) assert.deepEqual([...select({ ...input, camera: { x: 0, y, scale: 1 } }, false)], ["Page.dc.html"]);
});
