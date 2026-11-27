import test from "node:test";
import assert from "node:assert/strict";
import { createDesignFrameAdmission } from "./designFrameAdmission";

function fixture() {
  let sequence = 0;
  const jobs = new Map<number, () => void>();
  const cancelled = new Map<number, () => void>();
  const notifications: ReadonlySet<string>[] = [];
  const scheduler = createDesignFrameAdmission({
    schedule(callback) { const id = ++sequence; jobs.set(id, callback); return id; },
    cancel(id) { const callback = jobs.get(id); if (callback) cancelled.set(id, callback); jobs.delete(id); },
    notify(frames) { notifications.push(frames); },
  });
  return {
    scheduler, jobs, cancelled, notifications,
    idle() {
      assert.equal(jobs.size, 1, "only one idle job may be outstanding");
      const [id, callback] = [...jobs][0]!;
      jobs.delete(id);
      callback();
    },
    flush() {
      let calls = 0;
      while (jobs.size) { this.idle(); assert.ok(++calls <= 100, "admission must settle"); }
    },
  };
}

test("38 visible guests and two retained guests fill their bounded target one at a time", () => {
  const f = fixture();
  const visible = Array.from({ length: 38 }, (_, index) => `visible-${index}`);
  const target = [...visible, "cached-a", "cached-b"];
  f.scheduler.update(target, false, "project:page");
  assert.equal(f.scheduler.read().size, 0, "render does not synchronously create forty iframes");
  for (let count = 1; count <= target.length; count += 1) {
    f.idle();
    assert.deepEqual([...f.scheduler.read()], target.slice(0, count));
    assert.equal(f.notifications.length, count);
  }
  assert.equal(visible.filter(id => f.scheduler.read().has(id)).length, 38);
  assert.equal(f.scheduler.read().size, 40);
  assert.equal(f.jobs.size, 0);
});

test("motion preserves admitted guests, pauses creation, and resumes after settling", () => {
  const f = fixture();
  f.scheduler.update(["a", "b", "c"], false, "page");
  f.idle();
  const retained = f.scheduler.read();
  f.scheduler.update(["a", "b", "c"], true, "page");
  assert.equal(f.scheduler.read(), retained);
  assert.equal(f.jobs.size, 0);
  for (const stale of f.cancelled.values()) stale();
  assert.equal(f.scheduler.read(), retained, "a queued callback must not admit during motion");
  f.scheduler.update(["a", "b", "c"], false, "page");
  f.flush();
  assert.deepEqual([...f.scheduler.read()], ["a", "b", "c"]);
});

test("new ranking admits the latest first target and immediately drops removed guests", () => {
  const f = fixture();
  f.scheduler.update(["a", "b", "c"], false, "page");
  f.idle();
  f.scheduler.update(["a", "c", "b"], false, "page");
  for (const stale of f.cancelled.values()) stale();
  assert.deepEqual([...f.scheduler.read()], ["a"]);
  f.idle();
  assert.deepEqual([...f.scheduler.read()], ["a", "c"]);
  f.scheduler.update(["c", "d"], true, "page");
  assert.deepEqual([...f.scheduler.read()], ["c"], "eviction does not wait for an idle slot");
  assert.equal(f.jobs.size, 0);
  f.scheduler.update(["c", "d"], false, "page");
  f.flush();
  assert.deepEqual([...f.scheduler.read()], ["c", "d"]);
});

test("scope changes cannot retain same-named iframes or receive stale callbacks", () => {
  const f = fixture();
  f.scheduler.update(["same.dc.html", "old.dc.html"], false, "project-a:home");
  f.idle();
  f.scheduler.update(["same.dc.html", "new.dc.html"], false, "project-b:home");
  assert.equal(f.scheduler.read().size, 0);
  const notifications = f.notifications.length;
  for (const stale of f.cancelled.values()) stale();
  assert.equal(f.notifications.length, notifications);
  f.flush();
  assert.deepEqual([...f.scheduler.read()], ["same.dc.html", "new.dc.html"]);
});

test("equivalent targets do not starve pending work or publish redundant snapshots", () => {
  const f = fixture();
  f.scheduler.update(["a", "a", "b"], false, "page");
  const pending = [...f.jobs.keys()][0];
  f.scheduler.update(new Set(["a", "b"]), false, "page");
  assert.equal([...f.jobs.keys()][0], pending);
  f.flush();
  const final = f.scheduler.read();
  f.scheduler.update(["a", "b"], false, "page");
  assert.equal(f.scheduler.read(), final);
  assert.equal(f.notifications.length, 2);
});

test("empty targets and disposal release work without late notifications", () => {
  const f = fixture();
  f.scheduler.update(["a", "b"], false, "page");
  f.idle();
  f.scheduler.update([], false, "page");
  assert.equal(f.scheduler.read().size, 0);
  assert.equal(f.jobs.size, 0);
  f.scheduler.update(["c"], false, "page");
  f.scheduler.dispose();
  const count = f.notifications.length;
  for (const stale of f.cancelled.values()) stale();
  f.scheduler.update(["d"], false, "other");
  f.scheduler.dispose();
  assert.equal(f.jobs.size, 0);
  assert.equal(f.notifications.length, count);
});

test("an initially moving page waits, and a gesture started by notification stops the next job", () => {
  const f = fixture();
  f.scheduler.update(["a"], true, "page");
  assert.equal(f.jobs.size, 0);
  f.scheduler.update(["a"], false, "page");
  f.flush();
  assert.deepEqual([...f.scheduler.read()], ["a"]);

  const jobs: (() => void)[] = [];
  const scheduler = createDesignFrameAdmission({
    schedule(callback) { jobs.push(callback); return jobs.length; }, cancel() {},
    notify() { scheduler.update(["a", "b"], true, "page"); },
  });
  scheduler.update(["a", "b"], false, "page");
  jobs.shift()!();
  assert.deepEqual([...scheduler.read()], ["a"]);
  assert.equal(jobs.length, 0);
});
