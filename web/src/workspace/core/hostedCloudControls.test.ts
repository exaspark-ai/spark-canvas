import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

test('native cloud controls await saved drafts and require an explicit publish confirmation', async t => {
  const { parseHTML } = await import('linkedom');
  const { window, document } = parseHTML('<html><body><div id="root"></div></body></html>');
  const { act, createElement: h } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  Object.assign(window.HTMLElement.prototype, { showModal() {}, close() {} });
  const root = createRoot(document.getElementById('root')!);
  t.after(async () => {
    await act(async () => root.unmount());
    for (const key of Object.keys(globals)) { if (previous[key]) Object.defineProperty(globalThis, key, previous[key]); else Reflect.deleteProperty(globalThis, key); }
  });
  const canvas = { id: 'synthetic', title: 'Product', repository: 'product', branch: 'main', directory: 'design', url: '/tasks/canvases/synthetic', ready: true, state: {} };
  const writes: Record<string, unknown>[] = [], blocking: boolean[] = [];
  class Client {
    async operate(payload: Record<string, unknown>) { writes.push(payload); return { id: 'receipt', status: 'succeeded', result: { resource: canvas } }; }
    async read() { return { items: [] }; }
  }
  const url = new URL('../../components/HostedCloudControls.tsx', import.meta.url);
  const nativeRequire = createRequire(url), exports: Record<string, any> = {};
  runInNewContext(ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText, {
    exports, ...globals, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setInterval: () => 1, clearInterval() {}, setTimeout, clearTimeout, AbortController, Error,
    require(name: string) { if (name.endsWith('.css')) return {}; return name === '../lib/hostedCloud' ? { HostedCloudClient: Client } : nativeRequire(name); },
  });
  let failSave = true, saveFinished: (() => void) | undefined;
  const prepare = async () => { if (failSave) throw new Error('Apply your code draft first'); await new Promise<void>(resolve => { saveFinished = resolve; }); };
  const props = { cloud: { apiBase: '/api/tasks', libraryUrl: '/tasks/canvases', canvas }, prepare, onBlockingChange: (value: boolean) => blocking.push(value) };
  await act(async () => root.render(h(exports.HostedCloudControls, props)));
  const sync = () => document.querySelector<HTMLButtonElement>('button[title="同步远端"]')!;
  await act(async () => sync().click());
  assert.equal(writes.length, 0);
  assert.match(document.querySelector('[role="alert"]')?.textContent ?? '', /Apply your code draft first/);
  failSave = false;
  await act(async () => sync().click());
  assert.equal(writes.length, 0, 'save must finish before Git sync starts');
  assert.equal(sync().disabled, true);
  assert.equal(blocking.at(-1), true);
  await act(async () => saveFinished!());
  assert.equal(writes[0].action, 'canvas.sync');
  assert.equal(sync().disabled, false);
  await act(async () => document.querySelector<HTMLButtonElement>('.cloud-publish')!.click());
  await act(async () => saveFinished!());
  assert.equal(writes.length, 1, 'opening the confirmation does not push Git changes');
  assert.equal(document.querySelector('dialog')?.getAttribute('aria-label'), '提交设计');
  await act(async () => document.querySelector('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
  assert.equal(writes.length, 1);
  await act(async () => saveFinished!());
  assert.equal(writes[1].action, 'canvas.publish');
  assert.equal(document.querySelector('dialog'), null);
  await act(async () => root.render(h(exports.HostedCloudControls, { ...props, readOnly: true })));
  assert.equal(sync(), null);
  assert.equal(document.querySelector('.cloud-publish'), null);
  assert.ok(document.querySelector('.cloud-branch'), 'read-only users may still choose an existing workspace');
});
