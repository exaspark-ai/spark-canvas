import type { SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { designNoteAutoLayout, resolveDesignNoteLayout, type DesignNoteContent, type DesignNoteLayout } from "../core/designNoteLayout";
import { designNoteBold, designNoteIsTitle, designNoteLinesHeight, designNoteMetrics, designNoteSize } from "../core/designNoteTypography";

/** One measurement per content/style change; panning and moving reuse cached metrics. */
export function createDesignNoteMeasurement() {
  let identities = new WeakMap<SparkDesignCanvasNote, DesignNoteLayout>();
  const sizes = new Map<string, DesignNoteContent>();
  return {
    clear() { identities = new WeakMap(); sizes.clear(); },
    measure(note: SparkDesignCanvasNote, fontFamily: string): DesignNoteLayout | undefined {
      const auto = designNoteAutoLayout(note);
      if (!auto.width && !auto.height) return undefined;
      const previous = identities.get(note);
      if (previous) return previous;
      const title = designNoteIsTitle(note), size = designNoteSize(note), metrics = designNoteMetrics(size), bold = designNoteBold(note);
      const family = typeof note.fontFamily === "string" ? note.fontFamily : fontFamily;
      const key = JSON.stringify([note.text, title, size, bold, !!note.italic, family, title ? 0 : note.w]);
      let content = sizes.get(key);
      if (!content) {
        // Match the canvas CSS in unscaled world pixels, independent of the camera.
        const probe = (width: number | undefined, wrap: boolean) => {
          const element = document.createElement("div");
          Object.assign(element.style, { position: "fixed", left: "0", top: "0", visibility: "hidden", pointerEvents: "none", boxSizing: "border-box",
            width: width === undefined ? "max-content" : `${width}px`, padding: `${metrics.padY}px ${metrics.padX}px`, whiteSpace: wrap ? "pre-wrap" : "pre", overflowWrap: "break-word",
            fontFamily: family, fontSize: `${size}px`, fontWeight: bold ? "700" : "400", fontStyle: note.italic ? "italic" : "normal",
            lineHeight: String(metrics.lineHeight), letterSpacing: metrics.letterSpacing ?? "normal", minHeight: `${designNoteLinesHeight(1, size)}px` });
          element.textContent = note.text || "\u200b";
          document.body.appendChild(element);
          const rect = element.getBoundingClientRect();
          element.remove();
          return { w: rect.width, h: rect.height };
        };
        const natural = title ? probe(undefined, false) : probe(note.w, true);
        const wrapped = new Map<number, number>();
        content = { ...natural, ...(title ? { heightAt: (width: number) => { const known = wrapped.get(width); if (known !== undefined) return known; const height = probe(width, true).h; wrapped.set(width, height); return height; } } : {}) };
        if (sizes.size >= 512) sizes.delete(sizes.keys().next().value!);
        sizes.set(key, content);
      }
      const layout = resolveDesignNoteLayout(note, content);
      identities.set(note, layout);
      return layout;
    },
  };
}
