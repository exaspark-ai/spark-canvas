import { ensureDesignNodeIds } from "./designDocument";
import { createDesignElementDragToolkit, type DesignDragElement, type DesignDragDrop, type DesignDragGuide } from "../core/designElementDrag";
import { DESIGN_MEDIA_DRAG_TYPE, designMediaTargetAction, getDesignLocalMediaReferences, getDesignMediaReferences } from "./designMedia";
import type { DesignMediaBlobResource } from "../core/designMediaResourcePool";
import { isDesignFontDataUrl } from "../core/designFontData";
import { resolveDesignNavigation } from "../core/designNavigation";
import { createDesignRuntimeToolkit, type DesignRuntimeToolkit } from "../core/designRuntimeToolkit";
import { designLocalAssetMediaType, resolveDesignLocalAsset } from "../core/designLocalAsset";
import { designEmbeddedAssets, designLocalAssetPaths } from "../core/designExportAssets";

export interface DesignFrameOptions {
  channel: string;
  editToken: string;
  boardId: string;
  editing: boolean;
  snapToObjects?: boolean;
  files?: Record<string, string>;
  props?: Record<string, unknown>;
  assetBaseUrl?: string;
  /** Verified bytes for portable exports; never persisted back into the design sources. */
  embeddedMedia?: Record<string, string>;
  /** `assets/…` files embedded as data URIs for portable exports, keyed by their path under the design directory. */
  embeddedAssets?: Record<string, string>;
  vendorScripts?: string[];
  designSystemCss?: string;
  /** Preview-only override; authored props and source remain unchanged. */
  previewTheme?: "light" | "dark";
  standalone?: boolean;
  scrollAnchors?: boolean;
  background?: string;
  scale?: number;
}
export interface DesignFrameRect { x: number; y: number; w: number; h: number }
export type DesignFrameMessage = {
  channel: string; boardId: string; editToken: string;
  type: "spark:design-select" | "spark:design-hover" | "spark:design-text" | "spark:design-ready" | "spark:design-error" | "spark:design-navigate" | "spark:design-anchor" | "spark:design-wheel" | "spark:design-key" | "spark:design-move" | "spark:design-gesture" | "spark:design-media-target" | "spark:design-media-drop" | "spark:design-errors" | "spark:design-measure";
  nodeId?: string; tagName?: string; text?: string;
  assetId?: string;
  styles?: Record<string, string>; stylePatch?: Record<string, string | null>; active?: boolean; targetId?: string; position?: "before" | "after"; attributes?: Record<string, string>;
  authoredStyles?: Record<string, string>; sizingStyles?: Record<string, string>; parentStyles?: Record<string, string>; childCount?: number; hasText?: boolean; isRoot?: boolean;
  rect?: DesignFrameRect; editable?: boolean; textEditable?: boolean;
  error?: string; message?: string; href?: string; file?: string; url?: string; fragment?: string;
  /** The artboard's render errors, as the runtime lists them: at most ten messages of at most 300 characters. */
  errors?: string[];
  /** A `measure` reply: the document height at the frame width, and where its painted content ends. */
  token?: string; height?: number; content?: number; settled?: boolean;
  deltaX?: number; deltaY?: number; clientX?: number; clientY?: number;
  ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean;
  key?: string; code?: string; eventType?: "keydown" | "keyup";
};
export interface DesignFrameCommand {
  type: "spark:design-command"; channel: string; boardId: string;
  command: "select" | "mode" | "props" | "theme" | "print" | "clear-selection" | "preview-style" | "preview-end" | "media-resource" | "font-resource" | "anchor" | "measure";
  previewTheme?: "light" | "dark";
  designSystemCss?: string;
  fragment?: string;
  /** Echoed by the `measure` reply so the editor can match it to its request. */
  token?: string;
  nodeId?: string; editing?: boolean; snapToObjects?: boolean; props?: Record<string, unknown>; scale?: number; styles?: Record<string,string|null>;
  resource?: DesignMediaBlobResource;
  font?: { family: string; weight: string; style: string; unicodeRange: string; blob: Blob };
}
export function decodeDesignFrameMessage(event: MessageEvent, frameWindow: Window | null, channel: string, boardId: string, editToken: string): DesignFrameMessage | undefined {
  if (!frameWindow || event.source !== frameWindow || !event.data || typeof event.data !== "object") return undefined;
  const message = event.data as Record<string, unknown>;
  if (message.channel !== channel || message.boardId !== boardId || message.editToken !== editToken || typeof message.type !== "string" || !["spark:design-select", "spark:design-hover", "spark:design-text", "spark:design-ready", "spark:design-error", "spark:design-navigate", "spark:design-anchor", "spark:design-wheel", "spark:design-key", "spark:design-move", "spark:design-gesture", "spark:design-media-target", "spark:design-media-drop", "spark:design-errors", "spark:design-measure"].includes(message.type)) return undefined;
  if (["nodeId", "tagName", "text", "error", "message", "href", "file", "url", "fragment", "key", "code", "eventType", "targetId", "assetId", "token"].some((key) => message[key] !== undefined && typeof message[key] !== "string")) return undefined;
  if (["deltaX", "deltaY", "clientX", "clientY", "childCount", "height", "content"].some((key) => message[key] !== undefined && (typeof message[key] !== "number" || !Number.isFinite(message[key])))) return undefined;
  if (["ctrlKey", "metaKey", "shiftKey", "altKey", "editable", "textEditable", "hasText", "isRoot", "active", "settled"].some((key) => message[key] !== undefined && typeof message[key] !== "boolean")) return undefined;
  if (message.eventType !== undefined && message.eventType !== "keydown" && message.eventType !== "keyup") return undefined;
  for (const key of ["styles", "stylePatch", "attributes", "authoredStyles", "sizingStyles", "parentStyles"]) {
    const value = message[key];
    if (value !== undefined && (!value || typeof value !== "object" || Array.isArray(value) || Object.values(value).some((item) => typeof item !== "string" && !(key === "stylePatch" && message.type === "spark:design-move" && item === null)))) return undefined;
  }
  if (message.type === "spark:design-gesture" && typeof message.active !== "boolean") return undefined;
  if (message.type === "spark:design-errors" && (!Array.isArray(message.errors) || message.errors.length > 10 || message.errors.some((item) => typeof item !== "string" || item.length > 300))) return undefined;
  if (message.type === "spark:design-measure" && (typeof message.token !== "string" || !message.token || message.token.length > 64 || typeof message.settled !== "boolean" || typeof message.height !== "number" || message.height < 0 || message.height > 1e6 || message.content !== undefined && (typeof message.content !== "number" || message.content < 0 || message.content > 1e6))) return undefined;
  if (message.type === "spark:design-anchor" && (typeof message.fragment !== "string" || !message.rect && typeof message.error !== "string")) return undefined;
  if (message.type === "spark:design-media-drop" && (typeof message.nodeId !== "string" || !message.nodeId || typeof message.assetId !== "string" || !message.assetId)) return undefined;
  if (message.type === "spark:design-media-target" && message.nodeId !== undefined && (!message.nodeId || typeof message.tagName !== "string" || !message.rect)) return undefined;
  if (message.position !== undefined && message.position !== "before" && message.position !== "after") return undefined;
  if (message.type === "spark:design-move") {
    if (typeof message.nodeId !== "string" || !message.nodeId) return undefined;
    const hasDrop = typeof message.targetId === "string" && !!message.targetId && (message.position === "before" || message.position === "after");
    const hasStyles = message.stylePatch !== undefined && Object.keys(message.stylePatch as object).length > 0;
    if (hasDrop === hasStyles || (message.targetId !== undefined || message.position !== undefined) && !hasDrop) return undefined;
  }
  if (message.rect !== undefined) {
    const rect = message.rect as Record<string, unknown>;
    if (!rect || typeof rect !== "object" || !["x", "y", "w", "h"].every((key) => typeof rect[key] === "number" && Number.isFinite(rect[key])) || Number(rect.w) < 0 || Number(rect.h) < 0) return undefined;
  }
  return message as unknown as DesignFrameMessage;
}
interface RuntimeConfiguration extends DesignFrameOptions { source: string; mediaReferences: string[]; localMediaReferences: string[]; mediaDragType: string }

/** Executed only inside an opaque-origin sandbox. This function must be self-contained. */
function designFrameRuntime(config: RuntimeConfiguration, dragTools: ReturnType<typeof createDesignElementDragToolkit>, mediaAction: typeof designMediaTargetAction, fontData: typeof isDesignFontDataUrl, navigation: typeof resolveDesignNavigation, localAsset: typeof resolveDesignLocalAsset, localAssetType: typeof designLocalAssetMediaType, toolkit: DesignRuntimeToolkit): void {
  "use strict";
  // Keep editor capabilities out of the authored page before any of its scripts execute.
  const sendToHost = parent.postMessage.bind(parent);
  document.currentScript?.remove();
  if (config.background) document.body.style.backgroundColor = config.background;
  const root = document.getElementById("spark-design-root")!;
  const templateNodeId = (template: Element) => template.getAttribute("data-spark-node") || template.getAttribute("data-vv-node");
  const sources = { ...(config.files ?? {}), [config.boardId]: config.source };
  // Local assets keep their server URL until the host hands over a copy, for frames whose own request is refused.
  const managedMedia = new Set(config.mediaReferences), localMedia = new Set(config.localMediaReferences), mediaUrls = new Map<string, string>();
  let editing = config.editing;
  let properties = config.props ?? {};
  let previewTheme = config.previewTheme;
  let designSystemStyle: HTMLStyleElement | undefined;
  let authoredTheme: { element: HTMLElement; theme: string | null; dark: boolean; light: boolean; scheme: string; priority: string }[] | undefined;
  const applyPreviewTheme = () => {
    if (previewTheme) {
      authoredTheme ??= [document.documentElement, document.body].map(element => ({ element, theme: element.getAttribute("data-theme"), dark: element.classList.contains("dark"), light: element.classList.contains("light"), scheme: element.style.getPropertyValue("color-scheme"), priority: element.style.getPropertyPriority?.("color-scheme") ?? "" }));
      for (const { element } of authoredTheme) {
        element.setAttribute("data-theme", previewTheme);
        element.classList.toggle("dark", previewTheme === "dark");
        element.classList.toggle("light", previewTheme === "light");
        element.style.setProperty("color-scheme", previewTheme);
      }
    } else if (authoredTheme) {
      for (const { element, theme, dark, light, scheme, priority } of authoredTheme) {
        if (theme === null) element.removeAttribute("data-theme"); else element.setAttribute("data-theme", theme);
        element.classList.toggle("dark", dark); element.classList.toggle("light", light);
        if (scheme) element.style.setProperty("color-scheme", scheme, priority); else element.style.removeProperty("color-scheme");
      }
      authoredTheme = undefined;
    }
  };
  const setDesignSystemCss = (css: string) => {
    if (!designSystemStyle) { designSystemStyle = document.createElement("style"); document.head.appendChild(designSystemStyle); }
    designSystemStyle.textContent = css;
  };
  let selected: string | undefined;
  let hovered: string | undefined;
  let previewStyle: {element:HTMLElement;css:string|null}|undefined;
  let rendering = false;
  let scheduled = false;
  let editingElement: HTMLElement | null = null;
  const styleKeys = ["display", "position", "left", "top", "right", "bottom", "width", "height", "min-width", "max-width", "min-height", "max-height", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-decoration", "color", "background", "background-color", "background-image", "border", "border-color", "border-width", "border-style", "border-radius", "opacity", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left", "margin", "gap", "row-gap", "column-gap", "flex-direction", "flex-wrap", "justify-content", "align-items", "flex-grow", "align-self", "grid-template-columns", "grid-template-rows", "box-shadow", "transform", "overflow", "object-fit", "fill", "stroke", "stroke-width", "box-sizing", "justify-items", "grid-column", "grid-row", "margin-top", "margin-right", "margin-bottom", "margin-left", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "text-decoration-line", "object-position", "stroke-linecap", "grid-auto-flow"];
  const report = (type: DesignFrameMessage["type"], payload: Record<string, unknown> = {}) => sendToHost({ ...payload, type, channel: config.channel, boardId: config.boardId, editToken: config.editToken }, "*");
  const error = (reason: unknown) => { const message = reason instanceof Error ? reason.message : String(reason); report("spark:design-error", { error: message, message }); };
  // Render errors, listed as `<name>: <message>`, no repeats, one list per change.
  let renderErrors: string[] = [], publishedErrors = "";
  const componentName = (file: string) => (file.split("/").pop() ?? file).replace(/\.dc\.html?$/i, "").replace(/\.html?$/i, "") || "Root";
  const describe = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);
  const recordError = (file: string, reason: unknown, suffix = "") => { renderErrors.push(`${componentName(file)}${suffix}: ${describe(reason)}`); };
  const publishErrors = () => {
    const errors = toolkit.normalizeErrors(renderErrors), json = JSON.stringify(errors);
    renderErrors = [];
    if (json !== publishedErrors) { publishedErrors = json; report("spark:design-errors", { errors }); }
    // The board's own banner keeps showing the problem, after the ready message that clears it.
    if (errors.length) error(new Error(errors.join("\n")));
  };
  const safe = (value: string, image = false): boolean => {
    if (image && /^data:image\/(?:png|jpeg|jpg|gif|webp|avif|svg\+xml)[;,]/i.test(value)) return true;
    try { const url = new URL(value); return url.protocol === "https:" || url.protocol === "http:"; } catch { return false; }
  };
  const resolveResource = (file: string, reference: string): string | undefined => {
    if (/[?#\\\u0000-\u001f]/.test(reference) || /^[a-z][a-z0-9+.-]*:/i.test(reference)) return undefined;
    const parts = reference.startsWith("/") ? [] : file.split("/").slice(0, -1);
    for (const part of reference.replace(/^\//, "").split("/")) { if (!part || part === ".") continue; if (part === "..") { if (!parts.length) return undefined; parts.pop(); } else parts.push(part); }
    const result = parts.join("/"); return /(?:\.dc\.html|\.(?:js|mjs|css|json|md|svg))$/i.test(result) && !/[%?#]/.test(result) ? result : undefined;
  };
  const resolve = (file: string, reference: string) => { const result = resolveResource(file, reference); return result?.endsWith(".dc.html") ? result : undefined; };
  const assetUrl = (file: string, reference: string): string | undefined => {
    if (managedMedia.has(reference)) return mediaUrls.get(reference) ?? config.embeddedMedia?.[reference];
    if (localMedia.has(reference) && mediaUrls.has(reference)) return mediaUrls.get(reference);
    if (safe(reference, true) || reference.startsWith("#")) return reference;
    const resource = resolveResource(file, reference);
    if (resource?.endsWith(".svg") && sources[resource] !== undefined) return `data:image/svg+xml,${encodeURIComponent(sources[resource]!)}`;
    const asset = localAsset(file, reference, localAssetType);
    if (asset && config.embeddedAssets && Object.prototype.hasOwnProperty.call(config.embeddedAssets, asset)) return config.embeddedAssets[asset];
    if (config.assetBaseUrl && asset) {
      try {
        const base = new URL(config.assetBaseUrl), url = new URL(asset.split("/").map(encodeURIComponent).join("/"), base);
        if (url.origin === base.origin && url.pathname.startsWith(`${base.pathname}assets/`)) return url.href;
      } catch { /* Local resources must stay inside the authorized asset directory. */ }
    }
    return undefined;
  };
  const cssSource = (file: string, source: string, visited = new Set<string>()): string => {
    if (visited.has(file)) return "";
    const next = new Set(visited); next.add(file);
    return source.replace(/@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?([^;]*);/gi, (whole, reference: string, media: string) => {
      const dependency = resolveResource(file, reference);
      if (!dependency || sources[dependency] === undefined) return safe(reference) ? whole : "";
      const css = cssSource(dependency, sources[dependency]!, next);
      return media.trim() ? `@media ${media.trim()}{${css}}` : css;
    }).replace(/url\(\s*(["']?)([^)'"\s]+)\1\s*\)/gi, (_whole, _quote, reference: string) => {
      const url = fontData(reference) ? reference : assetUrl(file, reference); return url ? `url("${url.replace(/"/g, "%22")}")` : "none";
    });
  };
  const executeClassic = (source: string) => {
    const script = document.createElement("script"); script.textContent = source;
    document.head.appendChild(script); script.remove();
  };
  const loadedScripts = new Set<string>();
  const moduleUrls = new Map<string, string>();
  let moduleMapInstalled = false;
  const installModules = () => {
    if (moduleMapInstalled) return;
    moduleMapInstalled = true;
    for (const [file, source] of Object.entries(sources)) if (/\.m?js$/.test(file)) {
      const rewritten = source.replace(/(\b(?:import\s*(?:[^;\n]*?\s+from\s*)?|export\s+[^;\n]*?\s+from\s*)["'])([^"']+)(["'])|(\bimport\s*\(\s*["'])([^"']+)(["']\s*\))/g, (whole, prefix, reference, suffix, dynamicPrefix, dynamicReference, dynamicSuffix) => {
        const target = resolveResource(file, reference ?? dynamicReference);
        return target && sources[target] !== undefined ? `${prefix ?? dynamicPrefix}spark-resource:${target}${suffix ?? dynamicSuffix}` : whole;
      });
      moduleUrls.set(file, URL.createObjectURL(new Blob([rewritten], { type: "text/javascript" })));
    }
    const map = document.createElement("script"); map.type = "importmap";
    map.textContent = JSON.stringify({ imports: Object.fromEntries([...moduleUrls].map(([file, url]) => [`spark-resource:${file}`, url])) }); document.head.appendChild(map);
  };
  const prepareScripts = async () => {
    if (config.designSystemCss) setDesignSystemCss(config.designSystemCss);
    for (const vendor of config.vendorScripts ?? []) executeClassic(vendor);
    for (const [file, source] of Object.entries(sources)) if (file.endsWith(".dc.html")) {
      const doc = new DOMParser().parseFromString(source, "text/html");
      for (const element of Array.from(doc.querySelectorAll("script:not([data-dc-script])"))) {
        if (element.closest("x-dc")) continue;
        const src = element.getAttribute("src"), type = element.getAttribute("type");
        if (type && !["module", "text/javascript", "application/javascript"].includes(type)) continue;
        if (!src) { if (element.textContent?.trim()) executeClassic(element.textContent); continue; }
        if (/(?:^|\/)support\.js$/.test(src)) continue;
        const target = resolveResource(file, src);
        if (!target || sources[target] === undefined) throw new Error(`Component script not found: ${src}`);
        if (loadedScripts.has(target)) continue;
        loadedScripts.add(target);
        if (type === "module" || target.endsWith(".mjs")) {
          installModules();
          await new Promise<void>((resolveLoaded, reject) => {
            const script = document.createElement("script"); script.type = "module"; script.src = moduleUrls.get(target)!;
            script.onload = () => resolveLoaded(); script.onerror = () => reject(new Error(`Could not load the component module: ${target}`)); document.head.appendChild(script);
          });
        } else executeClassic(sources[target]!);
      }
    }
    // Existing workspaces can contain bundles or templates from either name.
    const globals = window as unknown as Record<string, unknown>;
    globals.SparkDesignSystem ??= globals.VvDesignSystem;
    globals.VvDesignSystem ??= globals.SparkDesignSystem;
  };
  // A template hole is evaluated by the toolkit: paths, indexes, literals, `!` and equality.
  const binding = (value: string, scope: Record<string, unknown>): unknown => {
    const exact = /^\s*{{\s*([^{}]+)\s*}}\s*$/.exec(value);
    if (exact) return toolkit.evaluate(scope, exact[1]!);
    return value.replace(/{{\s*([^{}]+)\s*}}/g, (_, expression: string) => toolkit.attributeOf(toolkit.evaluate(scope, expression)));
  };
  // Text with holes: a hole's value is text (nothing for null, undefined and booleans), or nodes an import's `children` carry.
  let usedNodes = new WeakSet<Node>();
  const plainText = (text: string) => /\S/.test(text) || text.includes(" ");
  const textNodes = (text: string, scope: Record<string, unknown>): Node[] => {
    if (!/{{/.test(text)) return plainText(text) ? [document.createTextNode(text)] : [];
    const nodes: Node[] = [];
    let buffer = "", last = 0;
    const flush = () => { if (buffer) { nodes.push(document.createTextNode(buffer)); buffer = ""; } };
    for (const match of text.matchAll(/{{\s*([^{}]+)\s*}}/g)) {
      buffer += text.slice(last, match.index); last = match.index! + match[0].length;
      const value = toolkit.evaluate(scope, match[1]!);
      for (const item of Array.isArray(value) ? value.flat(Infinity) : [value]) {
        if (item instanceof Node) { flush(); nodes.push(usedNodes.has(item) ? item.cloneNode(true) : item); usedNodes.add(item); }
        else buffer += toolkit.textOf(item);
      }
    }
    buffer += text.slice(last); flush();
    return nodes;
  };
  interface LogicObject { props: Record<string, unknown>; state: Record<string, unknown>; renderVals?: () => Record<string, unknown>; componentDidMount?: () => void; componentDidUpdate?: (props: Record<string, unknown>) => void; componentWillUnmount?: () => void; setState: (update: Record<string, unknown> | ((state: Record<string, unknown>, props: Record<string, unknown>) => Record<string, unknown>), callback?: () => void) => void; forceUpdate: (callback?: () => void) => void }
  interface Parsed { template: Element; head: Element[]; Logic: new (props: Record<string, unknown>) => LogicObject; meta: Record<string, { default?: unknown }>; error?: string }
  const parsed = new Map<string, Parsed>();
  const instances = new Map<string, { logic: LogicObject; mounted: boolean; file: string; previousProps?: Record<string, unknown>; error?: string }>();
  let activeInstances = new Set<string>();
  const callbacks: (() => void)[] = [];
  const requestRender = () => { if (scheduled) return; scheduled = true; queueMicrotask(() => { scheduled = false; render(); }); };
  class DCLogic implements LogicObject {
    declare props: Record<string, unknown>;
    declare state: Record<string, unknown>;
    constructor(props: Record<string, unknown>) { this.props = props; this.state = {}; }
    setState(update: Record<string, unknown> | ((state: Record<string, unknown>, props: Record<string, unknown>) => Record<string, unknown>), callback?: () => void) {
      const next = typeof update === "function" ? update(this.state, this.props) : update;
      if (next && typeof next === "object") this.state = { ...this.state, ...next };
      if (callback) callbacks.push(callback); requestRender();
    }
    forceUpdate(callback?: () => void) { if (callback) callbacks.push(callback); requestRender(); }
    renderVals(): Record<string, unknown> { return {}; }
  }
  Object.defineProperty(window, "DCLogic", { value: DCLogic, configurable: false });
  // The HTML parser lowercases attribute names. An import's props keep the case they were written in.
  const keepImportCase = (source: string) => source.replace(/<(?:dc-import|x-import)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => tag.replace(/=\s*"[^"]*"|=\s*'[^']*'|(\s)([a-z]+[A-Z][A-Za-z0-9]*)(?=\s*=)/g, (whole, space: string | undefined, name: string | undefined) => name === undefined ? whole : space + name.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase())));
  const read = (file: string): Parsed => {
    const cached = parsed.get(file); if (cached) return cached;
    const source = sources[file]; if (source === undefined) throw new Error(`Imported artboard not found: ${file}`);
    const doc = new DOMParser().parseFromString(keepImportCase(source), "text/html");
    const template = doc.querySelector("x-dc"); if (!template) throw new Error(`The artboard has no x-dc template: ${file}`);
    const script = doc.querySelector("script[data-dc-script]");
    let Logic: Parsed["Logic"] = DCLogic, failure: string | undefined;
    if (script?.textContent?.trim()) {
      // Authored JavaScript remains inside this opaque sandbox and cannot reach workspace DOM or credentials. A script that fails leaves the template rendering with its props only.
      try { Logic = new Function("DCLogic", `"use strict";\n${script.textContent}\n;return typeof Component === 'function' ? Component : DCLogic;`)(DCLogic) as Parsed["Logic"]; }
      catch (reason) { failure = describe(reason); }
    }
    let meta: Parsed["meta"] = {};
    const declared = script?.getAttribute("data-props");
    if (declared) { try { const value = JSON.parse(declared) as unknown; if (value && typeof value === "object" && !Array.isArray(value)) meta = value as Parsed["meta"]; } catch { /* Unreadable props declare nothing. */ } }
    const result = { template, Logic, meta, head: Array.from(doc.head.querySelectorAll("style,link[rel=stylesheet]")), error: failure };
    parsed.set(file, result); return result;
  };
  const styles = new Set<string>();
  const headNodes: Node[] = [];
  const appendHead = (element: Element, file: string) => {
    if (element.tagName.toLowerCase() === "link") {
      const href = element.getAttribute("href") ?? "", dependency = resolveResource(file, href);
      if (dependency && sources[dependency] !== undefined) { const style = document.createElement("style"); style.textContent = cssSource(dependency, sources[dependency]!); appendHead(style, dependency); return; }
      if (!safe(href)) return;
    }
    if (!["style", "link"].includes(element.tagName.toLowerCase())) return;
    const html = element.outerHTML;
    if (styles.has(html)) return;
    styles.add(html);
    const copy = element.cloneNode(true) as Element;
    if (copy.tagName.toLowerCase() === "style") copy.textContent = cssSource(file, copy.textContent ?? "");
    for (const attribute of Array.from(copy.attributes)) if (attribute.name.toLowerCase().startsWith("on")) copy.removeAttribute(attribute.name);
    document.head.append(copy); headNodes.push(copy);
  };
  // `style-hover="…"` and every `style-<pseudo>` become a generated class with an !important rule; `style-before` and `style-after` style the pseudo-elements.
  const pseudoClasses = new Map<string, string>();
  let pseudoStyle: HTMLStyleElement | undefined;
  const pseudoClass = (pseudo: string, css: string, file: string): string | undefined => {
    if (!/^[a-z][a-z-]*$/.test(pseudo)) return undefined;
    const declarations = toolkit.parseStyle(cssSource(file, css)).map((item) => `${item.name}:${item.value} !important`).join(";");
    if (!declarations) return undefined;
    const selector = pseudo === "before" || pseudo === "after" ? `::${pseudo}` : `:${pseudo}`, rule = `${selector}{${declarations}}`;
    let name = pseudoClasses.get(rule);
    if (!name) { name = `spark-scp${pseudoClasses.size + 1}`; pseudoClasses.set(rule, name); }
    return name;
  };
  const writePseudoStyles = () => {
    if (!pseudoStyle) { pseudoStyle = document.createElement("style"); pseudoStyle.setAttribute("data-spark-generated", ""); document.head.appendChild(pseudoStyle); }
    pseudoStyle.textContent = Array.from(pseudoClasses, ([rule, name]) => `.${name}${rule}`).join("\n");
  };
  const styleClasses = (template: Element, file: string): string[] => {
    const classes: string[] = [];
    for (const attribute of Array.from(template.attributes)) if (attribute.name.toLowerCase().startsWith("style-")) { const name = pseudoClass(attribute.name.toLowerCase().slice(6), attribute.value, file); if (name) classes.push(name); }
    return classes;
  };
  // A `style` is a string or an object; either way the element ends up with plain declarations, in order, with !important kept.
  const styleText = (value: unknown, file: string): string => {
    const declarations = typeof value === "string" ? toolkit.parseStyle(cssSource(file, value)) : value && typeof value === "object" ? toolkit.styleDeclarations(value as Record<string, unknown>) : [];
    return declarations.map((item) => `${item.name}:${item.value}${item.important ? " !important" : ""}`).join(";");
  };
  const placeholder = (hint: string | null, message: string): HTMLElement => {
    const [width, height] = (hint ?? "").split(",").map((part) => part.trim());
    const length = (value: string | undefined, fallback: string) => value && /^(?:\d+(?:\.\d+)?(?:px|%|em|rem|vw|vh|ch)?|auto)$/i.test(value) ? value : fallback;
    const element = document.createElement("div");
    element.className = "sc-placeholder-error";
    element.setAttribute("style", `width:${length(width, "100%")};height:${length(height, "60px")};box-sizing:border-box;padding:8px;overflow:auto;background:#fff3f1;color:#b42318;font:12px/1.4 ui-monospace,monospace;white-space:pre-wrap`);
    element.textContent = message;
    return element;
  };
  const getInstance = (file: string, props: Record<string, unknown>, key: string): LogicObject => {
    const definition = read(file);
    activeInstances.add(key);
    let entry = instances.get(key);
    if (!entry || entry.file !== file) {
      entry?.logic.componentWillUnmount?.();
      let logic: LogicObject, failure: string | undefined;
      try { logic = new definition.Logic(props); } catch (reason) { failure = describe(reason); logic = new DCLogic(props); }
      logic.props = props; logic.state ??= {};
      entry = { logic, mounted: false, file, error: failure }; instances.set(key, entry);
    }
    if (entry.error) recordError(file, entry.error);
    if (entry.mounted) { entry.previousProps = entry.logic.props; }
    entry.logic.props = props;
    return entry.logic;
  };
  // The template's scope is the props with `renderVals()` over them. A component whose script or `renderVals()` fails still renders, with its props.
  const componentScope = (file: string, definition: Parsed, logic: LogicObject, props: Record<string, unknown>): Record<string, unknown> => {
    if (definition.error) recordError(file, definition.error);
    let values: unknown = {};
    try { values = logic.renderVals?.() ?? {}; } catch (reason) { recordError(file, reason, ".renderVals()"); }
    return { ...props, ...(values && typeof values === "object" ? values as Record<string, unknown> : {}) };
  };
  const renderInstance = (file: string, props: Record<string, unknown>, key: string, depth: number, chain: string[], owner?: string): Node[] => {
    if (depth > 30) throw new Error("Component imports are nested too deeply; there may be a circular import.");
    const definition = read(file), logic = getInstance(file, props, key);
    const scope = componentScope(file, definition, logic, props);
    definition.head.forEach((element) => appendHead(element, file));
    return Array.from(definition.template.childNodes).flatMap((node, index) => renderNode(node, scope, file, `${key}/${index}`, depth, chain, owner));
  };
  interface ReactApi { createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => unknown }
  interface ReactMount { render: (content: unknown) => void; unmount: () => void }
  interface ReactDomApi { createRoot: (element: Element) => ReactMount; flushSync?: (render: () => void) => void }
  const reactRoots = new Map<string, { element: HTMLElement; root: ReactMount }>();
  let activeReactRoots = new Set<string>();
  const reactApi = () => {
    const host = window as unknown as { React?: ReactApi; ReactDOM?: ReactDomApi };
    if (!host.React || !host.ReactDOM) throw new Error("Design-system components need the React runtime. Reload the artboard.");
    return { React: host.React, ReactDOM: host.ReactDOM };
  };
  const camel = toolkit.camel;
  // A React style object, plus the `!important` declarations React cannot carry, which a ref applies afterwards.
  const styleObject = (value: unknown, file: string): Record<string, string> => {
    if (value && typeof value === "object") return value as Record<string, string>;
    const result: Record<string, string> = {};
    for (const item of toolkit.parseStyle(cssSource(file, String(value ?? "")))) if (!item.important) result[item.name.startsWith("--") ? item.name : camel(item.name.replace(/^-(?=(?:webkit|moz|ms|o)-)/, ""))] = item.value;
    return result;
  };
  const importantStyles = (value: unknown, file: string) => typeof value === "string" ? toolkit.parseStyle(cssSource(file, value)).filter((item) => item.important) : [];
  // Event attributes and their React names; every other `onX` is `onX` with its first letter capitalised.
  const reactEvents: Record<string, string> = { ondoubleclick: "onDoubleClick", onclick: "onClick", onchange: "onChange", oninput: "onInput", onsubmit: "onSubmit", onkeydown: "onKeyDown", onkeyup: "onKeyUp", onkeypress: "onKeyPress", onmousedown: "onMouseDown", onmouseup: "onMouseUp", onmouseenter: "onMouseEnter", onmouseleave: "onMouseLeave", onfocus: "onFocus", onblur: "onBlur", oncontextmenu: "onContextMenu", onmousemove: "onMouseMove", onmouseover: "onMouseOver", onmouseout: "onMouseOut", onpointerdown: "onPointerDown", onpointerup: "onPointerUp", onpointermove: "onPointerMove", onpointerenter: "onPointerEnter", onpointerleave: "onPointerLeave", onpointercancel: "onPointerCancel", onpointerover: "onPointerOver", onpointerout: "onPointerOut", ongotpointercapture: "onGotPointerCapture", onlostpointercapture: "onLostPointerCapture", ontouchstart: "onTouchStart", ontouchend: "onTouchEnd", ontouchmove: "onTouchMove", ontouchcancel: "onTouchCancel", ondragstart: "onDragStart", ondragend: "onDragEnd", ondragenter: "onDragEnter", ondragleave: "onDragLeave", ondragover: "onDragOver", onanimationstart: "onAnimationStart", onanimationend: "onAnimationEnd", onanimationiteration: "onAnimationIteration", ontransitionend: "onTransitionEnd" };
  const reactEvent = (name: string): string => { const lower = name.replace(/-/g, "").toLowerCase(); return reactEvents[lower] ?? "on" + lower.charAt(2).toUpperCase() + lower.slice(3); };
  // What an import passes its component: every attribute but the ones that select and place it, hyphens as camelCase, `dc-props` spread.
  const importProps = (template: Element, scope: Record<string, unknown>): Record<string, unknown> => {
    const props: Record<string, unknown> = {};
    for (const attribute of Array.from(template.attributes)) {
      const name = attribute.name;
      if (["name", "component", "hint-size", "style", "data-spark-node", "data-vv-node"].includes(name) || name.startsWith("data-spark-") || name.startsWith("style-")) continue;
      const value = binding(attribute.value, scope);
      if (name === "dc-props") { if (value && typeof value === "object") Object.assign(props, value); continue; }
      props[camel(name)] = value;
    }
    return props;
  };
  const importName = (template: Element, scope: Record<string, unknown>) => String(binding(template.getAttribute("name") || template.getAttribute("component") || "", scope) ?? "");
  // Why an import cannot be shown, if it cannot: a bad name, nesting that is too deep, or a component that imports itself.
  const importFailure = (target: string | undefined, name: string, depth: number, chain: string[]): string | undefined =>
    !target ? `Invalid component import path: ${name}` : depth > 30 ? "Component imports are nested too deeply; there may be a circular import." : chain.includes(target) ? `circular import: ${[...chain.slice(chain.indexOf(target)), target].map(componentName).join(" → ")}` : undefined;
  const hostBox = (template: Element, scope: Record<string, unknown>) => toolkit.hostStyle(String(binding(template.getAttribute("style") ?? "", scope) ?? ""));
  const reactText = (text: string, scope: Record<string, unknown>): unknown[] => {
    if (!/{{/.test(text)) return plainText(text) ? [text] : [];
    const parts: unknown[] = [];
    let last = 0;
    for (const match of text.matchAll(/{{\s*([^{}]+)\s*}}/g)) {
      if (match.index! > last) parts.push(text.slice(last, match.index));
      last = match.index! + match[0].length;
      const value = toolkit.evaluate(scope, match[1]!);
      for (const item of Array.isArray(value) ? value.flat(Infinity) : [value]) {
        if (item && typeof item === "object" && "$$typeof" in item) parts.push(item);
        else if (!(item instanceof Node)) parts.push(toolkit.textOf(item));
      }
    }
    if (last < text.length) parts.push(text.slice(last));
    return parts;
  };
  const renderReactNode = (node: Node, scope: Record<string, unknown>, file: string, key: string, depth: number, chain: string[], owner?: string): unknown[] => {
    const { React } = reactApi();
    if (node.nodeType === Node.TEXT_NODE) return reactText(node.textContent ?? "", scope);
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const template = node as Element, tag = template.tagName.toLowerCase();
    if (["script", "iframe", "object", "embed", "base", "meta"].includes(tag)) return [];
    if (tag === "helmet") { Array.from(template.children).forEach((element) => appendHead(element, file)); return []; }
    if (tag === "style" || tag === "link") { appendHead(template, file); return []; }
    if (tag === "sc-if") {
      if (!(binding(template.getAttribute("value") ?? "", scope) ?? (editing ? binding(template.getAttribute("hint-placeholder-val") ?? "", scope) : false))) return [];
      return Array.from(template.childNodes).flatMap((child, index) => renderReactNode(child, scope, file, `${key}/${index}`, depth, chain, owner));
    }
    if (tag === "sc-for") {
      let values = binding(template.getAttribute("list") ?? "", scope);
      if (!Array.isArray(values)) values = editing && values === undefined ? Array.from({ length: Math.min(100, Math.max(0, Number(template.getAttribute("hint-placeholder-count") ?? 0))) }, () => ({})) : [];
      const alias = template.getAttribute("as") || "item";
      return (values as unknown[]).flatMap((value, index) => Array.from(template.childNodes).flatMap((child, childIndex) => renderReactNode(child, { ...scope, [alias]: value, $index: index }, file, `${key}@${index}/${childIndex}`, depth, chain, owner)));
    }
    if (tag === "dc-import") {
      const name = importName(template, scope), target = resolve(file, name.endsWith(".dc.html") ? name : `${name}.dc.html`);
      const host: Record<string, unknown> = { key, className: ["sc-host", ...styleClasses(template, file)].join(" "), "data-sc-name": componentName(target ?? name), style: styleObject(hostBox(template, scope).map((item) => `${item.name}:${item.value}`).join(";"), file) };
      let failure = importFailure(target, name, depth, chain);
      if (!failure) try {
        const props = importProps(template, scope), children = Array.from(template.childNodes).flatMap((child, index) => renderReactNode(child, scope, file, `${key}/${index}`, depth, chain, owner));
        if (children.length) props.children = children;
        const definition = read(target!), logic = getInstance(target!, props, `${key}:${target}`);
        definition.head.forEach((element) => appendHead(element, target!));
        const childScope = componentScope(target!, definition, logic, props), childOwner = owner ?? templateNodeId(template) ?? undefined;
        return [React.createElement("div", host, ...Array.from(definition.template.childNodes).flatMap((child, index) => renderReactNode(child, childScope, target!, `${key}:${target}/${index}`, depth + 1, [...chain, target!], childOwner)))];
      } catch (reason) { failure = describe(reason); }
      recordError(file, failure!);
      const element = placeholder(template.getAttribute("hint-size"), failure!);
      return [React.createElement("div", { ...host, className: `${host.className} sc-has-error` }, React.createElement("div", { className: "sc-placeholder-error", style: styleObject(element.getAttribute("style"), file) }, failure))];
    }
    const component = tag === "x-import";
    const id = owner ?? templateNodeId(template);
    const props: Record<string, unknown> = { key };
    const domNames: Record<string, string> = { class: "className", for: "htmlFor", tabindex: "tabIndex", readonly: "readOnly", maxlength: "maxLength", minlength: "minLength", colspan: "colSpan", rowspan: "rowSpan", autofocus: "autoFocus", viewbox: "viewBox", preserveaspectratio: "preserveAspectRatio", srcset: "srcSet" };
    const extraClasses = styleClasses(template, file);
    let importantDeclarations: { name: string; value: string }[] = [];
    for (const attribute of Array.from(template.attributes)) {
      const name = attribute.name;
      if (["data-spark-node", "component-from-global-scope"].includes(name) || component && name === "data-vv-node" || name.startsWith("data-spark-editor") || name.startsWith("data-vv-editor") || name.startsWith("style-")) continue;
      const value = binding(attribute.value, scope);
      if (name.startsWith("on")) { if (typeof value === "function") props[reactEvent(name)] = (...args: unknown[]) => { if (!editing) { try { return value(...args); } catch (reason) { error(reason); } } }; continue; }
      if (name === "style") { if (!component) { props.style = styleObject(value, file); importantDeclarations = importantStyles(value, file); } continue; }
      if (name === "srcset") continue;
      if (["src", "poster", "xlink:href"].includes(name)) { if (typeof value === "string") { const url = assetUrl(file, value); if (url) props[name === "xlink:href" ? "xlinkHref" : name] = url; if (managedMedia.has(value) || localMedia.has(value)) props[`data-spark-media-${name}`] = value; } continue; }
      if (name === "href") { if (typeof value === "string" && (safe(value) || navigation(file, value))) props.href = value; continue; }
      if (name === "checked" && tag === "input" && !/{{/.test(attribute.value)) { props.defaultChecked = true; continue; }
      const prop = component ? name.startsWith("aria-") || name.startsWith("data-") ? name : camel(name) : domNames[name] ?? (name.startsWith("aria-") || name.startsWith("data-") ? name : camel(name));
      if ((name === "value" || name === "checked") && !component && value === undefined) { props[prop] = name === "checked" ? false : ""; continue; }
      if (value !== undefined && value !== null) props[prop] = value;
    }
    if (extraClasses.length) props.className = [props.className, ...extraClasses].filter(Boolean).join(" ");
    const children = Array.from(template.childNodes).flatMap((child, index) => renderReactNode(child, scope, file, `${key}/${index}`, depth, chain, owner));
    if (component) {
      const name = template.getAttribute("component-from-global-scope") ?? "";
      const target = toolkit.evaluate(window as unknown as Record<string, unknown>, name);
      if (typeof target !== "function" && !(target && typeof target === "object")) throw new Error(`The design system does not export this component: ${name}`);
      const slotStyle = template.hasAttribute("style") ? styleObject(binding(template.getAttribute("style")!, scope), file) : { display: "contents" };
      const slot = { key, style: slotStyle, "data-spark-node": id, "data-spark-instance": key, "data-spark-file": file, "data-spark-component": name, ...(template.hasAttribute("data-vv-node") ? { "data-vv-node": template.getAttribute("data-vv-node") } : {}), ...(owner ? { "data-spark-imported": "" } : {}) };
      return [React.createElement("spark-component-slot", slot, React.createElement(target, props, ...children))];
    }
    Object.assign(props, { "data-spark-node": id, "data-spark-instance": key, "data-spark-file": file });
    if (owner) props["data-spark-imported"] = "";
    if (!owner && !/{{/.test(template.textContent ?? "") && !["svg", "input", "textarea", "select", "img", "video", "audio"].includes(tag) && Array.from(template.querySelectorAll("*")).every((child) => ["span", "b", "strong", "em", "i", "u", "s", "br", "a", "small"].includes(child.tagName.toLowerCase()))) props["data-spark-text-editable"] = "";
    if (selected && id === selected) props["data-spark-editor-selected"] = "";
    if (importantDeclarations.length) { const userRef = props.ref as unknown; props.ref = (element: HTMLElement | null) => { if (element) for (const item of importantDeclarations) element.style.setProperty(item.name, item.value, "important"); if (typeof userRef === "function") userRef(element); else if (userRef && typeof userRef === "object") (userRef as { current: unknown }).current = element; }; }
    return [React.createElement(template.namespaceURI === "http://www.w3.org/2000/svg" ? template.tagName : tag, props, ...children)];
  };
  const renderReactRoot = (template: Element, scope: Record<string, unknown>, file: string, key: string, depth: number, chain: string[], owner?: string): Node[] => {
    const { ReactDOM } = reactApi(); activeReactRoots.add(key);
    let mounted = reactRoots.get(key);
    if (!mounted) { const element = document.createElement("div"); element.style.display = "contents"; mounted = { element, root: ReactDOM.createRoot(element) }; reactRoots.set(key, mounted); }
    const content = renderReactNode(template, scope, file, key, depth, chain, owner), target = mounted;
    if (ReactDOM.flushSync) ReactDOM.flushSync(() => target.root.render(content)); else target.root.render(content);
    return [target.element];
  };
  // An import renders inside a block `div.sc-host`; its own `style` may place and size that box.
  const renderImport = (template: Element, scope: Record<string, unknown>, file: string, key: string, depth: number, chain: string[], owner?: string): Node[] => {
    const name = importName(template, scope), target = resolve(file, name.endsWith(".dc.html") ? name : `${name}.dc.html`);
    const host = document.createElement("div");
    host.setAttribute("class", ["sc-host", ...styleClasses(template, file)].join(" "));
    host.setAttribute("data-sc-name", componentName(target ?? name));
    const box = hostBox(template, scope).map((item) => `${item.name}:${item.value}${item.important ? " !important" : ""}`).join(";");
    if (box) host.setAttribute("style", box);
    let failure = importFailure(target, name, depth, chain);
    if (!failure) try {
      const props = importProps(template, scope), children = Array.from(template.childNodes).flatMap((child, index) => renderNode(child, scope, file, `${key}/${index}`, depth, chain, owner));
      if (children.length) props.children = children;
      for (const node of renderInstance(target!, props, `${key}:${target}`, depth + 1, [...chain, target!], owner ?? templateNodeId(template) ?? undefined)) host.appendChild(node);
      return [host];
    } catch (reason) { failure = describe(reason); }
    recordError(file, failure!);
    host.setAttribute("class", `${host.getAttribute("class")} sc-has-error`);
    host.replaceChildren(placeholder(template.getAttribute("hint-size"), failure!));
    return [host];
  };
  const renderNode = (node: Node, scope: Record<string, unknown>, file: string, key: string, depth: number, chain: string[], owner?: string): Node[] => {
    if (node.nodeType === Node.TEXT_NODE) return textNodes(node.textContent ?? "", scope);
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const template = node as Element, tag = template.tagName.toLowerCase();
    if (["script", "iframe", "object", "embed", "base", "meta"].includes(tag)) return [];
    if (tag === "helmet") { Array.from(template.children).forEach((element) => appendHead(element, file)); return []; }
    if (tag === "style" || tag === "link") { appendHead(template, file); return []; }
    if (tag === "sc-if") {
      const condition = binding(template.getAttribute("value") ?? "", scope);
      if (!(condition ?? (editing ? binding(template.getAttribute("hint-placeholder-val") ?? "", scope) : false))) return [];
      return Array.from(template.childNodes).flatMap((child, index) => renderNode(child, scope, file, `${key}/${index}`, depth, chain, owner));
    }
    if (tag === "sc-for") {
      let values = binding(template.getAttribute("list") ?? "", scope);
      if (!Array.isArray(values)) values = editing && values === undefined ? Array.from({ length: Math.min(100, Math.max(0, Number(template.getAttribute("hint-placeholder-count") ?? 0))) }, () => ({})) : [];
      const alias = template.getAttribute("as") || "item";
      return (values as unknown[]).flatMap((value, index) => Array.from(template.childNodes).flatMap((child, childIndex) => renderNode(child, { ...scope, [alias]: value, $index: index }, file, `${key}@${index}/${childIndex}`, depth, chain, owner)));
    }
    if (tag === "dc-import") return renderImport(template, scope, file, key, depth, chain, owner);
    if (tag === "x-import") return renderReactRoot(template, scope, file, key, depth, chain, owner);
    const element = template.namespaceURI === "http://www.w3.org/2000/svg" ? document.createElementNS(template.namespaceURI, template.tagName) : document.createElement(tag);
    const id = owner ?? templateNodeId(template);
    const extraClasses = styleClasses(template, file);
    for (const attribute of Array.from(template.attributes)) {
      const name = attribute.name, lower = name.toLowerCase();
      if (lower === "data-spark-node" || lower.startsWith("data-spark-editor") || lower.startsWith("data-vv-editor") || lower.startsWith("style-")) continue;
      const literal = !/{{/.test(attribute.value), value = binding(attribute.value, scope);
      if (lower.startsWith("on")) {
        if (typeof value === "function") {
          element.addEventListener(toolkit.eventType(lower, tag), (event) => { if (!editing) { try { value(event); } catch (reason) { error(reason); } } });
        }
        continue;
      }
      if (["src", "poster", "xlink:href"].includes(lower)) { if (typeof value === "string") { const url = assetUrl(file, value); if (url) element.setAttribute(name, url); if (managedMedia.has(value) || localMedia.has(value)) element.setAttribute(`data-spark-media-${lower}`, value); } continue; }
      if (lower === "srcset") continue;
      if (lower === "style") { const text = styleText(value, file); if (text) element.setAttribute("style", text); continue; }
      if (lower === "href" && typeof value === "string") { element.setAttribute("href", safe(value) || navigation(file, value) ? value : "#"); continue; }
      if (lower === "ref") { if (typeof value === "function") callbacks.push(() => value(element)); else if (value && typeof value === "object") (value as { current: unknown }).current = element; continue; }
      const control = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement;
      // A bound `value` or `checked` is always a value, never "absent"; a literal `checked` is only the default.
      if (control && lower === "value" && !literal) { element.setAttribute("value", toolkit.attributeOf(value)); (element as HTMLInputElement).value = toolkit.attributeOf(value); continue; }
      if (element instanceof HTMLInputElement && lower === "checked") { if (literal) element.setAttribute("checked", ""); else if (value) { element.setAttribute("checked", ""); element.checked = true; } else element.checked = false; continue; }
      if (value === undefined || value === null || value === false || typeof value === "function") continue;
      element.setAttribute(name, value === true ? "" : String(value));
      if (lower === "value" && control) (element as HTMLInputElement).value = String(value);
    }
    if (extraClasses.length) element.setAttribute("class", [element.getAttribute("class"), ...extraClasses].filter(Boolean).join(" "));
    if (id) element.setAttribute("data-spark-node", id);
    element.setAttribute("data-spark-instance", key);
    element.setAttribute("data-spark-file", file);
    if (owner) element.setAttribute("data-spark-imported", "");
    const canText = !owner && !/{{/.test(template.textContent ?? "") && !["svg", "input", "textarea", "select", "img", "video", "audio"].includes(tag) && Array.from(template.querySelectorAll("*")).every((child) => ["span", "b", "strong", "em", "i", "u", "s", "br", "a", "small"].includes(child.tagName.toLowerCase()));
    if (canText) element.setAttribute("data-spark-text-editable", "");
    Array.from(template.childNodes).forEach((child, index) => renderNode(child, scope, file, `${key}/${index}`, depth, chain, owner).forEach((output) => element.appendChild(output)));
    if (selected && id === selected) element.setAttribute("data-spark-editor-selected", "");
    return [element];
  };
  function render(): void {
    if (rendering || editingElement) return;
    if (drag) finishDrag(true);
    clearMediaTarget();
    rendering = true;
    renderErrors = []; usedNodes = new WeakSet(); pseudoClasses.clear();
    try {
      const active = document.activeElement;
      const focusKey = active instanceof Element ? active.getAttribute("data-spark-instance") : null;
      const selectionStart = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionStart : null;
      const selectionEnd = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active.selectionEnd : null;
      const scrolls = Array.from(root.querySelectorAll("[data-spark-instance]")).filter((element) => element.scrollTop || element.scrollLeft).map((element) => ({ key: element.getAttribute("data-spark-instance"), top: element.scrollTop, left: element.scrollLeft }));
      activeInstances = new Set(); activeReactRoots = new Set(); styles.clear(); headNodes.splice(0).forEach((node) => node.parentNode?.removeChild(node));
      applyPreviewTheme();
      const content = renderInstance(config.boardId, previewTheme ? { ...properties, theme: previewTheme } : properties, config.boardId, 0, [config.boardId]);
      writePseudoStyles();
      root.replaceChildren(...content);
      for (const [key, mounted] of reactRoots) if (!activeReactRoots.has(key) && (!config.standalone || key.startsWith(`${config.boardId}/`))) { mounted.root.unmount(); reactRoots.delete(key); }
      for (const [key, entry] of instances) {
        if (!activeInstances.has(key)) { if (!config.standalone || key === config.boardId || key.startsWith(`${config.boardId}/`)) { entry.logic.componentWillUnmount?.(); instances.delete(key); } }
        else if (!entry.mounted) { entry.mounted = true; callbacks.push(() => entry.logic.componentDidMount?.()); }
        // componentDidUpdate gets the previous props only, never the previous state.
        else { const props = entry.previousProps ?? entry.logic.props; callbacks.push(() => entry.logic.componentDidUpdate?.(props)); }
      }
      if (focusKey || active instanceof HTMLElement) {
        const next = focusKey ? Array.from(root.querySelectorAll<HTMLElement>("[data-spark-instance]")).find((element) => element.getAttribute("data-spark-instance") === focusKey) : active instanceof HTMLElement && root.contains(active) ? active : undefined;
        next?.focus({ preventScroll: true });
        if (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) try { next.setSelectionRange(selectionStart, selectionEnd); } catch { /* Number inputs have no selection range. */ }
      }
      for (const scroll of scrolls) { const element = Array.from(root.querySelectorAll("[data-spark-instance]")).find((item) => item.getAttribute("data-spark-instance") === scroll.key); if (element) { element.scrollTop = scroll.top; element.scrollLeft = scroll.left; } }
      callbacks.splice(0).forEach((callback) => { try { callback(); } catch (reason) { error(reason); } });
      report("spark:design-ready"); refreshSelectionGeometry(); publishErrors();
    } catch (reason) { root.replaceChildren(); const notice = document.createElement("div"); notice.style.cssText = "padding:24px;font:14px/1.5 system-ui;color:#b42318;background:#fff3f1"; notice.textContent = reason instanceof Error ? reason.message : "This artboard cannot be displayed."; root.append(notice); recordError(config.boardId, reason); publishErrors(); }
    finally { rendering = false; }
  }
  const find = (target: EventTarget | null): HTMLElement | null => target instanceof Element ? target.closest<HTMLElement>("[data-spark-node]") : null;
  let mediaTarget: HTMLElement | undefined, mediaTargetSignature = "";
  function clearMediaTarget() {
    if (!mediaTarget) return;
    mediaTarget.removeAttribute("data-spark-editor-media-target"); mediaTarget = undefined; mediaTargetSignature = "";
    report("spark:design-media-target");
  }
  const findMediaTarget = (target: EventTarget | null): HTMLElement | undefined => {
    let element = find(target);
    while (element && root.contains(element)) {
      if (element.hasAttribute("data-spark-imported")) return undefined;
      const id = element.getAttribute("data-spark-node"), tag = element.tagName.toLowerCase();
      if (id && (mediaAction(tag, "image") || mediaAction(tag, "video")) && Array.from(root.querySelectorAll("[data-spark-node]")).filter(node => node.getAttribute("data-spark-node") === id).length === 1) return element;
      element = find(element.parentElement);
    }
    return undefined;
  };
  const hasMediaDrag = (event: DragEvent) => event.isTrusted && editing && !!event.dataTransfer && Array.from(event.dataTransfer.types).includes(config.mediaDragType);
  root.addEventListener("dragover", event => {
    if (!hasMediaDrag(event)) return;
    const element = findMediaTarget(event.target);
    if (!element) { clearMediaTarget(); return; }
    event.preventDefault(); event.stopPropagation(); event.dataTransfer!.dropEffect = "copy";
    if (mediaTarget !== element) { clearMediaTarget(); mediaTarget = element; element.setAttribute("data-spark-editor-media-target", ""); }
    const bounds = element.getBoundingClientRect(), rect = { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height };
    const signature = JSON.stringify([element.getAttribute("data-spark-node"), rect]);
    if (signature !== mediaTargetSignature) { mediaTargetSignature = signature; report("spark:design-media-target", { nodeId: element.getAttribute("data-spark-node"), tagName: element.tagName.toLowerCase(), rect }); }
  }, true);
  root.addEventListener("drop", event => {
    if (!hasMediaDrag(event)) return;
    event.preventDefault(); event.stopPropagation();
    const element = findMediaTarget(event.target), assetId = event.dataTransfer!.getData(config.mediaDragType);
    clearMediaTarget();
    if (element && assetId) { finishDrag(true); report("spark:design-media-drop", { nodeId: element.getAttribute("data-spark-node"), assetId }); }
  }, true);
  root.addEventListener("dragleave", event => { if (event.isTrusted && !(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))) clearMediaTarget(); });
  document.addEventListener("dragend", event => { if (event.isTrusted) clearMediaTarget(); }, true);
  window.addEventListener("blur", clearMediaTarget);
  window.addEventListener("pagehide", () => { for (const url of mediaUrls.values()) URL.revokeObjectURL(url); mediaUrls.clear(); });
  const sendSelection = (element: HTMLElement, type: "spark:design-select" | "spark:design-hover") => {
    const computed = getComputedStyle(element);
    let rect = element.getBoundingClientRect();
    if (!rect.width && !rect.height && computed.display === "contents") {
      const boxes = Array.from(element.querySelectorAll("*")).map((child) => child.getBoundingClientRect()).filter((box) => box.width || box.height);
      if (boxes.length) { const x = Math.min(...boxes.map((box) => box.left)), y = Math.min(...boxes.map((box) => box.top)); rect = { ...rect, x, y, width: Math.max(...boxes.map((box) => box.right)) - x, height: Math.max(...boxes.map((box) => box.bottom)) - y }; }
    }
    const styles = Object.fromEntries(styleKeys.map((key) => [key, computed.getPropertyValue(key)]));
    const parentStyle = element.parentElement ? getComputedStyle(element.parentElement) : undefined;
    const authoredStyles = Object.fromEntries(Array.from(element.style).map((key) => [key, element.style.getPropertyValue(key)]));
    const parentStyles = Object.fromEntries(["display", "flex-direction", "position", "width", "height"].map(key => [key, parentStyle?.getPropertyValue(key) ?? ""]));
    const hasText = Array.from(element.childNodes).some(node => node.nodeType === 3 && !!node.textContent?.trim());
    let sizingStyles: Record<string, string> = {};
    try { const typed = (element as HTMLElement & { computedStyleMap?: () => { get: (key: string) => { toString(): string } | undefined } }).computedStyleMap?.(); if (typed) sizingStyles = Object.fromEntries(["width", "height"].map(key => [key, typed.get(key)?.toString() ?? ""]).filter(([, value]) => value)); } catch { /* CSS Typed OM is optional. */ }
    if (type === "spark:design-select") {
      lastSelectionGeometry = JSON.stringify([element.getAttribute("data-spark-node"), rect.x, rect.y, rect.width, rect.height]);
      if (observedSelection !== element) { observedSelection = element; selectionResize?.disconnect(); selectionResize?.observe(element); if (element.parentElement) selectionResize?.observe(element.parentElement); }
    }
    report(type, { authoredStyles, sizingStyles, parentStyles, childCount: element.children.length, hasText, isRoot: element.parentElement === root, nodeId: element.getAttribute("data-spark-node"), tagName: element.hasAttribute("data-spark-component") ? "x-import" : element.tagName.toLowerCase(), text: element.textContent ?? "", styles, attributes: Object.fromEntries(Array.from(element.attributes).filter((attribute) => !attribute.name.startsWith("data-spark-") && !attribute.name.startsWith("data-vv-")).map((attribute) => [attribute.name, attribute.value])), rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height }, editable: !element.hasAttribute("data-spark-imported"), textEditable: element.hasAttribute("data-spark-text-editable") });
  };
  const mark = (attribute: string, id?: string) => { root.querySelectorAll(`[${attribute}]`).forEach((element) => element.removeAttribute(attribute)); if (id) root.querySelectorAll("[data-spark-node]").forEach((element) => { if (element.getAttribute("data-spark-node") === id) element.setAttribute(attribute, ""); }); };
  let lastSelectionGeometry = "", observedSelection: HTMLElement | undefined, selectionRefreshPending = false;
  function refreshSelectionGeometry() {
    if (selectionRefreshPending) return; selectionRefreshPending = true;
    // Leave ResizeObserver's delivery cycle before asking the host to update
    // selection UI, which can change the frame's layout in return.
    const defer = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (callback: () => void) => setTimeout(callback, 0);
    defer(() => {
      selectionRefreshPending = false;
      if (!editing || !selected || rendering || drag?.active || previewStyle) return;
      const element = Array.from(root.querySelectorAll<HTMLElement>("[data-spark-node]")).find(node => node.getAttribute("data-spark-node") === selected);
      if (!element) return;
      const rect = element.getBoundingClientRect(), signature = JSON.stringify([selected, rect.x, rect.y, rect.width, rect.height]);
      if (signature !== lastSelectionGeometry) sendSelection(element, "spark:design-select");
    });
  }
  const selectionResize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(refreshSelectionGeometry) : undefined;
  window.addEventListener("resize", refreshSelectionGeometry);
  document.addEventListener("scroll", refreshSelectionGeometry, true);
  document.fonts?.ready.then(refreshSelectionGeometry).catch(() => {});
  document.fonts?.addEventListener("loadingdone", refreshSelectionGeometry);
  type DragState = { element: HTMLElement; parent: HTMLElement; pointerId: number; start: { x: number; y: number }; original: DesignDragElement; css: string | null; siblings: (DesignDragElement["rect"] & { id: string })[]; targets: (DesignDragElement["rect"] & { id?: string })[]; active: boolean; overlay?: HTMLElement; patch?: Record<string, string | null>; drop?: DesignDragDrop };
  let drag: DragState | undefined;
  const measured = (element: Element) => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }; };
  const scale = () => Number.isFinite(config.scale) && (config.scale ?? 0) > 0 ? config.scale! : 1;
  const dragElement = (element: HTMLElement): DesignDragElement => {
    const computed = getComputedStyle(element), parent = element.parentElement ? getComputedStyle(element.parentElement) : undefined;
    return { id: element.getAttribute("data-spark-node") ?? "", rect: measured(element), styles: Object.fromEntries(styleKeys.map(key => [key, computed.getPropertyValue(key)])), authoredStyles: Object.fromEntries(Array.from(element.style).map(key => [key, element.style.getPropertyValue(key)])), parentStyles: Object.fromEntries(["display", "flex-direction", "grid-auto-flow"].map(key => [key, parent?.getPropertyValue(key) ?? ""])), editable: !element.hasAttribute("data-spark-imported"), isRoot: element.parentElement === root };
  };
  function restoreDragStyle(state: DragState) { if (state.css === null) state.element.removeAttribute("style"); else state.element.setAttribute("style", state.css); }
  function finishDrag(cancel: boolean) {
    const state = drag; if (!state) return;
    drag = undefined; restoreDragStyle(state); state.overlay?.remove();
    try { if (root.hasPointerCapture?.(state.pointerId)) root.releasePointerCapture(state.pointerId); } catch { /* The browser may already have released it. */ }
    if (!state.active) return;
    if (!cancel && state.element.isConnected && state.element.parentElement === state.parent) {
      if (state.patch && Object.keys(state.patch).length) report("spark:design-move", { nodeId: state.original.id, stylePatch: state.patch });
      else if (state.drop) {
        const children = Array.from(state.parent.children), target = children.find(node => node.getAttribute("data-spark-node") === state.drop!.targetId);
        if (target && target !== state.element) {
          const oldOrder = children.filter(node => node.hasAttribute("data-spark-node")), nextOrder = oldOrder.filter(node => node !== state.element), index = nextOrder.indexOf(target) + (state.drop.position === "after" ? 1 : 0);
          nextOrder.splice(index, 0, state.element);
          if (oldOrder.some((node, i) => nextOrder[i] !== node)) report("spark:design-move", { nodeId: state.original.id, targetId: state.drop.targetId, position: state.drop.position });
        }
      }
    }
    report("spark:design-gesture", { active: false });
    if (state.element.isConnected) sendSelection(state.element, "spark:design-select");
  }
  function paintDrag(state: DragState, guides: DesignDragGuide[], ghost?: DesignDragElement["rect"]) {
    if (!state.overlay) { const overlay = document.createElement("div"); overlay.setAttribute("data-spark-editor-overlay", ""); overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;overflow:visible"; document.body.appendChild(overlay); state.overlay = overlay; }
    state.overlay.replaceChildren();
    const line = (geometry: { axis: "x" | "y"; value: number; start: number; end: number }, color: string) => {
      const node = document.createElement("div"), thickness = 1.5 / scale();
      node.style.cssText = `position:absolute;pointer-events:none;background:${color}`;
      Object.assign(node.style, geometry.axis === "x" ? { left: `${geometry.value}px`, top: `${geometry.start}px`, width: `${thickness}px`, height: `${Math.max(thickness, geometry.end - geometry.start)}px` } : { left: `${geometry.start}px`, top: `${geometry.value}px`, width: `${Math.max(thickness, geometry.end - geometry.start)}px`, height: `${thickness}px` });
      state.overlay!.appendChild(node);
    };
    guides.forEach(guide => line(guide, "#e85cc5")); if (state.drop) line(state.drop.line, "#2a78d6");
    if (ghost) { const node = document.createElement("div"); node.style.cssText = `position:absolute;pointer-events:none;box-sizing:border-box;left:${ghost.x}px;top:${ghost.y}px;width:${ghost.width}px;height:${ghost.height}px;border:${1.5 / scale()}px solid #2a78d6;background:#2a78d61a`; state.overlay.appendChild(node); }
  }
  root.addEventListener("pointerdown", (event) => {
    if (!event.isTrusted || !editing || event.button !== 0 || editingElement?.contains(event.target as Node)) return;
    const element = find(event.target); if (!element) return;
    finishDrag(true); event.preventDefault(); event.stopPropagation(); selected = element.getAttribute("data-spark-node") ?? undefined; mark("data-spark-editor-selected", selected); sendSelection(element, "spark:design-select");
    const original = dragElement(element), parent = element.parentElement;
    if (!parent || dragTools.mode(original) === "none" || Array.from(root.querySelectorAll("[data-spark-node]")).filter(node => node.getAttribute("data-spark-node") === original.id).length !== 1) return;
    const siblings = Array.from(parent.children).filter(node => node.hasAttribute("data-spark-node") && !node.hasAttribute("data-spark-imported")).map(node => ({ id: node.getAttribute("data-spark-node")!, ...measured(node) }));
    drag = { element, parent, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, original, css: element.getAttribute("style"), siblings, targets: [...siblings, measured(parent)], active: false };
    try { root.setPointerCapture?.(event.pointerId); } catch { /* A released pointer cannot start a gesture. */ }
  }, true);
  document.addEventListener("pointermove", (event) => {
    if (!event.isTrusted || !editing || editingElement) return;
    const state = drag;
    if (state && state.pointerId === event.pointerId) {
      const delta = { dx: event.clientX - state.start.x, dy: event.clientY - state.start.y };
      if (!state.active && Math.hypot(delta.dx, delta.dy) * scale() < 4) return;
      if (!state.active) { state.active = true; report("spark:design-gesture", { active: true }); }
      event.preventDefault(); event.stopPropagation();
      const result = dragTools.update({ element: state.original, delta, targets: state.targets, siblings: state.siblings, pointer: { x: event.clientX, y: event.clientY }, scale: scale(), snapDisabled: config.snapToObjects === false || event.metaKey || event.ctrlKey, axis: event.shiftKey ? Math.abs(delta.dx) >= Math.abs(delta.dy) ? "x" : "y" : undefined });
      restoreDragStyle(state); state.patch = result.patch; state.drop = result.drop;
      if (result.patch) { for (const [key, value] of Object.entries(result.patch)) value === null ? state.element.style.removeProperty(key) : state.element.style.setProperty(key, value); paintDrag(state, result.guides); }
      else { state.element.style.setProperty("opacity", ".45"); paintDrag(state, [], { ...state.original.rect, x: state.original.rect.x + delta.dx, y: state.original.rect.y + delta.dy }); }
      return;
    }
    const element = find(event.target), id = element?.getAttribute("data-spark-node") ?? undefined;
    if (id === hovered) return; hovered = id; mark("data-spark-editor-hover", id);
    if (element) sendSelection(element, "spark:design-hover"); else report("spark:design-hover");
  }, true);
  document.addEventListener("pointerup", event => { if (event.isTrusted && drag?.pointerId === event.pointerId) { event.preventDefault(); event.stopPropagation(); finishDrag(false); } }, true);
  document.addEventListener("pointercancel", event => { if (event.isTrusted && drag?.pointerId === event.pointerId) finishDrag(true); }, true);
  root.addEventListener("lostpointercapture", event => { if (event.isTrusted && drag?.pointerId === (event as PointerEvent).pointerId) finishDrag(true); });
  window.addEventListener("blur", () => finishDrag(true));
  document.addEventListener("keydown", event => { if (event.isTrusted && event.key === "Escape" && drag) { event.preventDefault(); event.stopImmediatePropagation(); finishDrag(true); } }, true);
  root.addEventListener("pointerleave", () => { if (drag?.active) return; hovered = undefined; mark("data-spark-editor-hover"); report("spark:design-hover"); });
  root.addEventListener("dblclick", (event) => {
    if (!event.isTrusted || !editing) return;
    const element = find(event.target); if (!element?.hasAttribute("data-spark-text-editable")) return;
    event.preventDefault(); event.stopPropagation();
    const original = element.textContent ?? "";
    editingElement = element; element.contentEditable = "true"; element.focus();
    const range = document.createRange(); range.selectNodeContents(element); const selection = getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
    const finish = (cancel: boolean) => {
      if (editingElement !== element) return;
      element.removeEventListener("keydown", keydown); element.removeEventListener("blur", blur); element.removeAttribute("contenteditable"); editingElement = null;
      if (cancel) element.textContent = original;
      else if ((element.textContent ?? "") !== original) report("spark:design-text", { nodeId: element.getAttribute("data-spark-node"), text: element.textContent ?? "" });
    };
    const keydown = (key: KeyboardEvent) => { key.stopPropagation(); if (key.key === "Escape") { key.preventDefault(); finish(true); } else if (key.key === "Enter" && (key.metaKey || key.ctrlKey)) { key.preventDefault(); finish(false); } };
    const blur = () => finish(false);
    element.addEventListener("keydown", keydown); element.addEventListener("blur", blur);
    element.addEventListener("paste", (paste) => { paste.preventDefault(); const text = paste.clipboardData?.getData("text/plain") ?? ""; document.execCommand("insertText", false, text); }, { once: true });
  });
  const revealAnchor = (fragment: string) => {
    let id: string; try { id = decodeURIComponent(fragment); } catch { return; }
    const element = id ? document.getElementById(id) ?? Array.from(root.querySelectorAll("a[name]")).find(node => node.getAttribute("name") === id) : undefined;
    if (id && (!element || !root.contains(element))) { report("spark:design-anchor", { fragment, error: "The linked section is not available." }); return; }
    if (config.standalone || config.scrollAnchors) {
      if (element) element.scrollIntoView({ block: "start" }); else window.scrollTo(0, 0);
    }
    const rect = element?.getBoundingClientRect();
    report("spark:design-anchor", { fragment, rect: rect ? { x: rect.x + window.scrollX, y: rect.y + window.scrollY, w: rect.width, h: rect.height } : { x: 0, y: 0, w: window.innerWidth, h: 0 } });
  };
  root.addEventListener("click", (event) => {
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (editing) { if (!editingElement) { event.preventDefault(); event.stopImmediatePropagation(); } return; }
    if (!anchor || !event.isTrusted) return;
    const href = anchor.getAttribute("href") ?? "";
    event.preventDefault();
    const destination = navigation(href.startsWith("#") ? config.boardId : anchor.getAttribute("data-spark-file") ?? config.boardId, href);
    if (destination) {
      const { file, fragment } = destination;
      if (file === config.boardId && fragment !== undefined) revealAnchor(fragment);
      else if (config.standalone && sources[file] !== undefined) { config.boardId = file; properties = {}; selected = undefined; render(); if (fragment !== undefined) revealAnchor(fragment); else window.scrollTo?.(0, 0); }
      else report("spark:design-navigate", { href, file, fragment });
    } else if (safe(href)) {
      if (config.standalone) window.open(href, "_blank", "noopener,noreferrer");
      else report("spark:design-navigate", { href, url: href });
    }
  }, true);
  document.addEventListener("submit", (event) => event.preventDefault(), true);
  const textInput = (target: EventTarget | null) => target instanceof Element && !!target.closest("input,textarea,select,[contenteditable=true]");
  document.addEventListener("wheel", (event) => {
    if (!event.isTrusted || !editing || editingElement || textInput(event.target)) return;
    event.preventDefault();
    const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
    report("spark:design-wheel", { deltaX: event.deltaX * factor, deltaY: event.deltaY * factor, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, clientX: event.clientX, clientY: event.clientY });
  }, { passive: false });
  for (const type of ["keydown", "keyup"] as const) document.addEventListener(type, (event) => {
    const spaceRelease = type === "keyup" && (event.code === "Space" || event.key === " ");
    // Holding Space temporarily disables editing; its release still belongs to the canvas.
    if (!event.isTrusted || !spaceRelease && (!editing || editingElement || textInput(event.target))) return;
    // F5, like ⌘R and Ctrl+R, refreshes the canvas through the host and never reloads the window.
    if (event.key === " " || event.key === "Escape" || event.key.startsWith("Arrow") || event.key === "Delete" || event.key === "Backspace" || event.key === "F5" || event.metaKey || event.ctrlKey) event.preventDefault();
    report("spark:design-key", { eventType: type, key: event.key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, altKey: event.altKey });
  });
  // "Fit to content": the document's height at this frame's width, and where its painted content ends (text, media, controls, and
  // boxes with their own decoration that hold nothing else). A container that merely stretches to the frame is not content.
  const measureLayout = (): { height: number; content: number } => {
    const page = document.documentElement, body = document.body, scroll = window.scrollY || 0;
    const height = Math.max(page.scrollHeight || 0, body ? body.scrollHeight || 0 : 0);
    const skipped = /^(?:script|style|template|link|meta|head|title|helmet|noscript)$/i, replaced = /^(?:img|svg|canvas|video|audio|iframe|input|button|textarea|select|hr|progress|meter)$/i;
    let bottom = 0, seen = 0;
    for (const element of Array.from(root.querySelectorAll("*"))) {
      if (++seen > 20000) break;
      const tag = element.tagName;
      if (skipped.test(tag) || tag.toLowerCase() !== "svg" && element.closest("svg")) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || style.position === "fixed" || style.opacity === "0") continue;
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) {
        const decorated = style.backgroundImage !== "none" && !!style.backgroundImage || !!style.backgroundColor && style.backgroundColor !== "transparent" && !/^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$/.test(style.backgroundColor) || parseFloat(style.borderBottomWidth) > 0 && style.borderBottomStyle !== "none" || !!style.boxShadow && style.boxShadow !== "none";
        if (replaced.test(tag) || !element.children.length && decorated) bottom = Math.max(bottom, box.bottom + scroll);
      }
      for (const node of Array.from(element.childNodes)) {
        if (node.nodeType !== 3 || !(node.textContent || "").trim()) continue;
        const range = document.createRange(); range.selectNodeContents(node);
        const text = range.getBoundingClientRect();
        if (text.width > 0 && text.height > 0) bottom = Math.max(bottom, text.bottom + scroll);
      }
    }
    return { height, content: Math.ceil(bottom) };
  };
  const measure = async (token: string) => {
    const images = Array.from(document.images).filter((image) => !image.complete).map((image) => new Promise((resolve) => { image.addEventListener("load", resolve, { once: true }); image.addEventListener("error", resolve, { once: true }); }));
    await Promise.race([Promise.all([document.fonts ? document.fonts.ready : undefined, ...images]), new Promise((resolve) => setTimeout(resolve, 2000))]);
    // Reading layout flushes pending changes itself, and timers (unlike animation frames) still run in a page that is not showing.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const first = measureLayout();
    await new Promise((resolve) => setTimeout(resolve, 80));
    const second = measureLayout();
    report("spark:design-measure", { token, height: second.height, content: second.content, settled: first.height === second.height && Math.abs(first.content - second.content) <= 1 });
  };
  window.addEventListener("message", (event) => {
    if (!event.isTrusted || event.source !== parent || !event.data || event.data.type !== "spark:design-command" || event.data.channel !== config.channel || event.data.boardId !== config.boardId) return;
    const message = event.data as DesignFrameCommand;
    if (message.command === "anchor" && !editing && typeof message.fragment === "string") revealAnchor(message.fragment);
    else if (message.command === "media-resource") {
      const resource = message.resource;
      if (!resource || !(managedMedia.has(resource.reference) || localMedia.has(resource.reference)) || !(resource.blob instanceof Blob) || typeof resource.mediaType !== "string" || !/^(image|video)\/[a-z0-9.+-]+$/.test(resource.mediaType)) return;
      const previous = mediaUrls.get(resource.reference), url = URL.createObjectURL(resource.blob);
      mediaUrls.set(resource.reference, url);
      for (const property of ["src", "poster"]) for (const element of Array.from(root.querySelectorAll(`[data-spark-media-${property}]`))) if (element.getAttribute(`data-spark-media-${property}`) === resource.reference) element.setAttribute(property, url);
      if (previous) URL.revokeObjectURL(previous);
      refreshSelectionGeometry();
    }
    else if (message.command === "font-resource") {
      // The host read this font for the frame (see DesignFontResourcePool.faces); its own request may have been refused.
      const font = message.font;
      if (!font || !(font.blob instanceof Blob) || typeof font.family !== "string" || !font.family) return;
      void font.blob.arrayBuffer().then(bytes => {
        const face = new FontFace(font.family, bytes, { weight: font.weight || "normal", style: font.style || "normal", ...(font.unicodeRange ? { unicodeRange: font.unicodeRange } : {}) });
        document.fonts.add(face);
        return face.loaded;
      }).catch(() => undefined);
    }
    else if (message.command === "mode" && typeof message.editing === "boolean") { if (typeof message.snapToObjects === "boolean") config.snapToObjects = message.snapToObjects; if (typeof message.scale === "number" && Number.isFinite(message.scale) && message.scale > 0) { config.scale = message.scale; document.documentElement.style.setProperty("--spark-editor-scale", String(message.scale)); } if (editing === message.editing) return; finishDrag(true); clearMediaTarget(); editing = message.editing; document.documentElement.toggleAttribute("data-spark-editing", editing); if (editingElement) editingElement.blur(); render(); }
    else if (message.command === "props" && message.props && typeof message.props === "object") { if (JSON.stringify(properties) === JSON.stringify(message.props)) return; properties = message.props; render(); }
    else if (message.command === "theme" && (message.previewTheme === undefined || message.previewTheme === "light" || message.previewTheme === "dark")) {
      if (typeof message.designSystemCss === "string") setDesignSystemCss(message.designSystemCss);
      if (previewTheme === message.previewTheme) return;
      previewTheme = message.previewTheme;
      if (editingElement) editingElement.blur();
      render();
    }
    else if (message.command === "select" && typeof message.nodeId === "string") { selected = message.nodeId; mark("data-spark-editor-selected", selected); const element = Array.from(root.querySelectorAll<HTMLElement>("[data-spark-node]")).find((node) => node.getAttribute("data-spark-node") === selected); if (element) sendSelection(element, "spark:design-select"); }
    else if (message.command === "clear-selection") { finishDrag(true); selected = undefined; observedSelection = undefined; selectionResize?.disconnect(); mark("data-spark-editor-selected"); }
    else if (message.command === "preview-style" && editing && message.nodeId && message.styles) {
      const element=Array.from(root.querySelectorAll<HTMLElement>("[data-spark-node]")).find(node=>node.getAttribute("data-spark-node")===message.nodeId);
      if(element){if(!previewStyle)previewStyle={element,css:element.getAttribute("style")};for(const[key,value]of Object.entries(message.styles)){if(value===null)element.style.removeProperty(key);else element.style.setProperty(key,value);}sendSelection(element,"spark:design-select");}
    }
    else if (message.command === "preview-end" && previewStyle) {if(previewStyle.css===null)previewStyle.element.removeAttribute("style");else previewStyle.element.setAttribute("style",previewStyle.css);const element=previewStyle.element;previewStyle=undefined;sendSelection(element,"spark:design-select");}
    else if (message.command === "print") { if (editingElement) editingElement.blur(); window.print(); }
    else if (message.command === "measure" && typeof message.token === "string") void measure(message.token);
  });
  window.addEventListener("error", (event) => {
    // These browser-generated notifications postpone layout work; the artboard
    // has not failed. Keep actual thrown errors, even with the same message.
    if (!event.error && /^(?:ResizeObserver loop completed with undelivered notifications\.|ResizeObserver loop limit exceeded)$/.test(event.message)) return;
    error(event.error ?? event.message);
  });
  window.addEventListener("unhandledrejection", (event) => error(event.reason));
  document.documentElement.style.setProperty("--spark-editor-scale", String(config.scale ?? 1));
  document.documentElement.toggleAttribute("data-spark-editing", editing);
  prepareScripts().then(() => render()).catch(error);
}
export function createDesignFrameHtml(source: string, options: DesignFrameOptions): string {
  const prepare = (content: string) => { try { return ensureDesignNodeIds(content); } catch { return content; } };
  // The runtime adds source to its file map under boardId. Preparing and embedding
  // that same root again doubles its DOM parsing and iframe payload needlessly.
  const configuration: RuntimeConfiguration = { ...options, source: prepare(source), files: Object.fromEntries(Object.entries(options.files ?? {}).filter(([file]) => file !== options.boardId).map(([file, content]) => [file, file.endsWith(".dc.html") ? prepare(content) : content])), mediaReferences: getDesignMediaReferences({ ...options.files, [options.boardId]: source }).map(value => value.reference), localMediaReferences: options.assetBaseUrl && !options.standalone ? getDesignLocalMediaReferences({ ...options.files, [options.boardId]: source }).map(value => value.reference) : [], mediaDragType: DESIGN_MEDIA_DRAG_TYPE };
  configuration.embeddedMedia = Object.fromEntries(configuration.mediaReferences.flatMap(reference => {
    const value = options.embeddedMedia?.[reference];
    return typeof value === "string" && /^data:(image|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/]*={0,2}$/i.test(value) ? [[reference, value]] : [];
  }));
  if (options.embeddedAssets) configuration.embeddedAssets = designEmbeddedAssets(options.embeddedAssets, designLocalAssetPaths({ ...options.files, [options.boardId]: source }));
  if (options.standalone && configuration.mediaReferences.some(reference => !configuration.embeddedMedia![reference])) throw new Error("Load the artboard's assets before exporting, then try again.");
  const serialized = JSON.stringify(configuration).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  // esbuild's keepNames transform may reference __name from the module scope.
  // It only supplies function-name metadata; include it inside the guest scope.
  const runtime = `function(config){const __name=(value)=>value;return (${designFrameRuntime.toString()})(config, (${createDesignElementDragToolkit.toString()})(), (${designMediaTargetAction.toString()}), (${isDesignFontDataUrl.toString()}), (${resolveDesignNavigation.toString()}), (${resolveDesignLocalAsset.toString()}), (${designLocalAssetMediaType.toString()}), (${createDesignRuntimeToolkit.toString()})())}`.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline' https: http:; img-src https: http: data: blob:; font-src https: http: data:; media-src https: http: data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><style>html,body{margin:0;min-height:100%;}*{box-sizing:border-box}html[data-spark-editing] *{animation-play-state:paused!important;transition:none!important}html[data-spark-editing] [data-spark-node]{cursor:default}html[data-spark-editing] [data-spark-editor-hover]{outline:calc(1px / var(--spark-editor-scale,1)) solid #2a78d6;outline-offset:-1px}html[data-spark-editing] [data-spark-editor-selected]{outline:calc(1.5px / var(--spark-editor-scale,1)) solid #2a78d6;outline-offset:-1px}html[data-spark-editing] [data-spark-editor-media-target]{outline:calc(2px / var(--spark-editor-scale,1)) solid #2a78d6;outline-offset:-1px;box-shadow:inset 0 0 0 100vmax #2a78d622}html[data-spark-editing] [contenteditable=true]{cursor:text;user-select:text}html[data-spark-editing] :not([contenteditable=true]){user-select:none}@media print{[data-spark-editor-selected],[data-spark-editor-hover],[data-spark-editor-media-target]{outline:none!important}}</style></head><body><div id="spark-design-root"></div><script>(${runtime})(${serialized});</script></body></html>`;
}
