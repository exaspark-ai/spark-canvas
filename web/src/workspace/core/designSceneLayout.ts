import type { SparkCreativeCanvasGroup } from "@spark-canvas/contracts";
import { designObjectPage } from "./designEditor";
import { designMediaCreationPosition } from "./designMediaLayout";
import { sceneObject, sceneKeys, type DesignSceneMedia, type DesignSceneState } from "./designScene";

type Scene = Pick<DesignSceneState, "document" | "media" | "page">;
type Reference = { source: string; target: string };
interface Box { x: number; y: number; w: number; h: number }
interface LayoutItem { id: string; w: number; h: number }
export interface DesignSceneLayoutPlacement { id: string; patch: { x: number; y: number } }

/** Same size-aware, at-most-three-column grid as the original media canvas. */
function grid(items: readonly LayoutItem[], gap: number) {
  const columns = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(items.length))));
  const widths = Array<number>(columns).fill(0), heights: number[] = [];
  for (const [index, item] of items.entries()) {
    widths[index % columns] = Math.max(widths[index % columns], item.w);
    const row = Math.floor(index / columns); heights[row] = Math.max(heights[row] ?? 0, item.h);
  }
  const x: number[] = [], y: number[] = [];
  widths.forEach((width, index) => { x[index] = index ? x[index - 1] + widths[index - 1] + gap : 0; });
  heights.forEach((height, index) => { y[index] = index ? y[index - 1] + heights[index - 1] + gap : 0; });
  return { w: widths.reduce((sum, width) => sum + width, 0) + Math.max(0, columns - 1) * gap,
    h: heights.reduce((sum, height) => sum + height, 0) + Math.max(0, heights.length - 1) * gap,
    positions: new Map(items.map((item, index) => [item.id, { x: x[index % columns], y: y[Math.floor(index / columns)] }])) };
}

/** Dependency-first traversal with a stable back-edge break for cycles. An
 * iterative stack also handles long reference chains without recursion limits. */
function dependencyOrder(ids: readonly string[], references: readonly Reference[]): string[] {
  const rank = new Map(ids.map((id, index) => [id, index]));
  const parents = new Map(ids.map(id => [id, new Set<string>()]));
  for (const edge of references) if (edge.source !== edge.target && rank.has(edge.source) && rank.has(edge.target)) parents.get(edge.target)!.add(edge.source);
  const dependencies = new Map([...parents].map(([id, values]) => [id, [...values].sort((a, b) => rank.get(a)! - rank.get(b)!)]));
  const visiting = new Set<string>(), complete = new Set<string>(), ordered: string[] = [];
  for (const id of ids) {
    if (complete.has(id)) continue;
    const stack = [{ id, cursor: 0 }]; visiting.add(id);
    while (stack.length) {
      const item = stack[stack.length - 1], next = dependencies.get(item.id)![item.cursor++];
      if (next !== undefined) {
        if (!complete.has(next) && !visiting.has(next)) { visiting.add(next); stack.push({ id: next, cursor: 0 }); }
      } else { stack.pop(); visiting.delete(item.id); complete.add(item.id); ordered.push(item.id); }
    }
  }
  return ordered;
}

function visualBox(object: { x: number; y: number; w: number; h?: number; rotation?: number }): Box {
  const radians = (object.rotation ?? 0) * Math.PI / 180, h = object.h ?? 160;
  const w = Math.abs(object.w * Math.cos(radians)) + Math.abs(h * Math.sin(radians));
  const height = Math.abs(object.w * Math.sin(radians)) + Math.abs(h * Math.cos(radians));
  return { x: object.x + (object.w - w) / 2, y: object.y + (h - height) / 2, w, h: height };
}

/** Arrange editable media on the active page. Design objects and locked media
 * are fixed obstacles. Callers apply the returned patches in one scene gesture
 * so undo, group persistence and owner acknowledgements use the usual path. */
export function layoutDesignSceneMedia(state: Scene, options: {
  groups?: readonly SparkCreativeCanvasGroup[];
  references?: readonly Reference[];
} = {}): DesignSceneLayoutPlacement[] {
  const candidates = Object.values(state.media).filter(item => !item.hidden && !item.locked && designObjectPage(state.document.manifest, item) === state.page)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0) || a.id.localeCompare(b.id));
  if (!candidates.length) return [];
  const references = options.references ?? [], groups = new Map((options.groups ?? []).map(group => [group.id, group]));
  const members = new Map<string, DesignSceneMedia[]>(), unitFor = new Map<string, string>();
  for (const item of candidates) {
    const id = item.group ? `group:${item.group}` : item.id;
    members.set(id, [...members.get(id) ?? [], item]); unitFor.set(item.id, id);
  }
  const units = new Map([...members].map(([id, items]) => {
    const group = items[0].group && groups.get(items[0].group);
    const order = group && group.kind === "storyboard"
      ? [...items].sort((a, b) => {
          const index = (item: DesignSceneMedia) => { const value = group.nodeIds.indexOf(item.id.slice(6)); return value < 0 ? Number.MAX_SAFE_INTEGER : value; };
          return index(a) - index(b) || candidates.indexOf(a) - candidates.indexOf(b);
        }).map(item => item.id)
      : dependencyOrder(items.map(item => item.id), references);
    const byId = new Map(items.map(item => [item.id, item]));
    const boxes = new Map(items.map(item => [item.id, visualBox(item)]));
    const layout = grid(order.map(itemId => ({ id: itemId, ...boxes.get(itemId)! })), 40);
    const grouped = !!items[0].group, left = grouped ? 24 : 0, top = grouped ? 48 : 0;
    return [id, { id, w: layout.w + left * 2, h: layout.h + top + (grouped ? 24 : 0), placements: order.map(itemId => {
      const item = byId.get(itemId)!, box = boxes.get(itemId)!, position = layout.positions.get(itemId)!;
      return { id: itemId, x: left + position.x + item.x - box.x, y: top + position.y + item.y - box.y };
    }) }];
  }));
  const unitReferences = references.flatMap(edge => {
    const source = unitFor.get(edge.source), target = unitFor.get(edge.target);
    return source && target && source !== target ? [{ source, target }] : [];
  });
  const ordered = dependencyOrder([...units.keys()], unitReferences).map(id => units.get(id)!);
  const layout = grid(ordered, 80);
  const movable = new Set(candidates.map(item => item.id));
  const occupied = sceneKeys(state, state.page).filter(id => !movable.has(id)).flatMap(id => {
    const object = sceneObject(state, id); return object && !object.hidden ? [visualBox(object)] : [];
  });
  const patches: DesignSceneLayoutPlacement[] = [];
  // Move the grid as a whole around fixed design objects. Moving individual
  // cells around obstacles could put a child visually before its source.
  const origin = designMediaCreationPosition(occupied, { x: 40, y: 40 }, layout, 80);
  for (const unit of ordered) {
    const preferred = layout.positions.get(unit.id)!;
    const position = { x: origin.x + preferred.x, y: origin.y + preferred.y };
    for (const placement of unit.placements) {
      const item = state.media[placement.id], patch = { x: position.x + placement.x, y: position.y + placement.y };
      if (Math.abs(item.x - patch.x) > .001 || Math.abs(item.y - patch.y) > .001) patches.push({ id: item.id, patch });
    }
  }
  return patches;
}
