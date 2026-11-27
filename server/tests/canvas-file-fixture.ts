import { SparkDesignCanvasManifestSchema, canvasFileUnloadedNotes, encodeCanvasFileManifest, serializeCanvasFile, type SparkDesignCanvasManifest } from "@spark-canvas/contracts";

export type Json = Record<string, any>;
/** The canonical file layout, written out independently of the code under test: code-unit key order at every level, `v` first. */
export function canonicalText(value: Json): string {
  const sort = (item: any): any => Array.isArray(item) ? item.map(sort) : item && typeof item === "object" ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, sort(item[key])])) : item;
  const { v, ...rest } = sort(value);
  return `${JSON.stringify({ v, ...rest }, null, 2)}\n`;
}
export function sortedDeep(value: unknown, top = true): boolean {
  if (Array.isArray(value)) return value.every((item) => sortedDeep(item, false));
  if (!value || typeof value !== "object") return true;
  const keys = Object.keys(value).filter((key) => !(top && key === "v"));
  return keys.every((key, index) => index === 0 || keys[index - 1]! < key) && Object.values(value).every((item) => sortedDeep(item, false));
}

/** One of every kind, in its on-disk shape. */
export const sampleNotes: Json = {
  "note-1": { x: 40, y: 60, w: 240, text: "Hello sticky" },
  "note-2": { x: 300, y: 60, w: 360, text: "Big blue sticky\nwith lines", size: 24, bold: true, italic: true, color: "blue", fill: "teal", maxH: 300, rotate: -15 },
  "note-3": { x: 0, y: -300, w: 240, text: "Flows", kind: "title1", maxW: 1840 },
  "note-4": { x: 0, y: -420, w: 240, text: "Small text", kind: "title1", size: 24, bold: false },
  "note-5": { x: 5, y: 5, w: 240, text: "Tall title", kind: "title1", size: 120, italic: true, color: "red", maxW: 900, maxH: 300, page: "p2" },
  "note-9": { x: 1, y: 2, w: 240, text: "extra keys", zIndex: 3, locked: true, mystery: { a: [1, 2] } },
  "shape-1": { kind: "rect", x: 10, y: 20, w: 200, h: 120, color: "blue" },
  "shape-2": { kind: "rect", x: 10, y: 200, w: 200, h: 120 },
  "shape-3": { kind: "oval", x: 300, y: 200, w: 96, h: 96, color: "pink", css: { "border-color": "#ff0000", "border-style": "solid", "border-width": "2px", opacity: "0.5" }, rotate: 30, flipX: true },
  "shape-4": { kind: "rect", x: 500, y: 200, w: 160, h: 90, css: { background: "#123456", "border-radius": "20px", "box-shadow": "0 2px 4px rgba(0,0,0,0.3)" } },
  "shape-5": { kind: "line", x: 100, y: 400, x2: 300, y2: 400 },
  "shape-6": { kind: "arrow", x: 310, y: 450, x2: 110, y2: 410, color: "green", css: { "stroke-width": "6" } },
  "shape-7": { kind: "arrow", x: 20, y: 500, x2: 220, y2: 560, headEnd: "open", headStart: "filled" },
  "shape-8": { kind: "line", x: 20, y: 600, x2: 220, y2: 660, headStart: "open" },
  "shape-9": { kind: "pen", x: 50, y: 700, w: 120, h: 60, d: "M 0 0 L 60 30 L 120 0", color: "purple", rotate: 90 },
  "shape-10": { kind: "pen", x: 50, y: 800, w: 100, h: 100, d: "M 0 0 C 10 20 30 40 50 60 L 100 100", css: { stroke: "#00ff00", "stroke-width": "3" } },
  "image-1": { kind: "image", x: 700, y: 700, w: 320, h: 240, src: "./photo.png", alt: "A photo", css: { "object-fit": "contain", "border-radius": "12px" } },
  "image-2": { kind: "image", x: 700, y: 1000, w: 100, h: 100, src: "/_blob/0123456789abcdef0123456789abcdef", flipY: true, rotate: -90 },
  "image-3": { kind: "image", x: 800, y: 1000, w: 100, h: 100, src: "./a.jpg", crop: { zoom: 2, x: 0.25, y: 0.75 } },
  "image-4": { kind: "image", x: 900, y: 1000, w: 100, h: 100, src: "/_blob/ffffffffffffffffffffffffffffffff", video: "/_blob/0123456789abcdef0123456789abcdef" },
};
/** Entries the editor cannot load: they stay in the file untouched. */
export const unloaded: Json = { "odd-1": { kind: "sticker", x: 5, y: 5 }, "odd-2": { kind: "pen", x: 0, y: 0, w: 10, h: 10 } };
export function sampleCanvas(notes: Json = { ...sampleNotes, ...unloaded }): Json {
  return {
    v: 3, attachments: {}, createdOnFiles: { at: "2026-10-08T02:50:42Z", v: 1 }, designSystems: [], launch: { view: "canvas", extra: true }, notes, order: ["Main.dc.html", "Wide.dc.html"], pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }], title: "Corpus",
    boards: { "Main.dc.html": { h: 600, page: "p1", title: "Main", w: 800, x: 0, y: 0 }, "Wide.dc.html": { expand: "fill", frameless: true, guides: [{ count: 12, gutter: 24, kind: "columns", margin: 80 }], h: 900, is_interactive: true, mystery: 1, page: "p2", paper: "a4", print: "flow", radius: [4, 4, 0, 0], w: 1280, x: 900, y: 0 } },
    designSystemTokens: { v: 1 }, leftOut: ["x"], source: { kind: "sample" },
  };
}
export const decode = (text: string) => SparkDesignCanvasManifestSchema.parse(JSON.parse(text)) as SparkDesignCanvasManifest;
export const roundTrip = (text: string, now = () => new Date("2026-10-10T00:00:00.000Z")) => serializeCanvasFile(encodeCanvasFileManifest(decode(text) as any, { unloadedNotes: canvasFileUnloadedNotes(text), now }));

/** A store with one board and the canvas on disk, like the project directory the server reads. */
export function store(manifestText: string) {
  const files = new Map<string, string>([["design/canvas.json", manifestText], ["design/Main.dc.html", "<x-dc>Main</x-dc>"], ["design/Wide.dc.html", "<x-dc>Wide</x-dc>"]]);
  const writes: string[] = [];
  const read = async (path: string) => files.get(path);
  return { files, writes, read, deps: { read, assertCurrent() {}, beforeWrite() {}, write: async (path: string, content: string) => { files.set(path, content); writes.push(path); }, now: () => new Date("2026-10-10T00:00:00.000Z") } };
}

