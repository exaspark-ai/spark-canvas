import type { SparkDesignCanvasDocument } from "@spark-canvas/contracts";

/** Bounds retained undo data, not the browser's heap or document capacity.
 * Strings are charged as UTF-16; object/array slots use conservative estimates.
 * The step bound also bounds copying the history arrays after tiny edits. */
export const DESIGN_HISTORY_MAX_BYTES = 128 * 1024 * 1024;
export const DESIGN_HISTORY_MAX_STEPS = 10_000;
export interface DesignHistoryUsage { past: number; future: number }
interface Entry {
  document: SparkDesignCanvasDocument;
  selection: string[];
  label: string;
  retainedBytes?: number;
  mediaEdits?: { before?: unknown; after?: unknown; fields?: readonly string[] }[];
  groupEdits?: unknown[];
}
interface State<E extends Entry> {
  document: SparkDesignCanvasDocument;
  selection: string[];
  past: E[];
  future: E[];
  gesture?: { document: SparkDesignCanvasDocument; selection: string[] };
  historyUsage?: DesignHistoryUsage;
}

/** Compare JSON-shaped editor data without serializing HTML or walking shared
 * branches. Optional undefined object fields are omitted by persistence; array
 * holes/undefined are persisted as null. Object key insertion order is immaterial. */
export function sameDesignValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++) if (!sameDesignValue(left[index] ?? null, right[index] ?? null)) return false;
    return true;
  }
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  for (const key of Object.keys(a)) {
    const value = a[key];
    if (value !== undefined && (!Object.prototype.hasOwnProperty.call(b, key) || !sameDesignValue(value, b[key]))) return false;
  }
  for (const key of Object.keys(b)) if (b[key] !== undefined && (!Object.prototype.hasOwnProperty.call(a, key) || a[key] === undefined)) return false;
  return true;
}

/** Compare adjacent snapshots, stopping at shared branches. Unchanged HTML is
 * not charged again for each geometry edit. Only JSON-shaped editor data enters
 * this estimator; runtime media bytes are owned by the separate resource pool. */
export function retainedDesignBytes(value: unknown, shared: unknown, seen?: Set<unknown>): number {
  if (value === shared || value === null || typeof value !== "object" && typeof value !== "string") return 0;
  if (seen?.has(value)) return 0;
  seen?.add(value);
  if (typeof value === "string") return 24 + value.length * 2;
  const keys = Object.keys(value), previous = shared && typeof shared === "object" ? shared as Record<string, unknown> : {};
  let bytes = Array.isArray(value) ? 32 + keys.length * 8 : 48 + keys.length * 24;
  for (const key of keys) {
    const sharedKey = Object.prototype.hasOwnProperty.call(previous, key);
    // Loose manifest extensions may use long author-defined keys. Fixed keys
    // shared by adjacent snapshots do not need another retained string charge.
    if (!Array.isArray(value) && !sharedKey) bytes += retainedDesignBytes(key, undefined, seen);
    bytes += retainedDesignBytes((value as Record<string, unknown>)[key], sharedKey ? previous[key] : undefined, seen);
  }
  return bytes;
}

/** A successful save contains freshly decoded JSON. Recover structural sharing
 * with the submitted document, while preserving every server-normalized value. */
export function shareDesignValue<T>(previous: T, received: T): T {
  if (previous === received) return previous;
  if (!previous || !received || typeof previous !== "object" || typeof received !== "object" || Array.isArray(previous) !== Array.isArray(received)) return received;
  const before = previous as Record<string, unknown>, after = received as Record<string, unknown>;
  const keys = Object.keys(after), oldKeys = Object.keys(before);
  let result: Record<string, unknown> | undefined;
  const copy = () => result ??= Array.isArray(previous) ? previous.slice() as unknown as Record<string, unknown> : { ...before };
  for (const key of keys) {
    const value = Object.prototype.hasOwnProperty.call(before, key) ? shareDesignValue(before[key], after[key]) : after[key];
    if (!Object.prototype.hasOwnProperty.call(before, key) || value !== before[key]) Object.defineProperty(copy(), key, { value, enumerable: true, configurable: true, writable: true });
  }
  if (result || keys.length !== oldKeys.length) {
    for (const key of oldKeys) if (!Object.prototype.hasOwnProperty.call(after, key)) delete copy()[key];
    if (Array.isArray(received)) copy().length = received.length;
  }
  return result ? result as T : previous;
}

function entryBytes(entry: Entry, adjacent: Pick<Entry, "document" | "selection">): number {
  // Revision is an authoritative save token, never restored by undo. Its
  // fixed-size fingerprint fits the entry overhead and must not recost saves.
  let bytes = 136 + entry.label.length * 2 + (entry.document === adjacent.document ? 0 : 120)
    + retainedDesignBytes(entry.document.manifest, adjacent.document.manifest) + retainedDesignBytes(entry.document.files, adjacent.document.files)
    + retainedDesignBytes(entry.selection, adjacent.selection);
  // Creative can replace source/config outside this history. Count retained
  // placement data independently, deduplicating shared group/source objects
  // within a multi-selection entry rather than charging the group per member.
  const seen = new Set<unknown>();
  for (const edit of entry.mediaEdits ?? []) bytes += 96 + retainedDesignBytes(edit.before, undefined, seen) + retainedDesignBytes(edit.after, edit.before, seen) + retainedDesignBytes(edit.fields, undefined, seen);
  bytes += retainedDesignBytes(entry.groupEdits, undefined);
  return bytes;
}

function reconcile<E extends Entry>(before: E[], after: E[], beforeAnchor: Pick<Entry, "document" | "selection">, anchor: Pick<Entry, "document" | "selection">, previousBytes?: number): { entries: E[]; bytes: number } {
  if (!after.length) return { entries: after, bytes: 0 };
  if (before === after && beforeAnchor.document === anchor.document && beforeAnchor.selection === anchor.selection && previousBytes !== undefined) return { entries: after, bytes: previousBytes };
  // Reducers append/pop/merge at the tail. Lineage adoption replaces every
  // affected entry, so its exceptional rebase is accounted once as well.
  let shared = previousBytes === undefined ? -1 : Math.min(before.length, after.length) - 1;
  while (shared >= 0 && before[shared] !== after[shared]) shared--;
  let bytes = previousBytes ?? 0;
  for (let index = shared + 1; index < before.length && previousBytes !== undefined; index++) bytes -= before[index]!.retainedBytes ?? 0;
  let entries = after;
  function account(index: number) {
    const entry = after[index]!, size = entryBytes(entry, after[index + 1] ?? anchor);
    if (entry.retainedBytes !== size) {
      if (entries === after) entries = [...after];
      entries[index] = { ...entry, retainedBytes: size };
    }
    bytes += size;
  }
  if (shared >= 0) {
    const oldAdjacent = before[shared + 1] ?? beforeAnchor, adjacent = after[shared + 1] ?? anchor;
    if (oldAdjacent.document !== adjacent.document || oldAdjacent.selection !== adjacent.selection) { bytes -= before[shared]!.retainedBytes ?? 0; account(shared); }
  }
  for (let index = shared + 1; index < after.length; index++) account(index);
  return { entries, bytes };
}

/** Incremental accounting visits changed history tails only. Pointer moves in
 * a gesture retain its fixed starting snapshot and do not rescan old history. */
export function boundDesignHistory<E extends Entry, S extends State<E>>(before: S, after: S): S {
  if (before === after) return after;
  const beforeAnchor = before.gesture ?? before, anchor = after.gesture ?? after;
  const past = reconcile(before.past, after.past, beforeAnchor, anchor, before.past.length ? before.historyUsage?.past : 0);
  const future = reconcile(before.future, after.future, beforeAnchor, anchor, before.future.length ? before.historyUsage?.future : 0);
  let pastStart = 0, futureStart = 0;
  while (past.bytes + future.bytes > DESIGN_HISTORY_MAX_BYTES || past.entries.length + future.entries.length - pastStart - futureStart > DESIGN_HISTORY_MAX_STEPS) {
    if (past.entries.length - pastStart >= future.entries.length - futureStart && pastStart < past.entries.length) past.bytes -= past.entries[pastStart++]!.retainedBytes!;
    else if (futureStart < future.entries.length) future.bytes -= future.entries[futureStart++]!.retainedBytes!;
    else break;
  }
  if (pastStart) past.entries = past.entries.slice(pastStart);
  if (futureStart) future.entries = future.entries.slice(futureStart);
  if (past.entries === after.past && future.entries === after.future && after.historyUsage?.past === past.bytes && after.historyUsage?.future === future.bytes) return after;
  return { ...after, past: past.entries, future: future.entries, historyUsage: { past: past.bytes, future: future.bytes } };
}
