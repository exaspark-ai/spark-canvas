import test from "node:test";
import assert from "node:assert/strict";
import { createDesignCameraUpdates } from "./designCameraUpdates";

test("high frequency wheel deltas accumulate, pointer release flushes, and cancelled views never commit later", () => {
  const callbacks = new Map<number, () => void>(), commits: {x:number;y:number;scale:number}[] = []; let ticket = 0;
  const updates = createDesignCameraUpdates(camera => commits.push(camera), callback => { callbacks.set(++ticket, callback); return ticket; }, id => { callbacks.delete(id); });
  const initial = { x: 0, y: 0, scale: 1 };
  for (let index = 0; index < 120; index++) { const camera = updates.read(initial); updates.schedule({ ...camera, x: camera.x + 2, y: camera.y - 3 }); }
  assert.equal(callbacks.size, 1);
  assert.deepEqual(commits, []);
  updates.flush();
  assert.deepEqual(commits, [{ x: 240, y: -360, scale: 1 }]);
  assert.equal(callbacks.size, 0);
  updates.schedule({ x: 999, y: 999, scale: 2 }); updates.cancel();
  assert.equal(callbacks.size, 0); assert.equal(commits.length, 1);
  updates.schedule({ x: 10, y: 20, scale: 1 }); [...callbacks.values()][0]!();
  assert.equal(commits.length, 2); assert.deepEqual(commits[1], { x: 10, y: 20, scale: 1 });
});

test("painted positions keep accumulating between frames and commit exactly on release", () => {
  const frames = new Map<number, () => void>(), painted: {x:number;y:number;scale:number}[] = [], committed: typeof painted = [];
  let serial = 0;
  const updates = createDesignCameraUpdates(camera => committed.push(camera), callback => { frames.set(++serial, callback); return serial; }, id => frames.delete(id), camera => painted.push(camera));
  const original = {x:0,y:0,scale:1};
  for (let frame = 0; frame < 20; frame++) {
    for (let event = 0; event < 6; event++) {
      const camera = updates.read(original);
      updates.schedule({...camera,x:camera.x+2,y:camera.y-3});
    }
    const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback());
  }
  assert.equal(painted.length, 20);
  assert.equal(committed.length, 0);
  assert.deepEqual(updates.read(original), {x:240,y:-360,scale:1});
  updates.flush();
  assert.deepEqual(committed, [{x:240,y:-360,scale:1}]);
  assert.equal(frames.size, 0);
  updates.schedule({x:1000,y:2000,scale:2}); updates.cancel();
  assert.deepEqual(updates.read(original), original);
  assert.equal(committed.length, 1);
});

test("a wheel or pinch burst enters motion once while every frame paints and settlement commits the last position", () => {
  const callbacks = new Map<number, () => void>(), motion: boolean[] = [];
  const painted: { x: number; y: number; scale: number }[] = [], committed: typeof painted = [];
  let ticket = 0;
  const updates = createDesignCameraUpdates(camera => committed.push(camera), callback => { callbacks.set(++ticket, callback); return ticket; }, id => callbacks.delete(id), camera => painted.push(camera), moving => motion.push(moving));
  const original = { x: 0, y: 0, scale: 1 };
  for (let frame = 0; frame < 60; frame++) {
    for (let event = 0; event < 4; event++) {
      const camera = updates.read(original);
      updates.schedule({ x: camera.x + 2, y: camera.y - 3, scale: camera.scale + .01 });
    }
    const pending = [...callbacks.values()]; callbacks.clear(); pending.forEach(callback => callback());
  }
  assert.deepEqual(motion, [true], "high-frequency input must not schedule repeated React motion updates");
  assert.equal(painted.length, 60);
  assert.equal(committed.length, 0);
  const final = updates.read(original);
  updates.flush(); updates.flush();
  assert.deepEqual(committed, [final]);
  assert.deepEqual(motion, [true, false]);
  updates.schedule({ x: 100, y: 200, scale: 2 }); updates.cancel(); updates.cancel();
  assert.deepEqual(motion, [true, false, true, false]);
  assert.equal(callbacks.size, 0);
  assert.deepEqual(updates.read(original), original, "cancelled camera updates cannot commit after a view change");
  assert.deepEqual(committed, [final]);
});
