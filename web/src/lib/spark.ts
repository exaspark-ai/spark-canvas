import { SparkApiError } from "./apiFailure";
export const SPARK_API = typeof document === "undefined" ? "" : document.querySelector<HTMLMetaElement>('meta[name="spark-api-base"]')?.content ?? "";
export const sparkUrl = (url: string) => SPARK_API && url.startsWith('/api/') ? SPARK_API + url : url;
export type JsonRequestOptions = RequestInit & { timeoutMs?: number };

export async function canvasFetch(url: string, init: RequestInit = {}, options: { timeoutMs?: number } = {}): Promise<Response> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 30_000);
  return fetch(sparkUrl(url), { ...init, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
}
export async function jsonRequest<T>(url: string, options: JsonRequestOptions = {}): Promise<T> {
  const { timeoutMs, ...init } = options;
  const response = await canvasFetch(url, init, { timeoutMs });
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: string; error?: string; code?: string };
    throw new SparkApiError(body.message ?? body.error ?? `Request failed (${response.status})`, { status: response.status, code: body.code });
  }
  return response.json() as Promise<T>;
}
const pending = new Map<string, string>();
export async function jsonMutation<T>(url: string, method: string, value: unknown, options: JsonRequestOptions = {}): Promise<T> {
  // Older local servers may still be running while their web bundle is updated.
  const body = JSON.stringify(value);
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Spark-Canvas": "local", "X-Vv-Canvas": "local" };
  let fingerprint = '';
  if (SPARK_API) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(method + url + body));
    fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    const key = pending.get(fingerprint) ?? crypto.randomUUID();
    pending.set(fingerprint, key);
    if (pending.size > 50) pending.delete(pending.keys().next().value!);
    headers['Idempotency-Key'] = key;
    const cookie = document.cookie.split(';').map(x => x.trim()).find(x => x.startsWith('__Host-spk_admin_csrf=') || x.startsWith('spk_admin_csrf='));
    if (cookie) headers['X-SPK-CSRF'] = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
  }
  try {
    const result = await jsonRequest<T>(url, { ...options, method, headers: { ...headers, ...options.headers }, body });
    if (fingerprint) pending.delete(fingerprint);
    return result;
  } catch (error) {
    if (fingerprint && error instanceof SparkApiError && error.code === 'ADMIN_TASK_GIT_BUSY') pending.delete(fingerprint);
    throw error;
  }
}
