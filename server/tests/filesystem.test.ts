import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvasFilesystem } from "../filesystem";
import { ExportSchema, canvasChromePath } from "../export";

test("filesystem writes design source atomically and rejects traversal and unrelated project files", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-"));
  try {
    const files = await createCanvasFilesystem(root);
    assert.equal(await files.read("design/Home.dc.html"), undefined);
    await files.write("design/Home.dc.html", "<x-dc>Hello</x-dc>");
    assert.equal(await readFile(join(root, "design/Home.dc.html"), "utf8"), "<x-dc>Hello</x-dc>");
    await assert.rejects(() => files.read("design/../../outside"));
    await assert.rejects(() => files.read("design/../package.json"));
    await assert.rejects(() => files.write("package.json", "{}"));
    await files.write(".spark-canvas/request.md", "Update the selected element");
    assert.equal(await files.read(".spark-canvas/request.md"), "Update the selected element");
    // The live view context is the only other file the agent handoff may write there.
    await files.write(".spark-canvas/view.json", "{}\n");
    assert.equal(await files.read(".spark-canvas/view.json"), "{}\n");
    await files.remove(".spark-canvas/view.json");
    assert.equal(await files.read(".spark-canvas/view.json"), undefined);
    await assert.rejects(() => files.write(".spark-canvas/other.json", "{}"), /Only canvas files/);
    await assert.rejects(() => files.write(".spark-canvas/view.json/../request.md.bak", "{}"), /Only canvas files/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test("filesystem refuses symlinks to another project", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-root-"));
  const outside = await mkdtemp(join(tmpdir(), "spark-canvas-outside-"));
  try {
    await mkdir(join(root, "design")); await symlink(outside, join(root, "design/external"));
    const files = await createCanvasFilesystem(root);
    await assert.rejects(() => files.write("design/external/Home.dc.html", "outside"));
    await assert.rejects(() => files.read("design/external/missing.dc.html"));
    await symlink(root, join(root, "design/project-root"));
    await assert.rejects(() => files.read("design/project-root/package.json"));
  } finally { await Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]); }
});
test("directory binding maps virtual design files and keeps context at the repository root", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-binding-"));
  try {
    const files = await createCanvasFilesystem(root, "design/project");
    assert.equal(files.canvasDirectory, "design/project");
    assert.equal(files.canvasRoot, join(files.root, "design/project"));
    await files.write("design/Home.dc.html", "bound canvas");
    assert.equal(await readFile(join(root, "design/project/Home.dc.html"), "utf8"), "bound canvas");
    assert.equal(await files.read("design/Home.dc.html"), "bound canvas");
    await files.write(".spark-canvas/request.md", "root request");
    assert.equal(await readFile(join(root, ".spark-canvas/request.md"), "utf8"), "root request");
    await assert.rejects(() => files.read("design/../secret"));
    for (const directory of ["..", "design/../private", "/tmp", "design\\project", ".git", "design/.spark-canvas"])
      await assert.rejects(() => createCanvasFilesystem(root, directory));
    await symlink(root, join(root, "design/escape"));
    await assert.rejects(() => createCanvasFilesystem(root, "design/escape/new"), /symlinks/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test("export validation preserves the source document and rendering budgets", () => {
  assert.equal(ExportSchema.parse({ html: "<h1>Hello</h1>", format: "png", width: 390, height: 844 }).scale, 1);
  assert.equal(ExportSchema.safeParse({ html: "x", format: "png", width: 8192, height: 8192, scale: 2 }).success, false);
  assert.equal(ExportSchema.safeParse({ html: "x", format: "exe", width: 1, height: 1 }).success, false);
});

test("context migration reads old requests, prefers new requests and never writes legacy or identity files", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-context-"));
  try {
    await mkdir(join(root, ".vv-canvas"));
    await writeFile(join(root, ".vv-canvas/request.md"), "Legacy request");
    const files = await createCanvasFilesystem(root);
    assert.equal(await files.read(".spark-canvas/request.md"), "Legacy request");
    assert.equal(await files.read(".vv-canvas/request.md"), "Legacy request");
    await files.write(".spark-canvas/request.md", "Current request");
    assert.equal(await files.read(".spark-canvas/request.md"), "Current request");
    assert.equal(await readFile(join(root, ".vv-canvas/request.md"), "utf8"), "Legacy request");
    for (const path of [".vv-canvas/request.md", ".spark-canvas/workspace-id"]) {
      await assert.rejects(() => files.pathFor(path));
      await assert.rejects(() => files.write(path, "blocked"));
      await assert.rejects(() => files.writeBytes(path, new Uint8Array([1])));
      await assert.rejects(() => files.remove(path));
    }
    for (const path of [".vv-canvas/secret", ".vv-canvas/../secret", ".spark-canvas/../secret", ".spark-canvas/workspace-id/../secret"])
      await assert.rejects(() => files.read(path));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("migration reads reject legacy context and identity symlinks outside their authorized folder", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-context-root-"));
  const outside = await mkdtemp(join(tmpdir(), "spark-canvas-context-outside-"));
  try {
    await writeFile(join(outside, "request.md"), "Private request");
    await writeFile(join(outside, "workspace-id"), "0123456789abcdef01234567");
    await symlink(outside, join(root, ".vv-canvas"));
    const files = await createCanvasFilesystem(root);
    await assert.rejects(() => files.read(".vv-canvas/request.md"), /symlinks/);
    await assert.rejects(() => files.read(".spark-canvas/request.md"), /symlinks/);
    await symlink(outside, join(root, ".spark-canvas"));
    await assert.rejects(() => files.read(".spark-canvas/workspace-id"), /symlinks/);
    await assert.rejects(() => files.write(".spark-canvas/request.md", "blocked"), /symlinks/);
  } finally { await Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]); }
});

test("export browser configuration prefers Spark and still accepts the legacy environment variable", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-chrome-"));
  try {
    const current = join(root, "current-browser"), legacy = join(root, "legacy-browser");
    await Promise.all([writeFile(current, ""), writeFile(legacy, "")]);
    assert.equal(await canvasChromePath({ SPARK_CANVAS_CHROME_PATH: current, VV_CANVAS_CHROME_PATH: legacy }), current);
    assert.equal(await canvasChromePath({ VV_CANVAS_CHROME_PATH: legacy }), legacy);
  } finally { await rm(root, { recursive: true, force: true }); }
});
