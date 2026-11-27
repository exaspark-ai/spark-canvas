export interface DesignCodeDraft { base: string; value: string }
export type DesignCodeDrafts = Record<string, DesignCodeDraft>;
export type DesignCodeDraftAction = { type: "edit"; file: string; source: string; value: string } | { type: "discard"; file: string } | { type: "restore"; drafts: unknown };
export function designCodeDraftReducer(state: DesignCodeDrafts, action: DesignCodeDraftAction): DesignCodeDrafts {
  if (action.type === "restore") {
    if (!action.drafts || typeof action.drafts !== "object" || Array.isArray(action.drafts)) return {};
    return Object.fromEntries(Object.entries(action.drafts).filter((entry): entry is [string, DesignCodeDraft] => !!entry[1] && typeof entry[1] === "object" && typeof entry[1].base === "string" && typeof entry[1].value === "string" && entry[1].base !== entry[1].value));
  }
  if (action.type === "discard" || action.value === action.source) { const next = { ...state }; delete next[action.file]; return next; }
  return { ...state, [action.file]: { base: state[action.file]?.base ?? action.source, value: action.value } };
}
export function canApplyDesignCodeDraft(draft: DesignCodeDraft, source: string | undefined): boolean { return source !== undefined && source === draft.base; }
