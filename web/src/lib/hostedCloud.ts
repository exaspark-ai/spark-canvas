export type CloudCanvas = {
  id: string; title: string; repository: string; branch: string; baseBranch?: string; directory: string; ready: boolean; url: string;
  state: { commit?: string; dirty?: boolean; conflict?: boolean; compareUrl?: string };
};
export type CloudBinding = { apiBase: string; libraryUrl: string; canvas: CloudCanvas };
export type CloudReceipt = { id: string; status: 'running' | 'succeeded' | 'rejected' | 'unknown'; result: { resource?: CloudCanvas; code?: string } };

/** Cloud management stays on the authenticated host, separate from document proxy URLs. */
export class HostedCloudClient {
  private keys = new Map<string, string>();
  constructor(private base: string) {
    if (!/^\/(?:admin\/)?api\/tasks$/.test(base)) throw new Error('Invalid cloud host');
  }
  async read<T>(path: string, signal?: AbortSignal): Promise<T> {
    return this.request<T>(path, { signal });
  }
  async operate(payload: Record<string, unknown>): Promise<CloudReceipt> {
    const body = JSON.stringify(payload);
    const key = this.keys.get(body) ?? crypto.randomUUID();
    this.keys.set(body, key);
    const cookie = document.cookie.split(';').map(value => value.trim()).find(value => /^(?:__Host-)?spk_admin_csrf=/.test(value));
    const result = await this.request<CloudReceipt>('/canvases/operations', {
      method: 'POST', body, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key,
        'X-SPK-CSRF': cookie ? decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1)) : '' },
    });
    // A receipt is durable. Its outcome is read using its id, never by replaying a write.
    this.keys.delete(body);
    return result;
  }
  private async request<T>(path: string, init: RequestInit): Promise<T> {
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Invalid cloud route');
    const timeout = AbortSignal.timeout(30_000);
    const response = await fetch(this.base + path, { ...init, credentials: 'same-origin',
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(response.status === 401 ? '登录已过期。请通过「全部画布」重新登录后重试。' : body.message || `请求失败 (${response.status})，请重试。`);
    return body.data as T;
  }
}
