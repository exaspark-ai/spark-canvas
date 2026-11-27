import type { SparkDesignCanvasManifest } from "@spark-canvas/contracts";
import { designObjectPage } from "./designEditor";

/**
 * Find in page, across the whole canvas: the text of notes, artboard titles and the text of artboards, on every page.
 * Artboard text is read from the template source, so artboards on other pages and ones not drawn yet are searched too;
 * text a hole fills in at run time is not in the source and is not found.
 */
export const DESIGN_FIND_LIMIT = 1000;
export const DESIGN_FIND_QUERY_LIMIT = 200;

export type DesignFindKind = "note" | "title" | "text";
export interface DesignFindItem { kind: DesignFindKind; /** The note id, or the artboard file. */ id: string; page: string; text: string; lower: string }
export interface DesignFindMatch { kind: DesignFindKind; id: string; page: string; /** Which occurrence inside its item, from 0. */ occurrence: number }

const namedEntities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };
const decodeEntities = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
  if (name) return namedEntities[name.toLowerCase()] ?? whole;
  const code = decimal ? Number(decimal) : parseInt(hex!, 16);
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
});
const inline = new Set(["span", "b", "strong", "em", "i", "u", "s", "small", "sup", "sub", "mark", "code", "a", "abbr", "cite", "q", "time", "var", "kbd", "samp", "font", "wbr"]);
const skipped = new Set(["helmet", "style", "script", "template", "textarea", "title"]);

/** The words of an artboard's template, on one line: no tags, no scripts or styles, no holes. An inline tag does not split a word. */
export function designTemplateText(source: string): string {
  const open = /<x-dc\b[^>]*>/i.exec(source);
  if (!open) return "";
  const end = source.toLowerCase().lastIndexOf("</x-dc>"), markup = source.slice(open.index + open[0].length, end > open.index ? end : undefined);
  let text = "", skipUntil: string | undefined;
  for (let at = 0; at < markup.length;) {
    const lt = markup.indexOf("<", at);
    if (lt < 0) { if (!skipUntil) text += markup.slice(at); break; }
    if (!skipUntil) text += markup.slice(at, lt);
    if (markup.startsWith("<!--", lt)) { const close = markup.indexOf("-->", lt + 4); at = close < 0 ? markup.length : close + 3; text += " "; continue; }
    const tag = /^<(\/?)([A-Za-z][\w:-]*)/.exec(markup.slice(lt, lt + 40));
    if (!tag) { if (!skipUntil) text += "<"; at = lt + 1; continue; }
    // Find the end of the tag without stopping at a `>` inside a quoted attribute value.
    let quote = "", close = lt + 1;
    for (; close < markup.length; close++) { const char = markup[close]!; if (quote) { if (char === quote) quote = ""; } else if (char === '"' || char === "'") quote = char; else if (char === ">") break; }
    const name = tag[2]!.toLowerCase(), closing = tag[1] === "/";
    if (skipUntil) { if (closing && name === skipUntil) skipUntil = undefined; }
    else if (!closing && skipped.has(name) && !/\/\s*$/.test(markup.slice(lt, close))) skipUntil = name;
    else if (!inline.has(name)) text += " ";
    at = close + 1;
  }
  return decodeEntities(text).replace(/\{\{[\s\S]*?\}\}/g, " ").normalize("NFC").replace(/\s+/g, " ").trim();
}

const cache = new Map<string, { source: string; text: string }>();
function boardText(file: string, source: string): string {
  const known = cache.get(file);
  if (known && known.source === source) return known.text;
  const text = designTemplateText(source);
  if (cache.size >= 1024) cache.clear();
  cache.set(file, { source, text });
  return text;
}
const clean = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();
/** What the query is compared as: the text's own cleaning, and no difference between upper and lower case. */
export const designFindNeedle = (query: string) => clean(query.slice(0, DESIGN_FIND_QUERY_LIMIT)).toLowerCase();

/** Top to bottom, left to right within a row: the order a person reads a canvas in. */
function readingOrder<T extends { x: number; y: number; h?: number }>(objects: readonly T[]): T[] {
  const sorted = [...objects].sort((a, b) => a.y - b.y || a.x - b.x), result: T[] = [];
  let row: T[] = [];
  for (const object of sorted) {
    const first = row[0];
    if (first && object.y >= first.y + (first.h ?? 160) / 2) { result.push(...row.sort((a, b) => a.x - b.x)); row = []; }
    row.push(object);
  }
  return [...result, ...row.sort((a, b) => a.x - b.x)];
}

/** Everything searchable, page by page in the pages' order and each page in reading order. A hidden object is not searched. */
export function designFindItems(manifest: SparkDesignCanvasManifest, files: Readonly<Record<string, string>>): DesignFindItem[] {
  const items: DesignFindItem[] = [];
  const objects = [
    ...manifest.order.flatMap(file => { const board = manifest.boards[file]; return board && !board.hidden ? [{ kind: "board" as const, id: file, page: designObjectPage(manifest, board), x: board.x, y: board.y, h: board.h }] : []; }),
    ...Object.entries(manifest.notes).flatMap(([id, note]) => !note.hidden && typeof note.text === "string" && note.text ? [{ kind: "note" as const, id, page: designObjectPage(manifest, note), x: note.x, y: note.y, h: note.h }] : []),
  ];
  const add = (kind: DesignFindKind, id: string, page: string, text: string) => { const value = clean(text); if (value) items.push({ kind, id, page, text: value, lower: value.toLowerCase() }); };
  for (const page of manifest.pages) {
    for (const object of readingOrder(objects.filter(item => item.page === page.id))) {
      if (object.kind === "note") add("note", object.id, page.id, manifest.notes[object.id]!.text!);
      else { add("title", object.id, page.id, manifest.boards[object.id]!.title ?? object.id.replace(/\.dc\.html$/, "")); add("text", object.id, page.id, boardText(object.id, files[object.id] ?? "")); }
    }
  }
  return items;
}

/** Every occurrence of the query, without overlaps, up to the limit; `capped` says there were more. */
export function designFindMatches(items: readonly DesignFindItem[], query: string, limit = DESIGN_FIND_LIMIT): { matches: DesignFindMatch[]; capped: boolean } {
  const needle = designFindNeedle(query), matches: DesignFindMatch[] = [];
  if (!needle) return { matches, capped: false };
  for (const item of items) {
    let occurrence = 0;
    for (let at = item.lower.indexOf(needle); at >= 0; at = item.lower.indexOf(needle, at + needle.length)) {
      if (matches.length >= limit) return { matches, capped: true };
      matches.push({ kind: item.kind, id: item.id, page: item.page, occurrence: occurrence++ });
    }
  }
  return { matches, capped: false };
}

export interface DesignFindState {
  open: boolean;
  /** What the field holds. */
  query: string;
  /** The query `matches` answer; it trails `query` while a search is waiting out its delay. */
  matchedQuery: string;
  matches: readonly DesignFindMatch[]; capped: boolean;
  /** Index into `matches`, or -1. */
  current: number;
  /** Counts the times the view should move to the current match: a step, or the first match of a new query. */
  reveal: number;
  /** Counts the asks for the bar; the field takes focus on each. */
  focus: number;
}
export const initialDesignFindState: DesignFindState = { open: false, query: "", matchedQuery: "", matches: [], capped: false, current: -1, reveal: 0, focus: 0 };
export type DesignFindAction =
  | { type: "open" } | { type: "close" } | { type: "query"; query: string }
  | { type: "results"; query: string; matches: readonly DesignFindMatch[]; capped: boolean }
  | { type: "step"; delta: 1 | -1 };
const keyOf = (match: DesignFindMatch | undefined) => match && `${match.kind}\u0000${match.id}\u0000${match.occurrence}`;

export function designFindReducer(state: DesignFindState, action: DesignFindAction): DesignFindState {
  switch (action.type) {
    case "open": return { ...state, open: true, focus: state.focus + 1 };
    case "close": return state.open ? { ...initialDesignFindState, focus: state.focus } : state;
    case "query": {
      const query = action.query.slice(0, DESIGN_FIND_QUERY_LIMIT);
      if (query === state.query) return state;
      return query ? { ...state, query } : { ...state, query: "", matchedQuery: "", matches: [], capped: false, current: -1 };
    }
    case "results": {
      // Results for a query the field no longer holds are stale.
      if (!state.open || action.query !== state.query) return state;
      const same = action.query === state.matchedQuery, previous = same ? keyOf(state.matches[state.current]) : undefined;
      const kept = previous === undefined ? -1 : action.matches.findIndex(match => keyOf(match) === previous);
      // The same query over changed content keeps its place and does not move the view; a new query starts at its first match.
      const current = !action.matches.length ? -1 : same ? kept >= 0 ? kept : Math.min(Math.max(state.current, 0), action.matches.length - 1) : 0;
      return { ...state, matches: action.matches, capped: action.capped, matchedQuery: action.query, current, reveal: !same && current >= 0 ? state.reveal + 1 : state.reveal };
    }
    case "step":
      // Stepping waits for the search the field is owed; the caller runs it first.
      return state.matches.length && state.query === state.matchedQuery ? { ...state, current: (Math.max(state.current, 0) + action.delta + state.matches.length) % state.matches.length, reveal: state.reveal + 1 } : state;
  }
}

/** What the readout says: "3 of 12", "1000 of 1000 or more", "No matches"; nothing until the first search has answered. */
export function designFindStatus(state: Pick<DesignFindState, "query" | "matchedQuery" | "matches" | "capped" | "current">): { kind: "idle" | "none" | "some"; current: number; total: number; capped: boolean } {
  if (!designFindNeedle(state.query) || !state.matchedQuery) return { kind: "idle", current: 0, total: 0, capped: false };
  return state.matches.length ? { kind: "some", current: state.current + 1, total: state.matches.length, capped: state.capped } : { kind: "none", current: 0, total: 0, capped: false };
}

/**
 * CSS that outlines the notes and artboards that hold a match, the current one in a stronger colour. Objects are found by
 * their `data-scene-id`, so one stylesheet serves whichever of them are mounted; only the first 300 are outlined.
 */
export function designFindHighlightCss(state: Pick<DesignFindState, "matches" | "current">, limit = 300): string {
  const selector = (match: DesignFindMatch) => `[data-scene-id="${(match.kind === "note" ? `note:${match.id}` : `board:${match.id}`).replace(/["\\\n\r]/g, "\\$&")}"]`;
  const current = state.matches[state.current], seen = new Set<string>();
  for (const match of state.matches) { if (seen.size >= limit) break; seen.add(selector(match)); }
  if (!seen.size) return "";
  const outline = (width: number, color: string) => `outline:calc(${width}px / var(--spark-dc-scale,1)) solid ${color};outline-offset:calc(3px / var(--spark-dc-scale,1))`;
  return `${[...seen].join(",")}{${outline(2, "rgb(255 213 0)")}}${current ? `${selector(current)}{${outline(3, "rgb(255 150 50)")}}` : ""}`;
}
