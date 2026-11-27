import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { emptyDesignCanvasManifest } from "../src/design/canvas-document";

test("the view context is written for the agent while the canvas is open, cleared on close, and guarded like every other write", { timeout: 30000 }, async () => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), "spark-view-http-")));
  const roots = [join(temporary, "first"), join(temporary, "second")];
  for (const root of roots) {
    await mkdir(join(root, "design"), { recursive: true });
    await writeFile(join(root, "design/canvas.json"), JSON.stringify(emptyDesignCanvasManifest()));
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
    const put = (value: unknown, headers: Record<string, string> = {}) => fetch(`${base}/api/view`, { method: "PUT", headers: { Origin: base, "Content-Type": "application/json", "X-Spark-Canvas": "local", ...headers }, body: JSON.stringify(value) });
    const file = join(roots[0], ".spark-canvas/view.json");
    const exists = (path: string) => stat(path).then(() => true, () => false);

    const view = { mode: "canvas", page: null, visibleArtboards: ["Main.dc.html"], selectedArtboards: [], dirty: false, selected: [] };
    assert.equal((await put({ view })).status, 200);
    assert.equal(await readFile(file, "utf8"), `${JSON.stringify(view, null, 2)}\n`);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.equal((await put({ view: { ...view, dirty: true } })).status, 200);
    assert.equal(JSON.parse(await readFile(file, "utf8")).dirty, true, "a newer view replaces the older one");

    const opened = await fetch(`${base}/api/projects/open`, { method: "POST", headers: { Origin: base, "Content-Type": "application/json", "X-Spark-Canvas": "local" }, body: JSON.stringify({ root: roots[1] }) });
    const second = await opened.json() as { id: string };
    assert.equal((await put({ projectId: second.id, view })).status, 200);
    assert.equal(await exists(join(roots[1], ".spark-canvas/view.json")), true, "each project keeps its own view");
    assert.equal((await put({ projectId: "ffffffffffffffffffffffff", view })).status, 404);

    assert.equal((await put({ view: null })).status, 200);
    assert.equal(await exists(file), false, "closing the canvas removes the file");
    assert.equal((await put({ view: null })).status, 200, "clearing what is already gone is fine");
    assert.equal(await exists(join(roots[1], ".spark-canvas/view.json")), true, "and the other project is untouched");

    for (const bad of [{ view: [] }, { view: "text" }, { view: 7 }, {}, { view: { note: "x".repeat(20_000) } }]) assert.equal((await put(bad)).status, 400, JSON.stringify(bad).slice(0, 40));
    assert.equal(await exists(file), false, "a refused view writes nothing");
    assert.equal((await put({ view }, { Origin: "https://foreign.example" })).status, 403);
    assert.equal((await put({ view }, { Origin: "null" })).status, 403);
    assert.equal((await put({ view }, { "X-Spark-Canvas": "other" })).status, 403);
    assert.equal((await fetch(`${base}/api/view`, { method: "PUT", headers: { Origin: base, "Content-Type": "text/plain", "X-Spark-Canvas": "local" }, body: "{}" })).status, 403);
    assert.equal(await exists(file), false);
  } finally {
    child.kill("SIGTERM");
  }
});
