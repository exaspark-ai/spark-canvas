import { sparkCreativeSelectionLineage } from "./creativeWorkspace";

export type DesignMediaLineage = ReturnType<typeof sparkCreativeSelectionLineage>;
export type DesignMediaLineageRole = "source" | "child" | "unrelated";

/** Direct references share the original media canvas's source/child semantics.
 * Pass every scene edge so a source on another page can still be located. */
export function designMediaSelectionLineage(
  edges: readonly { from: { id: string }; to: { id: string } }[],
  selectedId?: string,
): DesignMediaLineage {
  return sparkCreativeSelectionLineage(edges.map(edge => ({ source: edge.from.id, target: edge.to.id })), selectedId);
}

/** Apply only to media cards; design artboards, notes and groups stay unchanged. */
export function designMediaLineageRole(id: string, selectedId: string | undefined, lineage: DesignMediaLineage): DesignMediaLineageRole | undefined {
  if (!lineage.related || id === selectedId) return undefined;
  if (lineage.parents.includes(id)) return "source";
  if (lineage.children.includes(id)) return "child";
  return "unrelated";
}
