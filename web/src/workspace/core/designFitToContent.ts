import { SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT } from "@spark-canvas/contracts";

/**
 * "Fit to content": an artboard's height follows its page. It changes the height only, never the
 * width; it grows a frame whose content runs past it by more than 4 px, and shrinks only a page-like (`expand: "fill"`)
 * frame, and only when at least 120 px of it are blank.
 */
export interface DesignFitBoard { w: number; h: number; print?: unknown; frameless?: unknown; expand?: unknown; locked?: boolean }
/** What a frame reports when asked to measure: its document height at the frame width, and where its painted content ends. */
export interface DesignFrameMeasure { height: number; content?: number; settled: boolean }

export const DESIGN_FIT_GROW_TOLERANCE = 4;
export const DESIGN_FIT_SHRINK_BLANK = 120;

const paper = { letter: { w: 612, h: 792 }, a4: { w: 595.28, h: 841.89 } } as const;
/** A frame the size of a sheet: its width is Letter's or A4's at 96 dpi (within 0.5%), or its shape is (within 1%). */
export function designPaperShape(board: Pick<DesignFitBoard, "w" | "h">): "letter" | "a4" | undefined {
  const near = (value: number, target: number, tolerance: number) => Math.abs(value - target) <= target * tolerance;
  for (const name of ["letter", "a4"] as const) if (near(board.w, paper[name].w * 96 / 72, .005)) return name;
  for (const name of ["letter", "a4"] as const) if (board.w > 0 && near(board.h / board.w, paper[name].h / paper[name].w, .01)) return name;
  return undefined;
}

export type DesignFitEligibility = "ok" | "locked" | "flow" | "frameless" | "paper";
/** Flow pages are paginated by their content already, frameless boxes and fixed sheets keep their size. */
export function designFitEligibility(board: DesignFitBoard): DesignFitEligibility {
  if (board.locked) return "locked";
  if (board.print === "flow") return "flow";
  if (board.frameless) return "frameless";
  return board.expand === "fill" || designPaperShape(board) === undefined ? "ok" : "paper";
}
export const designFitShrinks = (board: DesignFitBoard) => designFitEligibility(board) === "ok" && board.expand === "fill";

export type DesignFitStep =
  | { kind: "grow"; height: number }
  /** Only a candidate: the frame is measured again at this height before it is kept. */
  | { kind: "shrink"; height: number }
  | { kind: "fits" } | { kind: "capped" } | { kind: "unsettled" } | { kind: "empty" };
/** What a measurement says to do with a frame, measured at the frame's own width. */
export function designFitStep(board: DesignFitBoard, measure: DesignFrameMeasure, maximum = SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT): DesignFitStep {
  if (!measure.settled || !Number.isFinite(measure.height)) return { kind: "unsettled" };
  const frame = Math.round(board.h), natural = Math.min(maximum, Math.ceil(measure.height));
  if (natural > frame + DESIGN_FIT_GROW_TOLERANCE) return { kind: "grow", height: natural };
  if (measure.height > maximum + DESIGN_FIT_GROW_TOLERANCE) return { kind: "capped" };
  if (designFitShrinks(board) && measure.content !== undefined && Number.isFinite(measure.content)) {
    if (measure.content <= 0) return { kind: "empty" };
    const bottom = Math.ceil(measure.content);
    if (frame - bottom >= DESIGN_FIT_SHRINK_BLANK) return { kind: "shrink", height: bottom };
  }
  return { kind: "fits" };
}
/** After a shrink the page may need more room than its painted content (a fixed-height container, a minimum height): give it that. */
export function designFitSettle(candidate: number, measure: DesignFrameMeasure, maximum = SPARK_DESIGN_CANVAS_MAX_ARTBOARD_HEIGHT): number {
  const needed = Number.isFinite(measure.height) ? Math.ceil(measure.height) : candidate;
  return Math.min(maximum, needed > candidate + DESIGN_FIT_GROW_TOLERANCE ? needed : candidate);
}

export type DesignFitOutcome =
  | { kind: "grown" | "shrunk"; height: number }
  | { kind: "fits" | "capped" | "empty" | "unsettled" | "unmeasured" | "locked" | "flow" | "frameless" | "paper" };
const px = (height: number) => `${height.toLocaleString("en-US")} px`;
/** One line for the toast after the artboards were measured: [Chinese, English]. */
export function designFitSummary(results: readonly { title: string; outcome: DesignFitOutcome }[]): readonly [string, string] {
  const changed = results.filter((result): result is { title: string; outcome: { kind: "grown" | "shrunk"; height: number } } => result.outcome.kind === "grown" || result.outcome.kind === "shrunk");
  if (changed.length === 1 && results.length === 1) return [`已将「${changed[0]!.title}」的高度调整为 ${px(changed[0]!.outcome.height)}`, `Fitted “${changed[0]!.title}” to ${px(changed[0]!.outcome.height)}`];
  if (changed.length) return changed.length === results.length ? [`已调整 ${changed.length} 个画板的高度`, `Fitted ${changed.length} artboards to their content`] : [`已调整 ${changed.length} 个画板的高度，其余保持不变`, `Fitted ${changed.length} of ${results.length} artboards; the rest keep their height`];
  // Nothing changed: say why, for the first reason that applies.
  const one = results.length === 1, title = results[0]?.title ?? "";
  const why = (["unmeasured", "unsettled", "capped", "empty", "locked", "flow", "frameless", "paper", "fits"] as const).find(kind => results.some(result => result.outcome.kind === kind)) ?? "fits";
  const messages: Record<typeof why, readonly [string, string]> = {
    unmeasured: one ? [`「${title}」还没有绘制出来。请先在画布上显示它，再重试。`, `“${title}” has not been drawn yet. Bring it into view and try again.`] : ["有画板还没有绘制出来。请先在画布上显示它们，再重试。", "Some artboards have not been drawn yet. Bring them into view and try again."],
    unsettled: one ? [`「${title}」的内容还在变化，请稍后重试。`, `“${title}” is still changing. Try again in a moment.`] : ["画板的内容还在变化，请稍后重试。", "Their content is still changing. Try again in a moment."],
    capped: one ? [`「${title}」的内容已超出画板能达到的最大高度。`, `“${title}” is already as tall as an artboard can be.`] : ["内容已超出画板能达到的最大高度。", "Their content is already taller than an artboard can be."],
    empty: one ? [`「${title}」里没有可以测量的内容。`, `“${title}” has no content to measure.`] : ["这些画板里没有可以测量的内容。", "They have no content to measure."],
    locked: one ? [`「${title}」已锁定，不能调整高度。`, `“${title}” is locked, so its height cannot change.`] : ["所选画板已锁定，不能调整高度。", "They are locked, so their height cannot change."],
    flow: one ? [`「${title}」使用流式打印，高度会随内容分页，无需调整。`, `“${title}” prints in Flow mode, so its height already follows its content.`] : ["所选画板使用流式打印，无需调整高度。", "They print in Flow mode, so their height already follows their content."],
    frameless: one ? [`「${title}」没有画框，高度保持不变。`, `“${title}” has no frame, so its height stays.`] : ["所选画板没有画框，高度保持不变。", "They have no frame, so their height stays."],
    paper: one ? [`「${title}」是固定纸张尺寸，高度保持不变。把它设为铺满页面后再适应内容。`, `“${title}” is a fixed paper-sized page, so its height stays. Make it a full page (expand: fill) to follow its content.`] : ["所选画板是固定纸张尺寸，高度保持不变。", "They are fixed paper-sized pages, so their height stays."],
    fits: one ? [`「${title}」的高度已经和内容相当。`, `“${title}” is already about as tall as its content.`] : ["这些画板的高度已经和内容相当。", "They are already about as tall as their content."],
  };
  return messages[why];
}
