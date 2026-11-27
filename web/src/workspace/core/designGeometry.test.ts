import assert from "node:assert/strict";
import test from "node:test";
import { SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT, SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE, SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE, SparkDesignCanvasDocumentSchema } from "@spark-canvas/contracts";
import { createDesignEditorState, designEditorReducer } from "./designEditor";
import { createDesignSceneState, designSceneReducer } from "./designScene";

for (const kind of ["editor", "scene"] as const) test(`${kind} creation, property edits and resizing stay saveable within the shared geometry contract`, () => {
  const reduce = kind === "scene" ? designSceneReducer : designEditorReducer;
  let state = createDesignSceneState(createDesignEditorState().document);
  const step = (action: Parameters<typeof designSceneReducer>[1]) => {
    state = (reduce as typeof designSceneReducer)(state, action);
    assert.equal(SparkDesignCanvasDocumentSchema.safeParse(state.document).success, true, action.type);
  };
  step({ type: "board.add", file: "Main.dc.html", board: { x: 1e308, y: -1e308, w: 1e308, h: 1 }, source: "<x-dc>Design</x-dc>" });
  assert.equal(state.document.manifest.boards["Main.dc.html"]?.w, SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE);
  assert.equal(state.document.manifest.boards["Main.dc.html"]?.x, SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE);
  step({ type: "board.patch", file: "Main.dc.html", patch: { x: 0, y: 0, w: 20, h: 24 } });
  assert.equal(state.document.manifest.boards["Main.dc.html"]?.w, 20, "small reusable component artboards remain supported");
  step({ type: "selection.set", selection: ["board:Main.dc.html"] });
  step({ type: "gesture.begin" });
  step({ type: "selection.resize", bounds: { x: 0, y: 0, w: 100_000, h: 100_000 } });
  step({ type: "gesture.commit" });
  assert.equal(state.document.manifest.boards["Main.dc.html"]?.w, SPARK_DESIGN_CANVAS_MAX_ARTBOARD_SIZE);
  assert.equal(state.document.manifest.boards["Main.dc.html"]?.h, SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT);
  step({ type: "undo" });
  assert.equal(state.document.manifest.boards["Main.dc.html"]?.w, 20);
  step({ type: "redo" });
  step({ type: "selection.move", dx: 1e308, dy: -1e308 });
  assert.equal(state.document.manifest.boards["Main.dc.html"]?.x, SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE);
  step({ type: "selection.duplicate", suffix: "copy" });
  assert.equal(Object.keys(state.document.manifest.boards).length, 2);
  step({ type: "note.add", id: "line", note: { x: 1e308, y: -1e308, w: 1e308, h: 0, maxH: 1e308, type: "line", points: [[0, 0], [1e308, -1e308]] } });
  const line = state.document.manifest.notes.line!;
  assert.equal(line.h, 0);
  assert.equal(line.w, SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE);
  assert.deepEqual(line.points?.[1], [SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE, -SPARK_DESIGN_CANVAS_MAX_WORLD_COORDINATE]);
});

test("geometry constraints preserve unrelated document extensions and source sharing", () => {
  let state = createDesignEditorState();
  state = designEditorReducer(state, { type: "board.add", file: "Main.dc.html", board: { x: 0, y: 0, w: 390, h: 844, extension: { content: "keep" } }, source: "<x-dc>Design</x-dc>" });
  const source = state.document.files["Main.dc.html"];
  state = designEditorReducer(state, { type: "board.patch", file: "Main.dc.html", patch: { w: 1e308 } });
  assert.deepEqual(state.document.manifest.boards["Main.dc.html"]?.extension, { content: "keep" });
  assert.equal(state.document.files["Main.dc.html"], source);
});
