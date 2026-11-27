/** Source-aware edits: patch only the selected HTML ranges, never serialize the entire page. */
export interface DesignElementNode {
  id: string; tagName: string; label: string; text: string;
  children: DesignElementNode[];
  styles: Record<string, string>; attributes: Record<string, string>;
  hidden: boolean; editable: boolean; textEditable: boolean; reason?: string;
}
export interface DesignElementPatch { styles?: Record<string, string | null>; attributes?: Record<string, string | null>; text?: string }
interface SourceNode {
  id: string; tag: string; start: number; openEnd: number; closeStart: number; end: number;
  children: SourceNode[]; attributes: Record<string, string>; parent?: SourceNode;
}
interface SourceModel { source: string; start: number; end: number; nodes: SourceNode[]; all: SourceNode[]; document: Document; elements: Map<string, Element> }
const ID = "data-spark-node";
const LEGACY_ID = "data-vv-node";
function persistedNodeId(attributes: Record<string, string>): string | undefined { return attributes[ID] || attributes[LEGACY_ID]; }
const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const nonVisual = new Set(["helmet", "style", "script", "link", "meta", "title"]);
function escapeAttribute(value: string): string { return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }
function escapeText(value: string): string { return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
function templateRange(source: string): { start: number; end: number } {
  const open = /<x-dc\b[^>]*>/i.exec(source);
  const close = source.toLowerCase().lastIndexOf("</x-dc>");
  if (!open || close < open.index + open[0].length) throw new Error("这个画板没有可编辑的 x-dc 模板，请让 Agent 转换为设计页面。");
  return { start: open.index + open[0].length, end: close };
}
function tagEnd(source: string, start: number): number {
  let quote = "";
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (quote) { if (char === quote) quote = ""; }
    else if (char === '"' || char === "'") quote = char;
    else if (char === ">") return i + 1;
  }
  throw new Error("页面标签未闭合，请先修复源文件。");
}
function attributes(raw: string, document: Document): Record<string, string> {
  const holder = document.createElement("template");
  holder.innerHTML = raw;
  const element = holder.content.firstElementChild;
  return element ? Object.fromEntries(Array.from(element.attributes).map((attribute) => [attribute.name, attribute.value])) : {};
}
function readModel(source: string): SourceModel {
  const range = templateRange(source);
  const document = new DOMParser().parseFromString("<!doctype html><html><body></body></html>", "text/html");
  const roots: SourceNode[] = [], all: SourceNode[] = [], stack: SourceNode[] = [];
  const used = new Set<string>();
  let cursor = range.start, serial = 0;
  // Pre-register explicit identities so synthetic ones never collide with a later sibling.
  for (const match of source.slice(range.start, range.end).matchAll(/\bdata-(?:spark|vv)-node\s*=\s*(["'])(.*?)\1/gi)) used.add(match[2]!);
  const assigned = new Set<string>();
  while (cursor < range.end) {
    const start = source.indexOf("<", cursor);
    if (start < 0 || start >= range.end) break;
    if (source.startsWith("<!--", start)) { const end = source.indexOf("-->", start + 4); if (end < 0) throw new Error("页面注释未闭合。"); cursor = end + 3; continue; }
    if (/^<!|^<\?/.test(source.slice(start, start + 2))) { cursor = tagEnd(source, start); continue; }
    const match = /^<(\/?)\s*([A-Za-z][\w:-]*)/.exec(source.slice(start));
    if (!match) { cursor = start + 1; continue; }
    const end = tagEnd(source, start), tag = match[2]!.toLowerCase();
    if (match[1]) {
      const current = stack.pop();
      if (!current || current.tag !== tag) throw new Error("页面标签嵌套不完整，暂不能直接编辑；请让 Agent 修复。");
      current.closeStart = start; current.end = end; cursor = end; continue;
    }
    const raw = source.slice(start, end);
    const attrs = attributes(raw, document);
    let id = persistedNodeId(attrs);
    if (!id || assigned.has(id)) { do { id = `spark-n${serial++}`; } while (used.has(id)); }
    assigned.add(id); used.add(id);
    const parent = stack[stack.length - 1];
    const node: SourceNode = { id, tag, start, openEnd: end, closeStart: end, end, attributes: attrs, children: [], ...(parent ? { parent } : {}) };
    (parent ? parent.children : roots).push(node); all.push(node);
    if (voidTags.has(tag) || /\/\s*>$/.test(raw)) { cursor = end; continue; }
    if (tag === "style" || tag === "script" || tag === "textarea" || tag === "title") {
      const closing = new RegExp(`</${tag}\\s*>`, "gi"); closing.lastIndex = end;
      const found = closing.exec(source);
      if (!found || found.index > range.end) throw new Error("页面文本区域未闭合。");
      node.closeStart = found.index; node.end = found.index + found[0].length; cursor = node.end; continue;
    }
    stack.push(node); cursor = end;
  }
  if (stack.length) throw new Error("页面标签未闭合，暂不能直接编辑。");
  const holder = document.createElement("template");
  holder.innerHTML = source.slice(range.start, range.end);
  const elements = Array.from(holder.content.querySelectorAll("*"));
  if (elements.length !== all.length || elements.some((element, index) => element.tagName.toLowerCase() !== all[index]!.tag)) throw new Error("浏览器重排了这个页面的标签结构，请先修复源文件后再直接编辑。");
  return { source, ...range, nodes: roots, all, document, elements: new Map(all.map((node, index) => [node.id, elements[index]!])) };
}
function replaceAttribute(tag: string, name: string, value: string | null): string {
  const ranges = openingAttributes(tag).filter((attribute) => attribute.name.toLowerCase() === name.toLowerCase());
  if (ranges.length) {
    let result = tag;
    for (let index = ranges.length - 1; index >= 0; index--) {
      const range = ranges[index]!;
      const replacement = value === null || index > 0 ? "" : `${tag.slice(range.start, range.nameStart) || " "}${name}="${escapeAttribute(value)}"`;
      result = result.slice(0, range.start) + replacement + result.slice(range.end);
    }
    return result;
  }
  return value === null ? tag : tag.replace(/\/?>(\s*)$/, (ending) => ` ${name}="${escapeAttribute(value)}"${ending}`);
}
/** IDs are persisted once during the first edit; unchanged source including scripts stays byte-for-byte intact. */
export function ensureDesignNodeIds(source: string): string {
  const model = readModel(source);
  let result = source;
  // Existing identities remain in their authored namespace; new identities use Spark.
  for (const node of [...model.all].reverse()) if (persistedNodeId(node.attributes) !== node.id) result = result.slice(0, node.start) + replaceAttribute(result.slice(node.start, node.openEnd), ID, node.id) + result.slice(node.openEnd);
  return result;
}
export function parseDesignStyles(style: string): Record<string, string> {
  const result: Record<string, string> = {};
  let start = 0, quote = "", depth = 0;
  for (let i = 0; i <= style.length; i++) {
    const char = style[i];
    if (quote) { if (char === quote && style[i - 1] !== "\\") quote = ""; }
    else if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth--;
    if ((char === ";" && !quote && depth === 0) || i === style.length) {
      const declaration = style.slice(start, i), colon = declaration.indexOf(":");
      if (colon > 0) result[declaration.slice(0, colon).trim().toLowerCase()] = declaration.slice(colon + 1).trim();
      start = i + 1;
    }
  }
  return result;
}
function editable(node: SourceNode): boolean { return !nonVisual.has(node.tag) && node.tag !== "sc-for" && node.tag !== "sc-if"; }
function toLayer(model: SourceModel, node: SourceNode): DesignElementNode {
  const element = model.elements.get(node.id)!;
  const styles = parseDesignStyles(node.attributes.style ?? "");
  const text = element.textContent ?? "";
  const isEditable = editable(node);
  const textEditable = isEditable && !voidTags.has(node.tag) && !["dc-import", "x-import", "svg"].includes(node.tag) && !text.includes("{{") && !node.children.some((child) => !["span", "b", "strong", "em", "i", "u", "s", "br", "a", "small"].includes(child.tag));
  return { id: node.id, tagName: node.tag, label: node.attributes["aria-label"] || node.attributes.alt || node.attributes["data-name"] || text.replace(/\s+/g, " ").trim().slice(0, 60) || node.tag, text, styles, attributes: node.attributes, children: node.children.filter((child) => !nonVisual.has(child.tag)).map((child) => toLayer(model, child)), hidden: styles.display === "none" || Object.prototype.hasOwnProperty.call(node.attributes, "hidden"), editable: isEditable, textEditable, ...(!isEditable ? { reason: "此节点由模板逻辑管理，请让 Agent 修改。" } : {}) };
}
export function getDesignLayers(source: string): DesignElementNode[] {
  try { const model = readModel(source); return model.nodes.filter((node) => !nonVisual.has(node.tag)).map((node) => toLayer(model, node)); }
  catch { return []; }
}
export function getDesignElement(source: string, id: string): DesignElementNode | undefined {
  const model = readModel(source), node = model.all.find((item) => item.id === id);
  return node ? toLayer(model, node) : undefined;
}
export interface DesignElementAddress {
  /** Its position among all the template's elements in document order, from 0. */
  tid: number;
  /** The same element by child position: its top-level ancestor's index, then each child index below it. */
  path: number[];
  kind: "text" | "image" | "shape" | "line" | "other";
  /** An image's alt, else the element's text as the template writes it (a hole stays `{{title}}`). */
  label?: string;
  /** Present when the file already carries the element's `data-spark-node` id. */
  node?: string;
}
const inlineTags = new Set(["span", "b", "strong", "em", "i", "u", "s", "br", "a", "small"]);
/** Where an element sits in its template, by position, so an agent can find it by counting. */
export function getDesignElementAddress(source: string, id: string): DesignElementAddress | undefined {
  try {
    const model = readModel(source), node = model.all.find(item => item.id === id);
    if (!node) return undefined;
    const path: number[] = [];
    for (let current: SourceNode | undefined = node; current; current = current.parent) path.unshift((current.parent ? current.parent.children : model.nodes).indexOf(current));
    const tag = node.tag, alt = (node.attributes.alt ?? "").trim();
    // Style and script text is code, not words.
    const words = nonVisual.has(tag) ? "" : (model.elements.get(id)?.textContent ?? "").replace(/\s+/g, " ").trim(), writing = !!words && node.children.every(child => inlineTags.has(child.tag));
    const kind = tag === "img" ? "image" : tag === "line" || tag === "polyline" ? "line" : /^(?:rect|circle|ellipse|polygon|path|svg)$/.test(tag) ? "shape" : writing ? "text" : /^(?:div|section|article|aside|main|header|footer|nav|figure|ul|ol|li|table)$/.test(tag) ? "shape" : "other";
    const label = tag === "img" ? alt : words;
    return { tid: model.all.indexOf(node), path, kind, ...(label ? { label } : {}), ...(persistedNodeId(node.attributes) === id ? { node: id } : {}) };
  } catch { return undefined; }
}
/** Locate a runtime selection without adding IDs or changing the authored document. */
export function getDesignElementContext(source: string, id: string): string {
  const model = readModel(source), node = model.all.find(item => item.id === id);
  if (!node) return "";
  const line = source.slice(0, node.start).split("\n").length;
  const markup = source.slice(node.start, Math.min(node.end, node.start + 2400));
  return `Source line: ${line}\n${persistedNodeId(node.attributes) ? `Persisted node: ${id}` : `Transient preview node: ${id} (not written to source; locate using the snippet and line)`}\nSelected HTML snapshot:\n\`\`\`html\n${markup}${node.end > node.start + 2400 ? "\n<!-- snapshot truncated -->" : ""}\n\`\`\``;
}
function nodeFor(model: SourceModel, id: string): SourceNode {
  const node = model.all.find((item) => item.id === id);
  if (!node || !editable(node)) throw new Error("选中的元素已变化或不能直接编辑，请重新选择。");
  return node;
}
export function updateDesignElement(source: string, id: string, patch: DesignElementPatch): string {
  const stable = ensureDesignNodeIds(source), model = readModel(stable), node = nodeFor(model, id);
  let opening = stable.slice(node.start, node.openEnd);
  if (patch.styles) {
    const styles = parseDesignStyles(node.attributes.style ?? "");
    for (const [key, value] of Object.entries(patch.styles)) {
      if (!/^(?:--)?[a-z][a-z0-9-]*$/i.test(key)) throw new Error("样式属性名称无效。");
      if (value === null || value === "") delete styles[key]; else styles[key] = value;
    }
    opening = replaceAttribute(opening, "style", Object.entries(styles).map(([key, value]) => `${key}: ${value}`).join("; "));
  }
  for (const [key, value] of Object.entries(patch.attributes ?? {})) {
    if (!/^[a-z_:][a-z0-9_.:-]*$/i.test(key) || [ID, LEGACY_ID].includes(key.toLowerCase())) throw new Error("属性名称无效。");
    opening = replaceAttribute(opening, key, value);
  }
  if (patch.text !== undefined) {
    if (!toLayer(model, node).textEditable) throw new Error("这个元素包含动态内容或独立子元素，请让 Agent 修改文案。");
    return stable.slice(0, node.start) + opening + escapeText(patch.text) + stable.slice(node.closeStart);
  }
  return stable.slice(0, node.start) + opening + stable.slice(node.openEnd);
}
export function removeDesignElement(source: string, id: string): string {
  const stable = ensureDesignNodeIds(source), model = readModel(stable), node = nodeFor(model, id);
  return stable.slice(0, node.start) + stable.slice(node.end);
}
/** Locate actual attributes, excluding lookalike names inside quoted values. */
function openingAttributes(opening: string): { start: number; end: number; nameStart: number; name: string }[] {
  let cursor = /^<\s*[\w:-]+/.exec(opening)?.[0].length ?? opening.length;
  const attributes: { start: number; end: number; nameStart: number; name: string }[] = [];
  while (cursor < opening.length) {
    const start = cursor;
    while (/\s/.test(opening[cursor] ?? "")) cursor++;
    if (!opening[cursor] || opening[cursor] === ">" || opening[cursor] === "/") break;
    const nameStart = cursor;
    while (cursor < opening.length && !/[\s=/>]/.test(opening[cursor]!)) cursor++;
    const name = opening.slice(nameStart, cursor);
    let attributeEnd = cursor;
    while (/\s/.test(opening[cursor] ?? "")) cursor++;
    if (opening[cursor] === "=") {
      cursor++;
      while (/\s/.test(opening[cursor] ?? "")) cursor++;
      const quote = opening[cursor];
      if (quote === '"' || quote === "'") {
        cursor++;
        while (cursor < opening.length && opening[cursor] !== quote) cursor++;
        if (cursor < opening.length) cursor++;
      } else while (cursor < opening.length && !/[\s>]/.test(opening[cursor]!)) cursor++;
      attributeEnd = cursor;
    }
    attributes.push({ start, end: attributeEnd, nameStart, name });
    // A malformed token must not trap the source scanner.
    if (cursor === start) cursor++;
  }
  return attributes;
}
function copyNodeMarkup(source: string, model: SourceModel, node: SourceNode): string {
  let markup = source.slice(node.start, node.end);
  for (const child of [...model.all].reverse()) {
    if (child.start < node.start || child.end > node.end) continue;
    const start = child.start - node.start, end = child.openEnd - node.start;
    markup = markup.slice(0, start) + replaceAttribute(replaceAttribute(markup.slice(start, end), ID, null), LEGACY_ID, null) + markup.slice(end);
  }
  return markup;
}
/** A clipboard carries one authored element, not its transient editor identities. */
export function copyDesignElement(source: string, id: string): string {
  const model = readModel(source), node = nodeFor(model, id);
  return copyNodeMarkup(source, model, node);
}
/** Insert a clipboard element while preserving target IDs and all bytes outside edited tags. */
export function pasteDesignElement(source: string, markup: string, targetId?: string, position: "before" | "after" | "inside" = "inside"): string {
  const wrapped = `<x-dc>${markup}</x-dc>`, clipboard = readModel(wrapped), copied = clipboard.nodes[0];
  if (!copied || clipboard.nodes.length !== 1 || !editable(copied) || wrapped.slice(clipboard.start, copied.start).trim() || wrapped.slice(copied.end, clipboard.end).trim()) throw new Error("剪贴板需要包含一个完整的设计元素。");
  const clean = copyNodeMarkup(wrapped, clipboard, copied);
  const stable = ensureDesignNodeIds(source), model = readModel(stable), target = targetId ? nodeFor(model, targetId) : undefined;
  if (!target && position !== "inside") throw new Error("请先选择粘贴位置。");
  if (target && position === "inside" && (voidTags.has(target.tag) || ["dc-import", "x-import", "textarea"].includes(target.tag) || target.closeStart === target.openEnd && /\/\s*>$/.test(stable.slice(target.start, target.openEnd)))) throw new Error("这个元素不能容纳子元素。");
  const at = !target ? model.end : position === "before" ? target.start : position === "after" ? target.end : target.closeStart;
  const result = ensureDesignNodeIds(stable.slice(0, at) + clean + stable.slice(at));
  const parsed = readModel(result);
  // HTML may keep the same tag order while moving nested buttons, links, or forms.
  // Such a paste would lose its requested parent even though node counts still match.
  for (const node of parsed.all) {
    const actualParent = parsed.elements.get(node.id)?.parentElement ?? null;
    const expectedParent = node.parent ? parsed.elements.get(node.parent.id) ?? null : null;
    if (actualParent !== expectedParent) throw new Error("这个位置不能保留粘贴元素的结构，请选择另一个容器。");
  }
  return result;
}
export function duplicateDesignElement(source: string, id: string): string {
  return pasteDesignElement(source, copyDesignElement(source, id), id, "after");
}
export function moveDesignElement(source: string, id: string, targetId: string, position: "before" | "after" | "inside"): string {
  const stable = ensureDesignNodeIds(source), model = readModel(stable), node = nodeFor(model, id), target = nodeFor(model, targetId);
  if (target.start >= node.start && target.end <= node.end) throw new Error("不能把元素移入自身或子元素。");
  if (position === "inside" && (voidTags.has(target.tag) || ["dc-import", "x-import"].includes(target.tag))) throw new Error("这个元素不能容纳子元素。");
  const at = position === "before" ? target.start : position === "after" ? target.end : target.closeStart;
  const fragment = stable.slice(node.start, node.end), without = stable.slice(0, node.start) + stable.slice(node.end), offset = at > node.start ? at - (node.end - node.start) : at;
  return without.slice(0, offset) + fragment + without.slice(offset);
}
export function insertDesignElement(source: string, markup: string, targetId?: string): string {
  const stable = ensureDesignNodeIds(source), model = readModel(stable), target = targetId ? nodeFor(model, targetId) : undefined;
  if (target && (voidTags.has(target.tag) || ["dc-import", "x-import"].includes(target.tag))) throw new Error("这个元素不能容纳子元素。");
  const at = target?.closeStart ?? model.end;
  return ensureDesignNodeIds(stable.slice(0, at) + markup + stable.slice(at));
}
/** The file a new artboard starts as: a fluid stage that fills the frame. */
export function createDesignSource(): string {
  return `<!doctype html>\n<html>\n<head><meta charset="utf-8"><script src="./support.js"></script></head>\n<body>\n<x-dc>\n  <helmet>\n    <style>\n      html, body { margin: 0; height: 100%; }\n      body { background: #ffffff; }\n    </style>\n  </helmet>\n  <section class="stage" style="width:100%;height:100vh"></section>\n</x-dc>\n</body>\n</html>\n`;
}
/** `Artboard.dc.html`, then `Artboard2.dc.html`, `Artboard3.dc.html`…: the first name nothing in the canvas uses. */
export function nextDesignArtboardFile(taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let number = 1; ; number++) { const file = `Artboard${number === 1 ? "" : number}.dc.html`; if (!used.has(file)) return file; }
}
