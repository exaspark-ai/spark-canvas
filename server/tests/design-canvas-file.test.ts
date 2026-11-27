import assert from "node:assert/strict";
import test from "node:test";
import {
  CANVAS_NOTE_INK, CANVAS_NOTE_WASH, canvasFileUnloadedNotes, canvasNotePenPath, decodeCanvasFileNote, encodeCanvasFileManifest, encodeCanvasFileNote, serializeCanvasFile,
  type SparkDesignCanvasNote,
} from "@spark-canvas/contracts";
import { readDesignCanvas, saveDesignCanvas } from "../src/design/canvas-document";
import { canonicalText, decode, roundTrip, sampleCanvas, sampleNotes, sortedDeep, store, unloaded, type Json } from "./canvas-file-fixture";

test("a canvas file in canonical form comes back from Spark byte for byte, unknown keys and unloaded entries included", () => {
  const text = canonicalText(sampleCanvas());
  assert.equal(roundTrip(text), text);
  const manifest = decode(text);
  assert.equal(Object.keys(manifest.notes).length, Object.keys(sampleNotes).length, "entries the editor cannot load stay out of the editing model");
  assert.deepEqual(Object.keys(canvasFileUnloadedNotes(text)).sort(), ["odd-1", "odd-2"]);
  assert.equal(roundTrip(roundTrip(text)), text, "writing twice changes nothing");
});

test("every on-disk kind becomes a sticky, a title or a shape, or stays unloaded", () => {
  const note = (value: Json) => decodeCanvasFileNote(value) as Json;
  // Any text makes a sticky or title, whatever kind says.
  assert.equal(note({ kind: "rect", x: 0, y: 0, w: 100, h: 100, text: "label" }).type, "note");
  assert.equal(note({ kind: "oval", text: "label" }).type, "note");
  for (const kind of ["title1", "Title", "heading2", "header", "h1", "h6"]) assert.equal(note({ kind, text: "x", x: 0, y: 0 }).type, "title", kind);
  assert.equal(note({ kind: "text", text: "x", size: 40 }).type, "title", "the old text kind from 40 px up is a title");
  assert.equal(note({ kind: "text", text: "x", size: 14 }).type, "note");
  assert.equal(note({ kind: "note", text: "x" }).type, "note");
  assert.equal(note({ x: 1, y: 2 }).type, "note", "no kind and no text is an empty sticky");
  assert.equal(note({ kind: "title1", x: 1, y: 2 }).type, "title");
  // Shapes.
  assert.equal(note({ kind: "oval" }).type, "ellipse");
  assert.equal(note({ kind: "line", x: 0, y: 0, x2: 10, y2: 0 }).type, "line");
  assert.equal(note({ kind: "line", x: 0, y: 0, x2: 10, y2: 0, headEnd: "filled" }).type, "arrow", "a line with an end head is an arrow");
  assert.equal(note({ kind: "arrow", x: 0, y: 0, x2: 10, y2: 0, headEnd: "none" }).type, "line", "an arrow without an end head is a line");
  // An entry the editor cannot show is not loaded: it is neither shown nor turned into a yellow sticky.
  assert.equal(decodeCanvasFileNote({ kind: "sticker", x: 1, y: 2 }), undefined);
  assert.equal(decodeCanvasFileNote({ kind: 7, x: 1 }), undefined);
  assert.equal(decodeCanvasFileNote({ kind: "pen", x: 0, y: 0 }), undefined);
  assert.equal(decodeCanvasFileNote({ kind: "image", x: 0, y: 0 }), undefined);
  assert.equal(decodeCanvasFileNote("nope"), undefined);
  // But a sticker with text is a sticky, because text wins.
  assert.equal(note({ kind: "sticker", text: "hello" }).type, "note");
});

test("unknown size names fall back instead of rejecting the canvas, and named values become Spark's", () => {
  const manifest = decode(canonicalText(sampleCanvas({ a: { x: 0, y: 0, w: 240, text: "a", size: "xs" }, b: { x: 0, y: 0, w: 240, text: "b", size: "XL" }, c: { x: 0, y: 0, w: 240, text: "c", size: "xl", color: "teal", fill: "pink" }, d: { kind: "title1", x: 0, y: 0, text: "d", size: "m", color: "nope" } })));
  const notes = manifest.notes as Record<string, SparkDesignCanvasNote>;
  assert.equal(notes.a!.size, undefined);
  assert.equal(notes.b!.size, undefined, "names are case sensitive");
  assert.equal(notes.c!.size, 72);
  assert.equal(notes.c!.stroke, CANVAS_NOTE_INK.teal);
  assert.equal(notes.c!.fill, CANVAS_NOTE_WASH.pink);
  assert.equal(notes.d!.size, 24);
  assert.equal(notes.d!.stroke, undefined, "a colour that is not on the palette is the default");
  assert.equal(notes.d!.w, 240, "a title with no width takes the default 240");
});

test("a sticky without a width gets the default width for its text", () => {
  const note = (value: Json) => decodeCanvasFileNote(value) as Json;
  assert.equal(note({ text: "small", size: 14 }).w, 240);
  assert.equal(note({ text: "Hello", size: 40 }).w, 240, "short text at 40 px stays at the 240 minimum");
  assert.equal(note({ text: "你好世界你好世界你好世界", size: 40 }).w, 12 * 40 + 40);
  assert.equal(note({ text: "x".repeat(500), size: 120 }).w, 2000);
});

test("Spark's own notes are written in their canonical on-disk form", () => {
  const write = (value: SparkDesignCanvasNote) => encodeCanvasFileNote(value as Json);
  // What the old tools made: hex colours, a fixed height, `size` on a shape, `textSizing`.
  assert.deepEqual(write({ type: "note", x: 10.4, y: 20.6, w: 220.2, h: 180, page: "p1", text: "legacy", fill: "#e2dfd4", stroke: "#34342e", strokeWidth: 2, size: 14 }), { fill: "gray", maxH: 180, page: "p1", text: "legacy", w: 220, x: 10, y: 21 });
  assert.deepEqual(write({ type: "note", x: 5, y: 7, w: 240, text: "new" }), { text: "new", w: 240, x: 5, y: 7 });
  assert.deepEqual(write({ type: "note", x: 5, y: 7, w: 300.4, text: "tinted", fill: "#f4cadf", stroke: "#2a78d6", size: 40, bold: true, italic: true, maxH: 500.6, rotation: 12.3456 }),
    { bold: true, color: "blue", fill: "pink", italic: true, maxH: 501, rotate: 12, size: 40, text: "tinted", w: 300, x: 5, y: 7 });
  // The Text tool's object is a `title1` at 24 px, not bold.
  assert.deepEqual(write({ type: "title", x: 1, y: 2, w: 240, size: 24, bold: false, text: "t" }), { bold: false, kind: "title1", size: 24, text: "t", w: 240, x: 1, y: 2 });
  assert.deepEqual(write({ type: "text", x: 1, y: 2, w: 240, h: 44, text: "old text", fill: "transparent", stroke: "#858c99", strokeWidth: 2, size: 28 }), { bold: false, color: "gray", kind: "title1", size: 28, text: "old text", w: 240, x: 1, y: 2 });
  assert.deepEqual(write({ type: "title", x: 0, y: 0, w: 240, bold: true, size: 72, h: 90, maxW: 2270, text: "kept" }), { kind: "title1", maxW: 2270, text: "kept", w: 240, x: 0, y: 0 });
  // A fixed box is stored as limits (`maxW`, `maxH`).
  assert.deepEqual(write({ type: "title", x: 0, y: 0, w: 800, h: 180, textSizing: "fixed", text: "box" }), { kind: "title1", maxH: 180, maxW: 800, text: "box", w: 800, x: 0, y: 0 });
  // Shapes: a palette fill is a name, any other colour is CSS.
  assert.deepEqual(write({ type: "rect", x: 10, y: 10, w: 100.5, h: 80.4, fill: "#c8daf4", radius: 8 }), { color: "blue", h: 80, kind: "rect", w: 101, x: 10, y: 10 });
  assert.deepEqual(write({ type: "rect", x: 10, y: 10, w: 100, h: 80, fill: "#123456", radius: 20, stroke: "#ff0000", strokeWidth: 3 }),
    { css: { background: "#123456", "border-color": "#ff0000", "border-radius": "20px", "border-style": "solid", "border-width": "3px" }, h: 80, kind: "rect", w: 100, x: 10, y: 10 });
  assert.deepEqual(write({ type: "ellipse", x: 1, y: 2, w: 90, h: 90, fill: "#b6b0a7" }), { h: 90, kind: "oval", w: 90, x: 1, y: 2 });
  // Lines are their two ends, and a turn is folded into them.
  assert.deepEqual(write({ type: "arrow", x: 10, y: 10, w: 100, h: 50, points: [[100, 50], [0, 0]], stroke: "#c62828", strokeWidth: 4 }), { color: "red", kind: "arrow", x: 110, x2: 10, y: 60, y2: 10 });
  assert.deepEqual(write({ type: "arrow", x: 0, y: 0, w: 100, h: 0, points: [[0, 0], [100, 0]], stroke: "#8a8378", strokeWidth: 4, rotation: 90, headEnd: "open", headStart: "filled" }),
    { headEnd: "open", headStart: "filled", kind: "arrow", x: 50, x2: 50, y: -50, y2: 50 });
  assert.deepEqual(write({ type: "line", x: 10, y: 10, w: 200, h: 1, points: [[0, 0], [200, 1]], stroke: "#858c99", strokeWidth: 2 }), { css: { stroke: "#858c99", "stroke-width": "2" }, kind: "line", x: 10, x2: 210, y: 10, y2: 11 });
  // An image's description is `alt`: `text` would make the entry load as a sticky.
  assert.deepEqual(write({ type: "image", x: 0, y: 0, w: 320, h: 240, src: "/_blob/0123456789abcdef0123456789abcdef", text: "alt text", objectFit: "fill", locked: false, hidden: true, group: "g", zIndex: 4 }),
    { alt: "alt text", group: "g", h: 240, hidden: true, kind: "image", src: "/_blob/0123456789abcdef0123456789abcdef", w: 320, x: 0, y: 0, zIndex: 4 });
  // Text on a shape could only be loaded as a sticky.
  assert.equal("text" in write({ type: "rect", x: 0, y: 0, w: 10, h: 10, text: "label" } as SparkDesignCanvasNote), false);
});

test("what a note keeps beyond the format's keys survives, and Spark's old spellings do not linger", () => {
  // A note an earlier Spark wrote holds both worlds' keys; the stale ones must not come back.
  const earlier = { type: "arrow", kind: "arrow", x: 10, y: 10, w: 100, h: 50, x2: 10, y2: 10, points: [[100, 50], [0, 0]], color: "red", stroke: "#c62828", rotate: 0, locked: false, mystery: [1] };
  const manifest = decode(canonicalText(sampleCanvas({ earlier })));
  const loaded = manifest.notes.earlier as Json;
  assert.equal("kind" in loaded || "x2" in loaded || "color" in loaded || "rotate" in loaded, false);
  assert.deepEqual(encodeCanvasFileNote(loaded), { color: "red", kind: "arrow", mystery: [1], x: 110, x2: 10, y: 60, y2: 10 });
  // The old rect copied its fill into `stroke`; the repair restores the fill.
  const rect = decodeCanvasFileNote({ type: "rect", kind: "rect", x: 0, y: 0, w: 50, h: 50, color: "blue", stroke: CANVAS_NOTE_INK.blue }) as Json;
  assert.deepEqual([rect.fill, rect.stroke], [CANVAS_NOTE_WASH.blue, undefined]);
  // A named fill an agent wrote beside Spark's `type` is read, not lost.
  assert.equal((decodeCanvasFileNote({ type: "note", x: 0, y: 0, w: 240, text: "x", fill: "green" }) as Json).fill, CANVAS_NOTE_WASH.green);
});

test("palette colours are names, and any other value lands on the nearest name instead of an invalid colour", () => {
  const write = (value: Json) => encodeCanvasFileNote({ type: "note", x: 0, y: 0, w: 240, text: "x", ...value });
  for (const [name, hex] of Object.entries(CANVAS_NOTE_WASH)) assert.equal(write({ fill: hex.toUpperCase() }).fill, name);
  for (const [name, hex] of Object.entries(CANVAS_NOTE_INK)) assert.equal(write({ stroke: hex }).color, name);
  assert.equal("fill" in write({ fill: "#fef3a2" }), false, "the default fill is no key");
  assert.equal("color" in write({ stroke: "#4a4220" }), false, "the default ink is no key");
  assert.equal(write({ fill: "#cc2222" }).fill, "red");
  assert.equal(write({ fill: "#ffffff" }).fill, "gray", "a colourless fill is grey");
  assert.equal(write({ stroke: "#858c99" }).color, "gray", "a bluish grey stays grey rather than becoming purple");
  assert.equal("color" in write({ stroke: "#000000" }), false);
  assert.equal("fill" in write({ fill: "transparent" }), false);
});

test("freehand strokes become the path the file stores, within its length limit", () => {
  assert.equal(canvasNotePenPath([[0, 0], [10, 5.555], [20, 8]]), "M 0 0 L 10 5.56 L 20 8");
  assert.equal(canvasNotePenPath([[3, 4]]), "M 3 4 L 3 4", "a dot is still a path");
  assert.equal(canvasNotePenPath([[-5, 9000], [1, 2]]), "M 0 8000 L 1 2", "coordinates stay inside the format's bounds");
  const stroke = Array.from({ length: 5000 }, (_, index): [number, number] => [index * 0.37 % 400, 100 + 80 * Math.sin(index / 30)]);
  const path = canvasNotePenPath(stroke);
  assert.ok(path.length <= 24_000, String(path.length));
  assert.match(path, /^M \d+(\.\d+)? \d+(\.\d+)?( L \d+(\.\d+)? \d+(\.\d+)?)+$/);
  const split = encodeCanvasFileNote({ type: "pen", x: 0, y: 0, w: 400, h: 180, d: `M 0 0${" L 1 1".repeat(3000)}` });
  assert.equal((split.d as string).length, 16_000);
  assert.equal(`${split.d}${split.d1}`, `M 0 0${" L 1 1".repeat(3000)}`);
  assert.equal((decodeCanvasFileNote(split) as Json).d, `M 0 0${" L 1 1".repeat(3000)}`, "reading joins the two halves again");
});

test("css on shapes keeps only values the format accepts", () => {
  const css = encodeCanvasFileNote({ type: "rect", x: 0, y: 0, w: 10, h: 10, css: { opacity: "5", filter: "blur(2px)", "box-shadow": "url(x)", "border-radius-x": "1", "object-position": "10px; color: red", background: "var(--x)" }, radius: 8, fill: "#b6b0a7" }).css;
  assert.deepEqual(css, { filter: "blur(2px)", opacity: "1", "border-radius-x": "1" });
  assert.equal("css" in encodeCanvasFileNote({ type: "rect", x: 0, y: 0, w: 10, h: 10, css: { opacity: "nope" }, radius: 8, fill: "#b6b0a7" }), false, "no valid entry drops the object");
  assert.equal("css" in encodeCanvasFileNote({ type: "note", x: 0, y: 0, w: 240, text: "x", css: { opacity: "1" } }), false, "stickies and titles carry no css");
});

test("an image keeps its crop only while the fit allows it", () => {
  const image = (extra: Json) => encodeCanvasFileNote({ type: "image", x: 0, y: 0, w: 100, h: 100, src: "./a.png", crop: { zoom: 3, x: 0.1, y: 0.9 }, ...extra });
  assert.deepEqual(image({ objectFit: "fill" }).crop, { zoom: 3, x: 0.1, y: 0.9 });
  assert.deepEqual(image({ objectFit: "cover" }).crop, { zoom: 3, x: 0.1, y: 0.9 });
  assert.equal("crop" in image({ objectFit: "contain" }), false);
  assert.deepEqual(image({ objectFit: "contain" }).css, { "object-fit": "contain" });
  assert.equal("crop" in encodeCanvasFileNote({ type: "image", x: 0, y: 0, w: 1, h: 1, src: "./a.png", crop: { zoom: 1, x: 0.5, y: 0.5 }, objectFit: "fill" }), false, "the identity crop is no crop");
});

test("boards are written in canonical form: whole pixels, only meaningful flags, Spark's own extras kept", () => {
  const manifest = { v: 3, title: "T", pages: [{ id: "page-1", name: "Page 1" }], launch: { view: "canvas", page: "page-1" }, order: ["A.dc.html"], notes: {},
    boards: { "A.dc.html": { x: 0.4, y: -0.6, w: 800.49, h: 600.5, title: "  A\u0007  ", page: "page-1", expand: "fixed", print: "fixed", paper: "legal", is_interactive: false, locked: false, hidden: false, radius: 0, rotation: 12.3456, background: "#fff", guides: [{ kind: "grid", size: 8.123, gutter: 4 }, { kind: "nope" }], props: { a: 1 }, zIndex: 2 } } };
  const written = encodeCanvasFileManifest(manifest as any, { now: () => new Date("2026-01-02T03:04:05.678Z") }) as Json;
  assert.deepEqual(written.boards["A.dc.html"], { background: "#fff", guides: [{ kind: "grid", size: 8.12 }], h: 601, props: { a: 1 }, rotation: 12.35, title: "A", w: 800, x: 0, y: -1, zIndex: 2 });
  assert.deepEqual(Object.keys(encodeCanvasFileManifest({ ...manifest, boards: { "A.dc.html": { x: 0, y: 0, w: 1, h: 1, expand: "scroll", print: "flow", paper: "letter", is_interactive: true, frameless: true, radius: [2, 2, 2, 2] } } } as any).boards as Json), ["A.dc.html"]);
  const kept = (encodeCanvasFileManifest({ ...manifest, boards: { "A.dc.html": { x: 0, y: 0, w: 1, h: 1, expand: "scroll", print: "flow", paper: "letter", is_interactive: true, frameless: true, radius: [2, 2, 2, 2] } } } as any) as Json).boards["A.dc.html"];
  assert.deepEqual(kept, { expand: "scroll", frameless: true, h: 1, is_interactive: true, paper: "letter", print: "flow", radius: 2, w: 1, x: 0, y: 0 });
  assert.deepEqual(encodeCanvasFileManifest({ ...manifest, boards: { "A.dc.html": { x: 0, y: 0, w: 1, h: 1, radius: [1, 2, 3, 4] } } } as any).boards, { "A.dc.html": { h: 1, radius: [1, 2, 3, 4], w: 1, x: 0, y: 0 } });
});

test("the index is written in the canonical layout and gets the createdOnFiles marker", () => {
  const manifest = { v: 3, title: "T", pages: [{ id: "page-1", name: "Page 1" }], launch: { view: "canvas", page: "page-1" }, boards: { "B.dc.html": { x: 1, y: 2, w: 3, h: 4, page: "page-1" } }, order: ["B.dc.html"], notes: { n: { type: "note", x: 0, y: 0, w: 240, text: "hi", page: "page-1" } } };
  const text = serializeCanvasFile(encodeCanvasFileManifest(manifest as any, { now: () => new Date("2026-10-10T01:02:03.456Z") }));
  assert.equal(text, canonicalText({ v: 3, title: "T", pages: [], launch: { view: "canvas" }, boards: { "B.dc.html": { x: 1, y: 2, w: 3, h: 4 } }, order: ["B.dc.html"], notes: { n: { text: "hi", w: 240, x: 0, y: 0 } },
    designSystems: [], attachments: {}, createdOnFiles: { v: 1, at: "2026-10-10T01:02:03Z" } }), "a lone default page is no pages, and nothing carries its id");
  assert.ok(text.endsWith("}\n") && text.startsWith('{\n  "v": 3,\n  "attachments": {},'));
  // An existing marker is never replaced, and a canvas converted from elsewhere needs none.
  assert.deepEqual((encodeCanvasFileManifest({ ...manifest, createdOnFiles: { v: 1, at: "2020-01-01T00:00:00Z" } } as any) as Json).createdOnFiles, { v: 1, at: "2020-01-01T00:00:00Z" });
  assert.equal("createdOnFiles" in encodeCanvasFileManifest({ ...manifest, convertedFrom: { kind: "x" } } as any), false);
  assert.deepEqual((encodeCanvasFileManifest(manifest as any, { previous: { createdOnFiles: { v: 1, at: "2019-05-05T05:05:05Z" } }, now: () => new Date() }) as Json).createdOnFiles, { v: 1, at: "2019-05-05T05:05:05Z" });
  // With more than one page the pages and the launch page are real.
  const two = encodeCanvasFileManifest({ ...manifest, pages: [{ id: "page-1", name: "Page 1" }, { id: "b", name: "B" }], launch: { view: "canvas", page: "b", other: 1 } } as any) as Json;
  assert.deepEqual(two.launch, { other: 1, page: "b", view: "canvas" });
  assert.equal(two.boards["B.dc.html"].page, "page-1");
});

test("a loose canvas file (old version, missing fields, dangling pages) loads with fallbacks instead of being refused", () => {
  const text = JSON.stringify({ v: 2, boards: { "A.dc.html": { x: 1, y: 2, page: "gone" }, "B.dc.html": { x: 5, y: 6, w: 100, h: 100 } }, order: ["B.dc.html"], notes: { n: { x: 1, y: 2, w: 240, text: "x", page: "gone" } }, launch: {}, pages: [{ id: "p" }, { id: "p", name: "dup" }] });
  const manifest = decode(text);
  assert.equal(manifest.v, 3);
  assert.equal(manifest.title, "");
  assert.deepEqual(manifest.pages, [{ id: "p", name: "Page 1" }]);
  assert.deepEqual(manifest.order, ["B.dc.html", "A.dc.html"].sort().length === 2 ? ["B.dc.html", "A.dc.html"] : []);
  assert.equal(manifest.launch, undefined);
  assert.equal(manifest.boards["A.dc.html"]!.w, 800);
  assert.equal(manifest.boards["A.dc.html"]!.page, undefined);
  assert.equal(manifest.notes.n!.page, undefined);
  assert.deepEqual(decode(JSON.stringify({ v: 3, title: "", boards: {}, order: [], notes: {}, launch: { view: "focused", file: "missing.dc.html" } })).launch, undefined);
});

test("a complete canvas file loads and saves without changing any field the format defines", async () => {
  // Keep this contract check independent of the operator's projects and their current editing format.
  const original = canonicalText(sampleCanvas(sampleNotes));
  const before = JSON.parse(original) as Json;
  // Only the index is under test; every artboard gets a stand-in file.
  const f = store(original);
  for (const file of Object.keys(before.boards)) f.files.set(`design/${file}`, "<x-dc>board</x-dc>");
  const document = await readDesignCanvas(f.read);
  assert.equal(Object.keys(document.manifest.notes).length, Object.keys(before.notes).length);
  assert.equal(document.manifest.order.length, before.order.length);
  // A save without edits writes nothing; a title change makes it write the whole index.
  await saveDesignCanvas({ expectedRevision: document.revision, manifest: document.manifest, files: document.files }, f.deps);
  assert.deepEqual(f.writes, []);
  const manifest = structuredClone(document.manifest);
  manifest.title = `${manifest.title} (edited)`;
  await saveDesignCanvas({ expectedRevision: document.revision, manifest, files: document.files }, f.deps);
  const text = f.files.get("design/canvas.json")!;
  const written = JSON.parse(text) as Json;
  assert.ok(sortedDeep(written) && Object.keys(written)[0] === "v" && text.endsWith("}\n"));
  assert.equal(written.title, `${before.title} (edited)`);
  for (const key of Object.keys(before)) if (!["title", "notes", "boards"].includes(key)) assert.deepEqual(written[key], before[key], key);
  // A save may add the `designSystems` container; no other top-level key is new.
  assert.deepEqual(Object.keys(written).filter((key) => !(key in before) && key !== "designSystems"), []);
  assert.ok("designSystems" in written, "the saved index has its designSystems container");
  assert.deepEqual(Object.keys(written.notes).sort(), Object.keys(before.notes).sort());
  for (const [id, note] of Object.entries(before.notes) as [string, Json][]) {
    for (const [key, value] of Object.entries(note)) assert.deepEqual(written.notes[id][key], value, `${id}.${key}`);
    // A title's width is the one key a save adds to a note (240).
    assert.deepEqual(Object.keys(written.notes[id]).filter((key) => !(key in note)), note.kind === "title1" && note.w === undefined ? ["w"] : [], id);
  }
  assert.deepEqual(Object.keys(written.boards).sort(), Object.keys(before.boards).sort());
  for (const [file, board] of Object.entries(before.boards) as [string, Json][]) {
    for (const [key, value] of Object.entries(board)) if (!(key === "is_interactive" && value === false)) assert.deepEqual(written.boards[file][key], value, `${file}.${key}`);
    assert.deepEqual(Object.keys(written.boards[file]).filter((key) => !(key in board)), [], file);
  }
});
