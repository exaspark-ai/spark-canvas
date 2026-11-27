import type { SparkDesignProduct } from "@spark-canvas/contracts";
export const PREVIEW_INSPECT_MESSAGE = "spark:preview-inspect:v1";
export const MAX_PREVIEW_SELECTIONS = 8;
/** Inline styles the edit toolbar may set live in Preview, kebab-case as CSS. */
export const PREVIEW_EDIT_STYLE_PROPERTIES = [
  "font-size",
  "font-weight",
  "font-family",
  "text-align",
  "color",
  "background-color",
] as const;
export type PreviewEditStyleProperty = (typeof PREVIEW_EDIT_STYLE_PROPERTIES)[number];
export type PreviewStyleMap = Readonly<Partial<Record<PreviewEditStyleProperty, string>>>;

const MAX_TEXT = 200;
const MAX_STYLE_VALUE = 200;
const MAX_HREF = 2_048;
const SOURCE_TAG = /^[\w@./-]+:\d+:\d+$/u;

/** Visual edits the user made in Preview, to be expressed in source by the Agent. */
export interface PreviewSelectionChanges {
  readonly style?: PreviewStyleMap;
  readonly text?: string;
  readonly href?: string;
}

/** `tag` of a selection that is a Creative canvas node rather than Preview DOM. */
export const CANVAS_SELECTION_TAG = "canvas-node";

/** One element the user picked in the Preview iframe, or one Creative canvas node. */
export interface PreviewSelection {
  readonly id: string;
  /** `app/page.tsx:12:5` from the development source tag, absent for untagged DOM. */
  readonly src?: string;
  readonly tag: string;
  readonly text: string;
  /** Preview route the element was picked on. */
  readonly path: string;
  /** Current link target, anchors only. */
  readonly href?: string;
  /** Bridge-assigned id of the DOM node for the current document; never sent to the model. */
  readonly runtimeId?: string;
  readonly changes?: PreviewSelectionChanges;
  /** Creative canvas node id, for a canvas selection. */
  readonly node?: string;
  /** Asset the canvas node shows, the one the Agent generates from. */
  readonly asset?: string;
  readonly document?: string;
  readonly screen?: string;
  readonly fragment?: string;
  readonly environment?: string;
  readonly nodetype?: string;
}

/** Live facts the bridge reports for a picked element. */
export interface PreviewPickedElement extends Omit<PreviewSelection, "id" | "changes"> {
  readonly editable: boolean;
  readonly computed: PreviewStyleMap;
}

/** Edit session the Preview toolbar drives after a pick. */
export interface PreviewEditSession {
  readonly selectionId: string;
  readonly element: PreviewPickedElement;
  readonly changes: PreviewStyleMap;
  readonly computed: PreviewStyleMap;
  readonly text: string;
  readonly href?: string;
}

/** Lets the chat side revert or settle the Preview's live edit session. */
export interface PreviewEditHandle {
  revert(selection: PreviewSelection): void;
  settle(): void;
}

export type PreviewInspectFrame =
  | { action: "selected"; element: PreviewPickedElement; additive: boolean }
  | {
      action: "edited";
      changes: PreviewStyleMap;
      computed: PreviewStyleMap;
      text: string;
      href?: string;
    }
  | { action: "ended" }
  | { action: "stopped" };

export type PreviewSelectionAction =
  | { type: "add"; selection: PreviewSelection; additive?: boolean }
  | { type: "changes"; id: string; changes: PreviewSelectionChanges }
  | { type: "remove"; id: string }
  | { type: "clear" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collapse(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "";
}

function styleMap(value: unknown): PreviewStyleMap {
  if (!isRecord(value)) return {};
  const output: Partial<Record<PreviewEditStyleProperty, string>> = {};
  for (const name of PREVIEW_EDIT_STYLE_PROPERTIES) {
    const candidate = value[name];
    if (typeof candidate === "string" && candidate.length <= MAX_STYLE_VALUE) {
      output[name] = candidate;
    }
  }
  return output;
}

function hrefValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= MAX_HREF ? value : undefined;
}

export function previewInspectFrame(value: unknown): PreviewInspectFrame | null {
  if (!isRecord(value) || value.type !== PREVIEW_INSPECT_MESSAGE) return null;
  if (value.action === "stopped") return { action: "stopped" };
  if (value.action === "ended") return { action: "ended" };
  if (value.action === "edited") {
    const href = hrefValue(value.href);
    return {
      action: "edited",
      changes: styleMap(value.changes),
      computed: styleMap(value.computed),
      text: collapse(value.text, MAX_TEXT),
      ...(href === undefined ? {} : { href }),
    };
  }
  if (value.action !== "selected" || !isRecord(value.element)) return null;
  const { element } = value;
  const tag = collapse(element.tag, 32).toLowerCase();
  if (!/^[a-z][a-z0-9-]*$/u.test(tag)) return null;
  const src = typeof element.src === "string" && element.src.length <= 512 &&
    SOURCE_TAG.test(element.src) ? element.src : undefined;
  const path = typeof element.path === "string" && element.path.startsWith("/") &&
    element.path.length <= MAX_HREF ? element.path : "/";
  const href = hrefValue(element.href);
  const runtimeId = typeof element.runtimeId === "string" && /^[\w-]{1,64}$/u.test(element.runtimeId)
    ? element.runtimeId
    : undefined;
  return {
    action: "selected",
    additive: value.additive === true,
    element: {
      ...(src ? { src } : {}),
      tag,
      text: collapse(element.text, MAX_TEXT),
      path,
      ...(href === undefined ? {} : { href }),
      ...(runtimeId ? { runtimeId } : {}),
      editable: element.editable === true,
      computed: styleMap(element.computed),
    },
  };
}

function hasChanges(changes: PreviewSelectionChanges | undefined): changes is PreviewSelectionChanges {
  return Boolean(changes && (
    (changes.style && Object.keys(changes.style).length > 0) ||
    changes.text !== undefined ||
    changes.href !== undefined
  ));
}

export function previewSelectionReducer(
  state: readonly PreviewSelection[],
  action: PreviewSelectionAction,
): readonly PreviewSelection[] {
  switch (action.type) {
    case "clear":
      return state.length === 0 ? state : [];
    case "remove":
      return state.filter((selection) => selection.id !== action.id);
    case "changes":
      return state.map((selection) => {
        if (selection.id !== action.id) return selection;
        const { changes: _previous, ...rest } = selection;
        return hasChanges(action.changes) ? { ...rest, changes: action.changes } : rest;
      });
    case "add": {
      const { selection } = action;
      const same = (existing: PreviewSelection) => existing.runtimeId && selection.runtimeId
        ? existing.runtimeId === selection.runtimeId
        : existing.path === selection.path &&
          existing.src === selection.src &&
          existing.tag === selection.tag &&
          existing.text === selection.text;
      const previous = state.find(same);
      // A plain pick replaces selections nobody edited; Shift-click keeps them.
      const kept = state
        .filter((existing) => !same(existing) && (action.additive === true || hasChanges(existing.changes)))
        .slice(-(MAX_PREVIEW_SELECTIONS - 1));
      return [...kept, previous?.changes ? { ...selection, changes: previous.changes } : selection];
    }
  }
}

/** What an edit session would attach to its chip; undefined when nothing changed. */
export function pendingPreviewChanges(
  session: Pick<PreviewEditSession, "element" | "changes" | "text" | "href">,
): PreviewSelectionChanges | undefined {
  const changes: PreviewSelectionChanges = {
    ...(Object.keys(session.changes).length > 0 ? { style: session.changes } : {}),
    ...(session.text !== session.element.text ? { text: session.text } : {}),
    ...(session.href !== undefined && session.href !== session.element.href
      ? { href: session.href }
      : {}),
  };
  return hasChanges(changes) ? changes : undefined;
}

export function hasPreviewSelectionChanges(selections: readonly PreviewSelection[]): boolean {
  return selections.some((selection) => hasChanges(selection.changes));
}

function styleDeclarations(style: PreviewStyleMap | undefined): string {
  return Object.entries(style ?? {}).map(([name, value]) => `${name}: ${value}`).join("; ");
}

function parseStyleDeclarations(value: string): PreviewStyleMap {
  const output: Partial<Record<PreviewEditStyleProperty, string>> = {};
  for (const declaration of value.split(";")) {
    const separator = declaration.indexOf(":");
    if (separator < 0) continue;
    const name = declaration.slice(0, separator).trim() as PreviewEditStyleProperty;
    const propertyValue = declaration.slice(separator + 1).trim();
    if (PREVIEW_EDIT_STYLE_PROPERTIES.includes(name) && propertyValue) output[name] = propertyValue;
  }
  return output;
}

/** Human-readable list of a chip's visual edits, for titles and tooltips. */
export function previewSelectionChangeSummary(
  selection: Pick<PreviewSelection, "changes">,
): string | undefined {
  if (!hasChanges(selection.changes)) return undefined;
  const parts = Object.entries(selection.changes.style ?? {}).map(([name, value]) => `${name}: ${value}`);
  if (selection.changes.text !== undefined) parts.push(`text: "${selection.changes.text}"`);
  if (selection.changes.href !== undefined) parts.push(`href: ${selection.changes.href}`);
  return parts.join(" · ");
}

function escapeMarker(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/"/gu, "&quot;");
}

function unescapeMarker(value: string): string {
  return value.replace(/&quot;/gu, "\"").replace(/&lt;/gu, "<").replace(/&amp;/gu, "&");
}

/**
 * Selections travel inside the ordinary user text as `<spark-selection>` blocks:
 * the model reads the source position and the visual edits directly and the
 * transcript renders them as chips. No new message part or protocol is involved.
 */
export function formatPreviewSelections(
  selections: readonly PreviewSelection[],
): string {
  return selections.map((selection) => {
    const changes = hasChanges(selection.changes) ? selection.changes : undefined;
    const attributes = [
      selection.src ? `src="${escapeMarker(selection.src)}"` : "",
      `tag="${escapeMarker(selection.tag)}"`,
      `path="${escapeMarker(selection.path)}"`,
      changes?.style ? `changes="${escapeMarker(styleDeclarations(changes.style))}"` : "",
      changes?.text !== undefined ? `newtext="${escapeMarker(changes.text)}"` : "",
      changes?.href !== undefined ? `href="${escapeMarker(changes.href)}"` : "",
      selection.node ? `node="${escapeMarker(selection.node)}"` : "",
      selection.asset ? `asset="${escapeMarker(selection.asset)}"` : "",
      ...(["document", "screen", "fragment", "environment", "nodetype"] as const).flatMap((key) => selection[key] ? [`${key}="${escapeMarker(selection[key]!)}"`] : []),
    ].filter(Boolean).join(" ");
    return `<spark-selection ${attributes}>${escapeMarker(selection.text)}</spark-selection>`;
  }).join("\n");
}

const MARKER = /<(spark-selection|vv-selection)((?:\s+[a-z]+="[^"]*")+)\s*>([^<]*)<\/\1>\s*/gu;
const ATTRIBUTE = /([a-z]+)="([^"]*)"/gu;

/** Pull selection markers out of message text; the remainder renders as Markdown. */
export function splitPreviewSelections(text: string): {
  readonly selections: readonly PreviewSelection[];
  readonly text: string;
} {
  // Ordinary-message transport metadata has no place in the user's chat copy.
  text = text.replace(/<(spark-design-choice|vv-design-choice)>[^\n]*?<\/\1>\s*/gu, "")
    .replace(/<(?:spark-canvas|vivi-canvas) id="[^"]+"\s*\/>\s*/gu, "");
  if (!text.includes("<spark-selection") && !text.includes("<vv-selection")) return { selections: [], text };
  const selections: PreviewSelection[] = [];
  const remainder = text.replace(MARKER, (_match, _tag: string, rawAttributes: string, rawText: string) => {
    const attributes: Record<string, string> = {};
    for (const [, name, value] of rawAttributes.matchAll(ATTRIBUTE)) {
      attributes[name] = unescapeMarker(value);
    }
    if (!attributes.tag) return "";
    const changes: PreviewSelectionChanges = {
      ...(attributes.changes ? { style: parseStyleDeclarations(attributes.changes) } : {}),
      ...(attributes.newtext !== undefined ? { text: attributes.newtext } : {}),
      ...(attributes.href !== undefined ? { href: attributes.href } : {}),
    };
    selections.push({
      id: `marker-${selections.length}`,
      ...(attributes.src ? { src: attributes.src } : {}),
      tag: attributes.tag,
      text: unescapeMarker(rawText),
      path: attributes.path || "/",
      ...(hasChanges(changes) ? { changes } : {}),
      ...(attributes.node ? { node: attributes.node } : {}),
      ...(attributes.asset ? { asset: attributes.asset } : {}),
      ...Object.fromEntries(["document", "screen", "fragment", "environment", "nodetype"].flatMap((key) => attributes[key] ? [[key, attributes[key]]] : [])),
    });
    return "";
  });
  return { selections, text: selections.length ? remainder.trim() : text };
}

/**
 * The Creative canvas node the user has selected, as a selection chip. Canvas
 * selection is browser state the server never sees, so it reaches the Agent the
 * same way a Preview pick does: inside the next message's text, carrying the
 * node id and the asset the node shows so the Agent can generate from it.
 */
export function canvasNodeSelection(input: {
  readonly nodes: readonly ({
    readonly id: string;
    readonly title?: string | undefined;
  } & (
    | { readonly type: "asset"; readonly assetId: string }
    | { readonly type: "operation"; readonly operationId: string }
    | { readonly type: "design-system" | "app-screen" | "product-spec"; readonly documentPath: string; readonly environmentId: string; readonly screenId?: string; readonly fragmentId?: string }
  ))[];
  readonly assets: readonly {
    readonly id: string;
    readonly title?: string | null | undefined;
    readonly sourceOperationId?: string | undefined;
  }[];
  readonly selectedNodeId?: string | undefined;
  readonly product?: SparkDesignProduct;
}): PreviewSelection | undefined {
  if (!input.selectedNodeId) return undefined;
  const node = input.nodes.find((candidate) => candidate.id === input.selectedNodeId);
  if (!node) return undefined;
  if (node.type !== "asset" && node.type !== "operation") {
    const screen = input.product?.screens.find((item) => item.id === node.screenId);
    const requirement = input.product?.requirements.find((item) => item.id === node.fragmentId);
    return { id: `canvas-${node.id}`, tag: CANVAS_SELECTION_TAG, text: collapse(node.title ?? screen?.title ?? requirement?.title ?? node.documentPath, MAX_TEXT),
      path: screen?.path ?? "/", node: node.id, nodetype: node.type, document: node.documentPath, environment: node.environmentId,
      ...(node.screenId ? { screen: node.screenId } : {}), ...(node.fragmentId ? { fragment: node.fragmentId } : {}) };
  }
  const asset = node.type === "asset"
    ? input.assets.find((candidate) => candidate.id === node.assetId)
    : input.assets.find((candidate) => candidate.sourceOperationId === node.operationId);
  // An operation still running has no asset yet; the node id alone is already
  // enough for the Agent to patch, move or rename what the user pointed at.
  const assetId = node.type === "asset" ? node.assetId : asset?.id;
  const title = collapse(node.title ?? asset?.title ?? "", MAX_TEXT);
  return {
    id: `canvas-${node.id}`,
    tag: CANVAS_SELECTION_TAG,
    text: title,
    path: "/",
    node: node.id,
    ...(assetId ? { asset: assetId } : {}),
  };
}

/** `app/page.tsx:12:5` → `{ path: "app/page.tsx", line: 12 }` for the file panel. */
export function previewSelectionFileTarget(
  selection: Pick<PreviewSelection, "src">,
): { path: string; line: number } | undefined {
  const match = selection.src && /^(.+):(\d+):\d+$/u.exec(selection.src);
  return match ? { path: match[1], line: Number(match[2]) } : undefined;
}

/** `app/page.tsx:12:5` → `<h1> page.tsx:12` for chip labels. */
export function previewSelectionLabel(selection: Pick<PreviewSelection, "src" | "tag">): string {
  const target = previewSelectionFileTarget(selection);
  if (!target) return `<${selection.tag}>`;
  return `<${selection.tag}> ${target.path.slice(target.path.lastIndexOf("/") + 1)}:${target.line}`;
}

/** Computed `rgb()`/`rgba()`/hex colors → `#rrggbb` for `<input type="color">`. */
export function cssColorToHex(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(value.trim());
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((digit) => digit + digit).join("") : hex[1];
    return `#${digits.toLowerCase()}`;
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/iu.exec(value.trim());
  if (!rgb) return fallback;
  if (rgb[4] !== undefined && parseFloat(rgb[4]) === 0) return fallback;
  return `#${rgb.slice(1, 4)
    .map((channel) => Math.min(255, Number(channel)).toString(16).padStart(2, "0"))
    .join("")}`;
}
