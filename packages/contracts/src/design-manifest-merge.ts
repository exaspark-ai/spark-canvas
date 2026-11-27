import type { SparkDesignCanvasManifest } from "./design-canvas.js";

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => equal(value, b[index]));
  return record(a) && record(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.prototype.hasOwnProperty.call(b, key) && equal(a[key], b[key]));
}

/** Merge insertions by their existing neighbours. Reordering the same surviving
 * items differently is a genuine conflict; adding different items is not. */
function mergeOrder(before: string[], after: string[], current: string[]): { order: string[]; conflict: boolean } {
  const mine = new Set(after), theirs = new Set(current);
  const removed = new Set(before.filter(id => !mine.has(id) || !theirs.has(id)));
  const common = before.filter(id => !removed.has(id));
  const known = new Set(common);
  const localOrder = after.filter(id => known.has(id)), remoteOrder = current.filter(id => known.has(id));
  const localMoved = !equal(common, localOrder), remoteMoved = !equal(common, remoteOrder);
  const conflict = localMoved && remoteMoved && !equal(localOrder, remoteOrder);
  const preferred = localMoved ? after : current, additional = localMoved ? current : after;
  // A linked list keeps each insertion constant-time: a request-sized canvas
  // must merge in linear time on the Builder's event loop.
  type Entry = { id: string; prev: Entry | undefined; next: Entry | undefined };
  const entries = new Map<string, Entry>();
  let first: Entry | undefined, last: Entry | undefined;
  const insert = (id: string, before?: Entry): Entry => {
    const entry: Entry = { id, prev: before ? before.prev : last, next: before };
    if (entry.prev) entry.prev.next = entry; else first = entry;
    if (before) before.prev = entry; else last = entry;
    entries.set(id, entry);
    return entry;
  };
  for (const id of preferred) if (!removed.has(id) && !entries.has(id)) insert(id);
  // An insertion follows its nearest earlier neighbour; one with none goes
  // before the nearest later neighbour that was already ordered.
  const later: (Entry | undefined)[] = [];
  for (let index = additional.length - 1, next: Entry | undefined; index >= 0; index -= 1) {
    later[index] = next;
    if (!removed.has(additional[index]!)) next = entries.get(additional[index]!) ?? next;
  }
  let previous: Entry | undefined;
  additional.forEach((id, index) => {
    if (removed.has(id)) return;
    previous = entries.get(id) ?? insert(id, previous ? previous.next : later[index]);
  });
  const order: string[] = [];
  for (let entry = first; entry; entry = entry.next) order.push(entry.id);
  return { order, conflict };
}

/** A three-way edit, not a validator. The storage boundary validates the merged
 * manifest. Conflict paths identify individual entries/fields for local review. */
export function mergeSparkDesignManifest(before: SparkDesignCanvasManifest, after: SparkDesignCanvasManifest, current: SparkDesignCanvasManifest): { manifest: SparkDesignCanvasManifest; conflicts: string[][] } {
  const conflicts: string[][] = [];
  function merge(base: unknown, mine: unknown, theirs: unknown, path: string[]): unknown {
    if (equal(mine, theirs) || equal(theirs, base)) return mine;
    if (equal(mine, base)) return theirs;
    if (path.length === 1 && path[0] === "order" && Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs)) {
      const result = mergeOrder(base, mine, theirs);
      if (result.conflict) conflicts.push(path);
      return result.order;
    }
    if (path.length === 1 && path[0] === "pages" && Array.isArray(base) && Array.isArray(mine) && Array.isArray(theirs)) {
      const entries = (values: unknown[]) => Object.fromEntries(values.filter(record).map(value => [String(value.id), value]));
      const merged = merge(entries(base), entries(mine), entries(theirs), ["pages", "entries"]) as Record<string, unknown>;
      const ids = (values: unknown[]) => values.filter(record).map(value => String(value.id));
      const result = mergeOrder(ids(base), ids(mine), ids(theirs));
      if (result.conflict) conflicts.push(["pages"]);
      const ordered = new Set(result.order);
      return [...result.order, ...Object.keys(merged).filter(id => !ordered.has(id))].filter(id => merged[id] !== undefined).map(id => merged[id]);
    }
    if (record(base) && record(mine) && record(theirs)) {
      const result: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
        const nextPath = path.length === 2 && path[0] === "pages" && path[1] === "entries" ? ["pages", key] : [...path, key];
        const value = merge(base[key], mine[key], theirs[key], nextPath);
        if (value !== undefined) Object.defineProperty(result, key, { value, enumerable: true, configurable: true, writable: true });
      }
      return result;
    }
    conflicts.push(path); return mine;
  }
  return { manifest: merge(before, after, current, []) as SparkDesignCanvasManifest, conflicts };
}
