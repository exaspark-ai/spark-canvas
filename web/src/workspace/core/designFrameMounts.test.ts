import test from "node:test";
import assert from "node:assert/strict";
import { mountedDesignFrames, createDesignFrameMountSelector } from "./designFrameMounts";

const input = { ids: ["one", "two", "three"], boards: {
  one: { x: 0, y: 0, w: 390, h: 844 }, two: { x: 600, y: 0, w: 390, h: 844 }, three: { x: 10000, y: 0, w: 390, h: 844 },
}, camera: { x: 0, y: 0, scale: 1 }, viewport: { width: 1000, height: 700 }, selected: [], playing: [], limit: 10 };

test("panning away evicts inactive frames, including a small previously opened document", () => {
  assert.deepEqual([...mountedDesignFrames(input)], ["one", "two"]);
  assert.deepEqual([...mountedDesignFrames({ ...input, camera: { ...input.camera, x: -10000 } })], ["three"]);
  assert.deepEqual([...mountedDesignFrames({ ...input, camera: { ...input.camera, y: -10000 } })], []);
});

test("camera gestures retain live frames and spare slots cache a short return; page changes release them", () => {
  const select = createDesignFrameMountSelector();
  const initial = select(input, false);
  const moved = { ...input, camera: { ...input.camera, x: -10000 } };
  assert.equal(select(moved, true), initial);
  assert.deepEqual([...select(moved, false)], ["three", "two", "one"]);
  assert.deepEqual([...select({ ...input, ids: ["one"], page: "another" }, true)], ["one"]);
});

test("retained guests resist area-ranking jitter but yield to visible content and the LRU budget", () => {
  const select = createDesignFrameMountSelector();
  const scene = { ...input, page: "first", ids: ["a", "b", "c", "d"], boards: Object.fromEntries(["a", "b", "c", "d"].map((id, index) => [id, { x: index * 1000, y: 0, w: 300, h: 300 }])), viewport: { width: 400, height: 400 }, limit: 2 };
  const at = (x: number) => ({ ...scene, camera: { x, y: 0, scale: 1 } });
  assert.deepEqual([...select(at(0), false)], ["a"]);
  assert.deepEqual([...select(at(-1000), false)], ["b", "a"]);
  assert.deepEqual([...select(at(0), false)], ["a", "b"]);
  assert.deepEqual([...select(at(-2000), false)], ["c", "a"], "the last revisited guest outlives the older cached guest");
  assert.deepEqual([...select({ ...at(-2000), ids: ["d", "c", "b", "a"] }, false)], ["c", "a"], "reordering on the same page must not reset the cache");
  assert.deepEqual([...select({ ...at(-2000), page: "second" }, false)], ["c"]);
  assert.deepEqual([...select({ ...at(-3000), page: "second", selected: ["board:a"] }, false)], ["a", "d"], "active editing and visible content evict old cached guests first");

  const jitter = createDesignFrameMountSelector();
  const overlap = { ...scene, ids: ["a", "b"], boards: { a: { x: 0, y: 0, w: 300, h: 300 }, b: { x: 250, y: 0, w: 300, h: 300 } }, limit: 1 };
  assert.deepEqual([...jitter(overlap, false)], ["a"]);
  assert.deepEqual([...jitter({ ...overlap, camera: { x: -180, y: 0, scale: 1 } }, false)], ["a"], "a slightly larger visible neighbor must not replace a still-visible guest");
  assert.deepEqual([...jitter({ ...overlap, camera: { x: -350, y: 0, scale: 1 } }, false)], ["b"], "a retained overscan guest cannot hide a genuinely visible guest");
});

test("a rotated artboard loads when its visible corner enters the viewport", () => {
  const board = { x: 1240, y: 0, w: 100, h: 1000 };
  assert.deepEqual([...mountedDesignFrames({ ...input, ids: ["rotated"], boards: { rotated: board } })], []);
  assert.deepEqual([...mountedDesignFrames({ ...input, ids: ["rotated"], boards: { rotated: { ...board, rotation: 45 } } })], ["rotated"]);
});

test("one active editor is retained, visible frames precede offscreen playback, and both stay bounded", () => {
  assert.deepEqual([...mountedDesignFrames({ ...input, selected: ["board:three"], limit: 2 })], ["three", "one"]);
  assert.deepEqual([...mountedDesignFrames({ ...input, selected: ["board:one"], playing: ["three"], limit: 1 })], ["one"]);
  assert.deepEqual([...mountedDesignFrames({ ...input, playing: ["three"], limit: 2 })], ["one", "two"]);
  assert.deepEqual([...mountedDesignFrames({ ...input, playing: ["three"], limit: 3 })], ["one", "two", "three"]);
});

test("a 1000-artboard document loads only the viewport and bulk selection never pins offscreen frames", () => {
  const ids = Array.from({ length: 1000 }, (_, index) => `board-${index}`);
  const boards = Object.fromEntries(ids.map((id, index) => [id, { x: index * 500, y: 0, w: 390, h: 844 }]));
  const scene = { ...input, ids, boards, limit: 40 };
  assert.deepEqual([...mountedDesignFrames(scene)], ["board-0", "board-1", "board-2"]);
  const selected = ids.map(id => `board:${id}`);
  assert.deepEqual([...mountedDesignFrames({ ...scene, selected })], ["board-0", "board-1", "board-2"]);
  assert.deepEqual([...mountedDesignFrames({ ...scene, selected, camera: { x: -499000, y: 0, scale: 1 } })], ["board-998", "board-999", "board-997"]);
  const zoomedOut = mountedDesignFrames({ ...scene, camera: { x: 0, y: 0, scale: .001 } });
  assert.equal(zoomedOut.size, 40, "frame count remains bounded even if all 1000 boards fit in the viewport");
  assert.equal(ids.length, 1000, "virtualization never changes the source document capacity");
});
