/**
 * The canvas index file (`canvas.json`) as Spark reads and writes it.
 *
 * Spark edits notes in its own model (`type`, hex `fill`/`stroke`, `points`, `rotation`, ...). On disk the same
 * notes take the file format's keys: `kind`, palette names, endpoint pairs, `rotate`, `css`. `decodeCanvasFileNote`
 * turns the on-disk shape into the editing model when a manifest is read; `encodeCanvasFileNote` turns it back when
 * one is written. Both are total: whatever Spark does not understand travels through untouched, and whatever Spark
 * translates is rebuilt from the model on every write, so an edit can never leave a stale on-disk key behind.
 */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const WORLD = 1_000_000;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** Integer pixels; `+ 0` turns -0 into 0 so it serializes as 0. */
const whole = (value: number) => Math.round(value) + 0;
const decimals = (value: number, places = 2) => { const scale = 10 ** places; return Math.round(value * scale) / scale + 0; };

export const CANVAS_NOTE_COLOR_NAMES = ["gray", "red", "orange", "green", "teal", "blue", "purple", "pink"] as const;
export type CanvasNoteColorName = typeof CANVAS_NOTE_COLOR_NAMES[number];
/** Text and stroke colours (the dark palette). */
export const CANVAS_NOTE_INK: Readonly<Record<CanvasNoteColorName, string>> = {
  gray: "#73726c", red: "#c62828", orange: "#a05c00", green: "#2e7d32", teal: "#3f7566", blue: "#2a78d6", purple: "#6a64a8", pink: "#ad4d72",
};
/** Sticky and shape fills (the light palette). */
export const CANVAS_NOTE_WASH: Readonly<Record<CanvasNoteColorName, string>> = {
  gray: "#d9d6d0", red: "#f5c6c2", orange: "#f8d9b8", green: "#cfe5c9", teal: "#c4e4e0", blue: "#c8daf4", purple: "#dccdf1", pink: "#f4cadf",
};
export const CANVAS_STICKY_FILL = "#fef3a2";
export const CANVAS_STICKY_INK = "#4a4220";
export const CANVAS_SHAPE_FILL = "#b6b0a7";
export const CANVAS_LINE_INK = "#8a8378";
export const CANVAS_TEXT_SIZES: Readonly<Record<string, number>> = { s: 14, m: 24, l: 40, xl: 72, xxl: 120 };
export const CANVAS_STICKY_SIZE = 14;
export const CANVAS_TITLE_SIZE = 72;
export const CANVAS_RECT_RADIUS = 8;
/** What a Spark renderer draws when a shape has no value of its own; decoding a file entry always sets them explicitly. */
const SPARK_SHAPE_FILL = "#b5ccea";
const SPARK_LINE_INK = "#858c99";
const SPARK_TYPES = new Set(["note", "text", "title", "rect", "ellipse", "line", "arrow", "pen", "image"]);
const TITLE_ALIAS = /^((title|heading|header)\d*|h[1-6])$/i;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export const CANVAS_NOTE_CSS_KEYS = [
  "background", "background-color", "opacity", "border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius",
  "border-bottom-left-radius", "border-style", "border-color", "border-width", "border-top-width", "border-right-width", "border-bottom-width",
  "border-left-width", "box-shadow", "filter", "backdrop-filter", "object-fit", "object-position", "stroke", "stroke-width",
] as const;
const CSS_FUNCTION = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|(repeating-)?(linear|radial|conic)-gradient|blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia)$/i;
const CSS_SHAPED: Record<string, RegExp> = {
  "border-style": /^(none|solid|dashed|dotted|double)$/,
  "object-fit": /^(fill|contain|cover|none|scale-down)$/,
  opacity: /^(\d{1,3}(\.\d{1,6})?|\.\d{1,6}|\d{1,3}(\.\d{1,3})?%)$/,
  "stroke-width": /^\d{1,3}(\.\d{1,2})?(px)?$/,
};
/** A CSS value the file format accepts on a shape or image, or undefined. */
export function canvasNoteCssValue(key: string, value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!/^[a-z0-9#%(),.\/ +-]{1,1200}$/i.test(text)) return undefined;
  const shape = CSS_SHAPED[key];
  if (shape) return !shape.test(text) ? undefined : key === "opacity" && !text.endsWith("%") && parseFloat(text) > 1 ? "1" : text;
  const calls = [...text.matchAll(/([a-z-]+)\(/gi)];
  if ((text.match(/\(/g) ?? []).length !== calls.length || calls.some((call) => !CSS_FUNCTION.test(call[1]!))) return undefined;
  return key === "stroke" && /gradient|^none$/i.test(text) ? undefined : text;
}
/** Valid allowlisted entries are kept in the canonical form; keys outside the allowlist survive as they are. No valid entry drops the object. */
function canonicalCss(css: unknown): Json | undefined {
  if (!isObject(css)) return undefined;
  const out: Json = {};
  let any = false;
  for (const [key, value] of Object.entries(css)) {
    if ((CANVAS_NOTE_CSS_KEYS as readonly string[]).includes(key)) {
      const valid = canvasNoteCssValue(key, value);
      if (valid !== undefined) { out[key] = valid; any = true; }
    } else if (value !== undefined) out[key] = value;
  }
  return any ? out : undefined;
}

function cleanText(value: unknown): string { return typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "") : ""; }
function pageId(value: unknown): string | undefined { return typeof value === "string" && ID.test(value) ? value : undefined; }
/** Integer degrees in (-180, 180]; 0 means unrotated. */
export function canvasNoteRotation(value: unknown): number {
  if (!finite(value)) return 0;
  const turn = (Math.round(value) % 360 + 360) % 360;
  return turn > 180 ? turn - 360 : turn;
}

// ---- colours -------------------------------------------------------------------------------------------------
function hexOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  return /^#[0-9a-f]{3}$/.test(text) ? `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}` : undefined;
}
function rgbOf(value: unknown): [number, number, number] | undefined {
  const hex = hexOf(value);
  if (hex) return [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)) as [number, number, number];
  const match = typeof value === "string" ? /^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/i.exec(value.trim()) : null;
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}
/** True for values that paint nothing. */
export const canvasNoPaint = (value: unknown) => typeof value !== "string" || /^(none|transparent|)$/i.test(value.trim());
/**
 * The palette name a colour belongs to: exact match first, otherwise the closest one, so every value lands on a
 * name the palette has. Greys stay grey: a neutral colour only matches the grey entry (and the default when the
 * default is itself neutral text).
 */
function paletteName(value: unknown, palette: Readonly<Record<CanvasNoteColorName, string>>, standard: string, standardIsText: boolean): CanvasNoteColorName | "default" {
  const rgb = rgbOf(value);
  if (!rgb) return "default";
  const hex = hexOf(value);
  if (hex === standard) return "default";
  const exact = CANVAS_NOTE_COLOR_NAMES.find((name) => palette[name] === hex);
  if (exact) return exact;
  // The washes are pale, so only a really colourless value counts as neutral there.
  const neutral = Math.max(...rgb) - Math.min(...rgb) < (standardIsText ? 30 : 20);
  let best: CanvasNoteColorName | "default" = "default", bestDistance = Infinity;
  for (const [name, target] of [["default", standard] as const, ...CANVAS_NOTE_COLOR_NAMES.map((name) => [name, palette[name]] as const)]) {
    if (neutral && name !== "gray" && !(name === "default" && standardIsText)) continue;
    const rgbTarget = rgbOf(target)!;
    const distance = (rgb[0] - rgbTarget[0]) ** 2 + (rgb[1] - rgbTarget[1]) ** 2 + (rgb[2] - rgbTarget[2]) ** 2;
    if (distance < bestDistance) { best = name; bestDistance = distance; }
  }
  return best;
}
const colorName = (value: unknown): CanvasNoteColorName | undefined => typeof value === "string" && (CANVAS_NOTE_COLOR_NAMES as readonly string[]).includes(value) ? value as CanvasNoteColorName : undefined;
/** Titles have no fill and no hex default: their text takes the page colour, so near-black counts as the default. */
const TITLE_STANDARD_INK = "#171717";

function sizeOf(value: unknown): number | undefined {
  if (typeof value === "string") return Object.prototype.hasOwnProperty.call(CANVAS_TEXT_SIZES, value) ? CANVAS_TEXT_SIZES[value] : undefined;
  return finite(value) && value > 0 ? value : undefined;
}
const CJK = /[\u1100-\u11FF\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g;
/** Width a sticky gets when its file gives none: 240, or the longest line's estimate plus one em at 40 px and up. */
function defaultTextWidth(text: string, size: number, title: boolean): number {
  if (title || size < 40) return 240;
  const widest = Math.max(0, ...text.split("\n").map((line) => {
    const cjk = (line.match(CJK) ?? []).length, upper = (line.match(/[A-Z]/g) ?? []).length;
    return Math.ceil((cjk + upper * .75 + ([...line].length - cjk - upper) * .55) * size);
  }));
  return clamp(widest + size, 240, 2000);
}

// ---- reading -------------------------------------------------------------------------------------------------
const TEXT_KEYS = ["kind", "color", "fill", "rotate", "size", "bold", "italic", "maxW", "maxH", "x", "y", "w", "h", "text", "page", "x2", "y2", "css", "crop", "d1", "headStart", "headEnd", "video", "alt", "src", "flipX", "flipY", "textSizing", "points", "stroke", "strokeWidth", "radius", "objectFit"];
function without(source: Json, keys: readonly string[]): Json {
  const rest: Json = {};
  for (const key of Object.keys(source)) if (!keys.includes(key)) rest[key] = source[key];
  return rest;
}
const coordinate = (value: unknown, fallback: number) => finite(value) ? clamp(value, -WORLD, WORLD) : fallback;
const extent = (value: unknown, fallback: number) => finite(value) && value > 0 ? value : fallback;
function rotationOf(raw: Json): Json { const rotate = canvasNoteRotation(raw.rotate ?? raw.rotation); return rotate ? { rotation: rotate } : {}; }
function pageOf(raw: Json): Json { const page = pageId(raw.page); return page ? { page } : {}; }
function copyCss(value: unknown): Json { return isObject(value) ? { ...value } : {}; }
function simpleLength(value: unknown): number | undefined {
  const match = typeof value === "string" ? /^(\d+(?:\.\d+)?)(?:px)?$/.exec(value.trim()) : null;
  return match ? Number(match[1]) : undefined;
}
const flipsOf = (raw: Json): Json => ({ ...(raw.flipX === true ? { flipX: true } : {}), ...(raw.flipY === true ? { flipY: true } : {}) });
const cssOf = (css: Json): Json => Object.keys(css).length ? { css } : {};

function decodeTextNote(raw: Json, text: string, title: boolean): Json {
  const size = sizeOf(raw.size);
  const ink = colorName(raw.color), wash = colorName(raw.fill);
  const w = finite(raw.w) && raw.w > 0 ? raw.w : defaultTextWidth(text, size ?? (title ? CANVAS_TITLE_SIZE : CANVAS_STICKY_SIZE), title);
  return {
    ...without(raw, TEXT_KEYS), type: title ? "title" : "note", x: coordinate(raw.x, 0), y: coordinate(raw.y, 0), w, text,
    ...(size !== undefined ? { size } : {}),
    ...(title ? { bold: raw.bold === false ? false : true } : raw.bold === true ? { bold: true } : {}),
    ...(raw.italic === true ? { italic: true } : {}),
    ...(ink ? { stroke: CANVAS_NOTE_INK[ink] } : {}),
    ...(!title && wash ? { fill: CANVAS_NOTE_WASH[wash] } : {}),
    ...(title && finite(raw.maxW) && raw.maxW > 0 ? { maxW: raw.maxW } : {}),
    ...(finite(raw.maxH) && raw.maxH > 0 ? { maxH: raw.maxH } : {}),
    ...rotationOf(raw), ...pageOf(raw),
  };
}
/** Rect and oval: `color` is the fill; `css` can override it and add a border. The simple cases become Spark's fill, stroke and radius. */
function decodeRectLike(raw: Json, kind: "rect" | "oval"): Json {
  const css = copyCss(raw.css);
  let fill: string = colorName(raw.color) ? CANVAS_NOTE_WASH[colorName(raw.color)!] : CANVAS_SHAPE_FILL;
  const background = ["background-color", "background"].find((key) => { const valid = canvasNoteCssValue(key, css[key]); return valid !== undefined && !/gradient|url\(/i.test(valid); });
  if (background) { fill = canvasNoteCssValue(background, css[background])!; delete css["background-color"]; delete css.background; }
  const native: Json = { fill };
  const style = canvasNoteCssValue("border-style", css["border-style"]), color = canvasNoteCssValue("border-color", css["border-color"]), width = simpleLength(css["border-width"]);
  const sided = ["border-top-width", "border-right-width", "border-bottom-width", "border-left-width"].some((key) => css[key] !== undefined);
  if (style && style !== "none" && color && width !== undefined && !sided && !/gradient|url\(/i.test(color)) {
    native.stroke = color; native.strokeWidth = width; delete css["border-color"]; delete css["border-width"];
  }
  if (kind === "rect") {
    const corners = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"].some((key) => css[key] !== undefined);
    const radius = simpleLength(css["border-radius"]);
    if (radius !== undefined) { native.radius = radius; delete css["border-radius"]; }
    else if (css["border-radius"] === undefined && !corners) native.radius = CANVAS_RECT_RADIUS;
  }
  return { ...without(raw, TEXT_KEYS), type: kind === "oval" ? "ellipse" : "rect", x: coordinate(raw.x, 0), y: coordinate(raw.y, 0),
    w: extent(raw.w, kind === "oval" ? 96 : 120), h: extent(raw.h, kind === "oval" ? 96 : 120), ...native, ...cssOf(css), ...flipsOf(raw), ...rotationOf(raw), ...pageOf(raw) };
}
function strokeOf(raw: Json, css: Json, fallbackWidth: number): Json {
  const color = colorName(raw.color);
  const stroke = canvasNoteCssValue("stroke", css.stroke) ?? (color ? CANVAS_NOTE_INK[color] : CANVAS_LINE_INK);
  const width = canvasNoteCssValue("stroke-width", css["stroke-width"]);
  delete css.stroke; delete css["stroke-width"];
  return { stroke, strokeWidth: width === undefined ? fallbackWidth : parseFloat(width) };
}
const HEADS = ["none", "open", "filled"];
function decodeLine(raw: Json, kind: "line" | "arrow"): Json {
  const css = copyCss(raw.css);
  const x = coordinate(raw.x, 0), y = coordinate(raw.y, 0);
  const x2 = coordinate(raw.x2, clamp(x + 160, -WORLD, WORLD)), y2 = coordinate(raw.y2, y);
  const start = HEADS.includes(raw.headStart as string) ? raw.headStart as string : "none";
  const end = HEADS.includes(raw.headEnd as string) ? raw.headEnd as string : kind === "arrow" ? "filled" : "none";
  const left = Math.min(x, x2), top = Math.min(y, y2);
  return { ...without(raw, TEXT_KEYS), type: end === "none" ? "line" : "arrow", x: left, y: top, w: clamp(Math.abs(x2 - x), 1, WORLD), h: clamp(Math.abs(y2 - y), 1, WORLD),
    points: [[x - left, y - top], [x2 - left, y2 - top]].map(([px, py]) => [clamp(px!, 0, WORLD), clamp(py!, 0, WORLD)]), ...strokeOf(raw, css, 4), ...cssOf(css),
    ...(start !== "none" ? { headStart: start } : {}), ...(end === "open" ? { headEnd: "open" } : {}), ...pageOf(raw) };
}
function decodePen(raw: Json): Json | undefined {
  const d = typeof raw.d === "string" ? raw.d + (typeof raw.d1 === "string" ? raw.d1 : "") : undefined;
  if (!d?.trim()) return undefined;
  const css = copyCss(raw.css);
  return { ...without(raw, TEXT_KEYS), type: "pen", x: coordinate(raw.x, 0), y: coordinate(raw.y, 0), w: extent(raw.w, 2), h: extent(raw.h, 2), d: d.trim(),
    ...strokeOf(raw, css, 2), ...cssOf(css), ...rotationOf(raw), ...pageOf(raw) };
}
const BLOB = /^\/?_blob\/[0-9a-f]{32}$|^blob:https?:\/\/[A-Za-z0-9.:-]{1,80}\/[0-9a-f-]{36}$/;
/** `{zoom, x, y}` within the file format's bounds; the identity crop is no crop. */
export function canvasNoteCrop(value: unknown): { zoom: number; x: number; y: number } | undefined {
  if (!isObject(value)) return undefined;
  const part = (key: string, low: number, high: number, places: number) => finite(value[key]) ? decimals(clamp(value[key] as number, low, high), places) : undefined;
  const zoom = part("zoom", 1, 50, 4), x = part("x", 0, 1, 5), y = part("y", 0, 1, 5);
  return zoom === undefined || x === undefined || y === undefined || zoom === 1 && x === .5 && y === .5 ? undefined : { zoom, x, y };
}
function decodeImage(raw: Json): Json | undefined {
  if (typeof raw.src !== "string" || !raw.src) return undefined;
  const css = copyCss(raw.css);
  const fit = canvasNoteCssValue("object-fit", css["object-fit"]);
  delete css["object-fit"];
  const alt = typeof raw.alt === "string" ? raw.alt.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  const crop = canvasNoteCrop(raw.crop), video = typeof raw.video === "string" && BLOB.test(raw.video) ? raw.video : undefined;
  return { ...without(raw, TEXT_KEYS), type: "image", x: coordinate(raw.x, 0), y: coordinate(raw.y, 0), w: extent(raw.w, 320), h: extent(raw.h, 240), src: raw.src,
    ...(alt ? { text: alt } : {}), objectFit: fit ?? "fill", ...(video ? { video } : {}), ...(crop ? { crop } : {}), ...cssOf(css), ...flipsOf(raw), ...rotationOf(raw), ...pageOf(raw) };
}
const SHAPE_KINDS = new Set(["rect", "oval", "line", "arrow", "pen", "image"]);
/** Notes written by an earlier Spark carry both the model's keys and the on-disk ones; the model's own keys win and the stale on-disk ones go. */
function decodeInternal(raw: Json): Json {
  const type = raw.type as string;
  const out: Json = without(raw, ["kind", "color", "rotate", "x2", "y2", "d1", "alt"]);
  const named = colorName(raw.fill);
  if (named) out.fill = CANVAS_NOTE_WASH[named];
  const ink = colorName(raw.color);
  if (out.stroke === undefined && ink) {
    // Rect and oval `color` is the fill; an earlier Spark also copied it into `stroke`.
    if (type === "rect" || type === "ellipse") { if (out.fill === undefined) out.fill = CANVAS_NOTE_WASH[ink]; } else out.stroke = CANVAS_NOTE_INK[ink];
  } else if (ink && (type === "rect" || type === "ellipse") && out.stroke === CANVAS_NOTE_INK[ink]) {
    if (out.fill === undefined) out.fill = CANVAS_NOTE_WASH[ink];
    delete out.stroke;
  }
  if (out.rotation === undefined && finite(raw.rotate)) out.rotation = raw.rotate;
  if (typeof out.size === "string") { const size = sizeOf(out.size); if (size === undefined) delete out.size; else out.size = size; }
  if (type === "title" && typeof out.bold !== "boolean") out.bold = true;
  if (type === "image" && out.text === undefined && typeof raw.alt === "string" && raw.alt) out.text = raw.alt;
  if (typeof raw.d === "string" && typeof raw.d1 === "string") out.d = raw.d + raw.d1;
  if ((type === "line" || type === "arrow") && !Array.isArray(out.points) && finite(raw.x2) && finite(raw.y2) && finite(raw.x) && finite(raw.y)) {
    const left = Math.min(raw.x, raw.x2), top = Math.min(raw.y, raw.y2);
    Object.assign(out, { x: left, y: top, w: Math.max(1, Math.abs(raw.x2 - raw.x)), h: Math.max(1, Math.abs(raw.y2 - raw.y)), points: [[raw.x - left, raw.y - top], [raw.x2 - left, raw.y2 - top]] });
  }
  // A note an earlier Spark saved from an on-disk entry still has its `kind`: what it left unset was drawn with the file format's defaults.
  if (typeof raw.kind === "string") {
    if ((type === "rect" || type === "ellipse") && out.fill === undefined) out.fill = CANVAS_SHAPE_FILL;
    if (type === "rect" && out.radius === undefined && !isObject(out.css)) out.radius = CANVAS_RECT_RADIUS;
    if (type === "line" || type === "arrow" || type === "pen") {
      if (out.stroke === undefined) out.stroke = CANVAS_LINE_INK;
      if (out.strokeWidth === undefined) out.strokeWidth = type === "pen" ? 2 : 4;
    }
    if (type === "image" && out.objectFit === undefined) out.objectFit = "fill";
  }
  if (!finite(out.x)) out.x = 0;
  if (!finite(out.y)) out.y = 0;
  if (!finite(out.w) || (out.w as number) <= 0) out.w = type === "line" || type === "arrow" ? Math.max(1, finite(raw.x2) && finite(raw.x) ? Math.abs(raw.x2 - raw.x) : 160) : 240;
  return out;
}
/**
 * A note as the editor holds it, or undefined when the file's entry is not something Spark can show (an unknown
 * `kind` without text, a pen without a path, an image without a source). Those entries stay in the file; see
 * `canvasFileUnloadedNotes`.
 */
export function decodeCanvasFileNote(raw: unknown): Json | undefined {
  if (!isObject(raw)) return undefined;
  if (typeof raw.type === "string" && SPARK_TYPES.has(raw.type)) return decodeInternal(raw);
  const kind = raw.kind;
  const text = typeof raw.text === "string" && raw.text !== "" ? cleanText(raw.text) : undefined;
  if (text !== undefined) {
    const legacy = kind === "text" && (sizeOf(raw.size) ?? 0) >= 40;
    return decodeTextNote(legacy ? without(raw, ["size"]) : raw, text, typeof kind === "string" && TITLE_ALIAS.test(kind) || legacy);
  }
  if (typeof kind === "string" && SHAPE_KINDS.has(kind)) {
    return kind === "rect" || kind === "oval" ? decodeRectLike(raw, kind) : kind === "line" || kind === "arrow" ? decodeLine(raw, kind) : kind === "pen" ? decodePen(raw) : decodeImage(raw);
  }
  if (kind === undefined || kind === null || kind === "note" || kind === "text" || typeof kind === "string" && TITLE_ALIAS.test(kind)) return decodeTextNote(raw, "", typeof kind === "string" && TITLE_ALIAS.test(kind));
  return undefined;
}
/** The raw entries `decodeCanvasFileNote` could not load. A save puts them back so nothing another tool (or a newer editor) wrote is lost. */
export function canvasFileUnloadedNotes(manifestSource: string | undefined): Json {
  if (!manifestSource) return {};
  try {
    const manifest = JSON.parse(manifestSource) as unknown;
    if (!isObject(manifest) || !isObject(manifest.notes)) return {};
    return Object.fromEntries(Object.entries(manifest.notes).filter(([, value]) => decodeCanvasFileNote(value) === undefined));
  } catch { return {}; }
}

function decodePages(raw: unknown): Json[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>(), pages: Json[] = [];
  for (const entry of raw) {
    if (!isObject(entry) || typeof entry.id !== "string" || !entry.id || seen.has(entry.id)) continue;
    seen.add(entry.id);
    pages.push({ ...entry, name: typeof entry.name === "string" ? entry.name : `Page ${pages.length + 1}` });
  }
  return pages;
}
/**
 * The manifest as the editor holds it. A canvas file can hold what Spark's stricter schema would refuse (an empty
 * `launch`, a board missing from `order`, an item on a page that is gone, no `title`); those fall back to a
 * workable value instead of rejecting the whole canvas.
 */
export function decodeCanvasFileManifest(raw: unknown): unknown {
  if (!isObject(raw)) return raw;
  const out: Json = { ...raw };
  if (typeof raw.v === "number" && raw.v < 3) out.v = 3;
  if (typeof raw.title !== "string") out.title = "";
  const pages = decodePages(raw.pages);
  if (Array.isArray(raw.pages)) out.pages = pages;
  const known = new Set(pages.length ? pages.map((page) => page.id as string) : ["page-1"]);
  const onKnownPage = (item: Json) => { if (item.page !== undefined && !(typeof item.page === "string" && known.has(item.page))) delete item.page; return item; };
  if (isObject(raw.notes)) {
    const notes: Json = {};
    for (const [id, value] of Object.entries(raw.notes)) { const note = decodeCanvasFileNote(value); if (note) notes[id] = onKnownPage(note); }
    out.notes = notes;
  }
  if (isObject(raw.boards)) {
    const boards: Json = {};
    for (const [file, value] of Object.entries(raw.boards)) {
      if (!isObject(value)) continue;
      boards[file] = onKnownPage({ ...value, x: coordinate(value.x, 0), y: coordinate(value.y, 0), w: extent(value.w, 800), h: extent(value.h, 600) });
    }
    out.boards = boards;
    const listed = new Set<string>(), order: string[] = [];
    for (const file of Array.isArray(raw.order) ? raw.order : []) if (typeof file === "string" && Object.prototype.hasOwnProperty.call(boards, file) && !listed.has(file)) { listed.add(file); order.push(file); }
    out.order = [...order, ...Object.keys(boards).filter((file) => !listed.has(file)).sort()];
  }
  // The file format defines `view`, `page` and `file` of `launch`; its other keys are kept as they are.
  const launch = raw.launch;
  const { page: launchPage, file: launchFile, ...launchRest } = isObject(launch) ? launch : {} as Json;
  if (isObject(launch) && launch.view === "canvas") out.launch = { ...launchRest, view: "canvas", ...(typeof launchPage === "string" && known.has(launchPage) ? { page: launchPage } : {}) };
  else if (isObject(launch) && launch.view === "focused" && typeof launchFile === "string" && isObject(raw.boards) && Object.prototype.hasOwnProperty.call(raw.boards, launchFile)) out.launch = { ...launchRest, view: "focused", file: launchFile };
  else delete out.launch;
  return out;
}

// ---- writing -------------------------------------------------------------------------------------------------
/** Every key the file format defines on a note: each is written for the kinds it applies to and dropped elsewhere. */
const OWNED = new Set(["x", "y", "w", "h", "x2", "y2", "headStart", "headEnd", "rotate", "flipX", "flipY", "color", "page", "size", "kind", "bold", "italic", "fill", "text", "src", "video", "alt", "maxW", "maxH", "d", "d1", "css", "crop",
  // Spark's own spellings of the same things.
  "type", "points", "rotation", "stroke", "strokeWidth", "radius", "objectFit", "textSizing"]);
function extrasOf(note: Json): Json {
  const extras: Json = {};
  for (const [key, value] of Object.entries(note)) {
    if (OWNED.has(key) || value === undefined) continue;
    if ((key === "locked" || key === "hidden") && value !== true) continue;
    extras[key] = value;
  }
  return extras;
}
function size(value: unknown, standard: number): Json {
  return finite(value) && whole(value) !== standard ? { size: Math.max(1, whole(value)) } : {};
}
function encodeTextNote(note: Json, title: boolean, page: Json): Json {
  const fixed = note.textSizing === "fixed";
  const fixedHeight = (note.type === "note" ? note.h !== undefined : fixed) && finite(note.h) ? whole(note.h) : undefined;
  const maxW = title ? (fixed ? whole(note.w as number) : finite(note.maxW) ? whole(note.maxW) : undefined) : undefined;
  const maxH = fixedHeight ?? (finite(note.maxH) ? whole(note.maxH) : undefined);
  const ink = paletteName(note.stroke, CANVAS_NOTE_INK, title ? TITLE_STANDARD_INK : CANVAS_STICKY_INK, true);
  const fill = title ? "default" : paletteName(note.fill, CANVAS_NOTE_WASH, CANVAS_STICKY_FILL, false);
  return {
    ...extrasOf(note), ...(title ? { kind: "title1" } : {}), x: whole(note.x as number), y: whole(note.y as number), w: Math.max(1, whole(note.w as number)), text: cleanText(note.text),
    ...(maxW !== undefined ? { maxW } : {}), ...(maxH !== undefined ? { maxH } : {}), ...size(note.size, title ? CANVAS_TITLE_SIZE : CANVAS_STICKY_SIZE),
    ...(title ? (note.type === "text" ? note.bold === true : note.bold !== false) ? {} : { bold: false } : note.bold === true ? { bold: true } : {}),
    ...(note.italic === true ? { italic: true } : {}), ...(ink !== "default" ? { color: ink } : {}), ...(fill !== "default" ? { fill } : {}), ...page,
    ...(canvasNoteRotation(note.rotation) ? { rotate: canvasNoteRotation(note.rotation) } : {}),
  };
}
function formatLength(value: number): string { return `${decimals(Math.max(0, value))}px`; }
function rotateAbout(point: [number, number], center: [number, number], degrees: number): [number, number] {
  const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle), dx = point[0] - center[0], dy = point[1] - center[1];
  return [center[0] + dx * cos - dy * sin, center[1] + dx * sin + dy * cos];
}
function pairOf(value: unknown): [number, number] | undefined { return Array.isArray(value) && finite(value[0]) && finite(value[1]) ? [value[0], value[1]] : undefined; }
function encodeRectLike(note: Json, kind: "rect" | "oval", page: Json): Json {
  const css = copyCss(note.css);
  const out: Json = { ...extrasOf(note), kind, x: whole(note.x as number), y: whole(note.y as number), w: Math.max(1, whole(note.w as number)), h: Math.max(1, whole(note.h as number)) };
  const fill = note.fill === undefined ? SPARK_SHAPE_FILL : note.fill;
  delete css.background; delete css["background-color"];
  const hex = hexOf(fill), washed = CANVAS_NOTE_COLOR_NAMES.find((name) => CANVAS_NOTE_WASH[name] === hex);
  if (hex === CANVAS_SHAPE_FILL) { /* the default fill */ }
  else if (washed) out.color = washed;
  else if (canvasNoPaint(fill)) css.background = "transparent";
  else css.background = String(fill).trim();
  if (typeof note.stroke === "string" && !canvasNoPaint(note.stroke) && (finite(note.strokeWidth) ? note.strokeWidth : 1) > 0) {
    const style = canvasNoteCssValue("border-style", css["border-style"]);
    css["border-style"] = style && style !== "none" ? style : "solid";
    css["border-color"] = note.stroke.trim(); css["border-width"] = formatLength(finite(note.strokeWidth) ? note.strokeWidth : 1);
  }
  if (kind === "rect") {
    const corners = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
    const custom = css["border-radius"] !== undefined || corners.some((key) => css[key] !== undefined);
    if (finite(note.radius) || !custom) {
      const radius = finite(note.radius) ? note.radius : 0;
      delete css["border-radius"]; for (const key of corners) delete css[key];
      if (decimals(radius) !== CANVAS_RECT_RADIUS) css["border-radius"] = formatLength(radius);
    }
  }
  const flips = flipsOf(note), rotate = canvasNoteRotation(note.rotation), canonical = canonicalCss(css);
  return { ...out, ...(canonical ? { css: canonical } : {}), ...flips, ...page, ...(rotate ? { rotate } : {}) };
}
function strokeKeys(note: Json, css: Json, standardWidth: number, out: Json): void {
  const stroke = note.stroke === undefined ? SPARK_LINE_INK : note.stroke, hex = hexOf(stroke);
  delete css.stroke; delete css["stroke-width"];
  const named = CANVAS_NOTE_COLOR_NAMES.find((name) => CANVAS_NOTE_INK[name] === hex);
  if (hex === CANVAS_LINE_INK) { /* default ink */ }
  else if (named) out.color = named;
  else if (!canvasNoPaint(stroke)) css.stroke = String(stroke).trim();
  const width = finite(note.strokeWidth) ? note.strokeWidth : 2;
  if (decimals(width) !== standardWidth) css["stroke-width"] = String(clamp(decimals(width), 0, 999));
}
function encodeLine(note: Json, page: Json): Json {
  const css = copyCss(note.css);
  const x = finite(note.x) ? note.x : 0, y = finite(note.y) ? note.y : 0, w = finite(note.w) ? note.w : 0, h = finite(note.h) ? note.h : 0;
  const points = Array.isArray(note.points) ? note.points : [];
  let start: [number, number] = [x + (pairOf(points[0])?.[0] ?? 0), y + (pairOf(points[0])?.[1] ?? 0)];
  let end: [number, number] = [x + (pairOf(points[1])?.[0] ?? w), y + (pairOf(points[1])?.[1] ?? h)];
  const turn = finite(note.rotation) ? note.rotation : 0;
  // The file format has no rotated lines: the turn is baked into the endpoints, which looks the same.
  if (turn % 360) { const center: [number, number] = [x + w / 2, y + h / 2]; start = rotateAbout(start, center, turn); end = rotateAbout(end, center, turn); }
  const arrow = note.type === "arrow", open = arrow && note.headEnd === "open";
  const head = (note.headStart === "open" || note.headStart === "filled") ? note.headStart : undefined;
  const out: Json = { ...extrasOf(note), kind: arrow ? "arrow" : "line", x: whole(clamp(start[0], -WORLD, WORLD)), y: whole(clamp(start[1], -WORLD, WORLD)), x2: whole(clamp(end[0], -WORLD, WORLD)), y2: whole(clamp(end[1], -WORLD, WORLD)),
    ...(head ? { headStart: head } : {}), ...(open ? { headEnd: "open" } : {}) };
  strokeKeys(note, css, 4, out);
  const canonical = canonicalCss(css);
  return { ...out, ...(canonical ? { css: canonical } : {}), ...page };
}
function douglasPeucker(points: [number, number][], tolerance: number): [number, number][] {
  if (points.length < 3 || tolerance <= 0) return points;
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    const [ax, ay] = points[from]!, [bx, by] = points[to]!;
    const length = Math.hypot(bx - ax, by - ay);
    let far = -1, farDistance = tolerance;
    for (let index = from + 1; index < to; index++) {
      const [px, py] = points[index]!;
      const distance = length === 0 ? Math.hypot(px - ax, py - ay) : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length;
      if (distance > farDistance) { far = index; farDistance = distance; }
    }
    if (far >= 0) { keep[far] = true; stack.push([from, far], [far, to]); }
  }
  return points.filter((_, index) => keep[index]);
}
/** A freehand stroke as the `M`/`L` path the file stores: box-relative, non-negative, two decimals, within 24,000 characters. */
export function canvasNotePenPath(points: readonly [number, number][], limit = 24_000): string {
  const clean = points.map(([x, y]): [number, number] => [clamp(x, 0, 8000), clamp(y, 0, 8000)]);
  if (!clean.length) return "M 0 0 L 0 0";
  const build = (list: [number, number][]) => {
    const parts = list.map(([x, y], index) => `${index ? "L" : "M"} ${decimals(x)} ${decimals(y)}`);
    if (parts.length === 1) parts.push(`L ${decimals(list[0]![0])} ${decimals(list[0]![1])}`);
    return parts.join(" ");
  };
  let tolerance = 0, text = build(clean);
  while (text.length > limit && tolerance < 4000) { tolerance = tolerance ? tolerance * 2 : .05; text = build(douglasPeucker(clean, tolerance)); }
  return text;
}
function encodePen(note: Json, page: Json): Json {
  const css = copyCss(note.css);
  const w = finite(note.w) ? note.w : 1, h = finite(note.h) ? note.h : 1;
  const d = typeof note.d === "string" && note.d.trim() ? note.d.trim() : canvasNotePenPath((Array.isArray(note.points) ? note.points : []).flatMap((point) => { const pair = pairOf(point); return pair ? [pair] : []; }));
  const out: Json = { ...extrasOf(note), kind: "pen", x: whole(note.x as number), y: whole(note.y as number), w: Math.max(1, whole(w)), h: Math.max(1, whole(h)), d: d.slice(0, 16_000), ...(d.length > 16_000 ? { d1: d.slice(16_000) } : {}) };
  strokeKeys(note, css, 2, out);
  const canonical = canonicalCss(css), rotate = canvasNoteRotation(note.rotation);
  return { ...out, ...(canonical ? { css: canonical } : {}), ...page, ...(rotate ? { rotate } : {}) };
}
function encodeImage(note: Json, page: Json): Json {
  const css = copyCss(note.css);
  const fit = typeof note.objectFit === "string" ? note.objectFit : "cover";
  delete css["object-fit"];
  if (fit !== "fill") css["object-fit"] = fit;
  const canonical = canonicalCss(css);
  const crop = fit === "fill" || fit === "cover" ? canvasNoteCrop(note.crop) : undefined;
  const alt = typeof note.text === "string" ? note.text.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  const video = typeof note.video === "string" && BLOB.test(note.video) ? note.video : undefined;
  const rotate = canvasNoteRotation(note.rotation);
  return { ...extrasOf(note), kind: "image", x: whole(note.x as number), y: whole(note.y as number), w: Math.max(1, whole(note.w as number)), h: Math.max(1, whole(note.h as number)), src: note.src,
    ...(video ? { video } : {}), ...(alt ? { alt } : {}), ...(canonical ? { css: canonical } : {}), ...(crop ? { crop } : {}), ...flipsOf(note), ...page, ...(rotate ? { rotate } : {}) };
}
/** A note in its canonical on-disk form: only the keys its kind uses, defaults left out, integers where the file format has integers. Other keys ride along. */
export function encodeCanvasFileNote(note: Json, options: { omitPage?: string } = {}): Json {
  const page = typeof note.page === "string" && note.page !== options.omitPage ? { page: note.page } : {};
  switch (note.type) {
    case "title": case "text": return encodeTextNote(note, true, page);
    case "rect": return encodeRectLike(note, "rect", page);
    case "ellipse": return encodeRectLike(note, "oval", page);
    case "line": case "arrow": return encodeLine(note, page);
    case "pen": return encodePen(note, page);
    case "image": return encodeImage(note, page);
    default: return encodeTextNote(note, false, page);
  }
}

function canonicalGuide(guide: unknown): Json | undefined {
  if (!isObject(guide) || !["grid", "columns", "rows"].includes(guide.kind as string)) return undefined;
  const out: Json = { kind: guide.kind };
  for (const key of ["size", "gutter", "margin", "offset"]) if (finite(guide[key])) out[key] = decimals(guide[key] as number);
  if (guide.kind !== "grid") {
    if (["stretch", "start", "center", "end"].includes(guide.align as string)) out.align = guide.align;
    if (guide.count === "auto") out.count = "auto"; else if (finite(guide.count)) out.count = Math.max(1, whole(guide.count));
  } else delete out.gutter, delete out.margin, delete out.offset;
  if (typeof guide.color === "string" && guide.color.trim()) out.color = guide.color.trim();
  if (guide.hidden === true) out.hidden = true;
  return out;
}
function canonicalRadius(value: unknown): number | number[] | undefined {
  const one = (entry: unknown) => finite(entry) ? clamp(decimals(entry), 0, 4000) : undefined;
  if (Array.isArray(value)) {
    const corners = value.map(one);
    if (corners.length !== 4 || corners.some((corner) => corner === undefined)) return undefined;
    const [a, b, c, d] = corners as number[];
    return a === b && b === c && c === d ? a! > 0 ? a : undefined : corners as number[];
  }
  const radius = one(value);
  return radius && radius > 0 ? radius : undefined;
}
/** A board's entry in its canonical on-disk form: geometry in whole pixels, only meaningful flags, other keys kept. */
export function encodeCanvasFileBoard(board: Json, options: { omitPage?: string } = {}): Json {
  const out: Json = {};
  for (const [key, value] of Object.entries(board)) if (value !== undefined) out[key] = value;
  for (const key of ["x", "y", "w", "h"]) if (finite(out[key])) out[key] = whole(out[key] as number);
  const title = typeof board.title === "string" ? board.title.replace(/[\u0000-\u001f\u007f]/g, "").trim() : "";
  if (title) out.title = title; else delete out.title;
  if (board.expand !== "fill" && board.expand !== "scroll") delete out.expand;
  if (board.print !== "flow") delete out.print;
  if (board.paper !== "letter" && board.paper !== "a4") delete out.paper;
  for (const key of ["is_interactive", "frameless", "locked", "hidden"]) if (board[key] !== true) delete out[key];
  if (typeof board.page !== "string" || board.page === options.omitPage) delete out.page;
  const radius = canonicalRadius(board.radius);
  if (radius === undefined) delete out.radius; else out.radius = radius;
  const guides = Array.isArray(board.guides) ? board.guides.flatMap((guide) => { const clean = canonicalGuide(guide); return clean ? [clean] : []; }) : [];
  if (guides.length) out.guides = guides; else delete out.guides;
  if (finite(board.rotation) && decimals(board.rotation) !== 0) out.rotation = decimals(board.rotation); else delete out.rotation;
  return out;
}

export interface CanvasFileEncodeOptions {
  /** Entries `canvasFileUnloadedNotes` found in the file being replaced. */
  unloadedNotes?: Json;
  /** The manifest being replaced: a canvas keeps the `createdOnFiles` mark it already has. */
  previous?: Json;
  now?: () => Date;
}
/** The whole manifest in its canonical on-disk form, ready for `serializeCanvasFile`. */
export function encodeCanvasFileManifest(manifest: Json, options: CanvasFileEncodeOptions = {}): Json {
  const out: Json = {};
  for (const [key, value] of Object.entries(manifest)) if (value !== undefined) out[key] = value;
  out.v = 3;
  out.title = typeof manifest.title === "string" ? manifest.title : "";
  const pages = (Array.isArray(manifest.pages) ? manifest.pages : []).filter(isObject).map((page) => ({ ...page, id: page.id, name: page.name }));
  // A lone untouched default page is how the file spells "no pages"; items on it carry no page key.
  const onlyDefault = pages.length === 1 && pages[0]!.id === "page-1" && pages[0]!.name === "Page 1";
  const omitPage = onlyDefault ? "page-1" : pages.length ? undefined : "page-1";
  out.pages = onlyDefault ? [] : pages;
  const launch = manifest.launch;
  const { page: launchPage, file: launchFile, ...launchRest } = isObject(launch) ? launch : {} as Json;
  out.launch = isObject(launch) && launch.view === "canvas" ? { ...launchRest, view: "canvas", ...(typeof launchPage === "string" && pages.length > 1 && pages.some((page) => page.id === launchPage) ? { page: launchPage } : {}) }
    : isObject(launch) && launch.view === "focused" && typeof launchFile === "string" && isObject(manifest.boards) && Object.prototype.hasOwnProperty.call(manifest.boards, launchFile) ? { ...launchRest, view: "focused", file: launchFile } : {};
  out.boards = Object.fromEntries(Object.entries(isObject(manifest.boards) ? manifest.boards : {}).map(([file, board]) => [file, encodeCanvasFileBoard(isObject(board) ? board : {}, { omitPage })]));
  out.order = Array.isArray(manifest.order) ? manifest.order : [];
  const notes: Json = { ...options.unloadedNotes };
  for (const [id, note] of Object.entries(isObject(manifest.notes) ? manifest.notes : {})) if (isObject(note)) notes[id] = encodeCanvasFileNote(note, { omitPage });
  out.notes = notes;
  if (!Array.isArray(manifest.designSystems)) out.designSystems = isObject(manifest.designSystems) ? Object.values(manifest.designSystems) : [];
  if (!isObject(manifest.attachments)) out.attachments = {};
  if (!isObject(manifest.createdOnFiles) && !isObject(manifest.convertedFrom)) {
    const kept = options.previous?.createdOnFiles, converted = options.previous?.convertedFrom;
    if (isObject(converted)) out.convertedFrom = converted;
    else out.createdOnFiles = isObject(kept) ? kept : { v: 1, at: (options.now?.() ?? new Date()).toISOString().replace(/\.\d{3}Z$/, "Z") };
  }
  return out;
}
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (!isObject(value)) return value;
  const out: Json = {};
  for (const key of Object.keys(value).sort()) if (value[key] !== undefined) out[key] = sortedKeys(value[key]);
  return out;
}
/** The file layout: keys in code-unit order at every level (`v` first at the top), two-space indent, trailing newline. */
export function serializeCanvasFile(manifest: Json): string {
  const sorted = sortedKeys(manifest) as Json;
  const { v, ...rest } = sorted;
  return `${JSON.stringify(v === undefined ? rest : { v, ...rest }, null, 2)}\n`;
}
