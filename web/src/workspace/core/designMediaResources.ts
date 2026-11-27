import type { DesignMediaReference } from "../design/designMedia";

export interface DesignMediaResource { reference: string; mediaType: string; bytes: ArrayBuffer }
/** Bound whole-file hashing and frame transfer to the existing materialization byte budget. */
export const DESIGN_MEDIA_MAXIMUM_BYTES = 256 * 1024 * 1024;
export type DesignMediaFetch = (url: string, init: RequestInit) => Promise<Response>;
export class DesignMediaResourceLimitError extends Error {
  constructor(readonly maximumBytes: number) { super("素材过大，无法在画板中加载，请选择较小的文件。"); this.name = "DesignMediaResourceLimitError"; }
}

export async function resolveDesignMediaResource(projectId: string, reference: DesignMediaReference, options: { fetch: DesignMediaFetch; signal?: AbortSignal; apiBase?: string; maxBytes?: number; reserveBytes?: (bytes: number) => void }): Promise<DesignMediaResource> {
  const maximumBytes = Math.min(DESIGN_MEDIA_MAXIMUM_BYTES, options.maxBytes ?? DESIGN_MEDIA_MAXIMUM_BYTES);
  if (maximumBytes <= 0) throw new DesignMediaResourceLimitError(maximumBytes);
  if (!/^sha256:[0-9a-f]{64}$/.test(reference.digest)) throw new Error("素材版本信息无效，请重新选择素材。");
  // The current project and asset identity determine access, never a URL sent by the guest.
  const query = new URLSearchParams({ projectId, v: reference.digest });
  const url = `${options.apiBase ?? ""}/api/creative/assets/${encodeURIComponent(reference.assetId)}/content?${query}`;
  const response = await options.fetch(url, { signal: options.signal, credentials: "include", redirect: "error" });
  if (options.signal?.aborted) { await response.body?.cancel(); options.signal.throwIfAborted(); }
  if (!response.ok) { await response.body?.cancel(); throw new Error(response.status === 401 ? "登录已过期，请重新登录后重试。" : response.status === 403 || response.status === 404 ? "无法读取这份素材，请检查素材权限或重新选择。" : "素材加载失败，请重试。"); }
  const mediaType = (response.headers.get("Content-Type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!/^(image|video)\/[a-z0-9.+-]+$/.test(mediaType)) { await response.body?.cancel(); throw new Error("此素材不是可显示的图片或视频。"); }
  const announcedBytes = Number(response.headers.get("Content-Length"));
  if (announcedBytes > maximumBytes) { await response.body?.cancel(); throw new DesignMediaResourceLimitError(maximumBytes); }
  try { if (Number.isFinite(announcedBytes) && announcedBytes > 0) options.reserveBytes?.(announcedBytes); }
  catch (error) { await response.body?.cancel(error); throw error; }
  const reader = response.body?.getReader();
  let bytes: ArrayBuffer;
  if (reader) {
    const chunks: Uint8Array[] = []; let size = 0;
    const cancel = () => { void reader.cancel(options.signal?.reason).catch(() => undefined); };
    options.signal?.addEventListener("abort", cancel, { once: true });
    try {
      while (true) {
        options.signal?.throwIfAborted();
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength;
        if (size > maximumBytes) throw new DesignMediaResourceLimitError(maximumBytes);
        options.reserveBytes?.(size);
        chunks.push(value);
      }
    } catch (error) { await reader.cancel(error).catch(() => undefined); throw error; }
    finally { options.signal?.removeEventListener("abort", cancel); reader.releaseLock(); }
    options.signal?.throwIfAborted();
    const merged = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
    bytes = merged.buffer;
  } else bytes = await response.arrayBuffer();
  if (bytes.byteLength > maximumBytes) throw new DesignMediaResourceLimitError(maximumBytes);
  options.signal?.throwIfAborted();
  options.reserveBytes?.(bytes.byteLength);
  const digest = `sha256:${Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), byte => byte.toString(16).padStart(2, "0")).join("")}`;
  if (digest !== reference.digest) throw new Error("素材版本已变化，当前设计保留原版本；请选择需要使用的素材版本。");
  options.signal?.throwIfAborted();
  return { reference: reference.reference, mediaType, bytes };
}

export interface DesignMediaLoadState { key: string; phase: "idle" | "loading" | "ready" | "error"; completed: number; total: number; error?: string }
export type DesignMediaLoadAction = { type: "begin"; key: string; total: number } | { type: "progress"; key: string } | { type: "failure"; key: string; error: string };
export const initialDesignMediaLoadState: DesignMediaLoadState = { key: "", phase: "idle", completed: 0, total: 0 };
export function designMediaLoadReducer(state: DesignMediaLoadState, action: DesignMediaLoadAction): DesignMediaLoadState {
  if (action.type === "begin") return { key: action.key, phase: action.total ? "loading" : "ready", completed: 0, total: action.total };
  if (action.key !== state.key) return state;
  if (action.type === "failure") return { ...state, phase: "error", error: action.error };
  if (state.phase !== "loading") return state;
  const completed = Math.min(state.total, state.completed + 1);
  return { ...state, completed, phase: completed === state.total ? "ready" : "loading" };
}
