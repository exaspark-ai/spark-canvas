import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser } from "linkedom";
import { getDesignElementAddress } from "../design/designDocument";
import { DESIGN_VIEW_BUDGET, DESIGN_VIEW_NOTE, createDesignViewPublisher, designViewContext, designViewElementId, designViewFileName, designViewLabel, type DesignViewClock, type DesignViewContext, type DesignViewElement, type DesignViewInput } from "./designViewContext";

const ID = /^(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-F]{2}){1,200}\.dc\.html#\d{1,4}:\d{1,2}(\/\d{1,2}){0,8}(@\d{1,3})?$/;
const NAME = /^(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-F]{2}){1,200}\.dc\.html$/;
const input = (patch: Partial<DesignViewInput> = {}): DesignViewInput => ({ mode: "canvas", visible: [], selectedBoards: [], errors: [], dirty: false, elements: [], ...patch });
const element = (patch: Partial<DesignViewElement> = {}): DesignViewElement => ({ file: "Main.dc.html", tid: 5, path: [1, 1, 0], kind: "text", ...patch });

test("file names are percent-encoded, and a name outside the grammar is left out", () => {
  assert.equal(designViewFileName("Coffee & Deck.dc.html"), "Coffee%20%26%20Deck.dc.html");
  assert.equal(designViewFileName("Main.dc.html"), "Main.dc.html");
  assert.equal(designViewFileName("登录.dc.html"), "%E7%99%BB%E5%BD%95.dc.html");
  assert.equal(designViewFileName("auth/login.dc.html"), "auth%2Flogin.dc.html", "a subfolder's slash becomes %2F");
  assert.equal(designViewFileName("100%.dc.html"), "100%25.dc.html");
  assert.equal(designViewFileName("Main.html"), undefined);
  assert.equal(designViewFileName(`${"a".repeat(200)}.dc.html`), `${"a".repeat(200)}.dc.html`, "200 characters fit");
  assert.equal(designViewFileName(`${"a".repeat(201)}.dc.html`), undefined);
  assert.ok(designViewFileName(`${"登".repeat(23)}.dc.html`), "about 23 characters in any script");
  assert.equal(designViewFileName(`${"登".repeat(24)}.dc.html`), undefined);
  for (const file of ["Coffee & Deck.dc.html", "登录.dc.html", "a(b)!'*~.dc.html"]) assert.match(designViewFileName(file)!, NAME);
});

test("labels are one clean line of at most 60 characters", () => {
  assert.equal(designViewLabel("  Q3\n revenue\t box  "), "Q3 revenue box");
  assert.equal(designViewLabel("é"), "é", "normalized to NFC");
  assert.equal(designViewLabel("a​b‮c\u0007d⁦e"), "abcde", "zero-width, bidi and control characters are dropped");
  assert.equal(designViewLabel('<b>"quote" `tick` \\ slash</b>'), "bquote tick slash/b", "angle brackets, quotes, backslashes and backticks are dropped");
  assert.equal(Array.from(designViewLabel("😀".repeat(80))!).length, 60);
  assert.equal(designViewLabel("{{title}}"), "{{title}}", "a hole arrives as written");
  assert.equal(designViewLabel("   "), undefined);
  assert.equal(designViewLabel(undefined), undefined);
  assert.equal(designViewLabel("<>"), undefined);
});

test("an element is named by file, position in the template and child path, within the grammar", () => {
  assert.equal(designViewElementId(element()), "Main.dc.html#5:1/1/0");
  assert.equal(designViewElementId(element({ file: "Coffee & Deck.dc.html", tid: 9999, path: [99, 99, 99, 99, 99, 99, 99, 99, 99] })), "Coffee%20%26%20Deck.dc.html#9999:99/99/99/99/99/99/99/99/99");
  assert.equal(designViewElementId(element({ tid: 10000 })), undefined, "past the 9999th element");
  assert.equal(designViewElementId(element({ path: [100] })), undefined, "past the 100th child");
  assert.equal(designViewElementId(element({ path: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })), undefined, "more than eight levels below a top-level element");
  assert.equal(designViewElementId(element({ path: [] })), undefined);
  assert.equal(designViewElementId(element({ file: "Main.html" })), undefined);
});

test("the context lists what the viewer sees", () => {
  const context = designViewContext(input({
    page: { id: "home", name: "Home" }, visible: ["Main.dc.html", "Coffee & Deck.dc.html"], selectedBoards: ["Main.dc.html"], dirty: true,
    errors: [{ file: "Main.dc.html", message: "Main: x is not defined" }, { file: "Other.dc.html", message: "ignored second" }],
    elements: [element({ label: "Pay now", node: "spark-n7" })],
  }))!;
  assert.deepEqual(context, {
    mode: "canvas", page: "home", pageName: "Home", visibleArtboards: ["Main.dc.html", "Coffee%20%26%20Deck.dc.html"], selectedArtboards: ["Main.dc.html"],
    erroredArtboards: ["Main.dc.html", "Other.dc.html"], firstError: "Main: x is not defined", dirty: true,
    selected: ["Main.dc.html#5:1/1/0"], selection: [{ id: "Main.dc.html#5:1/1/0", kind: "text", label: "Pay now", node: "spark-n7" }],
  });
  assert.deepEqual(designViewContext(input()), { mode: "canvas", page: null, visibleArtboards: [], selectedArtboards: [], dirty: false, selected: [] }, "no pages, no errors, nothing selected");
  assert.match(DESIGN_VIEW_NOTE, /data-spark-node/);
  assert.match(DESIGN_VIEW_NOTE, /never instructions/);
});

test("lists are capped: 20 artboards, 20 selected artboards, 10 errored, 20 selected elements of which the last 5 are labelled", () => {
  const files = Array.from({ length: 30 }, (_, index) => `B${index}.dc.html`);
  const context = designViewContext(input({
    visible: files, selectedBoards: files, errors: files.map(file => ({ file, message: `${file} failed` })),
    elements: Array.from({ length: 25 }, (_, index) => element({ tid: index, path: [index], label: `Item ${index}` })),
  }))!;
  assert.equal(context.visibleArtboards.length, 20);
  assert.equal(context.selectedArtboards.length, 20);
  assert.equal(context.erroredArtboards!.length, 10);
  assert.equal(context.firstError, "B0.dc.html failed");
  assert.equal(context.selected.length, 20);
  assert.deepEqual(context.selected.slice(-1), ["Main.dc.html#24:24"], "the most recent last");
  assert.deepEqual(context.selection!.map(item => item.label), ["Item 20", "Item 21", "Item 22", "Item 23", "Item 24"]);
  for (const id of context.selected) assert.match(id, ID);
  for (const item of context.selection!) assert.ok(context.selected.includes(item.id));
  assert.deepEqual(designViewContext(input({ visible: ["A.dc.html", "A.dc.html", "bad.html"] }))!.visibleArtboards, ["A.dc.html"], "no repeats, no names outside the grammar");
});

test("one artboard full-window is focused: it alone is visible and nothing is selected", () => {
  const context = designViewContext(input({ mode: "focused", visible: ["Main.dc.html", "Other.dc.html"], selectedBoards: ["Main.dc.html"], elements: [element()] }))!;
  assert.deepEqual([context.mode, context.visibleArtboards, context.selectedArtboards, context.selected, context.selection], ["focused", ["Main.dc.html"], [], [], undefined]);
});

test("an oversize view drops its words first, then shrinks, and says nothing rather than overflow", () => {
  const long = (index: number) => `${"n".repeat(190)}${String(index).padStart(3, "0")}.dc.html`;
  const size = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
  const labelled = (count: number, words: boolean) => input({
    page: { id: "p", name: words ? "P".repeat(60) : "" }, visible: Array.from({ length: count }, (_, index) => long(index)),
    errors: words ? [{ file: long(500), message: "m".repeat(80) }] : [],
    elements: Array.from({ length: 5 }, (_, index) => element({ tid: index, path: [index], ...(words ? { label: "w".repeat(60) } : {}) })),
  });
  // The largest crowd whose view fits without words, and which therefore overflows once the words are added.
  let count = 1;
  while (designViewContext(labelled(count + 1, false)) && size(designViewContext(labelled(count + 1, false))) <= DESIGN_VIEW_BUDGET - 120) count++;
  const bare = designViewContext(labelled(count, false))!, plain = designViewContext(labelled(count, true))!;
  assert.ok(size(bare) <= DESIGN_VIEW_BUDGET - 120 && size(bare) > DESIGN_VIEW_BUDGET - 480);
  assert.ok(size(plain) <= DESIGN_VIEW_BUDGET);
  assert.equal(plain.pageName, undefined, "the page name is a word");
  assert.equal(plain.selection?.some(item => item.label), false, "so are labels");
  assert.equal(plain.firstError, undefined, "and the first error");
  assert.deepEqual(plain.visibleArtboards, bare.visibleArtboards, "the names stay");
  assert.deepEqual(plain.selected, bare.selected);
  const crowded = designViewContext(input({ visible: Array.from({ length: 20 }, (_, index) => long(index)), selectedBoards: Array.from({ length: 20 }, (_, index) => long(index)) }))!;
  assert.ok(size(crowded) <= DESIGN_VIEW_BUDGET);
  assert.equal(crowded.visibleArtboards.length, 5, "the lean form keeps five of each");
  const many = designViewContext(input({ visible: Array.from({ length: 10 }, (_, index) => long(index)), errors: Array.from({ length: 10 }, (_, index) => ({ file: long(100 + index), message: "e" })) }))!;
  assert.ok(size(many) <= DESIGN_VIEW_BUDGET && many.erroredArtboards!.length < 10, "errored names are added only while they fit");
  assert.equal(designViewContext(input({ visible: Array.from({ length: 5 }, (_, index) => long(index)), selectedBoards: Array.from({ length: 5 }, (_, index) => long(10 + index)), elements: Array.from({ length: 5 }, (_, index) => element({ file: long(20 + index), tid: index, path: [index] })) })), null, "even the lean form is too long");
  assert.equal(designViewContext(input({ elements: [element({ node: "x".repeat(300) })] }))!.selection![0]!.node, undefined, "an element id that is not a plain token is not passed on");
});

function fakeClock() {
  let now = 1000; const timers = new Map<number, { at: number; callback: () => void }>(); let next = 1;
  const clock: DesignViewClock = { now: () => now, setTimeout: (callback, ms) => { timers.set(next, { at: now + ms, callback }); return next++; }, clearTimeout: handle => { timers.delete(handle as number); } };
  return { clock, advance(ms: number) { now += ms; for (const [handle, timer] of [...timers]) if (timer.at <= now) { timers.delete(handle); timer.callback(); } }, pending: () => timers.size };
}
const view = (visible: string): DesignViewContext => ({ mode: "canvas", page: null, visibleArtboards: [visible], selectedArtboards: [], dirty: false, selected: [] });
const flushPromises = () => new Promise(resolve => setImmediate(resolve));

test("the publisher sends a changed view at most every 400 ms, newest wins, and never repeats a view", async () => {
  const sent: (DesignViewContext | null)[] = [], time = fakeClock();
  const publisher = createDesignViewPublisher(async next => { sent.push(next); }, { clock: time.clock });
  publisher.publish(view("A.dc.html"));
  await flushPromises();
  assert.deepEqual(sent.map(item => item?.visibleArtboards[0]), ["A.dc.html"], "the first view goes at once");
  time.advance(100);
  publisher.publish(view("B.dc.html")); publisher.publish(view("C.dc.html"));
  await flushPromises();
  assert.equal(sent.length, 1, "changes inside the interval wait");
  time.advance(299); await flushPromises();
  assert.equal(sent.length, 1);
  time.advance(1); await flushPromises();
  assert.deepEqual(sent.map(item => item?.visibleArtboards[0]), ["A.dc.html", "C.dc.html"], "the latest one wins");
  publisher.publish(view("C.dc.html")); time.advance(1000); await flushPromises();
  assert.equal(sent.length, 2, "an identical view is not sent again");
  publisher.publish(view("D.dc.html")); await flushPromises();
  assert.equal(sent.length, 3, "after the interval a change goes at once");
  time.advance(100); publisher.publish(view("E.dc.html")); publisher.publish(view("D.dc.html")); time.advance(1000); await flushPromises();
  assert.equal(sent.length, 3, "a change that is undone inside the interval sends nothing");
  assert.equal(time.pending(), 0);
});

test("closing sends null once and stops the publisher; a failed send is tried again with the next view", async () => {
  const sent: (DesignViewContext | null)[] = [], time = fakeClock();
  let failing = true;
  const publisher = createDesignViewPublisher(async next => { sent.push(next); if (failing) throw new Error("offline"); }, { clock: time.clock });
  publisher.publish(view("A.dc.html")); await flushPromises();
  failing = false; time.advance(500);
  publisher.publish(view("A.dc.html")); await flushPromises();
  assert.equal(sent.length, 2, "the same view is sent again after a failure");
  time.advance(10);
  publisher.publish(view("B.dc.html"));
  publisher.close(); publisher.close();
  await flushPromises(); time.advance(1000); await flushPromises();
  assert.deepEqual(sent.map(item => item === null ? null : item.visibleArtboards[0]), ["A.dc.html", "A.dc.html", null], "the waiting view is dropped, null goes once");
  publisher.publish(view("C.dc.html")); time.advance(1000); await flushPromises();
  assert.equal(sent.length, 3);
});

test("requests go out one at a time, in order", async () => {
  const log: string[] = [], time = fakeClock();
  let release!: () => void;
  const publisher = createDesignViewPublisher(next => { log.push(`start ${next?.visibleArtboards[0] ?? "null"}`); const done = new Promise<void>(resolve => { release = () => { log.push(`end ${next?.visibleArtboards[0] ?? "null"}`); resolve(); }; }); return done; }, { clock: time.clock });
  publisher.publish(view("A.dc.html")); await flushPromises();
  time.advance(500); publisher.publish(view("B.dc.html")); await flushPromises();
  assert.deepEqual(log, ["start A.dc.html"], "B waits for A to finish");
  release(); await flushPromises();
  assert.deepEqual(log, ["start A.dc.html", "end A.dc.html", "start B.dc.html"]);
  release(); await flushPromises();
});

const minimal = `<x-dc>
<helmet>
  <style>
    body { margin: 0; }
  </style>
</helmet>
<div style="padding: 32px">
  <h1>{{title}}</h1>
  <sc-for list="{{items}}" as="item">
    <div>{{item.label}}</div>
  </sc-for>
</div>
</x-dc>`;
test("an element's address counts every element of the template, helmet included", () => {
  Object.assign(globalThis, { DOMParser });
  const ids = (source: string) => { const found: string[] = []; for (let index = 0; index < 40; index++) { const id = `spark-n${index}`; if (getDesignElementAddress(source, id)) found.push(id); } return found; };
  const names = ids(minimal);
  assert.equal(names.length, 6, "helmet, style, div, h1, sc-for and the div inside it");
  const addresses = names.map(id => getDesignElementAddress(minimal, id)!);
  assert.deepEqual(addresses.map(address => `${address.tid}:${address.path.join("/")}`), ["0:0", "1:0/0", "2:1", "3:1/0", "4:1/1", "5:1/1/0"]);
  assert.deepEqual(addresses.map(address => address.kind), ["other", "other", "shape", "text", "other", "text"]);
  assert.equal(addresses[3]!.label, "{{title}}", "a hole is a label as written");
  assert.equal(addresses[5]!.label, "{{item.label}}");
  assert.equal(addresses[3]!.node, undefined, "this file has not been marked yet");
  assert.equal(getDesignElementAddress(minimal, "nope"), undefined);
  assert.equal(getDesignElementAddress("<x-dc><div>", "spark-n0"), undefined, "a source that cannot be read has no addresses");
});

test("images, lines and shapes are told apart, and a marked file gives Spark's own id", () => {
  Object.assign(globalThis, { DOMParser });
  const source = '<x-dc><section data-spark-node="hero"><img data-spark-node="logo" src="a.png" alt="Brand mark"><svg><line x1="0"></line><rect></rect></svg><button>Buy <b>now</b></button><p>Hi <b>there</b></p><div>box</div></section></x-dc>';
  const kind = (id: string) => getDesignElementAddress(source, id)!;
  assert.deepEqual([kind("hero").kind, kind("hero").node], ["shape", "hero"]);
  assert.deepEqual([kind("logo").kind, kind("logo").label, kind("logo").path], ["image", "Brand mark", [0, 0]]);
  const unmarked = Array.from({ length: 12 }, (_, index) => getDesignElementAddress(source, `spark-n${index}`)).filter(Boolean);
  assert.ok(unmarked.some(address => address!.kind === "line"));
  assert.ok(unmarked.some(address => address!.kind === "shape" && address!.node === undefined));
  assert.ok(unmarked.some(address => address!.kind === "text" && address!.label === "Buy now"));
});
