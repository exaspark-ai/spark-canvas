import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { get } from "node:http";
import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { jsonMutation } from "../../web/src/lib/spark";

test("opaque iframes can read font bytes while document APIs, writes and foreign hosts remain guarded", { timeout: 15000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-font-http-"));
  const font = "data:font/woff2;base64,AAECAw==", sha = createHash("sha256").update(font).digest("hex");
  await mkdir(join(root, "design")); await writeFile(join(root, "design/fonts.css"), `@font-face{src:url('${font}')}`);
  const preservedId = "0123456789abcdef01234567";
  await mkdir(join(root, ".spark-canvas"));
  await writeFile(join(root, ".spark-canvas/workspace-id"), `${preservedId}\n`);
  const child = spawn(process.execPath, ["--import", "tsx", "server/local.ts", "--dev", "--workspace", root, "--port", "0"], { cwd: fileURLToPath(new URL("../..", import.meta.url)), env: { ...process.env, SPARK_CANVAS_STATE_PATH: join(root, "test-state/projects.json") }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let output = "";
      child.stdout.on("data", data => { output += data; const match = /Spark Canvas: (http:\/\/127\.0\.0\.1:\d+)/.exec(output); if (match) resolve(match[1]); });
      child.stderr.on("data", data => { output += data; });
      child.on("error", reject); child.on("exit", () => reject(new Error(output)));
    });
    const { id } = await (await fetch(`${url}/api/workspace`)).json() as { id: string };
    assert.equal(id, preservedId);
    const endpoint = `${url}/api/projects/${id}/design/font?file=fonts.css&index=0&sha=${sha}`;
    const response = await fetch(endpoint, { headers: { Origin: "null" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "null");
    assert.equal(response.headers.get("content-type"), "font/woff2");
    assert.ok(response.headers.get("cache-control")?.includes("immutable"));
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [0, 1, 2, 3]);
    assert.equal((await fetch(endpoint, { headers: { Origin: url } })).status, 200);
    assert.equal((await fetch(endpoint, { headers: { Origin: "https://foreign.example" } })).status, 403);
    const foreignHostStatus = await new Promise<number | undefined>((resolve, reject) => {
      get(endpoint, { headers: { Host: "foreign.example" } }, response => { response.resume(); resolve(response.statusCode); }).on("error", reject);
    });
    assert.equal(foreignHostStatus, 403);
    assert.equal((await fetch(`${url}/api/workspace`, { headers: { Origin: "null" } })).status, 403);
    assert.equal((await fetch(`${url}/api/context`, { method: "PUT", headers: { Origin: "null", "Content-Type": "application/json", "X-Spark-Canvas": "local" }, body: '{"prompt":"blocked"}' })).status, 403);
    assert.equal((await fetch(`${url}/api/context`, { method: "PUT", headers: { Origin: url, "Content-Type": "application/json" }, body: '{"prompt":"blocked"}' })).status, 403);
    const saved = await jsonMutation<{ saved: boolean }>(`${url}/api/context`, "PUT", { prompt: "Update the selected element" }, { headers: { Origin: url } });
    assert.equal(saved.saved, true);
    assert.equal(await readFile(join(root, ".spark-canvas/request.md"), "utf8"), "Update the selected element\n");
    const legacyHeaders = { Origin: url, "Content-Type": "application/json", "X-Vv-Canvas": "local" };
    assert.equal((await fetch(`${url}/api/context`, { method: "PUT", headers: legacyHeaders, body: '{"prompt":"Legacy client"}' })).status, 200);
    assert.equal(await readFile(join(root, ".spark-canvas/request.md"), "utf8"), "Legacy client\n");
    await assert.rejects(() => readFile(join(root, ".vv-canvas/request.md")), { code: "ENOENT" });
    for (const headers of [
      { ...legacyHeaders, Origin: "null" },
      { ...legacyHeaders, Origin: "https://foreign.example" },
      { ...legacyHeaders, "Content-Type": "text/plain" },
      { ...legacyHeaders, "X-Spark-Canvas": "invalid" },
    ]) assert.equal((await fetch(`${url}/api/context`, { method: "PUT", headers, body: '{"prompt":"blocked"}' })).status, 403);
    assert.equal(await readFile(join(root, ".spark-canvas/request.md"), "utf8"), "Legacy client\n");
    assert.equal(await readFile(join(root, ".spark-canvas/workspace-id"), "utf8"), `${preservedId}\n`);
    assert.equal((await fetch(endpoint, { method: "POST", headers: { Origin: "null" } })).status, 403);
  } finally {
    if (child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
    await rm(root, { recursive: true, force: true });
  }
});
