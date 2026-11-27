/** A board's tweaks: its `data-props` declares them,
 * values change only in the editing session, and "Save as defaults" writes them
 * back into the board file. Nothing about tweaks is stored in canvas.json. */
export const DESIGN_TWEAK_EDITORS = ["text", "color", "int", "float", "range", "boolean", "enum"] as const;
export type DesignTweakEditor = typeof DESIGN_TWEAK_EDITORS[number];
export interface DesignTweakMeta {
  editor?: string | null; default?: unknown; min?: number; max?: number; step?: number; unit?: string;
  options?: unknown[]; section?: string; label?: string; [key: string]: unknown;
}
interface DataProps { meta: Record<string, unknown>; start: number; end: number; quote: "'" | '"' }

// A start tag whose quoted attribute values may contain ">".
const scriptTag = /<script\b(?:\s+[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*\s*\/?>/gi;
const attributePattern = /\s+([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g;
const decode = (value: string) => value.replace(/&(#x[0-9a-f]+|#\d+|quot|apos|lt|gt|amp);/gi, (whole, entity: string) => {
  const name = entity.toLowerCase();
  if (name === "quot") return '"';
  if (name === "apos") return "'";
  if (name === "lt") return "<";
  if (name === "gt") return ">";
  if (name === "amp") return "&";
  const code = name.startsWith("#x") ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
  return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
});

/** The `data-props` of the board's logic script, `script[data-dc-script]`, as both runtimes read it. */
function findDataProps(source: string): DataProps | undefined {
  for (const tag of source.matchAll(scriptTag)) {
    let logic = false, found: { raw: string; at: number; quote: "'" | '"' } | undefined;
    for (const attribute of tag[0].slice("<script".length).matchAll(attributePattern)) {
      const name = attribute[1]!.toLowerCase();
      if (name === "data-dc-script") logic = true;
      if (name === "data-props" && !found && (attribute[2] !== undefined || attribute[3] !== undefined)) {
        const quote = attribute[2] !== undefined ? '"' : "'", raw = attribute[2] ?? attribute[3]!;
        found = { raw, quote, at: tag.index! + "<script".length + attribute.index! + attribute[0].indexOf(quote) + 1 };
      }
    }
    if (!logic) continue;
    if (!found) return undefined;
    try {
      const meta = JSON.parse(decode(found.raw)) as unknown;
      if (!meta || typeof meta !== "object" || Array.isArray(meta)) return undefined;
      return { meta: meta as Record<string, unknown>, start: found.at, end: found.at + found.raw.length, quote: found.quote };
    } catch { return undefined; }
  }
  return undefined;
}
/** The board's whole `data-props` object, `$preview` included, or undefined when it has none that parses. */
export function readDesignDataProps(source: string): Record<string, unknown> | undefined { return findDataProps(source)?.meta; }

export function isDesignTweakEditor(editor: unknown): editor is DesignTweakEditor {
  return typeof editor === "string" && (DESIGN_TWEAK_EDITORS as readonly string[]).includes(editor);
}

// The editor resolves every visible board's props on each render; parse each source once.
// ponytail: whole-cache reset at 512 sources, an LRU if canvases outgrow that.
const tweakCache = new Map<string, [string, DesignTweakMeta][]>();

/** The controls the Tweaks panel shows, in declaration order. `$`-prefixed keys such as `$preview` are not props. */
export function readDesignTweaks(source: string): [string, DesignTweakMeta][] {
  const cached = tweakCache.get(source);
  if (cached) return cached;
  const found = findDataProps(source);
  const tweaks = found ? Object.entries(found.meta).filter((entry): entry is [string, DesignTweakMeta] => {
    const [name, meta] = entry;
    return !name.startsWith("$") && !!meta && typeof meta === "object" && !Array.isArray(meta) && isDesignTweakEditor((meta as DesignTweakMeta).editor);
  }) : [];
  if (tweakCache.size >= 512) tweakCache.clear();
  tweakCache.set(source, tweaks);
  return tweaks;
}

const defaultsCache = new Map<string, [string, unknown][]>();
/** Every declared default, whatever its editor: the root component reads all of them as its props. Keys such as `$preview` are not props. */
function readDeclaredDefaults(source: string): [string, unknown][] {
  const cached = defaultsCache.get(source);
  if (cached) return cached;
  const found = findDataProps(source);
  const defaults = found ? Object.entries(found.meta).flatMap(([name, meta]): [string, unknown][] => !name.startsWith("$") && !!meta && typeof meta === "object" && !Array.isArray(meta) && (meta as DesignTweakMeta).default !== undefined ? [[name, (meta as DesignTweakMeta).default]] : []) : [];
  if (defaultsCache.size >= 512) defaultsCache.clear();
  defaultsCache.set(source, defaults);
  return defaults;
}

/** Props a board renders with: every declared default (the Tweaks panel lists only the editors it can show), then values left in canvas.json by older Spark builds, then this session's values. */
export function designBoardProps(source: string, legacy?: Record<string, unknown>, session?: Record<string, unknown>): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [name, value] of readDeclaredDefaults(source)) props[name] = value;
  // Nothing to add: hand back the authored object itself, so frames see the same props.
  if (!Object.keys(props).length && !(session && Object.keys(session).length)) return legacy ?? props;
  return { ...props, ...legacy, ...session };
}

/** Values that differ from the board file: this session's, plus declared ones an older build kept in canvas.json. */
export function unsavedDesignTweaks(source: string, legacy?: Record<string, unknown>, session?: Record<string, unknown>): Record<string, unknown> {
  const declared = new Set(readDesignTweaks(source).map(([name]) => name));
  const values: Record<string, unknown> = {};
  for (const [name, value] of Object.entries({ ...legacy, ...session })) if (declared.has(name) && value !== undefined) values[name] = value;
  return values;
}

/** canvas.json props left once the declared tweaks live in the board file. */
export function remainingDesignBoardProps(source: string, legacy?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!legacy) return undefined;
  const declared = new Set(readDesignTweaks(source).map(([name]) => name));
  if (!Object.keys(legacy).some((name) => declared.has(name))) return legacy;
  const rest = Object.fromEntries(Object.entries(legacy).filter(([name]) => !declared.has(name)));
  return Object.keys(rest).length ? rest : undefined;
}

/** Rewrite the declared defaults of `values`' props, leaving the rest of the file byte for byte. */
export function writeDesignTweakDefaults(source: string, values: Record<string, unknown>): string | undefined {
  const found = findDataProps(source);
  if (!found) return undefined;
  const declared = new Set(readDesignTweaks(source).map(([name]) => name));
  const meta: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(found.meta)) {
    meta[name] = declared.has(name) && Object.prototype.hasOwnProperty.call(values, name) && values[name] !== undefined ? { ...value as DesignTweakMeta, default: values[name] } : value;
  }
  const json = JSON.stringify(meta).replace(/&/g, "&amp;");
  const encoded = found.quote === "'" ? json.replace(/'/g, "&#39;") : json.replace(/"/g, "&quot;");
  return source.slice(0, found.start) + encoded + source.slice(found.end);
}
