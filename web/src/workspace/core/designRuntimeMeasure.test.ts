import assert from "node:assert/strict";
import test from "node:test";
import { decodeDesignFrameMessage } from "../design/designRuntime";
import { render } from "./designRuntimeHarness";

type Box = { top: number; bottom: number; width?: number };
/** linkedom has no layout: boxes and computed styles come from tables the test fills in, keyed by element id. */
async function measure(source: string, layout: { boxes: Record<string, Box>; texts?: Record<string, Box>; styles?: Record<string, Record<string, string>>; scrollHeight?: () => number; scrollY?: number }) {
  const plain = { display: "block", visibility: "visible", position: "static", opacity: "1", backgroundImage: "none", backgroundColor: "rgba(0, 0, 0, 0)", borderBottomWidth: "0px", borderBottomStyle: "none", boxShadow: "none" };
  const preview = await render(source, {}, { globals: { scrollY: layout.scrollY ?? 0, getComputedStyle: (element: { id?: string }) => ({ ...plain, ...layout.styles?.[element.id ?? ""] }) } });
  const dom = preview.document as unknown as { defaultView: { Element: { prototype: Record<string, unknown> } }; documentElement: Record<string, unknown>; body: Record<string, unknown> } & Record<string, unknown>;
  const box = (value?: Box) => ({ top: value?.top ?? 0, bottom: value?.bottom ?? 0, width: value?.width ?? (value ? 300 : 0), height: value ? value.bottom - value.top : 0 });
  dom.defaultView.Element.prototype.getBoundingClientRect = function (this: { id?: string }) { return box(layout.boxes[this.id ?? ""]); };
  dom.createRange = () => { let node: { parentNode?: { id?: string } } | undefined; return { selectNodeContents(next: typeof node) { node = next; }, getBoundingClientRect: () => box(layout.texts?.[node?.parentNode?.id ?? ""]) }; };
  dom.images = [];
  Object.defineProperty(dom.documentElement, "scrollHeight", { get: layout.scrollHeight ?? (() => 900), configurable: true });
  Object.defineProperty(dom.body, "scrollHeight", { get: () => 0, configurable: true });
  preview.command({ command: "measure", token: "t1" });
  await new Promise(resolve => setTimeout(resolve, 220));
  return preview.reports.filter(message => message.type === "spark:design-measure");
}

const page = `<x-dc><section id="stage"><h1 id="title">Title</h1><p id="copy">Words</p><img id="photo" src="https://example.com/a.png"><div id="bar"></div>
  <div id="stretch"><span id="deep">Deep text</span></div><div id="pinned"></div><div id="gone">Gone</div><div id="invisible">Invisible</div><div id="faded">Faded</div><div id="flat"></div>
  <svg id="drawing"><rect id="inner"></rect></svg><div id="spacer">   </div></section></x-dc>`;

test("a frame reports its document height and where its painted content ends", async () => {
  const [report] = await measure(page, {
    boxes: { stage: { top: 0, bottom: 900 }, title: { top: 20, bottom: 70 }, copy: { top: 80, bottom: 120 }, photo: { top: 130, bottom: 300 }, bar: { top: 380, bottom: 420 }, stretch: { top: 0, bottom: 880 }, deep: { top: 330, bottom: 350 },
      pinned: { top: 950, bottom: 1000 }, gone: { top: 1000, bottom: 1100 }, invisible: { top: 1100, bottom: 1200 }, faded: { top: 1200, bottom: 1300 }, flat: { top: 1300, bottom: 1400 }, drawing: { top: 430, bottom: 440 }, inner: { top: 700, bottom: 800 }, spacer: { top: 1500, bottom: 1600 } },
    texts: { title: { top: 25, bottom: 60 }, copy: { top: 85, bottom: 110 }, deep: { top: 330, bottom: 350 }, gone: { top: 1000, bottom: 1100 }, invisible: { top: 1100, bottom: 1200 }, faded: { top: 1200, bottom: 1300 }, spacer: { top: 1500, bottom: 1600 } },
    styles: {
      bar: { backgroundColor: "rgb(250, 227, 191)" }, stretch: { backgroundColor: "rgb(255, 247, 236)" },
      pinned: { position: "fixed", backgroundColor: "rgb(0, 0, 0)" }, gone: { display: "none" }, invisible: { visibility: "hidden" }, faded: { opacity: "0" }, flat: { backgroundColor: "rgb(0, 0, 0)" },
    },
  });
  assert.equal(report.token, "t1");
  assert.equal(report.height, 900);
  // Fixed, hidden, transparent and collapsed things, the svg's inner shape and the container that only stretches do not count;
  // `flat` is a painted block with nothing inside it, at 1300-1400, and a coloured block is content.
  assert.equal(report.content, 1400);
  assert.equal(report.settled, true);
});

test("what only stretches to the frame is not content", async () => {
  const [report] = await measure(page, {
    boxes: { stage: { top: 0, bottom: 900 }, title: { top: 20, bottom: 70 }, copy: { top: 80, bottom: 120 }, photo: { top: 130, bottom: 300 }, bar: { top: 380, bottom: 420 }, stretch: { top: 0, bottom: 880 }, deep: { top: 330, bottom: 350 }, drawing: { top: 430, bottom: 440 }, inner: { top: 700, bottom: 800 } },
    texts: { title: { top: 25, bottom: 60 }, copy: { top: 85, bottom: 110 }, deep: { top: 330, bottom: 350 } },
    styles: { bar: { backgroundColor: "rgb(250, 227, 191)" }, stretch: { backgroundColor: "rgb(255, 247, 236)" } },
  });
  assert.equal(report.content, 440, "the svg itself counts, its inner shapes and the stretching container do not");
  assert.equal(report.height, 900);
});

test("text, borders, shadows and background images count, and a scrolled page is measured from its top", async () => {
  const source = '<x-dc><div id="a">Text</div><div id="b"></div><div id="c"></div><div id="d"></div></x-dc>';
  const boxes = { a: { top: 10, bottom: 30 }, b: { top: 40, bottom: 60 }, c: { top: 70, bottom: 90 }, d: { top: 100, bottom: 120 } };
  const base = { boxes, texts: { a: { top: 10, bottom: 30 } } };
  assert.equal((await measure(source, base))[0]!.content, 30);
  assert.equal((await measure(source, { ...base, styles: { b: { borderBottomWidth: "1px", borderBottomStyle: "solid" } } }))[0]!.content, 60);
  assert.equal((await measure(source, { ...base, styles: { c: { boxShadow: "0 1px 2px rgb(0, 0, 0)" } } }))[0]!.content, 90);
  assert.equal((await measure(source, { ...base, styles: { d: { backgroundImage: "url(x.png)" } } }))[0]!.content, 120);
  assert.equal((await measure(source, { ...base, styles: { b: { borderBottomWidth: "1px", borderBottomStyle: "none" } } }))[0]!.content, 30, "a border that is not drawn is not content");
  assert.equal((await measure(source, { ...base, scrollY: 200 }))[0]!.content, 230, "positions are in the page, not the window");
  assert.equal((await measure("<x-dc></x-dc>", { boxes: {} }))[0]!.content, 0, "an empty page has no content");
});

test("a page that is still changing size is reported as not settled", async () => {
  let height = 900;
  const [report] = await measure('<x-dc><div id="a">Text</div></x-dc>', { boxes: { a: { top: 0, bottom: 20 } }, texts: { a: { top: 0, bottom: 20 } }, scrollHeight: () => height++ });
  assert.equal(report.settled, false);
  assert.equal(typeof report.height, "number");
});

test("the editor accepts a measure reply only in its documented shape", () => {
  const frame = {} as Window;
  const decode = (fields: Record<string, unknown>) => decodeDesignFrameMessage({ source: frame, data: { type: "spark:design-measure", channel: "c", boardId: "A.dc.html", editToken: "t", ...fields } } as unknown as MessageEvent, frame, "c", "A.dc.html", "t");
  assert.deepEqual({ token: decode({ token: "x1", height: 900, content: 420, settled: true })?.token, height: decode({ token: "x1", height: 900, settled: false })?.height }, { token: "x1", height: 900 });
  for (const bad of [{ height: 900, settled: true }, { token: "", height: 900, settled: true }, { token: "x".repeat(65), height: 900, settled: true }, { token: "x", height: -1, settled: true }, { token: "x", height: 2e6, settled: true }, { token: "x", height: 900 }, { token: "x", height: 900, settled: "yes" }, { token: "x", height: 900, settled: true, content: Number.NaN }, { token: "x", height: 900, settled: true, content: -5 }]) assert.equal(decode(bad), undefined, JSON.stringify(bad));
});
