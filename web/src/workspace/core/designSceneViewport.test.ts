import assert from "node:assert/strict";
import test from "node:test";
import { designConnectionIntersectsViewport, designSceneIntersectsViewport, designSceneMediaPreviews, mountedDesignSceneGroups } from "./designSceneViewport";

test("a thousand retained nodes mount only the current viewport and pan back without data loss", () => {
  const nodes = Array.from({ length: 1000 }, (_, i) => ({ id: i, x: i % 40 * 500, y: Math.floor(i / 40) * 500, w: 320, h: 220 }));
  const viewport = { width: 1000, height: 700 };
  const first = nodes.filter(node => designSceneIntersectsViewport(node, { x: 0, y: 0, scale: 1 }, viewport));
  assert.equal(first.length, 6);
  const next = nodes.filter(node => designSceneIntersectsViewport(node, { x: -10000, y: -5000, scale: 1 }, viewport));
  assert.equal(next.length, 8);
  assert.equal(first.some(node => next.includes(node)), false);
  assert.equal(nodes.length, 1000);
  assert.deepEqual(nodes.filter(node => designSceneIntersectsViewport(node, { x: 0, y: 0, scale: 1 }, viewport)), first);
});

test("overview and overlapping scenes bound rich previews without truncating nodes", () => {
  const nodes = Array.from({ length: 1000 }, (_, i) => ({ id: `media:${i}`, x: 0, y: 0, w: 320, h: 220 }));
  const viewport = { width: 1000, height: 700 }, camera = { x: 0, y: 0, scale: 1 };
  assert.equal(designSceneMediaPreviews(nodes, camera, viewport, []).size, 64);
  assert.equal(designSceneMediaPreviews(nodes, camera, viewport, [nodes[999]!.id]).has(nodes[999]!.id), true);
  assert.equal(designSceneMediaPreviews(nodes, { ...camera, scale: .1 }, viewport, []).size, 0);
  assert.deepEqual([...designSceneMediaPreviews(nodes, { ...camera, scale: .1 }, viewport, [nodes[999]!.id])], [nodes[999]!.id]);
  assert.equal(designSceneMediaPreviews(nodes, { ...camera, scale: .1 }, viewport, nodes.map(node => node.id)).size, 0);
  assert.equal(designSceneMediaPreviews(nodes, { ...camera, x: -1000 }, viewport, [nodes[999]!.id]).size, 0);
  assert.equal(nodes.length, 1000);
});

test("viewport checks include rotated shapes, screen-sized overscan and crossing connections", () => {
  const camera = { x: 0, y: 0, scale: 1 }, viewport = { width: 100, height: 100 };
  const rotated = { x: -60, y: -50, w: 20, h: 200, rotation: 90 };
  assert.equal(designSceneIntersectsViewport(rotated, camera, viewport, 0), true);
  assert.equal(designSceneIntersectsViewport({ ...rotated, rotation: 0 }, camera, viewport, 0), false);
  assert.equal(designSceneIntersectsViewport({ x: 0, y: 0, w: 10, h: 10 }, camera, { width: 0, height: 0 }), false);
  assert.equal(designSceneIntersectsViewport({ x: 3010, y: 0, w: 10, h: 10 }, { ...camera, scale: .1 }, viewport), false);
  assert.equal(designConnectionIntersectsViewport({ x: -1000, y: 0, w: 100, h: 100 }, { x: 1000, y: 0, w: 100, h: 100 }, camera, viewport), true);
  assert.equal(designConnectionIntersectsViewport({ x: -1000, y: 2000, w: 100, h: 100 }, { x: 1000, y: 2000, w: 100, h: 100 }, camera, viewport), false);
});

test("panning during a group rename retains that editor without retaining other offscreen groups", () => {
  const groups = Array.from({ length: 1000 }, (_, i) => ({ id: `group-${i}`, bounds: { x: i * 500, y: 0, w: 320, h: 220 } }));
  const viewport = { width: 1000, height: 700 }, camera = { x: 0, y: 0, scale: 1 };
  const panned = { ...camera, x: -200000 };
  assert.ok(mountedDesignSceneGroups(groups, camera, viewport).includes(groups[0]));
  const mounted = mountedDesignSceneGroups(groups, panned, viewport, groups[0].id);
  assert.ok(mounted.includes(groups[0]), "the same component keeps its uncommitted name");
  assert.equal(mounted.length, mountedDesignSceneGroups(groups, panned, viewport).length + 1);
  assert.ok(!mounted.includes(groups[1]), "other selected/grouped objects do not stay mounted");
  assert.ok(!mountedDesignSceneGroups(groups, panned, viewport).includes(groups[0]), "finishing the name releases the editor");
  assert.equal(groups.length, 1000);
});
