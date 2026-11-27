/** Shared selection semantics used by the floating controls and Properties panel. */
export interface DesignElementSelection {
  boardId: string; nodeId: string; tagName: string; text: string;
  styles: Record<string, string>; sizingStyles?: Record<string,string>; authoredStyles?: Record<string, string>;
  attributes?: Record<string, string>; parentStyles?: Record<string, string>;
  childCount?: number; hasText?: boolean; isRoot?: boolean;
  rect?: { x: number; y: number; width: number; height: number };
  editable?: boolean; textEditable?: boolean;
}
export interface DesignSelectionCapabilities {
  kind: "text" | "button" | "input" | "container" | "image" | "shape" | "line" | "component" | "artboard" | "note";
  text: boolean; fill: boolean; border: boolean; radius: boolean; layout: boolean;
  stack: boolean; grid: boolean; image: boolean; stroke: boolean; editable: boolean;
}
export type DesignStylePatch = Record<string, string | null>;
export type DesignSizeMode = "fixed" | "hug" | "fill";
export function designCssValue(element: DesignElementSelection, key: string): string {
  return element.authoredStyles?.[key] ?? element.styles[key] ?? "";
}
export function getDesignElementCapabilities(element: DesignElementSelection): DesignSelectionCapabilities {
  const tag = element.tagName.toLowerCase(), display = element.styles.display || element.authoredStyles?.display;
  const image = tag === "img" || tag === "image" || tag === "video";
  const line = ["line", "polyline", "hr"].includes(tag);
  const shape = ["svg", "path", "rect", "circle", "ellipse", "polygon"].includes(tag);
  const component = ["x-import", "dc-import"].includes(tag);
  const input = ["input", "textarea", "select"].includes(tag);
  const textInput = input && !["checkbox", "radio", "color", "range", "file", "hidden"].includes(element.attributes?.type ?? "text");
  const button = tag === "button" || tag === "a";
  const textTag = /^(h[1-6]|p|span|label|strong|b|em|i|small|blockquote|li|pre|code|text|tspan)$/.test(tag);
  // Descendant text alone does not make a grid of cards a text selection.
  const text = !component && !image && !shape && !line && (textTag || textInput || button || !input && element.hasText === true || element.textEditable === true && !!element.text.trim());
  const layout = !image && !shape && !line && !input && !component && (!textTag || (element.childCount ?? 0) > 0);
  return { kind: component ? "component" : image ? "image" : line ? "line" : shape ? "shape" : input ? "input" : button ? "button" : text ? "text" : "container",
    text, fill: !line && !component, border: !line && !shape && !component, radius: !line && !shape && !component,
    layout, stack: layout && (display === "flex" || display === "inline-flex"), grid: layout && (display === "grid" || display === "inline-grid"),
    image, stroke: line || shape, editable: element.editable !== false };
}
export function designSizeMode(element: DesignElementSelection, axis: "width" | "height"): DesignSizeMode {
  const authored = (element.authoredStyles?.[axis] ?? element.sizingStyles?.[axis])?.trim();
  if (authored === "100%") return "fill";
  return !authored || authored === "auto" ? "hug" : "fixed";
}
export function designSizePatch(element: DesignElementSelection, axis: "width" | "height", mode: DesignSizeMode): DesignStylePatch {
  if (mode === "hug") return { [axis]: element.sizingStyles?.[axis] && element.sizingStyles[axis] !== "auto" && !element.authoredStyles?.[axis] ? "auto" : null };
  if (mode === "fill") return { [axis]: "100%" };
  const measured = element.rect?.[axis] ?? Number.parseFloat(element.styles[axis]) ?? 1;
  const authored = element.authoredStyles?.[axis];
  const px = authored && /^\d+(?:\.\d+)?px$/.test(authored) ? Number.parseFloat(authored) : measured;
  return { [axis]: `${Math.max(1, Math.round(Number.isFinite(px) ? px : 1))}px` };
}
export function designLayoutPatch(element: DesignElementSelection, layout: "none" | "stack" | "grid"): DesignStylePatch {
  if (layout === "none") return { display: "block", "flex-direction": null, "flex-wrap": null, "grid-template-columns": null, "grid-template-rows": null };
  if (layout === "stack") return { display: "flex", "flex-direction": element.styles["flex-direction"] || "row", "grid-template-columns": null, "grid-template-rows": null };
  return { display: "grid", "flex-direction": null, "flex-wrap": null, "grid-template-columns": element.authoredStyles?.["grid-template-columns"] || "repeat(2, minmax(0, 1fr))" };
}
/** Counts explicit tracks without flattening nested minmax(), repeat(), or named lines. */
export function designGridTrackCount(value: string): number | undefined {
  const tokens: string[] = []; let token = "", depth = 0, named = 0;
  for (const char of value.trim()) {
    if (char === "[") { if (!depth && token) { tokens.push(token); token = ""; } named++; }
    if (!named) {
      if (char === "(") depth++; if (char === ")") depth--;
      if (/\s/.test(char) && !depth) { if (token) tokens.push(token); token = ""; } else token += char;
    }
    if (char === "]") named--;
  }
  if (token) tokens.push(token);
  if (!tokens.length || depth || named) return undefined;
  let count = 0;
  for (const item of tokens) {
    if (/^(none|subgrid|masonry|var\()/i.test(item)) return undefined;
    const repeat = /^repeat\(\s*(\d+)\s*,([\s\S]*)\)$/.exec(item);
    if (repeat) { const inner = designGridTrackCount(repeat[2]!); if (!inner) return undefined; count += Number(repeat[1]) * inner; }
    else if (/^repeat\(/.test(item)) return undefined;
    else count++;
  }
  return count || undefined;
}
export function designGridTracksPatch(axis: "columns" | "rows", count: number): DesignStylePatch {
  return Number.isSafeInteger(count) && count > 0 ? { [`grid-template-${axis}`]: `repeat(${count}, minmax(0, 1fr))` } : {};
}
export interface DesignScreenRect { x: number; y: number; width: number; height: number }
export function designSelectionScreenBounds(rect: DesignScreenRect, board: { x: number; y: number; w: number; h: number; rotation?: number }, camera: { x: number; y: number; scale: number }): DesignScreenRect {
  const angle = (board.rotation ?? 0) * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const points = [[rect.x, rect.y], [rect.x + rect.width, rect.y], [rect.x, rect.y + rect.height], [rect.x + rect.width, rect.y + rect.height]].map(([x, y]) => {
    const dx = x! - board.w / 2, dy = y! - board.h / 2;
    return { x: camera.x + (board.x + board.w / 2 + dx * cos - dy * sin) * camera.scale, y: camera.y + (board.y + board.h / 2 + dx * sin + dy * cos) * camera.scale };
  });
  const x = Math.min(...points.map(p => p.x)), y = Math.min(...points.map(p => p.y));
  return { x, y, width: Math.max(...points.map(p => p.x)) - x, height: Math.max(...points.map(p => p.y)) - y };
}
export function designToolbarPosition(bounds: DesignScreenRect, viewport: { width: number; height: number }, size: { width: number; height: number }): { x: number; y: number } {
  const x = Math.max(12, Math.min(viewport.width - size.width - 12, bounds.x + (bounds.width - size.width) / 2));
  const above = bounds.y - size.height - 16;
  const y = above >= 66 ? above : bounds.y + bounds.height + 16;
  return { x, y: Math.max(66, Math.min(viewport.height - size.height - 12, y)) };
}

/** Resize the measured border box while preserving the authored positioning anchor. */
export function designElementResizePatch(element: DesignElementSelection, handle: string, delta: {dx:number;dy:number}, aspect = false): DesignStylePatch {
  if (!element.rect || element.editable === false || ![delta.dx,delta.dy].every(Number.isFinite)) return {};
  const rect=element.rect;
  const width=Math.max(1,rect.width+delta.dx*(handle.includes("w")?-1:1));
  const height=aspect ? width*rect.height/Math.max(1,rect.width) : Math.max(1,rect.height+delta.dy*(handle.includes("n")?-1:1));
  const patch:DesignStylePatch={width:`${Math.round(width)}px`,height:`${Math.round(height)}px`,"box-sizing":"border-box"};
  if (!["absolute","fixed"].includes(element.styles.position)) return patch;
  for(const [start,end,before,after,oldSize,newSize] of [["left","right","w","e",rect.width,width],["top","bottom","n","s",rect.height,height]] as const){
    const startAnchor=element.authoredStyles?.[start], endAnchor=element.authoredStyles?.[end];
    const usesEnd=endAnchor && endAnchor!=="auto" && (!startAnchor || startAnchor==="auto");
    if(usesEnd){patch[start]="auto";patch[end]=`${(parseFloat(element.styles[end])||0)+(handle.includes(after)?oldSize-newSize:0)}px`;}
    else {patch[start]=`${(parseFloat(element.styles[start])||0)+(handle.includes(before)?oldSize-newSize:0)}px`;patch[end]="auto";}
  }
  return patch;
}
