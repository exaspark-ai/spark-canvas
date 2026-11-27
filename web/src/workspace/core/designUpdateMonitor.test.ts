import assert from "node:assert/strict";
import test from "node:test";
import { createDesignUpdateMonitor, type DesignUpdate } from "./designUpdateMonitor";

test("two subscribers share one request, observe changes and reconnect without overlapping polls", async () => {
  const requests: { signal: AbortSignal; resolve: (result: { generation: number }) => void; reject: (error: Error) => void }[] = [];
  const timers = new Set<() => void>();
  const monitor = createDesignUpdateMonitor(signal => new Promise((resolve, reject) => requests.push({signal,resolve,reject})), callback => {
    timers.add(callback); return () => { timers.delete(callback); };
  });
  const first: DesignUpdate[] = [], second: DesignUpdate[] = [];
  const stopFirst = monitor.subscribe(update => first.push(update));
  const stopSecond = monitor.subscribe(update => second.push(update));
  assert.equal(requests.length, 1);
  assert.equal(timers.size, 0);
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  const tick = () => { const callback = [...timers][0]!; timers.delete(callback); callback(); };
  requests[0].resolve({generation: 7}); await settle();
  assert.deepEqual(first, [{online:true,changed:true}]); assert.deepEqual(second, first);
  tick(); assert.equal(requests.length, 2); assert.equal(timers.size, 0);
  requests[1].resolve({generation: 7}); await settle();
  assert.deepEqual(first.at(-1), {online:true,changed:false});
  tick(); requests[2].reject(new Error("disconnected")); await settle();
  assert.deepEqual(first.at(-1), {online:false,changed:false});
  tick(); requests[3].resolve({generation: 8}); await settle();
  assert.deepEqual(first.at(-1), {online:true,changed:true});
  stopFirst(); assert.equal(timers.size, 1);
  tick(); stopSecond(); assert.equal(requests[4].signal.aborted, true);
  requests[4].resolve({generation: 9}); await settle();
  assert.equal(timers.size, 0); assert.equal(second.length, 4);
});
