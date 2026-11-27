import type { SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { designNoteIsTitle, designNoteLinesHeight, designNoteSize, designStickyMaxHeight, designTitleMaxHeight, designTitleMaxWidth, fitDesignTitle } from "./designNoteTypography";

/** Measured geometry is view state, never an edit to the authored document. */
export interface DesignNoteLayout {
  note: SparkDesignCanvasNote; w: number; h: number;
  /** A title that did not fit its box is drawn at this scale; `innerWidth` is the unscaled width of its text, `wrap` says it wraps there. */
  scale?: number; innerWidth?: number; wrap?: boolean;
}
/** What the browser measured for a note's text, at the note's own metrics. `heightAt` is the wrapped height at another width. */
export interface DesignNoteContent { w: number; h: number; heightAt?: (width: number) => number }
/** Which sides follow the text. A fixed-size note, or a sticky with an explicit `h`, keeps the size it was given. */
export function designNoteAutoLayout(note: SparkDesignCanvasNote) {
  const type = note.type ?? "note";
  const text = ["note", "text", "title"].includes(type);
  const free = text && note.textSizing !== "fixed";
  return { width: free && type !== "note", height: free && (type !== "note" || note.h === undefined) };
}
const ceil = (value: number) => Math.max(1, Math.ceil(value - 1e-6));
export function resolveDesignNoteLayout(note: SparkDesignCanvasNote, content: DesignNoteContent): DesignNoteLayout {
  const auto = designNoteAutoLayout(note), size = designNoteSize(note);
  if (!designNoteIsTitle(note)) {
    const grown = Math.min(designStickyMaxHeight(note), Math.max(designNoteLinesHeight(1, size), ceil(content.h)));
    return { note, w: note.w, h: auto.height ? Math.max(1, grown) : note.h ?? 160 };
  }
  if (!auto.width) return { note, w: note.w, h: auto.height ? ceil(content.h) : note.h ?? 160 };
  const maxW = designTitleMaxWidth(note), maxH = designTitleMaxHeight(note);
  const fit = fitDesignTitle(content, size, maxW, maxH);
  if (fit.scale >= 1 && !fit.wrap) return { note, w: ceil(content.w), h: ceil(content.h) };
  if (!fit.wrap) return { note, w: ceil(content.w * fit.scale), h: ceil(content.h * fit.scale), scale: fit.scale, innerWidth: content.w };
  const wrapped = content.heightAt ? content.heightAt(maxW / fit.scale) : content.h;
  return { note, w: Math.max(1, Math.round(maxW)), h: Math.max(1, Math.min(ceil(wrapped * fit.scale), maxH)), scale: fit.scale, innerWidth: maxW / fit.scale, wrap: true };
}
