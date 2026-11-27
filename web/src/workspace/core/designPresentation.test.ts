import assert from "node:assert/strict";
import test from "node:test";
import { designPresentationGeometry } from "./designPresentation";
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test("a desktop long page keeps its 1440px CSS viewport and fits the full header width", () => {
  const board = { x: 0, y: 0, w: 1440, h: 8992, expand: "scroll" };
  const view = designPresentationGeometry(board, { width: 1280, height: 674 }, "fit");
  assert.equal(view.width, 1440);
  near(view.width * view.scale, 1248);
  near(view.height * view.scale, 584);
  assert.ok(view.height < board.h, "the iframe viewport must be shorter than its scrollable document");
  assert.equal(view.scrolling, true);
  assert.deepEqual(designPresentationGeometry(board, { width: 1280, height: 674 }, "fill"), view);
});

test("a phone page preserves its breakpoint in both desktop and narrow presentations", () => {
  const board = { x: 0, y: 0, w: 390, h: 8992, expand: "scroll" };
  const desktop = designPresentationGeometry(board, { width: 1280, height: 674 }, "fit");
  assert.equal(desktop.width, 390);
  assert.equal(desktop.scale, 1);
  assert.equal(desktop.height, 584);
  const narrow = designPresentationGeometry(board, { width: 360, height: 844 }, "fit");
  assert.equal(narrow.width, 390);
  near(narrow.width * narrow.scale, 328);
  near(narrow.height * narrow.scale, 754);
});

test("existing responsive fill and fixed-size fit/fill presentations retain their geometry", () => {
  const board = { x: 0, y: 0, w: 1440, h: 900 };
  const viewport = { width: 1280, height: 674 };
  assert.deepEqual(designPresentationGeometry({ ...board, expand: "fill" }, viewport, "fit"), { width: 1248, height: 584, scale: 1, scrolling: false });
  assert.deepEqual(designPresentationGeometry(board, viewport, "fit"), { width: 1440, height: 900, scale: 564 / 900, scrolling: false });
  assert.deepEqual(designPresentationGeometry(board, viewport, "fill"), { width: 1440, height: 900, scale: 1280 / 1440, scrolling: false });
  const tiny = designPresentationGeometry({ ...board, expand: "scroll" }, { width: 0, height: 0 }, "fit");
  assert.ok(tiny.width > 0 && tiny.height > 0 && tiny.scale > 0);
});
