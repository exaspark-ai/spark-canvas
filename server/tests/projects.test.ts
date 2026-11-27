import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvasFilesystem } from "../filesystem";
import { canvasSummary, canvasTitle, createProjectRegistry, ProjectError } from "../projects";
import { canvasWorkspaceId } from "../workspace-id";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

test("registry detects existing canvas bindings and preserves independent draft identities and source paths", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-projects-")));
  try {
    const root = join(temporary, "repository"), statePath = join(temporary, "config/projects.json");
    await mkdir(join(root, "design/project"), { recursive: true });
    await mkdir(join(root, "design/mobile"));
    await writeFile(join(root, "design/project/canvas.json"), "{}");
    await writeFile(join(root, "design/mobile/canvas.json"), "{}");
    const registry = await createProjectRegistry(root, { statePath, canvasDirectory: "design/project" });
    assert.deepEqual((await registry.inspect(root)).canvases, [
      { directory: "design", exists: false },
      { directory: "design/project", exists: true, summary: { pages: 0, boards: 0 } },
      { directory: "design/mobile", exists: true, summary: { pages: 0, boards: 0 } },
    ]);
    assert.equal(registry.initial.info.canvasDirectory, "design/project");
    const standard = await registry.open(root, "design");
    assert.equal(standard.info.id, await canvasWorkspaceId(await createCanvasFilesystem(root)));
    assert.notEqual(standard.info.id, registry.initial.info.id);
    assert.equal(registry.get(registry.initial.info.id)?.info.canvasDirectory, "design/project");
    await registry.initial.files.write("design/Main.dc.html", "project source");
    await standard.files.write("design/Main.dc.html", "standard source");
    assert.equal(await readFile(join(root, "design/project/Main.dc.html"), "utf8"), "project source");
    assert.equal(await readFile(join(root, "design/Main.dc.html"), "utf8"), "standard source");
    await writeFile(join(root, "design/canvas.json"), "{}");
    assert.equal((await registry.open(root)).info.id, standard.info.id);
    const reopened = await createProjectRegistry(root, { statePath, canvasDirectory: "design/project" });
    assert.equal(reopened.initial.info.id, registry.initial.info.id);
    assert.equal((await reopened.list()).length, 2);
    assert.equal((await stat(statePath)).mode & 0o777, 0o600);
    assert.deepEqual(await readdir(join(temporary, "config")), ["projects.json"]);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("inspecting a parent folder lists the projects directly inside it", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-projects-nested-")));
  try {
    for (const path of ["alpha/design", "beta/design/project", ".hidden/design", "gamma/deeper/design"]) {
      await mkdir(join(temporary, path), { recursive: true });
      await writeFile(join(temporary, path, "canvas.json"), "{}");
    }
    await mkdir(join(temporary, "empty"));
    const registry = await createProjectRegistry(join(temporary, "alpha"), { statePath: join(temporary, "state.json") });
    const inspection = await registry.inspect(temporary);
    assert.deepEqual(inspection.canvases, [{ directory: "design", exists: false }]);
    assert.deepEqual(inspection.projects, [{ root: join(temporary, "alpha"), name: "alpha" }, { root: join(temporary, "beta"), name: "beta" }]);
    assert.deepEqual((await registry.inspect(join(temporary, "alpha"))).projects, []);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("startup detects design/project and empty projects remain read-only until an actual save", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-projects-detect-")));
  try {
    const root = join(temporary, "repository"), empty = join(temporary, "empty"), statePath = join(temporary, "config/projects.json");
    await mkdir(join(root, "design/project"), { recursive: true });
    await writeFile(join(root, "design/project/canvas.json"), "{}");
    await mkdir(empty);
    const registry = await createProjectRegistry(root, { statePath });
    assert.equal(registry.initial.info.canvasDirectory, "design/project");
    const context = await registry.open(empty);
    assert.equal(context.info.canvasDirectory, "design");
    assert.deepEqual(await readdir(empty), []);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("failed project opens and escaping bindings never enter recent projects", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-projects-safe-")));
  try {
    const root = join(temporary, "repository"), outside = join(temporary, "outside"), statePath = join(temporary, "config/projects.json");
    await mkdir(root); await mkdir(outside);
    const registry = await createProjectRegistry(root, { statePath });
    const before = await readFile(statePath, "utf8");
    await symlink(outside, join(root, "linked"));
    await assert.rejects(registry.open(join(temporary, "missing")), (error: unknown) => error instanceof ProjectError && error.status === 404);
    for (const directory of ["../outside", "linked", "linked/new", ".git", "/tmp"])
      await assert.rejects(registry.open(root, directory), (error: unknown) => error instanceof ProjectError);
    await writeFile(join(root, "plain-file"), "source");
    await assert.rejects(registry.open(root, "plain-file"));
    assert.equal(await readFile(statePath, "utf8"), before);
    assert.equal((await registry.list()).length, 1);
    assert.deepEqual(await readdir(outside), []);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("recent bindings are bounded, ordered, and unavailable roots remain visible without being reopened", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-projects-recent-")));
  try {
    const root = join(temporary, "repository"), statePath = join(temporary, "config/projects.json");
    await mkdir(root);
    const registry = await createProjectRegistry(root, { statePath });
    for (let index = 0; index < 22; index++) await registry.open(root, `canvas-${index}`);
    let recent = await registry.list();
    assert.equal(recent.length, 20);
    assert.equal(recent[0].canvasDirectory, "canvas-21");
    assert.equal(recent.at(-1)?.canvasDirectory, "canvas-2");
    await registry.open(root, "canvas-5");
    recent = await registry.list();
    assert.equal(recent.length, 20);
    assert.equal(recent[0].canvasDirectory, "canvas-5");
    await rm(root, { recursive: true });
    assert.equal((await registry.list()).every((info) => info.available === false), true);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("copied migration identities cannot reroute open projects, while moved roots retain their draft identity", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-projects-identity-")));
  try {
    const original = join(temporary, "original"), copy = join(temporary, "copy"), moved = join(temporary, "moved"), statePath = join(temporary, "config/projects.json");
    const savedId = "0123456789abcdef01234567";
    for (const root of [original, copy]) {
      await mkdir(join(root, ".spark-canvas"), { recursive: true });
      await writeFile(join(root, ".spark-canvas/workspace-id"), savedId);
    }
    const registry = await createProjectRegistry(original, { statePath });
    const second = await registry.open(copy);
    assert.equal(registry.initial.info.id, savedId);
    assert.notEqual(second.info.id, savedId);
    assert.equal(registry.get(savedId)?.info.root, original);
    assert.equal((await registry.open(copy)).info.id, second.info.id);
    await rename(original, moved);
    assert.equal((await registry.open(moved)).info.id, savedId);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("repository metadata groups a checkout and its worktree without confusing identically named repositories", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-project-library-")));
  const execute = promisify(execFile);
  const git = (root: string, args: string[]) => execute("git", ["-C", root, ...args]);
  try {
    const main = join(temporary, "one/repository"), other = join(temporary, "two/repository"), worktree = join(temporary, "working-copy");
    for (const root of [main, other]) {
      await mkdir(join(root, "design"), { recursive: true });
      await writeFile(join(root, "design/canvas.json"), '{"title":"Synthetic canvas"}');
      await git(root, ["init", "--initial-branch=main"]);
      await git(root, ["add", "."]);
      await git(root, ["-c", "user.name=Canvas test", "-c", "user.email=canvas@example.invalid", "commit", "-m", "Synthetic canvas"]);
    }
    await git(main, ["worktree", "add", "--detach", worktree]);
    const statePath = join(temporary, "state/projects.json");
    const registry = await createProjectRegistry(main, { statePath });
    const copy = await registry.open(worktree), unrelated = await registry.open(other);
    assert.equal(copy.info.repository?.commonDirectory, registry.initial.info.repository?.commonDirectory);
    assert.equal(copy.info.repository?.root, main);
    assert.equal(copy.info.repository?.worktree, true);
    assert.equal(copy.info.repository?.detached, true);
    assert.equal(copy.info.repository?.branch, undefined);
    assert.equal(registry.initial.info.repository?.branch, "main");
    assert.notEqual(unrelated.info.repository?.commonDirectory, copy.info.repository?.commonDirectory);
    assert.equal(copy.info.canvasTitle, "Synthetic canvas");
    const saved = JSON.parse(await readFile(statePath, "utf8"));
    assert.equal(saved.projects.some((item: Record<string, unknown>) => "repository" in item), false, "derived Git state is read fresh, not saved as project identity");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("forgetting a missing binding preserves its live editor, files and the other canvas in the same project", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-project-forget-")));
  try {
    const root = join(temporary, "project"), statePath = join(temporary, "state/projects.json");
    await mkdir(join(root, "design/mobile"), { recursive: true });
    await writeFile(join(root, "design/canvas.json"), '{"title":"Desktop"}');
    await writeFile(join(root, "design/mobile/canvas.json"), '{"title":"Mobile"}');
    const registry = await createProjectRegistry(root, { statePath });
    const mobile = await registry.open(root, "design/mobile");
    await Promise.all([registry.forget([{ root, canvasDirectory: "design" }]), registry.forget([{ root, canvasDirectory: "design" }])]);
    assert.deepEqual((await registry.list()).map(item => item.canvasDirectory), ["design/mobile"]);
    assert.equal(registry.get(registry.initial.info.id), registry.initial, "removing a recent record does not revoke an open editor");
    assert.equal(await registry.initial.files.read("design/canvas.json"), '{"title":"Desktop"}');
    assert.equal((await registry.open(root, "design")).info.id, registry.initial.info.id, "reopening retains recovery identity");
    await rm(join(root, "design/mobile"), { recursive: true });
    await registry.forget([{ root: mobile.info.root, canvasDirectory: mobile.info.canvasDirectory }]);
    assert.equal((await registry.list()).length, 1);
    assert.equal(JSON.parse(await readFile(statePath, "utf8")).projects.length, 1);
    await assert.rejects(registry.forget([{ root, canvasDirectory: "../outside" }]));
    assert.equal(await readFile(join(root, "design/canvas.json"), "utf8"), '{"title":"Desktop"}');
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("canvas discovery includes named nested canvases and previously opened custom directories", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-canvas-titles-")));
  try {
    const root = join(temporary, "project");
    for (const [directory, title] of [["design/errors/project", "Error screens"], ["boards/alternate", "Alternate canvas"]]) {
      await mkdir(join(root, directory), { recursive: true });
      await writeFile(join(root, directory, "canvas.json"), JSON.stringify({ title }));
    }
    const registry = await createProjectRegistry(root, { statePath: join(temporary, "state.json"), canvasDirectory: "boards/alternate" });
    const inspection = await registry.inspect(root);
    assert.ok(inspection.canvases.some(canvas => canvas.directory === "design/errors/project" && canvas.title === "Error screens"));
    assert.ok(inspection.canvases.some(canvas => canvas.directory === "boards/alternate" && canvas.title === "Alternate canvas"));
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("a delayed optional canvas label does not hold navigation or fail the project", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-canvas-label-")));
  let finishRead: (value: string) => void = () => {};
  try {
    const manifest = join(temporary, "canvas.json");
    await writeFile(manifest, '{"title":"Synthetic canvas"}');
    const label = await canvasTitle({
      pathFor: async () => manifest,
      read: () => new Promise(resolve => { finishRead = resolve; }),
    });
    assert.equal(label, undefined, "a stalled metadata read falls back to the normal canvas name");
    finishRead('{"title":"Available later"}');
    assert.equal(await canvasTitle({ pathFor: async () => manifest, read: async () => '{"title":"Ready"}' }), "Ready");
  } finally {
    finishRead("{}");
    await rm(temporary, { recursive: true, force: true });
  }
});

test("a canvas summary counts pages and boards and draws the first page that holds boards", () => {
  assert.deepEqual(canvasSummary({
    pages: [{ id: "empty", name: "Empty" }, { id: "week1", name: "Week 1" }, { id: "later", name: "Later" }],
    boards: {
      "wide.dc.html": { x: 100, y: 200, w: 2000, h: 1000, page: "week1" },
      "phone.dc.html": { x: 2200, y: 200, w: 400, h: 800, page: "week1" },
      "elsewhere.dc.html": { x: 0, y: 0, w: 500, h: 500, page: "later" },
      "unplaced.dc.html": { x: "left", y: 0, w: 10, h: 10, page: "week1" },
    },
  }), { pages: 3, boards: 4, preview: { width: 1000, height: 400, boards: [[0, 0, 800, 400], [840, 0, 160, 320]] } },
  "the picture keeps the page's proportions, largest board first; a board that does not parse is counted, not drawn");
  assert.deepEqual(canvasSummary({ boards: { "only.dc.html": { x: 0, y: 0, w: 200, h: 100 } } }),
    { pages: 1, boards: 1, preview: { width: 1000, height: 500, boards: [[0, 0, 1000, 500]] } }, "a canvas without pages has one");
  assert.deepEqual(canvasSummary({ pages: [{ id: "first" }], boards: { "lost.dc.html": { x: 0, y: 0, w: 10, h: 10, page: "gone" } } }).preview?.boards,
    [[0, 0, 1000, 1000]], "a board on a page that no longer exists shows on the first page, where the editor puts it");
  assert.deepEqual(canvasSummary({}), { pages: 0, boards: 0 });
  const crowded = canvasSummary({ boards: Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`b${index}.dc.html`, { x: index * 100, y: 0, w: 90, h: 10 + index }])) });
  assert.equal(crowded.boards, 60);
  assert.equal(crowded.preview?.boards.length, 48, "the picture is bounded");
  assert.equal(crowded.preview?.boards[0][3], Math.round(69 * (1000 / 5990)), "and keeps the largest boards");
});

test("the library lists every canvas in the repositories of the recents, but never scans plain folders or agents' worktrees", async () => {
  // These folders stand for a person's own, so they cannot live in the system temporary folder (CI's /tmp counts as
  // temporary). A broken `.git` marker above them stops Git from finding the checkout running the tests, so a folder
  // without its own repository reads as a plain folder, as it would anywhere else.
  const cache = join(process.cwd(), "node_modules/.cache");
  await mkdir(cache, { recursive: true });
  const home = await realpath(await mkdtemp(join(cache, "spark-library-")));
  await writeFile(join(home, ".git"), `gitdir: ${join(home, "no-repository")}\n`);
  const execute = promisify(execFile);
  const git = (root: string, args: string[]) => execute("git", ["-C", root, ...args]);
  const repository = async (root: string, canvases: Record<string, unknown>) => {
    for (const [directory, manifest] of Object.entries(canvases)) {
      await mkdir(join(root, directory), { recursive: true });
      await writeFile(join(root, directory, "canvas.json"), JSON.stringify(manifest));
    }
    await git(root, ["init", "--initial-branch=main"]);
    await git(root, ["add", "."]);
    await git(root, ["-c", "user.name=Canvas test", "-c", "user.email=canvas@example.invalid", "commit", "-m", "Synthetic canvases"]);
  };
  try {
    const product = join(home, "product"), folder = join(home, "Designs"), agent = join(home, ".codex/worktrees/task/product");
    await repository(product, {
      "design/project": { title: "Main design" },
      "design/onboarding/project": { title: "Onboarding", pages: [{ id: "week1" }], boards: { "a.dc.html": { x: 0, y: 0, w: 100, h: 100, page: "week1" } } },
    });
    await repository(agent, { design: { title: "Agent canvas" }, "design/extra/project": { title: "Agent extra" } });
    await mkdir(join(folder, "design/other/project"), { recursive: true });
    await writeFile(join(folder, "design/canvas.json"), '{"title":"Folder canvas"}');
    await writeFile(join(folder, "design/other/project/canvas.json"), '{"title":"Folder other"}');
    const registry = await createProjectRegistry(product, { statePath: join(home, "state.json"), canvasDirectory: "design/project" });
    await registry.open(folder, "design");
    await registry.open(agent, "design");
    const library = await registry.library();
    assert.deepEqual(library.locations.map((location) => location.root), [product], "only a repository checkout people use is scanned");
    assert.deepEqual(library.locations[0].canvases.map((canvas) => [canvas.directory, canvas.title]), [
      ["design/project", "Main design"], ["design/onboarding/project", "Onboarding"],
    ], "a canvas nobody has opened yet is listed");
    assert.deepEqual(library.locations[0].canvases[1].summary, { pages: 1, boards: 1, preview: { width: 1000, height: 1000, boards: [[0, 0, 1000, 1000]] } });
    const byRoot = Object.fromEntries(library.projects.map((info) => [info.root, info]));
    assert.equal(byRoot[product].canvasTitle, "Main design");
    assert.equal(byRoot[folder].repository, undefined);
    assert.equal(byRoot[folder].canvasTitle, undefined, "a plain folder may be cloud-backed, so its label waits until it is opened");
    assert.equal(byRoot[agent].temporary, true, "an agent's worktree is temporary");
  } finally { await rm(home, { recursive: true, force: true }); }
});

test("a folder that is itself a canvas opens as that canvas of the checkout above it, never as an empty canvas inside it", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-canvas-folder-")));
  const execute = promisify(execFile);
  try {
    const root = join(temporary, "product"), canvas = join(root, "design/onboarding/project"), loose = join(temporary, "Boards/Launch");
    await mkdir(canvas, { recursive: true });
    await writeFile(join(canvas, "canvas.json"), '{"title":"Onboarding"}');
    await execute("git", ["-C", root, "init", "--initial-branch=main"]);
    await mkdir(loose, { recursive: true });
    await writeFile(join(loose, "canvas.json"), '{"title":"Launch"}');
    const registry = await createProjectRegistry(temporary, { statePath: join(temporary, "state.json") });
    const inspection = await registry.inspect(canvas);
    assert.equal(inspection.root, root);
    assert.equal(inspection.selected, "design/onboarding/project");
    assert.ok(inspection.canvases.some((item) => item.directory === "design/onboarding/project" && item.title === "Onboarding"));
    const opened = await registry.open(canvas);
    assert.deepEqual([opened.info.root, opened.info.canvasDirectory, opened.info.canvasTitle], [root, "design/onboarding/project", "Onboarding"]);
    const plain = await registry.open(loose);
    assert.deepEqual([plain.info.root, plain.info.canvasDirectory], [join(temporary, "Boards"), "Launch"], "outside a repository, the folder above it");
    await assert.rejects(stat(join(canvas, "design")), "nothing is created inside the chosen canvas");
  } finally { await rm(temporary, { recursive: true, force: true }); }
});

test("starting the server does not move its startup canvas to the top of the list", async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-startup-")));
  try {
    const first = join(temporary, "first"), second = join(temporary, "second"), statePath = join(temporary, "state.json");
    for (const root of [first, second]) {
      await mkdir(join(root, "design"), { recursive: true });
      await writeFile(join(root, "design/canvas.json"), "{}");
    }
    const registry = await createProjectRegistry(first, { statePath });
    await registry.open(second);
    const before = (await registry.list()).map((info) => [info.root, info.lastOpenedAt]);
    assert.equal(before[0][0], second);
    const restarted = await createProjectRegistry(first, { statePath });
    assert.deepEqual((await restarted.list()).map((info) => [info.root, info.lastOpenedAt]), before);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
