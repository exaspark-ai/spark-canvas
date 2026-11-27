import assert from "node:assert/strict";
import test from "node:test";
import { CANVAS_STICKY_FILL, CANVAS_STICKY_INK, type SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { designNoteId, designNoteToolbarStyles, designTextResizePatch, designTextSizeEdit, designToolNote } from "./designNoteModel";
import { designNoteBoxStyle, designNoteLinesHeight, designNoteMetrics, designNoteTextStyle, designStickyMaxHeight, designTitleMaxHeight, fitDesignTitle } from "./designNoteTypography";
import { designLineHeads, designPenViewBox } from "./designNoteShapes";

test("type metrics follow the size: tighter lines, more padding and closer tracking as it grows", () => {
  assert.deepEqual(designNoteMetrics(14), { lineHeight: 1.45, padX: 12, padY: 10 });
  assert.deepEqual(designNoteMetrics(24), { lineHeight: 1.39, padX: 14, padY: 11 });
  assert.deepEqual(designNoteMetrics(40), { lineHeight: 1.45 - 26 * .006, padX: 17, padY: 13, letterSpacing: "-0.01em" });
  assert.deepEqual(designNoteMetrics(72), { lineHeight: 1.45 - 58 * .006, padX: 24, padY: 16, letterSpacing: "-0.02em" });
  assert.equal(designNoteMetrics(120).lineHeight, 1.1);
  assert.equal(designNoteLinesHeight(1, 72), 111);
  assert.equal(designNoteLinesHeight(6, 14), 142);
});

test("a sticky grows to four thirds of its width, at least six lines; a title has no height limit until it is given one", () => {
  assert.equal(designStickyMaxHeight({ type: "note", w: 240 }), 320);
  assert.equal(designStickyMaxHeight({ type: "note", w: 100 }), 142);
  assert.equal(designStickyMaxHeight({ type: "note", w: 240, maxH: 90 }), 90);
  assert.equal(designStickyMaxHeight({ type: "note", w: 240, maxH: 5 }), 40, "never under one line");
  assert.equal(designTitleMaxHeight({ type: "title", w: 240 }), Infinity);
  assert.equal(designTitleMaxHeight({ type: "title", w: 240, maxH: 300 }), 300);
  assert.deepEqual(fitDesignTitle({ w: 2000, h: 111 }, 72, 1000, Infinity), { scale: .5, wrap: false });
  assert.deepEqual(fitDesignTitle({ w: 900, h: 111 }, 72, 2000, Infinity), { scale: 1, wrap: false });
  assert.deepEqual(fitDesignTitle({ w: 900, h: 400 }, 72, 2000, 200), { scale: .5, wrap: false }, "a height limit shrinks too");
  assert.deepEqual(fitDesignTitle({ w: 9000, h: 111 }, 72, 1000, Infinity), { scale: 1 / 3, wrap: true });
  assert.deepEqual(fitDesignTitle({ w: 9000, h: 111 }, 24, 1000, Infinity), { scale: 1, wrap: true }, "a 24 px title cannot shrink at all");
});

test("a sticky is drawn on the yellow card in its own ink, a title on the page in bold", () => {
  const sticky: SparkDesignCanvasNote = { type: "note", x: 0, y: 0, w: 240, text: "a" };
  assert.equal(designNoteBoxStyle(sticky).background, CANVAS_STICKY_FILL);
  assert.equal(designNoteBoxStyle(sticky).color, CANVAS_STICKY_INK);
  assert.equal(designNoteBoxStyle({ ...sticky, fill: "#f4cadf", stroke: "#2a78d6" }).background, "#f4cadf");
  const title: SparkDesignCanvasNote = { type: "title", x: 0, y: 0, w: 240, text: "a" };
  assert.equal(designNoteBoxStyle(title).background, "transparent");
  assert.equal(designNoteTextStyle(title).fontWeight, 700);
  assert.equal(designNoteTextStyle(title).fontSize, 72);
  assert.equal(designNoteTextStyle(title).whiteSpace, "pre");
  assert.equal(designNoteTextStyle({ ...title, type: "text", size: 24 }).fontWeight, 400, "a Text-tool object is not bold unless it says so");
  assert.equal(designNoteTextStyle(sticky).fontSize, 14);
  assert.equal(designNoteTextStyle(sticky).padding, "10px 12px");
  // A shrunk title scales from its top-left corner at the width its text had.
  assert.deepEqual([designNoteTextStyle(title, { scale: .5, innerWidth: 2000 }).transform, designNoteTextStyle(title, { scale: .5, innerWidth: 2000 }).width], ["scale(0.5)", 2000]);
  assert.equal(designNoteTextStyle(title, { scale: 1 / 3, innerWidth: 3000, wrap: true }).whiteSpace, "pre-wrap");
});

test("each tool leaves behind its default note", () => {
  const labels = { text: "T", note: "N" }, bounds = { x: 10, y: 20, w: 220, h: 180 };
  assert.deepEqual(designToolNote("note", bounds, [], "p", labels, false), { x: 10, y: 20, page: "p", type: "note", w: 240, text: "N" });
  assert.equal(designToolNote("note", { ...bounds, w: 333 }, [], "p", labels, true).w, 333, "a dragged sticky keeps the width drawn");
  assert.deepEqual(designToolNote("text", bounds, [], "p", labels, false), { x: 10, y: 20, page: "p", type: "title", w: 240, size: 24, bold: false, text: "T" });
  const arrow = designToolNote("arrow", { x: 5, y: 8, w: 100, h: 50 }, [[105, 8], [5, 58]], "p", labels, true);
  assert.deepEqual([arrow.type, arrow.points], ["arrow", [[100, 0], [0, 50]]]);
  const pen = designToolNote("draw", { x: 5, y: 8, w: 10, h: 10 }, [[5, 8], [10, 12], [15, 18]], "", labels, true);
  assert.deepEqual([pen.type, pen.points, pen.page], ["pen", [[0, 0], [5, 4], [10, 10]], undefined]);
  assert.equal(designToolNote("rect", bounds, [], "p", labels, true).fill, "#b5ccea");
  assert.equal("fill" in designToolNote("line", bounds, [[0, 0], [1, 1]], "p", labels, true), false);
});

test("ids made later sort after ids made earlier, so stacking survives a file that lists notes by key", () => {
  const ids = [1_700_000_000_000, 1_700_000_000_001, 1_800_000_000_000, 1_900_000_000_000].map((time) => designNoteId(time, Math.random()));
  assert.deepEqual([...ids].sort(), ids);
  assert.ok(ids.every((id) => /^object-[0-9a-z]{12}$/.test(id)));
  assert.notEqual(designNoteId(5, .1), designNoteId(5, .7));
});

test("resizing a sticky sets its width and, only when the height is dragged, its maximum height", () => {
  const sticky: SparkDesignCanvasNote = { type: "note", x: 0, y: 0, w: 240, text: "x" };
  const shown = { w: 240, h: 60 };
  // Wider only: no height limit appears.
  assert.deepEqual(designTextResizePatch(sticky, shown, { x: 0, y: 0, w: 300, h: 60 }), { x: 0, y: 0, textSizing: undefined, h: undefined, w: 300 });
  // Taller, within the natural range (up to 320 at this width): it still grows with its text.
  assert.equal(designTextResizePatch(sticky, shown, { x: 0, y: 0, w: 240, h: 200 }).maxH, undefined);
  assert.equal("maxH" in designTextResizePatch(sticky, shown, { x: 0, y: 0, w: 240, h: 200 }), true);
  // Dragged past the natural maximum, or shorter than the text: a limit.
  assert.equal(designTextResizePatch(sticky, shown, { x: 0, y: 0, w: 240, h: 500 }).maxH, 500);
  assert.equal(designTextResizePatch(sticky, shown, { x: 0, y: 0, w: 240, h: 30 }).maxH, 30);
  // A sticky that already has a limit moves it with the edge, and keeps it when only the width changes.
  assert.equal(designTextResizePatch({ ...sticky, maxH: 300 }, shown, { x: 0, y: 0, w: 240, h: 200 }).maxH, 200);
  assert.equal("maxH" in designTextResizePatch({ ...sticky, maxH: 300 }, shown, { x: 0, y: 0, w: 400, h: 60 }), false);
  // An old fixed-height sticky becomes a stored height limit.
  assert.deepEqual(designTextResizePatch({ ...sticky, h: 180 }, { w: 240, h: 180 }, { x: 0, y: 0, w: 260, h: 180 }), { x: 0, y: 0, textSizing: undefined, h: undefined, w: 260, maxH: 180 });
});

test("resizing a title sets the limits it shrinks to fit", () => {
  const title: SparkDesignCanvasNote = { type: "title", x: 0, y: 0, w: 240, text: "x" };
  const shown = { w: 1600, h: 111 };
  assert.deepEqual(designTextResizePatch(title, shown, { x: 5, y: 6, w: 800, h: 111 }), { x: 5, y: 6, textSizing: undefined, h: undefined, maxW: 800 });
  assert.deepEqual(designTextResizePatch(title, shown, { x: 0, y: 0, w: 1600, h: 60 }), { x: 0, y: 0, textSizing: undefined, h: undefined, maxH: 60 });
  assert.deepEqual(designTextResizePatch({ ...title, textSizing: "fixed", w: 500, h: 90 }, { w: 500, h: 90 }, { x: 0, y: 0, w: 500, h: 90 }), { x: 0, y: 0, textSizing: undefined, h: undefined, maxW: 500, maxH: 90 });
});

test("the toolbar shows the defaults for a note that has no value of its own", () => {
  const sticky = designNoteToolbarStyles({ type: "note", x: 0, y: 0, w: 240 });
  assert.deepEqual([sticky["background-color"], sticky.color, sticky["font-size"], sticky["font-weight"]], [CANVAS_STICKY_FILL, CANVAS_STICKY_INK, "14px", "400"]);
  const title = designNoteToolbarStyles({ type: "title", x: 0, y: 0, w: 240 });
  assert.deepEqual([title["font-size"], title["font-weight"]], ["72px", "700"]);
});

test("arrowheads default by type, and freehand boxes fit their path", () => {
  assert.deepEqual(designLineHeads({ type: "line" }), { start: "none", end: "none" });
  assert.deepEqual(designLineHeads({ type: "arrow" }), { start: "none", end: "filled" });
  assert.deepEqual(designLineHeads({ type: "arrow", headEnd: "open", headStart: "filled" }), { start: "filled", end: "open" });
  assert.equal(designPenViewBox("M 0 0 L 60 30 L 120 0"), "0 0 120 30");
  assert.equal(designPenViewBox("M 0 0 C 10 20 30 40 50 60"), "0 0 50 60");
  assert.equal(designPenViewBox("M 0 0 L 0.5 0.25"), "0 0 1 1", "never smaller than one unit");
});

test("sizes typed into the inspector are the limits a sticky or title stores", () => {
  assert.deepEqual(designTextSizeEdit({ type: "note" }, "w", 301.4), { w: 301 });
  assert.deepEqual(designTextSizeEdit({ type: "note" }, "h", 150), { maxH: 150, h: undefined, textSizing: undefined });
  assert.deepEqual(designTextSizeEdit({ type: "title" }, "w", 900), { maxW: 900, textSizing: undefined });
  assert.deepEqual(designTextSizeEdit({ type: "text" }, "h", 0), { maxH: 1, h: undefined, textSizing: undefined });
});
