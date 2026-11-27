import { CANVAS_STICKY_FILL, CANVAS_STICKY_INK, type SparkDesignCanvasNote } from "@spark-canvas/contracts";

/**
 * How a sticky and a title are laid out.
 * A sticky is `w` wide and as tall as its text, up to `maxH` (default 4/3 of the width, at least six lines), then it
 * scrolls. A title is one bold line at its natural width; wider than `maxW` (default 2000) it shrinks, never below
 * 24 px, and only then wraps.
 */
export const DESIGN_STICKY_SIZE = 14;
export const DESIGN_TITLE_SIZE = 72;
export const DESIGN_TITLE_MIN_SIZE = 24;
export const DESIGN_TITLE_MAX_WIDTH = 2000;

type Note = Pick<SparkDesignCanvasNote, "type" | "size" | "w" | "maxH" | "maxW">;
const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
/** Titles and the Text tool's objects share one layout; the canvas file stores both as `title1`. */
export const designNoteIsTitle = (note: Pick<SparkDesignCanvasNote, "type">) => note.type === "title" || note.type === "text";
export const designNoteSize = (note: Note): number => positive(note.size) ? note.size : designNoteIsTitle(note) ? DESIGN_TITLE_SIZE : DESIGN_STICKY_SIZE;
export const designNoteBold = (note: Pick<SparkDesignCanvasNote, "type" | "bold">): boolean => note.bold ?? note.type === "title";

export interface DesignNoteMetrics { lineHeight: number; padX: number; padY: number; letterSpacing?: string }
/** Line height tightens, padding grows and tracking closes up as the type gets larger. */
export function designNoteMetrics(size: number): DesignNoteMetrics {
  return {
    lineHeight: Math.min(1.45, Math.max(1.1, 1.45 - (size - 14) * .006)),
    padX: Math.round(12 + (size - 14) * .2), padY: Math.round(10 + (size - 14) * .11),
    ...(size >= 64 ? { letterSpacing: "-0.02em" } : size >= 36 ? { letterSpacing: "-0.01em" } : {}),
  };
}
/** Height of `lines` lines of text with the note's padding. */
export function designNoteLinesHeight(lines: number, size: number): number {
  const metrics = designNoteMetrics(size);
  return Math.round(lines * size * metrics.lineHeight) + 2 * metrics.padY;
}
/** The tallest a sticky grows before its text scrolls. */
export function designStickyMaxHeight(note: Note): number {
  const size = designNoteSize(note);
  return Math.max(positive(note.maxH) ? note.maxH : Math.max(Math.round(note.w * 4 / 3), designNoteLinesHeight(6, size)), designNoteLinesHeight(1, size));
}
/** The tallest a title gets; Infinity until `maxH` says otherwise. */
export function designTitleMaxHeight(note: Note): number {
  if (!positive(note.maxH)) return Infinity;
  const size = designNoteSize(note);
  return Math.max(note.maxH, Math.ceil(designNoteLinesHeight(1, size) * Math.min(DESIGN_TITLE_MIN_SIZE, size) / size));
}
export const designTitleMaxWidth = (note: Note) => positive(note.maxW) ? note.maxW : DESIGN_TITLE_MAX_WIDTH;
/** Shrink a title to fit its box; once it would pass 24 px it keeps that size and wraps instead. */
export function fitDesignTitle(natural: { w: number; h: number }, size: number, maxW: number, maxH: number): { scale: number; wrap: boolean } {
  if (natural.w <= 0 || natural.h <= 0) return { scale: 1, wrap: false };
  const scale = Math.min(1, maxW / natural.w, maxH / natural.h), floor = Math.min(DESIGN_TITLE_MIN_SIZE, size) / size;
  return scale >= floor ? { scale, wrap: false } : { scale: floor, wrap: true };
}

export interface DesignNoteTextLayout { scale?: number; innerWidth?: number; wrap?: boolean }
type Style = Record<string, string | number | undefined>;
/** The card behind a sticky and the text colour and family every text note inherits. */
export function designNoteBoxStyle(note: SparkDesignCanvasNote): Style {
  const sticky = (note.type ?? "note") === "note";
  return {
    background: sticky ? note.fill ?? CANVAS_STICKY_FILL : "transparent",
    color: note.stroke ?? (sticky ? CANVAS_STICKY_INK : "var(--spark-dc-text)"),
    fontFamily: typeof note.fontFamily === "string" ? note.fontFamily : undefined,
    textAlign: typeof note.textAlign === "string" ? note.textAlign : undefined,
  };
}
/** The text itself: size, spacing and padding follow the size, and a shrunk title scales down from its top-left corner. */
export function designNoteTextStyle(note: SparkDesignCanvasNote, layout: DesignNoteTextLayout = {}): Style {
  const size = designNoteSize(note), metrics = designNoteMetrics(size), title = designNoteIsTitle(note);
  const scaled = layout.scale !== undefined && layout.scale < 1;
  return {
    fontSize: size, lineHeight: metrics.lineHeight, letterSpacing: metrics.letterSpacing, padding: `${metrics.padY}px ${metrics.padX}px`,
    fontWeight: designNoteBold(note) ? 700 : 400, fontStyle: note.italic ? "italic" : "normal",
    ...(title ? { whiteSpace: layout.wrap ? "pre-wrap" : "pre", width: scaled ? layout.innerWidth : undefined, transform: scaled ? `scale(${layout.scale})` : undefined, transformOrigin: "0 0" } : {}),
    minHeight: designNoteLinesHeight(1, size),
  };
}
