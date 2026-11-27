import assert from "node:assert/strict";
import test from "node:test";
import { createDesignFrameBudgetSelector, designFrameBudget } from "./designFrameBudget";
import { mountedDesignFrames } from "./designFrameMounts";

const ids = Array.from({ length: 38 }, (_, i) => `${i}.dc.html`);
const boards = Object.fromEntries(ids.map((id, i) => [id, { x: i % 10 * 100, y: Math.floor(i / 10) * 100, w: 80, h: 80 }]));
const input = { scope: "project/page", ids, boards, camera: { x: 0, y: 0, scale: 1 }, viewport: { width: 1000, height: 400 }, selected: [], playing: [], coarse: false, screenWidth: 1440 };

test("a desktop overview admits all 38 visible boards within the existing 40-frame cap", () => {
  assert.equal(designFrameBudget(input), 40);
  assert.equal(mountedDesignFrames({ ...input, limit: designFrameBudget(input) }).size, 38);
  assert.equal(designFrameBudget({ ...input, ids: Array(100).fill(ids[0]) }), 40);
  assert.equal(designFrameBudget({ ...input, camera: { x: 0, y: 550, scale: 1 } }), 10, "overscan alone must not expand the visible budget");
  assert.equal(designFrameBudget({ ...input, coarse: true, screenWidth: 390 }), 3);
  assert.equal(designFrameBudget({ ...input, coarse: true, screenWidth: 1024 }), 6);
});

test("gesture budgets freeze until settle, while a page change recalculates immediately", () => {
  const select = createDesignFrameBudgetSelector();
  const near = { ...input, camera: { x: 0, y: 550, scale: 1 } };
  assert.equal(select(near, false), 10);
  assert.equal(select(input, true), 10);
  assert.equal(select(input, false), 40);
  assert.equal(select(near, true), 40);
  assert.equal(select({ ...near, scope: "project/other-page" }, true), 10);
});
