import assert from "node:assert/strict";
import test from "node:test";
import { SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT } from "@spark-canvas/contracts";
import { designFitEligibility, designFitSettle, designFitShrinks, designFitStep, designFitSummary, designPaperShape, type DesignFitBoard, type DesignFitOutcome } from "./designFitToContent";

const board = (patch: Partial<DesignFitBoard> = {}): DesignFitBoard => ({ w: 1440, h: 900, ...patch });
const measured = (height: number, content?: number, settled = true) => ({ height, settled, ...(content === undefined ? {} : { content }) });

test("a frame the size of a sheet is told by its width or its shape", () => {
  assert.equal(designPaperShape({ w: 816, h: 1056 }), "letter");
  assert.equal(designPaperShape({ w: 794, h: 1123 }), "a4");
  assert.equal(designPaperShape({ w: 800, h: 1131 }), "a4", "by shape");
  assert.equal(designPaperShape({ w: 900, h: 1165 }), "letter", "by shape");
  assert.equal(designPaperShape({ w: 390, h: 844 }), undefined);
  assert.equal(designPaperShape({ w: 1440, h: 900 }), undefined);
});

test("only unlocked, non-Flow, framed boards that are pages or not sheet-shaped are fitted, and only pages shrink", () => {
  assert.equal(designFitEligibility(board()), "ok");
  assert.equal(designFitEligibility(board({ locked: true })), "locked");
  assert.equal(designFitEligibility(board({ print: "flow" })), "flow");
  assert.equal(designFitEligibility(board({ frameless: true })), "frameless");
  assert.equal(designFitEligibility(board({ w: 816, h: 1056 })), "paper");
  assert.equal(designFitEligibility(board({ w: 816, h: 1056, expand: "fill" })), "ok", "a page that fills may be sheet-sized");
  assert.equal(designFitEligibility(board({ w: 816, h: 1056, expand: "fill", print: "flow" })), "flow");
  assert.equal(designFitShrinks(board()), false);
  assert.equal(designFitShrinks(board({ expand: "fill" })), true);
  assert.equal(designFitShrinks(board({ expand: "scroll" })), false);
});

test("a frame grows when its content runs more than 4 px past it, up to the tallest an artboard can be", () => {
  assert.deepEqual(designFitStep(board(), measured(1240)), { kind: "grow", height: 1240 });
  assert.deepEqual(designFitStep(board(), measured(1240.2)), { kind: "grow", height: 1241 }, "rounded up");
  assert.deepEqual(designFitStep(board(), measured(904)), { kind: "fits" });
  assert.deepEqual(designFitStep(board(), measured(905)), { kind: "grow", height: 905 });
  assert.deepEqual(designFitStep(board({ h: 900.4 }), measured(904)), { kind: "fits" }, "the frame is compared rounded");
  assert.deepEqual(designFitStep(board(), measured(40_000)), { kind: "grow", height: SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT });
  assert.deepEqual(designFitStep(board({ h: SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT }), measured(SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT + 3)), { kind: "fits" });
  assert.deepEqual(designFitStep(board({ h: SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT }), measured(SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT + 500)), { kind: "capped" });
  assert.deepEqual(designFitStep(board({ expand: "fill" }), measured(1240, 300)), { kind: "grow", height: 1240 }, "content past the frame wins over blank");
});

test("only a page-like frame shrinks, and only when at least 120 px of it are blank", () => {
  const page = board({ expand: "fill" });
  assert.deepEqual(designFitStep(page, measured(900, 500)), { kind: "shrink", height: 500 });
  assert.deepEqual(designFitStep(page, measured(900, 500.2)), { kind: "shrink", height: 501 });
  assert.deepEqual(designFitStep(page, measured(900, 780)), { kind: "shrink", height: 780 });
  assert.deepEqual(designFitStep(page, measured(900, 781)), { kind: "fits" }, "119 px blank is not enough");
  assert.deepEqual(designFitStep(page, measured(900)), { kind: "fits" }, "nothing known about the painted content");
  assert.deepEqual(designFitStep(page, measured(900, 0)), { kind: "empty" });
  assert.deepEqual(designFitStep(board(), measured(900, 200)), { kind: "fits" }, "a fixed frame never shrinks");
});

test("a measurement that is still changing decides nothing", () => {
  assert.deepEqual(designFitStep(board({ expand: "fill" }), measured(1200, 300, false)), { kind: "unsettled" });
  assert.deepEqual(designFitStep(board(), measured(Number.NaN)), { kind: "unsettled" });
});

test("after a shrink the page keeps the room it needs", () => {
  assert.equal(designFitSettle(500, measured(503)), 500, "within the tolerance");
  assert.equal(designFitSettle(500, measured(900)), 900, "a fixed-height container or minimum height needs its room back");
  assert.equal(designFitSettle(500, measured(40_000)), SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT);
  assert.equal(designFitSettle(500, measured(Number.NaN)), 500);
});

test("the toast says what happened, in the viewer's words", () => {
  const out = (kind: string, height?: number): DesignFitOutcome => ({ kind, ...(height === undefined ? {} : { height }) } as DesignFitOutcome);
  assert.deepEqual(designFitSummary([{ title: "Pricing", outcome: out("grown", 1240) }]), ["已将「Pricing」的高度调整为 1,240 px", "Fitted “Pricing” to 1,240 px"]);
  assert.deepEqual(designFitSummary([{ title: "A", outcome: out("grown", 1000) }, { title: "B", outcome: out("shrunk", 700) }]), ["已调整 2 个画板的高度", "Fitted 2 artboards to their content"]);
  assert.deepEqual(designFitSummary([{ title: "A", outcome: out("grown", 1000) }, { title: "B", outcome: out("fits") }, { title: "C", outcome: out("flow") }])[1], "Fitted 1 of 3 artboards; the rest keep their height");
  assert.match(designFitSummary([{ title: "A", outcome: out("fits") }])[1], /“A” is already about as tall as its content/);
  assert.match(designFitSummary([{ title: "A", outcome: out("fits") }, { title: "B", outcome: out("fits") }])[1], /^They are already about as tall/);
  for (const [kind, pattern] of [["unmeasured", /not been drawn/], ["unsettled", /still changing/], ["capped", /as tall as an artboard can be/], ["empty", /no content/], ["locked", /locked/], ["flow", /Flow mode/], ["frameless", /no frame/], ["paper", /paper-sized/]] as const) {
    assert.match(designFitSummary([{ title: "A", outcome: out(kind) }])[1], pattern, kind);
    assert.ok(designFitSummary([{ title: "A", outcome: out(kind) }])[0].length > 4);
  }
  assert.match(designFitSummary([{ title: "A", outcome: out("fits") }, { title: "B", outcome: out("unmeasured") }])[1], /Some artboards have not been drawn/, "the reason that needs the viewer's action comes first");
  assert.match(designFitSummary([])[1], /already about as tall/);
});
