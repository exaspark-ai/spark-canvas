import type { DesignSceneHistoryEntry, DesignSceneMedia, DesignSceneMediaChange, DesignSceneMediaPatch, DesignSceneState } from "./designScene";

/** A retired request form/placeholder becomes a placement, never another request. */
export function adoptDesignSceneMediaSuccessors(state: DesignSceneState, incoming: Record<string, DesignSceneMedia>): DesignSceneState {
  const replacements = new Map<string, DesignSceneMedia[]>();
  for (const old of Object.values(state.media)) {
    if (incoming[old.id] || old.kind === "asset") continue;
    const successors = Object.values(incoming).filter(next => !state.media[next.id] && next.kind !== "draft" && (
      old.kind === "draft" ? !!old.requestId && next.requestId === old.requestId
        : !!old.operationId && next.operationId === old.operationId && next.kind === "asset" && next.id.startsWith(`${old.id}_`) && /^\d+$/.test(next.id.slice(old.id.length + 1))
    ));
    if (successors.length) replacements.set(old.id, successors);
  }
  if (!replacements.size) return state;
  const selection = (ids: string[]) => [...new Set(ids.flatMap(id => replacements.get(id)?.map(next => next.id) ?? [id]))];
  const changes = state.mediaChanges.flatMap((change): DesignSceneMediaChange[] => {
    const next = replacements.get(change.id), old = state.media[change.id];
    if (!next || change.type === "group.patch") return [change];
    if (change.type === "remove") return change.fallbackPage === undefined ? [] : next.map(item => ({ ...change, id: item.id, type: "patch", patch: { page: change.fallbackPage } }));
    if (change.type === "restore") return [];
    // Accepted drafts retain their world geometry. Fan-out cards retain their
    // own size/offset and receive only the pending transform from the anchor.
    const source = old.source as { x?: number; y?: number; width?: number; height?: number } | undefined;
    return next.map(item => {
      const patch = { ...change.patch };
      if (old.kind === "operation") {
        if (patch.x !== undefined) patch.x = item.x + patch.x - (source?.x ?? old.x);
        if (patch.y !== undefined) patch.y = item.y + patch.y - (source?.y ?? old.y);
        if (patch.w !== undefined) patch.w = item.w * patch.w / (source?.width ?? old.w);
        if (patch.h !== undefined) patch.h = item.h * patch.h / (source?.height ?? old.h);
      }
      return { ...change, id: item.id, patch };
    });
  });
  const effective = { ...incoming };
  for (const change of changes) if (change.type === "patch" && effective[change.id]) effective[change.id] = { ...effective[change.id], ...change.patch };
  function rebase(snapshot: DesignSceneMedia, old: DesignSceneMedia, next: DesignSceneMedia, fields: readonly (keyof DesignSceneMediaPatch)[]): DesignSceneMedia {
    const item = { ...next, groupSource: snapshot.group === next.group ? next.groupSource : snapshot.groupSource };
    for (const field of fields) {
      if (field === "x" || field === "y" || field === "zIndex") Object.assign(item, { [field]: (next[field] ?? 0) + (snapshot[field] ?? 0) - (old[field] ?? 0) });
      else if (field === "w" || field === "h") item[field] = next[field] * snapshot[field] / old[field];
      else Object.assign(item, { [field]: snapshot[field] });
    }
    return item;
  }
  function history<T extends DesignSceneHistoryEntry>(entry: T): T {
    return { ...entry, selection: selection(entry.selection), mediaEdits: entry.mediaEdits.flatMap(edit => {
      const successors = replacements.get(edit.id), old = state.media[edit.id];
      if (!successors) return [edit];
      // Creation/removal of a request form cannot create or cancel a live job.
      if (!edit.fields || !edit.before || !edit.after) return [];
      return successors.map(item => {
        const next = effective[item.id];
        return { ...edit, id: item.id, before: rebase(edit.before!, old, next, edit.fields!), after: rebase(edit.after!, old, next, edit.fields!) };
      });
    }) };
  }
  const keep = (entry: DesignSceneHistoryEntry) => entry.designChanged || entry.mediaEdits.length > 0 || !!entry.groupEdits?.length;
  return { ...state, selection: selection(state.selection), mediaChanges: changes, past: state.past.map(history).filter(keep), future: state.future.map(history).filter(keep), gesture: state.gesture && history(state.gesture) };
}
