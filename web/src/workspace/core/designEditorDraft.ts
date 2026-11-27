import type { SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { createDesignEditorState, reduceDesignEditor, type DesignEditorAction, type DesignEditorState } from "./designEditor";
import type { DesignResourceConflict } from "./designConflicts";
import { boundDesignHistory } from "./designHistory";

export interface DesignEditorDraft {
  version: 1;
  projectId: string;
  token: string;
  baselineRevision: string;
  baseline?: SparkDesignCanvasDocument;
  conflicts?: DesignResourceConflict[];
  document: SparkDesignCanvasDocument;
  updatedAt: number;
}
function sameDesignValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => sameDesignValue(value, right[index]));
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const a = left as Record<string, unknown>, b = right as Record<string, unknown>;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameDesignValue(a[key], b[key]));
}
export function hasDesignDraftChanges(draft: DesignEditorDraft, remote: SparkDesignCanvasDocument): boolean {
  const files = draft.document.files;
  return !sameDesignValue(draft.document.manifest, remote.manifest) || Object.keys(files).length !== Object.keys(remote.files).length || Object.keys(files).some((file) => !Object.prototype.hasOwnProperty.call(remote.files, file) || files[file] !== remote.files[file]);
}
export type DesignEditorWithDraftAction = DesignEditorAction | { type: "draft.restore"; requestId: string; draft: DesignEditorDraft; remote: SparkDesignCanvasDocument };
/** Recovery keeps authored changes. A known baseline permits independent remote
 * changes to merge; overlapping or unverifiable changes stay in review. */
export function reduceDesignEditorWithDraft(state: DesignEditorState, action: DesignEditorWithDraftAction): DesignEditorState {
  if (action.type !== "draft.restore") return reduceDesignEditor(state, action);
  if (state.load.requestId !== action.requestId) return state;
  if (state.dirty) return reduceDesignEditor(state, { type: "load.success", requestId: action.requestId, document: action.remote });
  if (!hasDesignDraftChanges(action.draft, action.remote)) return reduceDesignEditor(state, { type: "load.success", requestId: action.requestId, document: action.remote });
  const document = { ...action.draft.document, revision: action.draft.baselineRevision };
  const baseline = action.draft.baseline ?? (action.draft.baselineRevision === action.remote.revision ? action.remote : undefined);
  const restored = { ...createDesignEditorState(document), baseline, conflicts: action.draft.conflicts, camera: state.camera, dirty: true, epoch: 1, savedEpoch: 0, load: { status: "pending" as const, requestId: action.requestId } };
  return reduceDesignEditor(restored, { type: "load.success", requestId: action.requestId, document: action.remote });
}
export function designEditorWithDraftReducer(state: DesignEditorState, action: DesignEditorWithDraftAction): DesignEditorState {
  return boundDesignHistory(state, reduceDesignEditorWithDraft(state, action));
}
