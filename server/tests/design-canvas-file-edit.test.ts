import assert from "node:assert/strict";
import test from "node:test";
import { CANVAS_NOTE_INK, CANVAS_NOTE_WASH } from "@spark-canvas/contracts";
import { readDesignCanvas, saveDesignCanvas } from "../src/design/canvas-document";
import { createDesignSceneState, designSceneReducer } from "../../web/src/workspace/core/designScene";
import { canonicalText, sampleCanvas, sortedDeep, store, type Json } from "./canvas-file-fixture";

test("moving a reversed arrow, recolouring and resizing a sticky save as canonical canvas JSON with the rest untouched", async () => {
  const original = canonicalText(sampleCanvas());
  const f = store(original);
  const document = await readDesignCanvas(f.read);
  let state = createDesignSceneState(document);
  const reduce = (action: Parameters<typeof designSceneReducer>[1]) => { state = designSceneReducer(state, action); };
  // The editor measures stickies: note-1 is 240 wide and 60 high, note-2 360 wide and 100 high.
  const manifestNotes = state.document.manifest.notes;
  reduce({ type: "notes.layout", layouts: { "note-1": { note: manifestNotes["note-1"]!, w: 240, h: 60 }, "note-2": { note: manifestNotes["note-2"]!, w: 360, h: 100 } } });
  // 1. Move the reversed arrow (it starts at 310,450 and ends at 110,410) by 5,7.
  reduce({ type: "selection.set", selection: ["note:shape-6"] });
  reduce({ type: "selection.move", dx: 5, dy: 7 });
  // 2. Recolour a sticky, a rectangle and a line with palette colours.
  reduce({ type: "note.patch", id: "note-1", patch: { fill: CANVAS_NOTE_WASH.pink, stroke: CANVAS_NOTE_INK.blue } });
  reduce({ type: "note.patch", id: "shape-1", patch: { fill: CANVAS_NOTE_WASH.green } });
  reduce({ type: "note.patch", id: "shape-5", patch: { stroke: CANVAS_NOTE_INK.red } });
  // 3. Make a sticky wider and taller, and another one wider only.
  reduce({ type: "selection.set", selection: ["note:note-2"] });
  reduce({ type: "selection.resize", bounds: { x: 300, y: 60, w: 420, h: 250 } });
  reduce({ type: "notes.layout", layouts: { "note-1": { note: state.document.manifest.notes["note-1"]!, w: 240, h: 60 } } });
  reduce({ type: "selection.set", selection: ["note:note-1"] });
  reduce({ type: "selection.resize", bounds: { x: 40, y: 60, w: 300, h: 60 } });
  // 4. A turn on a note is whole degrees; a locked note does not turn.
  reduce({ type: "selection.set", selection: ["note:note-4", "note:note-9"] });
  reduce({ type: "selection.rotate", rotation: 12.6 });

  const saved = await saveDesignCanvas({ expectedRevision: document.revision, manifest: state.document.manifest, files: state.document.files }, f.deps);
  assert.deepEqual(f.writes, ["design/canvas.json"]);
  const text = f.files.get("design/canvas.json")!;
  const written = JSON.parse(text) as Json, before = JSON.parse(original) as Json;
  assert.ok(sortedDeep(written) && Object.keys(written)[0] === "v", "keys are sorted at every level, v first");
  assert.ok(text.endsWith("}\n") && text.includes('\n  "boards": {\n    "Main.dc.html": {'), "two-space indent and a final newline");

  assert.deepEqual(written.notes["shape-6"], { color: "green", css: { "stroke-width": "6" }, kind: "arrow", x: 315, x2: 115, y: 457, y2: 417 }, "the arrow's ends moved with it; no stale x2/y2");
  assert.deepEqual(written.notes["note-1"], { color: "blue", fill: "pink", text: "Hello sticky", w: 300, x: 40, y: 60 });
  assert.deepEqual(written.notes["shape-1"], { color: "green", h: 120, kind: "rect", w: 200, x: 10, y: 20 });
  assert.deepEqual(written.notes["shape-5"], { color: "red", kind: "line", x: 100, x2: 300, y: 400, y2: 400 });
  assert.deepEqual(written.notes["note-2"], { bold: true, color: "blue", fill: "teal", italic: true, maxH: 250, rotate: -15, size: 24, text: "Big blue sticky\nwith lines", w: 420, x: 300, y: 60 });
  assert.deepEqual(written.notes["note-4"], { bold: false, kind: "title1", rotate: 13, size: 24, text: "Small text", w: 240, x: 0, y: -420 });
  assert.deepEqual(written.notes["note-9"], before.notes["note-9"], "unknown keys ride along, and a locked note stays as it was");
  for (const id of Object.keys(before.notes)) if (!["shape-6", "note-1", "shape-1", "shape-5", "note-2", "note-4"].includes(id)) assert.deepEqual(written.notes[id], before.notes[id], `${id} is untouched`);
  for (const key of ["designSystemTokens", "leftOut", "source", "boards", "pages", "order", "title", "attachments", "designSystems", "createdOnFiles"]) assert.deepEqual(written[key], before[key], key);
  assert.deepEqual(written.launch, before.launch, "launch's own extra key survives");
  const arrow = saved.manifest.notes["shape-6"]!;
  assert.deepEqual([arrow.type, arrow.x, arrow.y, arrow.w, arrow.h, arrow.points], ["arrow", 115, 417, 200, 40, [[200, 40], [0, 0]]], "the saved copy the editor adopts is the file, read back");
});
