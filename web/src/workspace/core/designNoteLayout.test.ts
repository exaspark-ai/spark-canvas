import test from "node:test";
import assert from "node:assert/strict";
import type { SparkDesignCanvasDocument, SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { designNoteAutoLayout, resolveDesignNoteLayout } from "./designNoteLayout";
import { createDesignSceneState, designSceneReducer, sceneBounds } from "./designScene";
import { createDesignSceneProjectionSelector } from "./designSceneProjection";

const title: SparkDesignCanvasNote = { type: "title", text: "股票详情（币安的美股和 ETF，示例 T-Mobile US）", x: 0, y: 20, w: 240, h: 90, maxW: 2270, size: 72, bold: true };
function fixture(note = title) {
  const document: SparkDesignCanvasDocument = { revision: "r1", files: {}, manifest: { v: 3, title: "Design", pages: [{ id: "one", name: "One" }], order: [], boards: {}, notes: { title: note } } };
  return { ...createDesignSceneState(document), selection: ["note:title"] };
}
test("imported title uses natural width and wraps at its authored maximum", () => {
  assert.deepEqual(resolveDesignNoteLayout(title, { w: 1636.2, h: 90 }), { note: title, w: 1637, h: 90 });
  assert.equal(resolveDesignNoteLayout(title, { w: 3000, h: 180 }).w, 2270);
  assert.equal(resolveDesignNoteLayout(title, { w: 2270, h: 180 }).h, 180);
});
test("long notes grow to content height and retain explicit height limits", () => {
  const note = { ...title, type: "note" as const, h: undefined, maxH: 900 };
  assert.deepEqual(resolveDesignNoteLayout(note, { w: 240, h: 780 }), { note, w: 240, h: 780 });
  assert.equal(resolveDesignNoteLayout(note, { w: 240, h: 1200 }).h, 900);
  assert.deepEqual(designNoteAutoLayout({ ...title, textSizing: "fixed" }), { width: false, height: false });
});
test("measured geometry updates selection and minimap without dirtying files or history", () => {
  const original = fixture(), project = createDesignSceneProjectionSelector(), media = new Map(), drafts = new Map();
  const before = project(original, media, drafts, undefined, true);
  const state = designSceneReducer(original, { type: "notes.layout", layouts: { title: resolveDesignNoteLayout(title, { w: 1637, h: 90 }) } });
  assert.equal(state.document, original.document);
  assert.equal(state.dirty, false);
  assert.equal(state.past.length, 0);
  assert.deepEqual(sceneBounds(state), { x: 0, y: 20, w: 1637, h: 90 });
  const after = project(state, media, drafts, undefined, true);
  assert.notEqual(after, before);
  assert.equal(after.notes[0][1].w, 1637);
  assert.equal(after.minimapObjects[0].w, 1637);
  const moved = designSceneReducer(state, { type: "selection.move", dx: 40, dy: 30 });
  assert.equal(moved.document.manifest.notes.title.w, 240);
  assert.equal(moved.document.manifest.notes.title.h, 90);
});
test("stale measurements cannot apply to edited text; resizing sets the stored limits and undo restores them", () => {
  let state = designSceneReducer(fixture(), { type: "notes.layout", layouts: { title: resolveDesignNoteLayout(title, { w: 1637, h: 90 }) } });
  state = designSceneReducer(state, { type: "selection.resize", bounds: { x: 0, y: 20, w: 800, h: 180 } });
  const resized = state.document.manifest.notes.title;
  assert.equal(resized.maxW, 800);
  assert.equal(resized.maxH, 180);
  assert.equal(resized.textSizing, undefined);
  state = designSceneReducer(state, { type: "undo" });
  assert.equal(state.document.manifest.notes.title.maxW, 2270);
  assert.equal(state.document.manifest.notes.title.maxH, undefined);
  assert.equal(sceneBounds(state)?.w, 1637);
  state = designSceneReducer(state, { type: "note.patch", id: "title", patch: { text: "New title" } });
  const stale = designSceneReducer(state, { type: "notes.layout", layouts: { title: resolveDesignNoteLayout(title, { w: 9000, h: 90 }) } });
  assert.equal(sceneBounds(stale)?.w, 240);
});
test("a title wider than its limit shrinks first and wraps only below 24 px", () => {
  const limited = { ...title, maxW: 1000, maxH: undefined };
  const shrunk = resolveDesignNoteLayout(limited, { w: 2000, h: 111 });
  assert.equal(shrunk.scale, .5);
  assert.equal(shrunk.w, 1000);
  assert.equal(shrunk.h, 56);
  assert.equal(shrunk.wrap, undefined);
  // 24 / 72 = 1/3 is the smallest scale; past it the text wraps at maxW / scale, still drawn at that scale.
  const wrapped = resolveDesignNoteLayout(limited, { w: 6000, h: 111, heightAt: (width) => { assert.equal(width, 3000); return 333; } });
  assert.deepEqual({ w: wrapped.w, h: wrapped.h, wrap: wrapped.wrap, innerWidth: wrapped.innerWidth }, { w: 1000, h: 111, wrap: true, innerWidth: 3000 });
  assert.ok(Math.abs(wrapped.scale! - 1 / 3) < 1e-9);
});
test("a sticky's own height is the text's, between one line and the maximum", () => {
  const sticky: SparkDesignCanvasNote = { type: "note", text: "x", x: 0, y: 0, w: 240 };
  assert.equal(resolveDesignNoteLayout(sticky, { w: 240, h: 5 }).h, 40);
  assert.equal(resolveDesignNoteLayout(sticky, { w: 240, h: 100 }).h, 100);
  // Default maximum: 4/3 of the width (320), and never under six lines (6 * 14 * 1.45 + 2 * 10 = 142).
  assert.equal(resolveDesignNoteLayout(sticky, { w: 240, h: 900 }).h, 320);
  assert.equal(resolveDesignNoteLayout({ ...sticky, w: 120 }, { w: 120, h: 900 }).h, 160);
  assert.equal(resolveDesignNoteLayout({ ...sticky, h: 77 }, { w: 240, h: 900 }).h, 77);
});
test("dragging a handle sideways never sets a height limit, even though the measured height follows the width", () => {
  let state = designSceneReducer(fixture(), { type: "notes.layout", layouts: { title: resolveDesignNoteLayout(title, { w: 1637, h: 90 }) } });
  const origin = { x: 0, y: 20, w: 1637, h: 90 };
  state = designSceneReducer(state, { type: "gesture.begin" });
  state = designSceneReducer(state, { type: "selection.resize", bounds: { ...origin, w: 800 }, origin });
  // The narrower title is drawn smaller, so it is now shorter than when the drag began.
  const narrowed = state.document.manifest.notes.title;
  state = designSceneReducer(state, { type: "notes.layout", layouts: { title: resolveDesignNoteLayout(narrowed, { w: 1637, h: 90 }) } });
  assert.ok(state.noteLayouts!.title!.h < 90);
  state = designSceneReducer(state, { type: "selection.resize", bounds: { ...origin, w: 700 }, origin });
  assert.equal(state.document.manifest.notes.title.maxW, 700);
  assert.equal(state.document.manifest.notes.title.maxH, undefined);
  // The same drag with the pointer also moved down does set one.
  state = designSceneReducer(state, { type: "selection.resize", bounds: { ...origin, w: 700, h: 60 }, origin });
  assert.equal(state.document.manifest.notes.title.maxH, 60);
});
test("narrowing a sticky lets it grow taller instead of capping its height", () => {
  const sticky: SparkDesignCanvasNote = { type: "note", text: "a long line of text that wraps when the card is narrow", x: 0, y: 0, w: 400 };
  const document: SparkDesignCanvasDocument = { revision: "r1", files: {}, manifest: { v: 3, title: "Design", pages: [{ id: "one", name: "One" }], order: [], boards: {}, notes: { sticky } } };
  let state = { ...createDesignSceneState(document), selection: ["note:sticky"] };
  state = designSceneReducer(state, { type: "notes.layout", layouts: { sticky: resolveDesignNoteLayout(sticky, { w: 400, h: 60 }) } });
  const origin = { x: 0, y: 0, w: 400, h: 60 };
  state = designSceneReducer(state, { type: "gesture.begin" });
  state = designSceneReducer(state, { type: "selection.resize", bounds: { ...origin, w: 200 }, origin });
  // Narrow, the text wraps to four lines: the measured height is now 100, above the 60 the drag started at.
  state = designSceneReducer(state, { type: "notes.layout", layouts: { sticky: resolveDesignNoteLayout(state.document.manifest.notes.sticky, { w: 200, h: 100 }) } });
  state = designSceneReducer(state, { type: "selection.resize", bounds: { ...origin, w: 150 }, origin });
  assert.equal(state.document.manifest.notes.sticky.w, 150);
  assert.equal(state.document.manifest.notes.sticky.maxH, undefined);
});
