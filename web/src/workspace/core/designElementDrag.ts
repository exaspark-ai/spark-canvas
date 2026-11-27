/** Layout-aware drag operations. The factory is self-contained so the iframe uses the same rules. */
export interface DesignDragRect { x: number; y: number; width: number; height: number }
export interface DesignDragTarget extends DesignDragRect { id?: string }
export interface DesignDragElement {
  id: string; rect: DesignDragRect; styles: Record<string, string>;
  authoredStyles?: Record<string, string>; parentStyles?: Record<string, string>;
  editable?: boolean; isRoot?: boolean;
}
export interface DesignDragGuide { axis: "x" | "y"; value: number; start: number; end: number; kind?: "alignment" | "spacing" }
export interface DesignDragDrop {
  targetId: string; position: "before" | "after";
  line: { axis: "x" | "y"; value: number; start: number; end: number };
}
export interface DesignDragReorderInput {
  siblings: (DesignDragRect & { id: string })[]; draggedId: string;
  pointer: { x: number; y: number }; parentDisplay: string; direction?: string;
}
export interface DesignElementDragInput {
  element: DesignDragElement; delta: { dx: number; dy: number };
  targets?: DesignDragTarget[]; scale?: number; snapDisabled?: boolean; axis?: "x" | "y";
  siblings?: (DesignDragRect & { id: string })[]; pointer?: { x: number; y: number };
}
export function createDesignElementDragToolkit() {
  const finiteRect = (rect: DesignDragRect) => [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) && rect.width >= 0 && rect.height >= 0;
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const pixel = (value: string | undefined): number | undefined => {
    if (!value || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:px)?$/.test(value.trim())) return undefined;
    const number = Number.parseFloat(value); return Number.isFinite(number) ? number : undefined;
  };
  function mode(element: DesignDragElement): "none" | "position" | "reorder" {
    if (element.editable === false || element.isRoot || !finiteRect(element.rect)) return "none";
    const position = element.authoredStyles?.position || element.styles.position || "static";
    return position === "absolute" || position === "fixed" ? "position" : "reorder";
  }
  function snap(rect: DesignDragRect, delta: { dx: number; dy: number }, targets: DesignDragTarget[], scale = 1, disabled = false, axis?: "x" | "y") {
    const result = { dx: axis === "y" ? 0 : delta.dx, dy: axis === "x" ? 0 : delta.dy, guides: [] as DesignDragGuide[] };
    if (disabled || !finiteRect(rect) || ![result.dx, result.dy].every(Number.isFinite)) return result;
    const threshold = 6 / (Number.isFinite(scale) && scale > 0 ? scale : 1);
    const usable = targets.filter(finiteRect);
    for (const coordinate of ["x", "y"] as const) {
      if (axis && axis !== coordinate) continue;
      const dimension = coordinate === "x" ? "width" : "height", cross = coordinate === "x" ? "y" : "x", crossDimension = coordinate === "x" ? "height" : "width", change = coordinate === "x" ? "dx" : "dy";
      const edge = rect[coordinate] + result[change], length = rect[dimension];
      let closest: { distance: number; guide: DesignDragGuide } | undefined;
      const consider = (distance: number, value: number, start: number, end: number, kind: "alignment" | "spacing") => {
        if (Math.abs(distance) <= threshold && (!closest || Math.abs(distance) < Math.abs(closest.distance))) closest = { distance, guide: { axis: coordinate, value, start, end, kind } };
      };
      for (const target of usable) {
        for (const line of [target[coordinate], target[coordinate] + target[dimension] / 2, target[coordinate] + target[dimension]]) {
          for (const point of [edge, edge + length / 2, edge + length]) consider(line - point, line, Math.min(rect[cross] + result[cross === "x" ? "dx" : "dy"], target[cross]), Math.max(rect[cross] + result[cross === "x" ? "dx" : "dy"] + rect[crossDimension], target[cross] + target[crossDimension]), "alignment");
        }
      }
      const movedCross = rect[cross] + result[cross === "x" ? "dx" : "dy"];
      const neighbors = usable.filter(target => target[cross] < movedCross + rect[crossDimension] && target[cross] + target[crossDimension] > movedCross).sort((a, b) => a[coordinate] - b[coordinate]);
      for (let index = 0; index + 1 < neighbors.length; index++) {
        const before = neighbors[index]!, after = neighbors[index + 1]!;
        const start = before[coordinate] + before[dimension], end = after[coordinate];
        if (end - start < length || edge < start - threshold || edge + length > end + threshold) continue;
        const balanced = start + (end - start - length) / 2;
        consider(balanced - edge, balanced, Math.min(before[cross], after[cross], movedCross), Math.max(before[cross] + before[crossDimension], after[cross] + after[crossDimension], movedCross + rect[crossDimension]), "spacing");
      }
      if (closest) { result[change] = round(result[change] + closest.distance); result.guides.push(closest.guide); }
    }
    return result;
  }
  function movePatch(element: DesignDragElement, delta: { dx: number; dy: number }): Record<string, string | null> {
    if (mode(element) !== "position" || ![delta.dx, delta.dy].every(Number.isFinite)) return {};
    const patch: Record<string, string | null> = {};
    for (const [start, end, change] of [["left", "right", "dx"], ["top", "bottom", "dy"]] as const) {
      if (delta[change] === 0) continue;
      const ownStart = element.authoredStyles?.[start], ownEnd = element.authoredStyles?.[end];
      const hasStart = !!ownStart && ownStart !== "auto", hasEnd = !!ownEnd && ownEnd !== "auto";
      const startValue = pixel(element.styles[start]) ?? pixel(ownStart), endValue = pixel(element.styles[end]) ?? pixel(ownEnd);
      if (hasEnd && !hasStart || !hasStart && !hasEnd && startValue === undefined && endValue !== undefined) {
        if (endValue !== undefined) patch[end] = `${round(endValue - delta[change])}px`;
      } else {
        patch[start] = `${round((startValue ?? 0) + delta[change])}px`;
        if (hasStart && hasEnd && endValue !== undefined) patch[end] = `${round(endValue - delta[change])}px`;
      }
    }
    return patch;
  }
  function reorder(input: DesignDragReorderInput): DesignDragDrop | undefined {
    if (![input.pointer.x, input.pointer.y].every(Number.isFinite)) return undefined;
    const siblings = input.siblings.filter(item => item.id !== input.draggedId && finiteRect(item) && (item.width > 0 || item.height > 0));
    if (!siblings.length) return undefined;
    const grid = input.parentDisplay.includes("grid"), flex = input.parentDisplay.includes("flex");
    const horizontal = (grid || flex) && !(input.direction || "row").startsWith("column");
    const axis = horizontal ? "x" : "y", cross = horizontal ? "y" : "x", size = horizontal ? "width" : "height", crossSize = horizontal ? "height" : "width";
    const reverse = flex && (input.direction || "").endsWith("reverse");
    const intervalDistance = (point: number, start: number, length: number) => Math.max(start - point, point - start - length, 0);
    // Pick the closest visual row/column first, then the insertion edge within it.
    const nearest = [...siblings].sort((a, b) => intervalDistance(input.pointer[cross], a[cross], a[crossSize]) - intervalDistance(input.pointer[cross], b[cross], b[crossSize]) || Math.abs(input.pointer[cross] - a[cross] - a[crossSize] / 2) - Math.abs(input.pointer[cross] - b[cross] - b[crossSize] / 2))[0]!;
    const row = siblings.filter(item => item[cross] < nearest[cross] + nearest[crossSize] && item[cross] + item[crossSize] > nearest[cross]).sort((a, b) => a[axis] - b[axis]);
    if (!row.length) row.push(nearest);
    const target = row.find(item => input.pointer[axis] < item[axis] + item[size] / 2) ?? row.at(-1)!;
    const physicalBefore = input.pointer[axis] < target[axis] + target[size] / 2;
    return { targetId: target.id, position: physicalBefore !== reverse ? "before" : "after", line: { axis, value: target[axis] + (physicalBefore ? 0 : target[size]), start: target[cross], end: target[cross] + target[crossSize] } };
  }
  function update(input: DesignElementDragInput): { mode: "none" | "position" | "reorder"; patch?: Record<string, string | null>; drop?: DesignDragDrop; guides: DesignDragGuide[] } {
    const dragMode = mode(input.element);
    if (dragMode === "none") return { mode: dragMode, guides: [] };
    if (dragMode === "position") {
      const snapped = snap(input.element.rect, input.delta, (input.targets ?? []).filter(item => item.id !== input.element.id), input.scale ?? 1, input.snapDisabled, input.axis);
      return { mode: dragMode, patch: movePatch(input.element, snapped), guides: snapped.guides };
    }
    const pointer = input.pointer ?? { x: input.element.rect.x + input.element.rect.width / 2 + input.delta.dx, y: input.element.rect.y + input.element.rect.height / 2 + input.delta.dy };
    return { mode: dragMode, drop: reorder({ siblings: input.siblings ?? [], draggedId: input.element.id, pointer, parentDisplay: input.element.parentStyles?.display ?? "block", direction: input.element.parentStyles?.["flex-direction"] ?? (input.element.parentStyles?.["grid-auto-flow"]?.startsWith("column") ? "column" : "row") }), guides: [] };
  }
  return { mode, snap, movePatch, reorder, update };
}
