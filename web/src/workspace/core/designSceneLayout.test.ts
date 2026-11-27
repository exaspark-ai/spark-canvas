import test from "node:test";
import assert from "node:assert/strict";
import type { SparkCreativeCanvasGroup, SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { createDesignSceneState, designSceneReducer, type DesignSceneMedia, type DesignSceneState } from "./designScene";
import { layoutDesignSceneMedia, type DesignSceneLayoutPlacement } from "./designSceneLayout";

function fixture(media: Partial<DesignSceneMedia>[] = []) {
  const document: SparkDesignCanvasDocument = { revision: "r1", files: {}, manifest: { v: 3, title: "Mixed", pages: [{ id: "one", name: "One" }, { id: "two", name: "Two" }], order: [], boards: {}, notes: {} } };
  return createDesignSceneState(document, Object.fromEntries(media.map((item, index) => {
    const value: DesignSceneMedia = { id: `media:${index}`, kind: "asset", page: "one", x: 1000, y: 1000, w: 240, h: 180, ...item };
    return [value.id, value];
  })));
}

function apply(state: DesignSceneState, placements: DesignSceneLayoutPlacement[]) {
  state = designSceneReducer(state, { type: "gesture.begin", label: "Arrange media" });
  for (const placement of placements) state = designSceneReducer(state, { type: "media.patch", ...placement });
  return designSceneReducer(state, { type: "gesture.commit" });
}

function bounds(item: DesignSceneMedia) {
  const angle = (item.rotation ?? 0) * Math.PI / 180;
  const w = Math.abs(item.w * Math.cos(angle)) + Math.abs(item.h * Math.sin(angle));
  const h = Math.abs(item.w * Math.sin(angle)) + Math.abs(item.h * Math.cos(angle));
  return { x: item.x + (item.w - w) / 2, y: item.y + (item.h - h) / 2, w, h };
}

test("layout affects only visible unlocked media on the active page and is one undoable gesture", () => {
  const state = fixture([
    { id: "media:source", source: { assetId: "asset", x: 1000, y: 1000 }, group: "mixed" },
    { id: "draft:draft", kind: "draft", x: 1700, source: { prompt: "Untouched prompt", referenceAssetIds: ["asset"] } },
    { id: "media:locked", locked: true, x: 40, y: 2000 },
    { id: "media:hidden", hidden: true, x: 0, y: 0 },
    { id: "media:other", page: "two", x: 40, y: 40 },
  ]);
  state.document.manifest.order = ["screen.dc.html"];
  state.document.manifest.boards["screen.dc.html"] = { x: 0, y: 0, w: 390, h: 844, page: "one", group: "mixed" };
  state.document.manifest.notes.requirements = { x: 420, y: 0, w: 260, h: 300, page: "one", text: "Keep these requirements" };
  const before = structuredClone(state);
  const placements = layoutDesignSceneMedia(state);
  assert.deepEqual(new Set(placements.map(item => item.id)), new Set(["media:source", "draft:draft"]));
  assert.deepEqual(state, before, "planning must not mutate the document or owner snapshots");
  const arranged = apply(state, placements);
  assert.strictEqual(arranged.document, state.document);
  for (const id of ["media:locked", "media:hidden", "media:other"]) assert.deepEqual(arranged.media[id], state.media[id]);
  assert.deepEqual(arranged.media["media:source"]?.source, state.media["media:source"]?.source);
  assert.deepEqual(arranged.media["draft:draft"]?.source, state.media["draft:draft"]?.source);
  assert.equal(arranged.past.length, 1);
  assert.deepEqual(designSceneReducer(arranged, { type: "undo" }).media, state.media);
  assert.deepEqual(layoutDesignSceneMedia(arranged), [], "repeated layout does not create extra changes");
});

test("reference chains are laid out source first regardless of layer order", () => {
  const state = fixture([
    { id: "media:child", zIndex: 0 },
    { id: "draft:middle", kind: "draft", zIndex: 1 },
    { id: "media:source", zIndex: 2 },
    { id: "media:unrelated", zIndex: 3 },
  ]);
  const references = [{ source: "draft:middle", target: "media:child" }, { source: "media:source", target: "draft:middle" }, { source: "missing", target: "media:source" }];
  const placements = layoutDesignSceneMedia(state, { references });
  assert.deepEqual(placements.map(item => item.id), ["media:source", "draft:middle", "media:child", "media:unrelated"]);
  const arranged = apply(state, placements);
  const source = arranged.media["media:source"]!, middle = arranged.media["draft:middle"]!, child = arranged.media["media:child"]!;
  assert.equal(source.y, middle.y); assert.ok(source.x < middle.x); assert.ok(middle.y < child.y);
});

test("storyboard members keep canonical order and stay together while group dependencies order the frames", () => {
  const state = fixture([
    { id: "media:last", group: "story", zIndex: 0 },
    { id: "media:first", group: "story", zIndex: 1 },
    { id: "draft:extra", kind: "draft", group: "story", zIndex: 2 },
    { id: "media:source", zIndex: 3 },
  ]);
  const group: SparkCreativeCanvasGroup = { id: "story", kind: "storyboard", title: "Scenes", x: 0, y: 0, width: 1000, height: 1000, nodeIds: ["first", "absent", "last"] };
  const options = { groups: [group], references: [{ source: "media:source", target: "media:last" }, { source: "media:last", target: "media:first" }] };
  const placements = layoutDesignSceneMedia(state, options);
  assert.deepEqual(placements.map(item => item.id), ["media:source", "media:first", "media:last", "draft:extra"]);
  const arranged = apply(state, placements);
  assert.ok(arranged.media["media:source"]!.x < arranged.media["media:first"]!.x);
  assert.equal(arranged.media["media:first"]!.y, arranged.media["media:last"]!.y);
  assert.ok(arranged.media["media:first"]!.x < arranged.media["media:last"]!.x);
  assert.ok(arranged.media["draft:extra"]!.y > arranged.media["media:first"]!.y);
  assert.deepEqual(layoutDesignSceneMedia(arranged, options), []);
  assert.deepEqual(group.nodeIds, ["first", "absent", "last"]);
});

test("cycles terminate deterministically and repeated layout remains unchanged", () => {
  const state = fixture([{ id: "media:a" }, { id: "media:b" }, { id: "media:c" }]);
  const references = [{ source: "media:a", target: "media:b" }, { source: "media:b", target: "media:a" }, { source: "media:b", target: "media:c" }, { source: "media:c", target: "media:c" }];
  const placements = layoutDesignSceneMedia(state, { references });
  assert.equal(placements.length, 3);
  assert.deepEqual(layoutDesignSceneMedia(state, { references: [...references].reverse() }), placements);
  assert.ok(placements.findIndex(item => item.id === "media:b") < placements.findIndex(item => item.id === "media:c"));
  assert.deepEqual(layoutDesignSceneMedia(apply(state, placements), { references }), []);
});

test("the entire grid avoids fixed objects and rotated card extents without inverting dependency order", () => {
  const state = fixture([{ id: "media:source", rotation: 45, w: 420, h: 240 }, { id: "media:child", w: 240, h: 420 }, { id: "media:locked", locked: true, x: 0, y: 0, w: 390, h: 500 }]);
  state.document.manifest.notes.note = { x: 500, y: 600, w: 390, h: 200, page: "one", text: "Fixed" };
  const arranged = apply(state, layoutDesignSceneMedia(state, { references: [{ source: "media:source", target: "media:child" }] }));
  const source = bounds(arranged.media["media:source"]!), child = bounds(arranged.media["media:child"]!);
  assert.ok(Math.abs(source.y - child.y) < .001);
  assert.ok(source.x + source.w + 79.999 <= child.x);
  for (const box of [source, child]) assert.ok(box.y >= 880, "the occupied row leaves 80px below the fixed note");
});

test("a page with no editable media produces no placements", () => {
  assert.deepEqual(layoutDesignSceneMedia(fixture()), []);
  assert.deepEqual(layoutDesignSceneMedia(fixture([{ locked: true }, { hidden: true }, { page: "two" }])), []);
});
