import type { DesignMediaReference } from "../design/designMedia";
import { DESIGN_MEDIA_MAXIMUM_BYTES, resolveDesignMediaResource, type DesignMediaFetch } from "./designMediaResources";

export interface DesignMediaBlobResource { reference: string; mediaType: string; blob: Blob }
export interface DesignMediaResourceLease { resource: DesignMediaBlobResource; release: () => void }
type LoadOptions = { fetch: DesignMediaFetch; apiBase?: string; signal?: AbortSignal };
interface Entry {
  key: string;
  projectId: string;
  reference: DesignMediaReference;
  options: LoadOptions;
  controller: AbortController;
  consumers: Set<symbol>;
  promise: Promise<DesignMediaBlobResource>;
  resolve: (resource: DesignMediaBlobResource) => void;
  reject: (error: unknown) => void;
  resource?: DesignMediaBlobResource;
}
const cancelled = () => new DOMException("The media preview was closed.", "AbortError");
const capacityError = () => new Error("同时预览的素材较大，请移至需要查看的画板后重试。");

/** One pool per design document. All frames lease the same immutable Blob, so
 * postMessage does not create an ArrayBuffer and Blob copy for every artboard.
 * Only one new asset is materialized at a time, capped to the remaining shared
 * budget. Active leases cannot be evicted; inactive resources are a bounded cache.
 */
export class DesignMediaResourcePool {
  private readonly entries = new Map<string, Entry>();
  private readonly queue: Entry[] = [];
  private running = false;
  private retainedBytes = 0;
  constructor(private readonly maximumBytes = DESIGN_MEDIA_MAXIMUM_BYTES) {}

  acquire(projectId: string, reference: DesignMediaReference, options: LoadOptions): Promise<DesignMediaResourceLease> {
    if (options.signal?.aborted) return Promise.reject(options.signal.reason ?? cancelled());
    const key = JSON.stringify([projectId, reference.assetId, reference.digest]);
    let entry = this.entries.get(key);
    if (!entry) {
      let resolve!: Entry["resolve"], reject!: Entry["reject"];
      const promise = new Promise<DesignMediaBlobResource>((accept, fail) => { resolve = accept; reject = fail; });
      entry = { key, projectId, reference, options, controller: new AbortController(), consumers: new Set(), promise, resolve, reject };
      this.entries.set(key, entry); this.queue.push(entry);
    } else {
      // Map order is last use, so revisiting a frame protects its shared media
      // ahead of older inactive entries when the byte budget is reached.
      this.entries.delete(key); this.entries.set(key, entry);
    }
    const current = entry, consumer = Symbol(); current.consumers.add(consumer);
    const result = new Promise<DesignMediaResourceLease>((resolve, reject) => {
      let released = false;
      const release = () => {
        if (released) return;
        released = true; options.signal?.removeEventListener("abort", abort);
        current.consumers.delete(consumer);
        if (!current.consumers.size && !current.resource && this.entries.get(key) === current) {
          this.entries.delete(key); current.controller.abort(); current.reject(cancelled());
        }
      };
      const abort = () => { release(); reject(options.signal?.reason ?? cancelled()); };
      options.signal?.addEventListener("abort", abort, { once: true });
      current.promise.then(resource => {
        if (!released) resolve({ resource: { ...resource, reference: reference.reference }, release });
      }, error => { release(); reject(error); });
    });
    this.pump();
    return result;
  }

  /** Abort and drop a closed document's resources. The pool can be reused after
   * a React effect restart; old requests cannot populate that new lifetime. */
  clear(): void {
    for (const entry of this.entries.values()) { entry.controller.abort(); if (!entry.resource) entry.reject(cancelled()); }
    this.entries.clear(); this.queue.length = 0; this.retainedBytes = 0;
  }

  private pump(): void {
    if (this.running) return;
    this.running = true;
    void this.loadQueued().finally(() => { this.running = false; if (this.queue.length) this.pump(); });
  }

  private async loadQueued(): Promise<void> {
    while (this.queue.length) {
      const entry = this.queue.shift()!;
      if (this.entries.get(entry.key) !== entry || !entry.consumers.size) continue;
      try {
        const resource = await resolveDesignMediaResource(entry.projectId, entry.reference, {
          ...entry.options, signal: entry.controller.signal, maxBytes: this.maximumBytes,
          reserveBytes: incoming => {
            if (this.entries.get(entry.key) !== entry || entry.controller.signal.aborted) throw cancelled();
            // Account for the incoming stream as well as cached Blobs. Unknown
            // lengths grow this reservation per chunk; active leases stay pinned.
            for (const [key, cached] of this.entries) {
              if (this.retainedBytes + incoming <= this.maximumBytes) break;
              if (!cached.resource || cached.consumers.size) continue;
              this.retainedBytes -= cached.resource.blob.size; this.entries.delete(key);
            }
            if (this.retainedBytes + incoming > this.maximumBytes) throw capacityError();
          },
        });
        if (this.entries.get(entry.key) !== entry || entry.controller.signal.aborted) continue;
        const blob = new Blob([resource.bytes], { type: resource.mediaType });
        entry.resource = { reference: resource.reference, mediaType: resource.mediaType, blob };
        this.retainedBytes += blob.size; entry.resolve(entry.resource);
      } catch (error) {
        if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key);
        entry.reject(error);
      }
    }
  }
}
