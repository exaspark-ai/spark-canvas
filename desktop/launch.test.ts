import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { candidatePorts, canvasFolder, commandLineRequests, DEFAULT_PORT, forwardedRequests, pageQueue, restoredBounds, workspaceAccess } from "./launch";

test("the command line names canvas paths, or a folder and its canvas directory", () => {
  assert.deepEqual(commandLineRequests([], "/"), []);
  assert.deepEqual(commandLineRequests(["--inspect=9229", "-psn_0_1234"], "/"), []);
  assert.deepEqual(commandLineRequests(["/work/app/design/project"], "/"), [{ path: "/work/app/design/project" }]);
  assert.deepEqual(commandLineRequests(["design/project"], "/work/app"), [{ path: "/work/app/design/project" }]);
  assert.deepEqual(commandLineRequests(["/work/app", "design/project"], "/"), [{ root: "/work/app", canvasDirectory: "design/project" }]);
  assert.deepEqual(commandLineRequests(["--allow-file-access-from-files", ".", "design"], "/work/app"), [{ root: "/work/app", canvasDirectory: "design" }]);
  assert.deepEqual(commandLineRequests(["/work/a", "/work/b"], "/"), [{ path: "/work/a" }, { path: "/work/b" }]);
});

test("another instance's requests are taken only in the shape it sends", () => {
  assert.deepEqual(forwardedRequests({ requests: [{ path: "/work/app" }, { root: "/work/app", canvasDirectory: "design" }] }),
    [{ path: "/work/app" }, { root: "/work/app", canvasDirectory: "design" }]);
  assert.deepEqual(forwardedRequests({ requests: [{ path: "relative" }, { root: "/work", canvasDirectory: 3 }, null, "x"] }), []);
  assert.equal(forwardedRequests(undefined), undefined);
  assert.equal(forwardedRequests({ requests: "x" }), undefined);
});

test("a path inside a canvas opens that canvas, within its checkout; another folder opens as a project folder", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "spark-desktop-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const checkout = join(root, "app"), canvas = join(checkout, "design", "subscription", "project");
  mkdirSync(join(canvas, "assets"), { recursive: true });
  mkdirSync(join(checkout, "docs"), { recursive: true });
  writeFileSync(join(checkout, ".git"), "gitdir: /elsewhere\n");
  writeFileSync(join(canvas, "canvas.json"), "{}");
  writeFileSync(join(canvas, "Main.dc.html"), "<div></div>");
  assert.equal(canvasFolder(canvas), canvas);
  assert.equal(canvasFolder(join(canvas, "Main.dc.html")), canvas);
  assert.equal(canvasFolder(join(canvas, "canvas.json")), canvas);
  assert.equal(canvasFolder(join(canvas, "assets")), canvas);
  assert.equal(canvasFolder(checkout), checkout);
  assert.equal(canvasFolder(join(checkout, "design", "subscription")), join(checkout, "design", "subscription"));
  assert.equal(canvasFolder(join(checkout, "docs")), join(checkout, "docs"));
  // A canvas above the checkout belongs to another project.
  writeFileSync(join(root, "canvas.json"), "{}");
  assert.equal(canvasFolder(join(checkout, "docs")), join(checkout, "docs"));
  assert.equal(canvasFolder(join(root, "missing")), join(root, "missing"));
});

test("canvases sent before the page listens reach it in order once it listens", () => {
  const sent: string[] = [];
  const page = pageQueue<string>((canvas) => sent.push(canvas));
  page.send("a");
  page.send("b");
  page.send("c");
  assert.deepEqual(sent, []);
  page.ready();
  assert.deepEqual(sent, ["a", "b", "c"]);
  page.send("d");
  assert.deepEqual(sent, ["a", "b", "c", "d"]);
  // Saying again that it listens sends nothing twice.
  page.ready();
  assert.deepEqual(sent, ["a", "b", "c", "d"]);
});

test("after a reload the canvases wait for the new page to listen; a frame's or in-page navigation keeps the page", () => {
  const sent: string[] = [];
  const page = pageQueue<string>((canvas) => sent.push(canvas));
  page.ready();
  page.navigating({ isMainFrame: false, isSameDocument: false });
  page.navigating({ isMainFrame: true, isSameDocument: true });
  page.send("a");
  assert.deepEqual(sent, ["a"]);
  assert.equal(page.listening, true);
  page.navigating({ isMainFrame: true, isSameDocument: false });
  assert.equal(page.listening, false);
  page.send("b");
  page.send("c");
  assert.deepEqual(sent, ["a"]);
  page.ready();
  assert.deepEqual(sent, ["a", "b", "c"]);
  // A closed window, or a renderer that stopped, waits the same way for the next page.
  page.reset();
  assert.equal(page.listening, false);
  page.send("d");
  assert.deepEqual(sent, ["a", "b", "c"]);
  page.ready();
  assert.deepEqual(sent, ["a", "b", "c", "d"]);
});

test("the launch waits as long as the workspace's read is held, reading the folder it will be made in until it exists", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "spark-desktop-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = join(root, "Spark Canvas");
  const read: string[] = [];
  // macOS holds the read while it asks the person; the launch goes on only once they answer.
  let answer!: () => void;
  let answered = false;
  const access = workspaceAccess(workspace, (folder) => {
    read.push(folder);
    return new Promise<void>((resolve) => { answer = resolve; });
  }).then(() => { answered = true; });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(read, [root]);
  assert.equal(answered, false);
  answer();
  await access;
  assert.equal(answered, true);
  mkdirSync(workspace);
  await workspaceAccess(workspace, async (folder) => { read.push(folder); });
  assert.deepEqual(read, [root, workspace]);
  // The real read of a folder the app may open.
  await workspaceAccess(workspace);
});

test("a refused workspace says where to allow it; a folder not made yet is no refusal; other errors stay as they are", async () => {
  const failing = (code: string) => async () => { throw Object.assign(new Error(`${code}: synthetic`), { code }); };
  await assert.rejects(workspaceAccess("/work/Spark Canvas", failing("EPERM")),
    /not allowed to open \/work\/Spark Canvas\. Allow it in System Settings › Privacy & Security › Files & Folders/);
  await workspaceAccess("/work/Spark Canvas", failing("ENOENT"));
  await assert.rejects(workspaceAccess("/work/Spark Canvas", failing("EIO")), /EIO: synthetic/);
});

test("the usual port comes first, then the next ones; a requested port is the only one", () => {
  const ports = candidatePorts(undefined);
  assert.equal(ports[0], DEFAULT_PORT);
  assert.equal(ports.length, 20);
  assert.deepEqual(candidatePorts(""), ports);
  assert.deepEqual(candidatePorts("4399"), [4399]);
  assert.throws(() => candidatePorts("http"), /SPARK_CANVAS_PORT/);
  assert.throws(() => candidatePorts("70000"), /SPARK_CANVAS_PORT/);
});

test("a saved window comes back where it was while its title bar is on a display", () => {
  const displays = [{ x: 0, y: 25, width: 1512, height: 920 }, { x: 1512, y: 0, width: 2560, height: 1415 }];
  const saved = { x: 100, y: 80, width: 1200, height: 800 };
  assert.deepEqual(restoredBounds(saved, displays), saved);
  assert.deepEqual(restoredBounds({ ...saved, x: 2000 }, displays), { ...saved, x: 2000 });
  assert.equal(restoredBounds({ ...saved, x: 5000 }, displays), undefined);
  assert.equal(restoredBounds({ ...saved, y: -600 }, displays), undefined);
  assert.equal(restoredBounds({ ...saved, width: 200 }, displays), undefined);
  assert.equal(restoredBounds({ ...saved, width: "1200" }, displays), undefined);
  assert.equal(restoredBounds(undefined, displays), undefined);
});
