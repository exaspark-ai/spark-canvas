import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { AUTO_TRAILER, copyName, createCanvasSync, withCopies } from "../sync";
import { canonicalLocation } from "../projects";

const run = promisify(execFile);
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
async function git(cwd: string, args: string[]) {
  return (await run("git", args, { cwd, env: { ...environment, LC_ALL: "C" } })).stdout;
}
const CANVAS = "design/project";
const manifest = (boards: Record<string, Record<string, unknown>>) => `${JSON.stringify({ v: 3, title: "Shop", pages: [{ id: "p1", name: "Home" }], boards, order: Object.keys(boards) }, null, 2)}\n`;
const BOARDS = {
  "home.dc.html": { x: 0, y: 0, w: 1440, h: 900, page: "p1", title: "Home" },
  "menu.dc.html": { x: 1520, y: 0, w: 1440, h: 900, page: "p1", title: "Menu" },
};

async function identity(path: string) {
  await git(path, ["config", "user.name", "Canvas Test"]);
  await git(path, ["config", "user.email", "canvas@example.test"]);
  await git(path, ["config", "commit.gpgsign", "false"]);
}

/** A remote and two clones of one repository holding a canvas, like two computers. */
async function computers(t: { after(fn: () => Promise<void>): void }) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "spark-canvas-sync-test-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const remote = join(dir, "remote.git");
  await git(dir, ["init", "--quiet", "--bare", "-b", "main", remote]);
  const a = join(dir, "a"), b = join(dir, "b");
  await git(dir, ["clone", "--quiet", remote, a]);
  await identity(a);
  await git(a, ["checkout", "--quiet", "-b", "main"]);
  await mkdir(join(a, CANVAS), { recursive: true });
  await writeFile(join(a, CANVAS, "canvas.json"), manifest(BOARDS));
  await writeFile(join(a, CANVAS, "home.dc.html"), "<x-dc>Home</x-dc>\n");
  await writeFile(join(a, CANVAS, "menu.dc.html"), "<x-dc>Menu</x-dc>\n");
  await writeFile(join(a, "README.md"), "Shop\n");
  await git(a, ["add", "-A"]);
  await git(a, ["commit", "--quiet", "-m", "Start"]);
  await git(a, ["push", "--quiet", "-u", "origin", "main"]);
  await git(dir, ["clone", "--quiet", remote, b]);
  await identity(b);
  return { dir, remote, a, b };
}

function canvasSync(root: string, options: { now?: () => number; offlineNoticeMs?: number } = {}) {
  const canvasRoot = join(root, CANVAS);
  const path = (file: string) => join(canvasRoot, file.replace(/^design\//, ""));
  return createCanvasSync({
    root, canvasRoot, enabled: () => true, quietMs: 0, timers: false, ...options,
    files: {
      read: (file) => readFile(path(file), "utf8").catch(() => undefined),
      write: (file, content) => writeFile(path(file), content),
      remove: (file) => unlink(path(file)),
    },
  });
}
const remoteFile = (remote: string, file: string) => git(remote, ["show", `main:${file}`]);

test("a canvas edit is committed and sent by itself, and nothing outside the canvas goes with it", async (t) => {
  const { remote, a } = await computers(t);
  await writeFile(join(a, CANVAS, "home.dc.html"), "<x-dc>Home, new hero</x-dc>\n");
  await writeFile(join(a, "README.md"), "Shop, unsaved notes\n");
  const status = await canvasSync(a).run();
  assert.equal(status.available, true);
  assert.equal(status.follows, "main");
  assert.equal(status.notice, undefined);
  assert.ok(status.lastSyncedAt);
  assert.equal(await remoteFile(remote, `${CANVAS}/home.dc.html`), "<x-dc>Home, new hero</x-dc>\n");
  assert.equal(await remoteFile(remote, "README.md"), "Shop\n");
  assert.match(await git(remote, ["log", "-1", "--format=%B", "main"]), new RegExp(AUTO_TRAILER));
  assert.match(await git(a, ["status", "--porcelain"]), /README\.md/);
});

test("the latest arrives by itself when only the other computer changed the canvas", async (t) => {
  const { a, b } = await computers(t);
  await writeFile(join(b, CANVAS, "menu.dc.html"), "<x-dc>Menu, prices</x-dc>\n");
  await canvasSync(b).run();
  await canvasSync(a).run();
  assert.equal(await readFile(join(a, CANVAS, "menu.dc.html"), "utf8"), "<x-dc>Menu, prices</x-dc>\n");
});

test("edits to different boards on both computers merge, positions and titles included", async (t) => {
  const { remote, a, b } = await computers(t);
  await writeFile(join(b, CANVAS, "menu.dc.html"), "<x-dc>Menu, prices</x-dc>\n");
  await writeFile(join(b, CANVAS, "canvas.json"), manifest({ ...BOARDS, "menu.dc.html": { ...BOARDS["menu.dc.html"], title: "Menu and prices" } }));
  await canvasSync(b).run();
  await writeFile(join(a, CANVAS, "home.dc.html"), "<x-dc>Home, new hero</x-dc>\n");
  await writeFile(join(a, CANVAS, "canvas.json"), manifest({ ...BOARDS, "home.dc.html": { ...BOARDS["home.dc.html"], x: 40 } }));
  const status = await canvasSync(a).run();
  assert.equal(status.notice, undefined);
  for (const root of [a]) {
    assert.equal(await readFile(join(root, CANVAS, "home.dc.html"), "utf8"), "<x-dc>Home, new hero</x-dc>\n");
    assert.equal(await readFile(join(root, CANVAS, "menu.dc.html"), "utf8"), "<x-dc>Menu, prices</x-dc>\n");
  }
  const merged = JSON.parse(await remoteFile(remote, `${CANVAS}/canvas.json`));
  assert.equal(merged.boards["home.dc.html"].x, 40);
  assert.equal(merged.boards["menu.dc.html"].title, "Menu and prices");
  assert.equal((await git(a, ["status", "--porcelain"])).trim(), "");
  assert.equal((await git(a, ["rev-list", "--count", "HEAD...@{u}"])).trim(), "0");
});

test("a board changed on both computers keeps both versions, says so once, and the person keeps one", async (t) => {
  const { remote, a, b } = await computers(t);
  await writeFile(join(b, CANVAS, "home.dc.html"), "<x-dc>Home from b</x-dc>\n");
  await canvasSync(b).run();
  await writeFile(join(a, CANVAS, "home.dc.html"), "<x-dc>Home from a</x-dc>\n");
  const sync = canvasSync(a);
  const status = await sync.run();
  assert.equal(status.notice?.kind, "both");
  assert.deepEqual(status.notice?.boards, [{ file: "home.dc.html", copy: "home.other.dc.html", title: "Home" }]);
  assert.equal(await readFile(join(a, CANVAS, "home.dc.html"), "utf8"), "<x-dc>Home from a</x-dc>\n");
  assert.equal(await readFile(join(a, CANVAS, "home.other.dc.html"), "utf8"), "<x-dc>Home from b</x-dc>\n");
  const index = JSON.parse(await remoteFile(remote, `${CANVAS}/canvas.json`));
  assert.equal(index.boards["home.other.dc.html"].title, "Home · other version");
  assert.equal(index.boards["home.other.dc.html"].x, 1520);
  assert.deepEqual(index.order, ["home.dc.html", "home.other.dc.html", "menu.dc.html"]);
  assert.doesNotMatch(await readFile(join(a, CANVAS, "home.dc.html"), "utf8"), /<<<<<<<|>>>>>>>/);
  // Asked again, the notice is the same one; answered, it goes.
  assert.equal((await sync.status()).notice?.id, status.notice!.id);
  const after = await sync.resolve(status.notice!.id, "other");
  assert.equal(after.notice, undefined);
  assert.equal(await readFile(join(a, CANVAS, "home.dc.html"), "utf8"), "<x-dc>Home from b</x-dc>\n");
  await assert.rejects(readFile(join(a, CANVAS, "home.other.dc.html"), "utf8"));
  assert.equal(JSON.parse(await readFile(join(a, CANVAS, "canvas.json"), "utf8")).boards["home.other.dc.html"], undefined);
});

test("other changes in the folder that stop it updating are said once, not retried as failures", async (t) => {
  const { a, b } = await computers(t);
  await writeFile(join(b, "README.md"), "Shop, from b\n");
  await git(b, ["commit", "--quiet", "-am", "Readme"]);
  await git(b, ["push", "--quiet"]);
  await writeFile(join(a, "README.md"), "Shop, local notes\n");
  const sync = canvasSync(a);
  const status = await sync.run();
  assert.equal(status.notice?.kind, "blocked");
  assert.equal((await sync.run()).notice?.id, status.notice!.id);
  assert.equal(await readFile(join(a, "README.md"), "utf8"), "Shop, local notes\n");
});

test("a local commit outside the canvas is never sent; the canvas waits and says so once", async (t) => {
  const { remote, a } = await computers(t);
  await writeFile(join(a, "README.md"), "Shop, committed here, not sent\n");
  await git(a, ["commit", "--quiet", "-am", "Readme, local only"]);
  await writeFile(join(a, CANVAS, "home.dc.html"), "<x-dc>Home, new hero</x-dc>\n");
  const sync = canvasSync(a);
  const status = await sync.run();
  assert.equal(status.notice?.kind, "blocked");
  assert.equal((await sync.run()).notice?.id, status.notice!.id);
  assert.equal(await remoteFile(remote, "README.md"), "Shop\n");
  assert.equal(await remoteFile(remote, `${CANVAS}/home.dc.html`), "<x-dc>Home</x-dc>\n");
  // Once the person sends their own commit, the canvas goes out by itself.
  await git(a, ["push", "--quiet"]);
  await writeFile(join(a, CANVAS, "menu.dc.html"), "<x-dc>Menu, new</x-dc>\n");
  const after = await sync.run();
  assert.equal(after.notice, undefined);
  assert.equal(await remoteFile(remote, `${CANVAS}/home.dc.html`), "<x-dc>Home, new hero</x-dc>\n");
  assert.equal(await remoteFile(remote, `${CANVAS}/menu.dc.html`), "<x-dc>Menu, new</x-dc>\n");
});

test("offline, changes wait quietly; after a while it says so once, and back online it sends them", async (t) => {
  const { dir, remote, a } = await computers(t);
  let clock = 1_000_000;
  const sync = canvasSync(a, { now: () => clock, offlineNoticeMs: 60_000 });
  await git(a, ["remote", "set-url", "origin", join(dir, "missing.git")]);
  await writeFile(join(a, CANVAS, "home.dc.html"), "<x-dc>Home, offline</x-dc>\n");
  let status = await sync.run();
  assert.equal(status.offline, true);
  assert.equal(status.notice, undefined);
  clock += 61_000;
  status = await sync.run();
  assert.equal(status.notice?.kind, "offline");
  await git(a, ["remote", "set-url", "origin", remote]);
  status = await sync.run();
  assert.equal(status.offline, false);
  assert.equal(status.notice, undefined);
  assert.equal(await remoteFile(remote, `${CANVAS}/home.dc.html`), "<x-dc>Home, offline</x-dc>\n");
});

test("history lists who changed which boards, and one board can be put back", async (t) => {
  const { a } = await computers(t);
  const sync = canvasSync(a);
  const first = (await git(a, ["rev-parse", "HEAD"])).trim();
  await writeFile(join(a, CANVAS, "home.dc.html"), "<x-dc>Home, second</x-dc>\n");
  await sync.run();
  const entries = await sync.history();
  assert.equal(entries.length, 2);
  assert.equal(entries[0]!.auto, true);
  assert.equal(entries[0]!.author, "Canvas Test");
  assert.deepEqual(entries[0]!.boards, [{ file: "home.dc.html", title: "Home", change: "changed" }]);
  assert.equal(entries[1]!.commit, first);
  await sync.restore(first, "home.dc.html");
  assert.equal(await readFile(join(a, CANVAS, "home.dc.html"), "utf8"), "<x-dc>Home</x-dc>\n");
  await assert.rejects(sync.restore("0".repeat(40), "../README.md"));
});

test("Spark Canvas's own folder never shows among the repository's changes", async (t) => {
  const { a } = await computers(t);
  await canvasSync(a).run();
  await mkdir(join(a, ".spark-canvas"), { recursive: true });
  await writeFile(join(a, ".spark-canvas", "view.json"), "{}\n");
  assert.equal((await git(a, ["status", "--porcelain"])).trim(), "");
  assert.match(await readFile(join(a, ".git", "info", "exclude"), "utf8"), /^\.spark-canvas\/$/m);
});

test("opening a canvas from another checkout opens the one on the default branch", async (t) => {
  const { a } = await computers(t);
  const work = join(a, "..", "work");
  await git(a, ["worktree", "add", "--quiet", "-b", "agent-draft", work]);
  assert.deepEqual(await canonicalLocation(await realpath(work), CANVAS), { root: a, canvasDirectory: CANVAS });
  assert.deepEqual(await canonicalLocation(a, CANVAS), { root: a, canvasDirectory: CANVAS });
  assert.deepEqual(await canonicalLocation(await realpath(work), "design/elsewhere"), { root: await realpath(work), canvasDirectory: "design/elsewhere" });
});

test("a kept copy is named beside its board and placed to its right", () => {
  assert.equal(copyName("home.dc.html", () => false), "home.other.dc.html");
  assert.equal(copyName("home.dc.html", (name) => name === "home.other.dc.html"), "home.other-2.dc.html");
  const result = withCopies({ v: 3, title: "Shop", pages: [], boards: { "home.dc.html": { x: 10, y: 0, w: 100, h: 50, title: "Home" } }, order: ["home.dc.html"] } as never,
    undefined, [{ file: "home.dc.html", copy: "home.other.dc.html" }]) as unknown as { boards: Record<string, { x: number; title: string }>; order: string[] };
  assert.equal(result.boards["home.other.dc.html"]!.x, 190);
  assert.equal(result.boards["home.other.dc.html"]!.title, "Home · other version");
  assert.deepEqual(result.order, ["home.dc.html", "home.other.dc.html"]);
});
