import assert from "node:assert/strict";
import test from "node:test";
import { designGridStep, fitDesignCamera } from "./designEditor";
import { designAnchorCamera } from "./designNavigation";
test("fit centres the scene in what the toolbar leaves of the stage", () => {
  const bounds = { x: 0, y: 0, w: 1000, h: 500 }, viewport = { width: 1200, height: 800 };
  const plain = fitDesignCamera(bounds, viewport);
  assert.equal(plain.y + bounds.h * plain.scale / 2, 400);
  const docked = fitDesignCamera(bounds, { ...viewport, top: 44 });
  assert.equal(docked.y + bounds.h * docked.scale / 2, 44 + (800 - 44) / 2, "centred in the canvas under the toolbar");
  assert.ok(docked.y >= 44 + 64, "nothing starts under the toolbar");
  assert.equal(fitDesignCamera(null, { ...viewport, top: 44 }).y, 44 + 64 + 40);
});

test("canvas dots keep a readable spacing at every zoom", () => {
  assert.equal(designGridStep(1), 25);
  assert.equal(designGridStep(.5), 25, "zoomed out they double instead of crowding");
  assert.equal(designGridStep(.25), 25);
  assert.equal(designGridStep(1.5), 37.5);
  assert.equal(designGridStep(3), 37.5, "zoomed in they halve instead of thinning out");
  for (const scale of [.05, .1, .3, .7, 1, 1.9, 4, 8]) { const step = designGridStep(scale); assert.ok(step >= 16 && step <= 40, `${scale} → ${step}`); }
  assert.equal(designGridStep(Number.NaN), 25);
});


test("fragment navigation lands below the measured toolbar", () => {
  const board = { x: 0, y: 0, w: 1000, h: 3000 }, rect = { x: 0, y: 1600, w: 1000, h: 100 };
  const camera = designAnchorCamera(board, rect, { width: 1000, height: 800, top: 88 }, { x: 0, y: 0, scale: .5 })!;
  assert.equal(rect.y * camera.scale + camera.y, 88 + 64);
});
