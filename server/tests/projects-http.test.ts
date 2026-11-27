import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { emptyDesignCanvasManifest } from "../src/design/canvas-document";

test("project APIs bind nested canvases, isolate delayed saves/context and retain origin guards", { timeout: 30000 }, async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-projects-http-")));
  const roots = [join(temporary, "first"), join(temporary, "second")];
  for (const [index, root] of roots.entries()) {
    const directory = index ? "design/project" : "design";
    await mkdir(join(root, directory, "assets"), { recursive: true });
    await writeFile(join(root, directory, "canvas.json"), JSON.stringify({ ...emptyDesignCanvasManifest(), title: index ? "Second" : "First" }));
    await writeFile(join(root, directory, "assets/test.png"), `image-${index}`);
  }
  await mkdir(join(roots[1], ".spark-canvas"));
  await writeFile(join(roots[1], ".spark-canvas/workspace-id"), "0123456789abcdef01234567");
  const child = spawn(process.execPath, ["--import", "tsx", "server/local.ts", "--dev", "--workspace", roots[0], "--port", "0"], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    env: { ...process.env, SPARK_CANVAS_STATE_PATH: join(temporary, "state/projects.json") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const base = await new Promise<string>((resolve, reject) => {
      let output = "";
      child.stdout.on("data", data => { output += data; const match = /Spark Canvas: (http:\/\/127\.0\.0\.1:\d+)/.exec(output); if (match) resolve(match[1]); });
      child.stderr.on("data", data => { output += data; });
      child.on("error", reject); child.on("exit", () => reject(new Error(output)));
    });
    const get = async (path: string) => { const response = await fetch(base + path); assert.equal(response.status, 200, await response.clone().text()); return response.json(); };
    const mutate = (path: string, value: unknown, method = "POST", origin = base) => fetch(base + path, {
      method, headers: { Origin: origin, "Content-Type": "application/json", "X-Spark-Canvas": "local" }, body: JSON.stringify(value),
    });
    const first = await get("/api/workspace");
    const inspected = await mutate("/api/projects/inspect", { root: roots[1] });
    assert.equal(inspected.status, 200);
    assert.ok((await inspected.json()).canvases.some((item: {directory:string;exists:boolean}) => item.directory === "design/project" && item.exists));
    const opened = await mutate("/api/projects/open", { root: roots[1], canvasDirectory: "design/project" });
    assert.equal(opened.status, 200);
    const second = await opened.json();
    assert.notEqual(first.id, second.id);
    assert.equal(second.canvasRoot, join(roots[1], "design/project"));
    assert.equal((await get("/api/projects")).projects.length, 2);
    const library = await get("/api/projects/library");
    assert.equal(library.projects.length, 2);
    assert.deepEqual(library.locations, [], "folders outside a repository are listed by their recents alone");
    const docs =await Promise.all([first, second].map(item => get(`/api/projects/${item.id}/design/canvas`)));
    const saves = await Promise.all([first, second].map((item, index) => mutate(`/api/projects/${item.id}/design/canvas`, { ...docs[index], expectedRevision: docs[index].revision, manifest: { ...docs[index].manifest, title: `Saved ${index}` } }, "PUT")));
    assert.deepEqual(saves.map(response => response.status), [200, 200]);
    assert.equal(JSON.parse(await readFile(join(roots[0], "design/canvas.json"), "utf8")).title, "Saved 0");
    assert.equal(JSON.parse(await readFile(join(roots[1], "design/project/canvas.json"), "utf8")).title, "Saved 1");
    assert.equal((await mutate("/api/context", { projectId: second.id, prompt: "Synthetic project context" }, "PUT")).status, 200);
    assert.equal(await readFile(join(roots[1], ".spark-canvas/request.md"), "utf8"), "Synthetic project context\n");
    const asset = await fetch(`${base}/api/projects/${second.id}/design/resource/assets/test.png`, { headers: { Origin: "null" } });
    assert.equal(asset.status, 200); assert.equal(await asset.text(), "image-1");
    assert.equal((await get(`/api/projects/${second.id}/git`)).available, false);
    for (const path of ["/api/projects/inspect", "/api/projects/open", "/api/projects/choose", "/api/projects/forget", `/api/projects/${second.id}/git/commit`, `/api/projects/${second.id}/git/pull`, `/api/projects/${second.id}/git/push`]) {
      assert.equal((await mutate(path, { root: roots[1] }, "POST", "https://foreign.example")).status, 403);
      assert.equal((await mutate(path, { root: roots[1] }, "POST", "null")).status, 403);
      assert.equal((await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 403);
    }
    assert.equal((await mutate("/api/projects/open", { root: roots[1], canvasDirectory: "../first/design" })).status, 400);
    assert.equal((await fetch(`${base}/api/projects/unknown/design/canvas`)).status, 404);
    assert.equal((await mutate("/api/context", { projectId: "unknown", prompt: "blocked" }, "PUT")).status, 404);
    // Opening another project never changes legacy startup workspace endpoints.
    assert.equal((await get("/api/workspace")).id, first.id);
    assert.equal((await mutate("/api/projects/forget", { bindings: "invalid" })).status, 400);
    const forgotten = await mutate("/api/projects/forget", { bindings: [{ root: roots[1], canvasDirectory: "design/project" }] });
    assert.equal(forgotten.status, 200);
    const remaining = await forgotten.json();
    assert.equal(remaining.projects.length, 1);
    assert.ok(Array.isArray(remaining.locations), "removing answers with the whole list");
    assert.equal((await get(`/api/projects/${second.id}/design/canvas`)).manifest.title, "Saved 1", "forgetting history leaves the existing editor accessible");

    // A migration identity survives a directory move; cached resources and
    // subsequent saves must follow the new root rather than recreate the old one.
    const movedRoot = join(temporary, "moved-second");
    await rename(roots[1], movedRoot);
    const movedResponse = await mutate("/api/projects/open", { root: movedRoot, canvasDirectory: "design/project" });
    assert.equal(movedResponse.status, 200, await movedResponse.clone().text());
    assert.equal((await movedResponse.json()).id, second.id);
    const movedDocument = await get(`/api/projects/${second.id}/design/canvas`);
    assert.equal(movedDocument.manifest.title, "Saved 1");
    const movedSave = await mutate(`/api/projects/${second.id}/design/canvas`, { ...movedDocument, expectedRevision: movedDocument.revision, manifest: { ...movedDocument.manifest, title: "Moved source" } }, "PUT");
    assert.equal(movedSave.status, 200, await movedSave.clone().text());
    assert.equal(JSON.parse(await readFile(join(movedRoot, "design/project/canvas.json"), "utf8")).title, "Moved source");
    await assert.rejects(readFile(join(roots[1], "design/project/canvas.json")), { code: "ENOENT" });

    // An empty deeply nested binding starts with an ancestor watch and narrows
    // it as an external editor creates each level and then edits its manifest.
    const futureRoot = join(temporary, "future-project");
    await mkdir(join(futureRoot, "design"), { recursive: true });
    const futureResponse = await mutate("/api/projects/open", { root: futureRoot, canvasDirectory: "design/future/deeper" });
    assert.equal(futureResponse.status, 200);
    const future = await futureResponse.json();
    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const waitForChange = async (previous: number) => {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        if ((await get("/api/events")).generation > previous) return;
        await pause(50);
      }
      assert.fail("External nested directory changes should notify the canvas.");
    };
    await pause(350);
    let generation = (await get("/api/events")).generation;
    await mkdir(join(futureRoot, "design/future"));
    await waitForChange(generation);
    generation = (await get("/api/events")).generation;
    await mkdir(join(futureRoot, "design/future/deeper"));
    await waitForChange(generation);
    generation = (await get("/api/events")).generation;
    await writeFile(join(future.canvasRoot, "canvas.json"), JSON.stringify({ ...emptyDesignCanvasManifest(), title: "External source" }));
    await waitForChange(generation);
    assert.equal((await get(`/api/projects/${future.id}/design/canvas`)).manifest.title, "External source");
  } finally {
    if (child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
    await rm(temporary, { recursive: true, force: true });
  }
});
