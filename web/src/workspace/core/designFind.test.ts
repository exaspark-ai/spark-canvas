import assert from "node:assert/strict";
import test from "node:test";
import type { SparkDesignCanvasManifest } from "@spark-canvas/contracts";
import { DESIGN_FIND_LIMIT, designFindHighlightCss, designFindItems, designFindMatches, designFindNeedle, designFindReducer, designFindStatus, designTemplateText, initialDesignFindState, type DesignFindMatch, type DesignFindState } from "./designFind";

test("an artboard's words are its template's text, without markup, code, styles or holes", () => {
  const source = `<!doctype html><html><head><title>Not this</title></head><body><x-dc>
    <helmet><style>.a { color: red }</style></helmet>
    <!-- a comment about checkout -->
    <h1 class="title" title="a > b">Hello <b>wor</b>ld &amp; <i>friends</i></h1>
    <p>Price: {{ price }} &euro;5 &#x41;&#66; &nbsp;done</p><br/>Line<br>two
    <sc-for list="{{ items }}" as="item"><div>{{ item.label }} row</div></sc-for>
    <script>const hidden = "never shown";</script><style/><p>after</p>
    <textarea>draft text</textarea><button aria-label="Close">Go</button>
  </x-dc><script type="text/x-dc" data-dc-script>class Component extends DCLogic { renderVals() { return { text: "also not shown" }; } }</script></body></html>`;
  assert.equal(designTemplateText(source), "Hello world & friends Price: &euro;5 AB done Line two row after Go");
  assert.equal(designTemplateText("<html><body>no template</body></html>"), "");
  assert.equal(designTemplateText("<x-dc><p>unclosed"), "unclosed");
  assert.equal(designTemplateText("<x-dc>a < b and c > d</x-dc>"), "a < b and c > d", "a stray angle bracket is text");
  assert.equal(designTemplateText("<x-dc>Café</x-dc>"), "Café", "normalized");
});

const manifest = {
  v: 3, title: "Find", pages: [{ id: "one", name: "One" }, { id: "two", name: "Two" }],
  boards: {
    "Home.dc.html": { x: 0, y: 0, w: 400, h: 300, title: "Home page" },
    "Right.dc.html": { x: 500, y: 20, w: 400, h: 300 },
    "Below.dc.html": { x: 0, y: 600, w: 400, h: 300, title: "Below the fold" },
    "Other.dc.html": { x: 0, y: 0, w: 400, h: 300, page: "two", title: "Pricing" },
    "Hidden.dc.html": { x: 0, y: 0, w: 400, h: 300, hidden: true, title: "Secret home" },
  },
  order: ["Below.dc.html", "Right.dc.html", "Home.dc.html", "Other.dc.html", "Hidden.dc.html"],
  notes: {
    a: { x: 10, y: 400, w: 200, text: "Home note\nabout   the HOME" }, b: { x: 600, y: 700, w: 200, text: "Right below", page: "one" }, c: { x: 0, y: 0, w: 100, type: "rect" },
    d: { x: 0, y: 500, w: 100, text: "Page two note", page: "two" }, e: { x: 0, y: 0, w: 100, text: "home hidden", hidden: true },
  },
} as unknown as SparkDesignCanvasManifest;
const files = { "Home.dc.html": "<x-dc><h1>Welcome home</h1></x-dc>", "Right.dc.html": "<x-dc><p>Rights home</p></x-dc>", "Below.dc.html": "<x-dc></x-dc>", "Other.dc.html": "<x-dc>Plans at home</x-dc>", "Hidden.dc.html": "<x-dc>home</x-dc>" };

test("every page is searchable in its own reading order: notes, artboard titles and artboard text", () => {
  const items = designFindItems(manifest, files);
  assert.deepEqual(items.map(item => `${item.page}:${item.kind}:${item.id}`), [
    "one:title:Home.dc.html", "one:text:Home.dc.html", "one:title:Right.dc.html", "one:text:Right.dc.html",
    "one:note:a", "one:title:Below.dc.html", "one:note:b",
    "two:title:Other.dc.html", "two:text:Other.dc.html", "two:note:d",
  ], "no empty text items, no shapes, nothing hidden");
  assert.equal(items.find(item => item.id === "Right.dc.html" && item.kind === "title")?.text, "Right", "an untitled artboard is searched by its name");
  assert.equal(items.find(item => item.id === "a")?.text, "Home note about the HOME", "whitespace is one space");
});

test("matches are every occurrence, case-insensitive and without overlaps, with a count per item", () => {
  const items = designFindItems(manifest, files);
  const found = (query: string) => designFindMatches(items, query).matches.map(match => `${match.kind}:${match.id}#${match.occurrence}`);
  assert.deepEqual(found("home"), ["title:Home.dc.html#0", "text:Home.dc.html#0", "text:Right.dc.html#0", "note:a#0", "note:a#1", "text:Other.dc.html#0"]);
  assert.deepEqual(found("  HOME   note "), ["note:a#0"], "the query is cleaned the same way");
  assert.deepEqual(found("fold"), ["title:Below.dc.html#0"]);
  assert.deepEqual(found("zzz"), []);
  assert.deepEqual(found(""), []);
  assert.deepEqual(found("   "), []);
  const overlapping = designFindMatches(designFindItems({ ...manifest, boards: {}, order: [], notes: { n: { x: 0, y: 0, w: 1, text: "aaaa" } } } as unknown as SparkDesignCanvasManifest, {}), "aa");
  assert.equal(overlapping.matches.length, 2, "non-overlapping, as in a browser's find");
  assert.equal(designFindNeedle("x".repeat(300)).length, 200, "the query is at most 200 characters");
});

test("at most 1000 matches are kept, and the rest are reported as more", () => {
  const items = designFindItems({ ...manifest, boards: {}, order: [], notes: { n: { x: 0, y: 0, w: 1, text: "ab ".repeat(1500) } } } as unknown as SparkDesignCanvasManifest, {});
  const result = designFindMatches(items, "ab");
  assert.equal(result.matches.length, DESIGN_FIND_LIMIT);
  assert.equal(result.capped, true);
  assert.equal(result.matches.at(-1)!.occurrence, 999);
  assert.deepEqual(designFindMatches(items, "ab", 1500).capped, false, "exactly the limit is not 'more'");
  assert.equal(designFindMatches(items, "ab", 1499).capped, true);
});

const match = (id: string, occurrence = 0, kind: DesignFindMatch["kind"] = "note"): DesignFindMatch => ({ kind, id, page: "one", occurrence });
const open = (state: DesignFindState = initialDesignFindState) => designFindReducer(state, { type: "open" });
const asked = (state: DesignFindState, query: string, matches: DesignFindMatch[], capped = false) => designFindReducer(designFindReducer(state, { type: "query", query }), { type: "results", query, matches, capped });

test("a new query starts at its first match and asks the view to move there; the same query keeps its place", () => {
  let state = open();
  assert.equal(state.focus, 1);
  state = asked(state, "home", [match("a"), match("b"), match("c")]);
  assert.deepEqual([state.current, state.reveal, state.matchedQuery], [0, 1, "home"]);
  state = designFindReducer(state, { type: "step", delta: 1 });
  state = designFindReducer(state, { type: "step", delta: 1 });
  assert.deepEqual([state.current, state.reveal], [2, 3]);
  state = designFindReducer(state, { type: "step", delta: 1 });
  assert.equal(state.current, 0, "stepping wraps around");
  state = designFindReducer(state, { type: "step", delta: -1 });
  assert.equal(state.current, 2, "backwards too");
  // The canvas changed under an open search: same query, one match gone, the place is kept and the view stays put.
  const before = state.reveal;
  state = designFindReducer(state, { type: "results", query: "home", matches: [match("a"), match("c"), match("d")], capped: false });
  assert.deepEqual([state.current, state.reveal], [1, before]);
  state = designFindReducer(state, { type: "results", query: "home", matches: [match("a")], capped: false });
  assert.deepEqual([state.current, state.reveal], [0, before], "the match that was current is gone: the nearest place, without moving the view");
  state = asked(state, "other", [match("z")]);
  assert.deepEqual([state.current, state.matchedQuery, state.reveal], [0, "other", before + 1], "a different query moves the view even if a match looks the same");
  state = asked(state, "nothing", []);
  assert.deepEqual([state.current, state.matches.length], [-1, 0]);
  assert.equal(designFindReducer(state, { type: "step", delta: 1 }), state, "nothing to step through");
});

test("stale results and steps before the search has answered change nothing; Escape closes and forgets", () => {
  let state = asked(open(), "home", [match("a"), match("b")]);
  const typed = designFindReducer(state, { type: "query", query: "hom" });
  assert.equal(typed.matchedQuery, "home", "the old matches stay until the new ones arrive");
  assert.equal(designFindReducer(typed, { type: "step", delta: 1 }), typed, "stepping waits for the search the field is owed");
  assert.equal(designFindReducer(typed, { type: "results", query: "home", matches: [match("x")], capped: false }), typed, "an answer to an older query is dropped");
  assert.equal(designFindReducer(initialDesignFindState, { type: "results", query: "home", matches: [match("x")], capped: false }), initialDesignFindState, "a closed bar takes no results");
  assert.deepEqual(designFindReducer(typed, { type: "query", query: "" }).matches, []);
  assert.equal(designFindReducer(typed, { type: "query", query: "x".repeat(300) }).query.length, 200);
  const closed = designFindReducer(typed, { type: "close" });
  assert.deepEqual([closed.open, closed.query, closed.matches.length, closed.current], [false, "", 0, -1]);
  assert.equal(designFindReducer(closed, { type: "close" }), closed);
  assert.equal(open(closed).focus > closed.focus, true, "each ask for the bar focuses the field again");
});

test("the readout says where you are, or that there is nothing, or nothing yet", () => {
  assert.deepEqual(designFindStatus(initialDesignFindState), { kind: "idle", current: 0, total: 0, capped: false });
  let state = designFindReducer(open(), { type: "query", query: "home" });
  assert.equal(designFindStatus(state).kind, "idle", "before the first answer");
  state = asked(open(), "home", [match("a"), match("b")]);
  assert.deepEqual(designFindStatus(state), { kind: "some", current: 1, total: 2, capped: false });
  assert.deepEqual(designFindStatus(asked(open(), "home", [match("a")], true)), { kind: "some", current: 1, total: 1, capped: true });
  assert.equal(designFindStatus(asked(open(), "home", [])).kind, "none");
});

test("matched objects are outlined by their scene id, the current one more strongly", () => {
  assert.equal(designFindHighlightCss({ matches: [], current: -1 }), "");
  const css = designFindHighlightCss({ matches: [match("a"), match("a", 1), { kind: "title", id: "Home.dc.html", page: "one", occurrence: 0 }, { kind: "text", id: "Home.dc.html", page: "one", occurrence: 0 }, match('we"ird\\id')], current: 4 });
  assert.match(css, /^\[data-scene-id="note:a"\],\[data-scene-id="board:Home\.dc\.html"\],\[data-scene-id="note:we\\"ird\\\\id"\]\{outline:calc\(2px/);
  assert.equal(css.split("{")[0]!.split(",").length, 3, "one rule per object, however many matches it holds");
  assert.match(css, /\[data-scene-id="note:we\\"ird\\\\id"\]\{outline:calc\(3px \/ var\(--spark-dc-scale,1\)\) solid rgb\(255 150 50\)/);
  const many = designFindHighlightCss({ matches: Array.from({ length: 500 }, (_, index) => match(`n${index}`)), current: 0 });
  assert.equal(many.split("{")[0]!.split(",").length, 300, "only the first 300 objects are outlined");
});
