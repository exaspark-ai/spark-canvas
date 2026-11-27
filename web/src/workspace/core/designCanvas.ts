import type { SparkCreativeCanvasDocument, SparkCreativeCanvasNode, SparkDesignProjection } from "@spark-canvas/contracts";

export type DesignCanvasNode = Exclude<SparkCreativeCanvasNode, { type: "asset" | "operation" }>;
export function isDesignCanvasNode(node: SparkCreativeCanvasNode): node is DesignCanvasNode {
  return node.type !== "asset" && node.type !== "operation";
}

// Labels stay readable at the canvas minimum zoom (0.15); reserve room above
// each row for their screen-sized title.
const ROW_GAP = 240;
const COLUMN_GAP = 80;

function screenViewport(node: Extract<DesignCanvasNode, { type: "app-screen" }>, projection?: SparkDesignProjection) {
  return node.viewport ?? projection?.product?.screens.find((screen) => screen.id === node.screenId)?.viewport ?? { width: 1440, height: 900 };
}

/** Arrange positions without discarding user-resized documents or captured page heights. */
export function arrangeDesignCanvasNodes(nodes: DesignCanvasNode[], projection?: SparkDesignProjection): DesignCanvasNode[] {
  const sized = nodes.map((node) => ({ ...node }));
  const documents = sized.filter((node) => node.type !== "app-screen");
  const pageNodes = sized.filter((node) => node.type === "app-screen");
  const screenIds = new Set(pageNodes.map((node) => node.screenId));
  const visited = new Set<string>();
  const order: string[] = [];
  const flows = projection?.product?.flows ?? [];
  const incoming = new Set(flows.map((flow) => flow.to));
  const visit = (id: string) => {
    if (visited.has(id) || !screenIds.has(id)) return;
    visited.add(id); order.push(id);
    for (const flow of flows) if (flow.from === id) visit(flow.to);
  };
  for (const node of pageNodes) if (!incoming.has(node.screenId)) visit(node.screenId);
  for (const node of pageNodes) visit(node.screenId);
  const rank = new Map(order.map((id, index) => [id, index]));
  const screens = [...pageNodes].sort((left, right) => rank.get(left.screenId)! - rank.get(right.screenId)!);
  const rows: DesignCanvasNode[][] = [];
  const columns = screens.some((node) => { const viewport = screenViewport(node, projection); return viewport.width > viewport.height; }) ? 3 : 6;
  for (let i = 0; i < screens.length; i += columns) rows.push(screens.slice(i, i + columns));
  for (let i = 0; i < documents.length; i += 3) rows.push(documents.slice(i, i + 3));
  let y = 60;
  return rows.flatMap((row) => {
    let x = 40;
    const placed = row.map((node) => { const result = { ...node, x, y }; x += node.width + COLUMN_GAP; return result; });
    y += Math.max(...row.map((node) => node.height)) + ROW_GAP;
    return placed;
  });
}

/** Preserve fixed artwork and groups while reflowing automatically positioned rows. */
export function reflowDesignCanvas(document: SparkCreativeCanvasDocument, projection?: SparkDesignProjection): SparkCreativeCanvasDocument {
  const grouped = new Set(document.groups?.flatMap((group) => group.nodeIds));
  const automatic = document.nodes.filter((node) => node.positioning === "auto" && !grouped.has(node.id));
  if (!automatic.length) return document;
  // Retain slots for manually positioned design cards: taking a page out of
  // automatic layout must not compact all its neighbours into that page's slot.
  const design = arrangeDesignCanvasNodes(document.nodes.filter(isDesignCanvasNode).filter((node) => !grouped.has(node.id)), projection);
  const arranged: SparkCreativeCanvasNode[] = design.filter((node) => node.positioning === "auto");
  const media = automatic.filter((node) => !isDesignCanvasNode(node));
  let y = design.length ? Math.max(...design.map((node) => node.y + node.height)) + ROW_GAP : 60;
  for (let i = 0; i < media.length; i += 3) {
    let x = 40;
    const row = media.slice(i, i + 3);
    for (const node of row) { arranged.push({ ...node, x, y }); x += node.width + COLUMN_GAP; }
    y += Math.max(...row.map((node) => node.height)) + ROW_GAP;
  }
  const fixed = [...document.nodes.filter((node) => node.positioning !== "auto" || grouped.has(node.id)), ...(document.groups ?? [])];
  const rows = new Map<number, SparkCreativeCanvasNode[]>();
  for (const node of arranged) rows.set(node.y, [...(rows.get(node.y) ?? []), node]);
  const positions = new Map<string, { x: number; y: number }>();
  let bottom = 60 - ROW_GAP;
  for (const [top, row] of rows) {
    y = Math.max(top, bottom + ROW_GAP);
    // Each pass moves below at least one fixed obstacle; it cannot oscillate.
    while (true) {
      const collisions = fixed.filter((other) => row.some((node) =>
        node.x < other.x + other.width + COLUMN_GAP && node.x + node.width + COLUMN_GAP > other.x &&
        y < other.y + other.height + ROW_GAP && y + node.height + ROW_GAP > other.y));
      if (!collisions.length) break;
      y = Math.max(...collisions.map((node) => node.y + node.height)) + ROW_GAP;
    }
    for (const node of row) positions.set(node.id, { x: node.x, y });
    bottom = y + Math.max(...row.map((node) => node.height));
  }
  let changed = false;
  const nodes = document.nodes.map((node) => {
    const position = positions.get(node.id);
    if (!position || position.x === node.x && position.y === node.y) return node;
    changed = true;
    return { ...node, ...position };
  });
  return changed ? { ...document, nodes } : document;
}

/** Recognize old generated grid slots, without claiming arbitrary user coordinates. */
function adoptLegacyLayout(document: SparkCreativeCanvasDocument, projection: SparkDesignProjection): SparkCreativeCanvasDocument {
  if (!document.nodes.some((node) => isDesignCanvasNode(node) && !node.positioning)) return document;
  const design = document.nodes.filter(isDesignCanvasNode);
  const nominal = design.map((node) => {
    if (node.type !== "app-screen") return node;
    const viewport = screenViewport(node, projection);
    return { ...node, height: Math.round(node.width * viewport.height / viewport.width) };
  });
  // Old rows used 120px gaps. Accept both old and current grids, with either
  // pre-capture or measured heights, so cached long pages repair on re-entry.
  const candidates = [nominal, design].flatMap((nodes) => {
    const layout = arrangeDesignCanvasNodes(nodes, projection);
    const tops = [...new Set(layout.map((node) => node.y))];
    return [layout, layout.map((node) => ({ ...node, y: node.y - tops.indexOf(node.y) * (ROW_GAP - 120) }))];
  });
  const grouped = new Set(document.groups?.flatMap((group) => group.nodeIds));
  const nodes = document.nodes.map((node) => {
    if (!isDesignCanvasNode(node) || node.positioning) return node;
    const generated = !grouped.has(node.id) && candidates.some((layout) => layout.some((slot) => slot.id === node.id && slot.x === node.x && slot.y === node.y));
    return { ...node, positioning: generated ? "auto" as const : "manual" as const,
      ...(node.type === "app-screen" ? { viewport: screenViewport(node, projection) } : {}) };
  });
  return reflowDesignCanvas({ ...document, nodes }, projection);
}

/** Stable source references survive route/title changes; coordinates remain user-owned. */
export function designCanvasReference(node: DesignCanvasNode): string {
  if (node.type === "product-spec" && !node.fragmentId) return `${node.environmentId}:product-spec`;
  return `${node.environmentId}:${node.type}:${node.type === "app-screen" ? node.screenId : node.type === "product-spec" ? node.fragmentId : node.documentPath}`;
}

export function syncDesignCanvas(document: SparkCreativeCanvasDocument, projection: SparkDesignProjection): SparkCreativeCanvasDocument {
  // Older canvases represented the whole PRD with the first requirement's id.
  // Upgrade that reference in place so showing inline documents does not duplicate it.
  const legacyPrds = document.nodes.filter((node) => node.type === "product-spec" && node.title === "PRD" && node.fragmentId);
  if (legacyPrds.length) {
    const registered = new Set(document.registeredDesignRefs ?? document.nodes.filter(isDesignCanvasNode).map(designCanvasReference));
    const legacyIds = new Set(legacyPrds.map((node) => node.id));
    const nodes = document.nodes.map((node) => {
      if (node.type !== "product-spec" || !legacyIds.has(node.id)) return node;
      registered.delete(designCanvasReference(node));
      const { fragmentId: _fragment, ...whole } = node;
      registered.add(designCanvasReference(whole));
      return whole;
    });
    document = { ...document, version: 2, nodes, registeredDesignRefs: [...registered] };
  }
  document = adoptLegacyLayout(document, projection);
  const references = new Set(document.registeredDesignRefs ?? document.nodes.filter(isDesignCanvasNode).map(designCanvasReference));
  const expected: DesignCanvasNode[] = [];
  const base = { environmentId: projection.environmentId, x: 0, y: 0, width: 440, height: 320, zIndex: 1, positioning: "auto" as const };
  if (projection.design) expected.push({ ...base, id: "", type: "design-system", documentPath: "DESIGN.md", width: 1040, height: 585 });
  if (projection.product) {
    for (const screen of projection.product.screens) expected.push({ ...base, id: "", type: "app-screen", documentPath: "PRODUCT.md", screenId: screen.id, viewport: screen.viewport ?? { width: 1440, height: 900 },
      width: Math.min(1440, Math.max(320, screen.viewport?.width ?? 1440)),
      height: Math.round(Math.min(1440, Math.max(320, screen.viewport?.width ?? 1440)) * (screen.viewport?.height ?? 900) / (screen.viewport?.width ?? 1440)) });
    expected.push({ ...base, id: "", type: "product-spec", documentPath: "PRODUCT.md", title: "PRD", width: 520, height: 585 });
  }
  const additions = expected.filter((node) => !references.has(designCanvasReference(node)));
  if (!additions.length) return document;
  const newReferences = new Set(additions.map(designCanvasReference));
  const planned = arrangeDesignCanvasNodes(expected, projection).filter((node) => newReferences.has(designCanvasReference(node)));
  const nodes = planned.map((node) => {
    const reference = designCanvasReference(node);
    references.add(reference);
    // Source order is deterministic in every window; the reference is retained separately
    // so long screen ids never overflow the existing canvas id contract.
    let hash = 2166136261;
    let second = 5381;
    for (const char of reference) { hash = Math.imul(hash ^ char.charCodeAt(0), 16777619); second = Math.imul(second, 33) ^ char.charCodeAt(0); }
    const id = `spark-design-${(hash >>> 0).toString(16)}-${(second >>> 0).toString(16)}`;
    const result = { ...node, id };
    return result;
  });
  return reflowDesignCanvas({ ...document, version: 2, nodes: [...document.nodes, ...nodes], registeredDesignRefs: [...references] }, projection);
}
