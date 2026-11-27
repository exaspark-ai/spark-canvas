import assert from 'node:assert/strict';
import test from 'node:test';
import { HostedCloudClient } from '../../lib/hostedCloud';

test('cloud operations use the host envelope, existing CSRF and stable keys across a lost response', async t => {
  const requests: { url: string; init: RequestInit }[] = [];
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: '__Host-spk_admin_csrf=synthetic%20csrf' } });
  t.after(() => { if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else Reflect.deleteProperty(globalThis, 'document'); });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    if (requests.length === 1) throw new TypeError('Synthetic connection loss');
    return new Response(JSON.stringify({ data: { id: 'receipt', status: 'running', result: {} } }));
  });
  const client = new HostedCloudClient('/admin/api/tasks');
  const payload = { action: 'canvas.publish', id: 'synthetic', message: 'Design change' };
  await assert.rejects(client.operate(payload), /connection loss/);
  assert.equal((await client.operate(payload)).id, 'receipt');
  assert.equal(requests[1].url, '/admin/api/tasks/canvases/operations');
  const headers = requests.map(request => new Headers(request.init.headers));
  assert.equal(headers[0].get('Idempotency-Key'), headers[1].get('Idempotency-Key'));
  assert.equal(headers[1].get('X-SPK-CSRF'), 'synthetic csrf');
  assert.equal(requests[1].init.credentials, 'same-origin');
  await client.read('/operations/receipt');
  assert.equal(requests[2].url, '/admin/api/tasks/operations/receipt');
  assert.equal(requests[2].init.method, undefined, 'polling a receipt must not redispatch the write');
});

test('cloud host is bounded to the admin API and expired sessions provide a recovery instruction', async t => {
  for (const base of ['https://foreign.example/api/tasks', '//foreign.example/api/tasks', '/api/tasks/../other', '/api/tasks/canvases/id/proxy']) {
    assert.throws(() => new HostedCloudClient(base), /Invalid cloud host/);
  }
  const client = new HostedCloudClient('/api/tasks');
  await assert.rejects(client.read('//foreign.example/path'), /Invalid cloud route/);
  t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 401 }));
  await assert.rejects(client.read('/canvases'), /登录已过期.*重新登录/);
});
