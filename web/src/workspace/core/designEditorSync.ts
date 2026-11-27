import type { SparkDesignCanvasDocument } from "@spark-canvas/contracts";
import { sameDesignValue } from "./designHistory";

export function sameDesignDocumentContent(left: SparkDesignCanvasDocument, right: SparkDesignCanvasDocument): boolean {
  return sameDesignValue(left.manifest, right.manifest) && sameDesignValue(left.files, right.files);
}

/** Save only after active editing and queued reads have settled. */
export function designEditorCanSave(input: { dirty: boolean; editing: boolean; saveStatus: string; loadStatus: string; refreshQueued?: boolean }): boolean {
  return input.dirty && !input.editing && input.saveStatus === "idle" && input.loadStatus !== "pending" && !input.refreshQueued;
}

/** A cached document is viewable until the filesystem read confirms it. */
export function designPendingReadAllowsAction(type: string): boolean {
  return ["camera.set", "page.set", "selection.set", "tool.set", "space.set", "notes.layout", "load.queue", "load.defer", "load.begin", "load.error", "load.success", "load.local", "document.replace", "draft.restore", "media.sync", "media.ack", "gesture.cancel"].includes(type);
}

/**
 * What a manual refresh does first. Before the canvas has opened, nothing while its first read is on its way (that
 * read brings the latest), and that read again when it failed. Once open: nothing while an edit is under way; settle
 * a save conflict (a recovery copy of the edits, then the latest); save unsaved edits; then read the files again.
 */
export function designReloadStep(input: { opened: boolean; reading: boolean; editing: boolean; dirty: boolean; conflict: boolean }): "skip" | "open" | "wait" | "resolve" | "save" | "read" {
  if (!input.opened) return input.reading ? "skip" : "open";
  if (input.editing) return "wait";
  if (input.conflict) return "resolve";
  return input.dirty ? "save" : "read";
}

/** ⌘R, Ctrl+R and F5 refresh the shown canvas, as they reload a page in a browser. */
export function isCanvasReloadShortcut(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }): boolean {
  return event.key === "F5" || ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "r");
}

/** Reconsider revisions after a read or save settles; observing them early drops updates. */
export function designProjectionNeedsRead(input: {
  projectionRevision?: string; documentRevision: string; observedRevision?: string;
  initialized: boolean; loading: boolean; saving: boolean;
}): boolean {
  return !!input.projectionRevision && input.initialized && !input.loading && !input.saving
    && input.projectionRevision !== input.documentRevision && input.projectionRevision !== input.observedRevision;
}
