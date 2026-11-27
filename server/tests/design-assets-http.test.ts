import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { get } from "node:http";
import { mkdtemp, rm, mkdir, writeFile, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("opaque preview frames read only local design image/font assets, preserving all other origin guards", { timeout: 15000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-assets-http-"));
  await mkdir(join(root, "design/assets"), { recursive: true });
  for (const name of ["image.webp", "font.woff2", "logo.svg", "unsafe.html", "secret.png"])
    await writeFile(join(root, name === "secret.png" ? name : `design/assets/${name}`), name);
  await symlink(join(root, "secret.png"), join(root, "design/assets/escape.png"));
  const child = spawn(process.execPath, ["--import", "tsx", "server/local.ts", "--dev", "--workspace", root, "--port", "0"], { cwd: fileURLToPath(new URL("../..", import.meta.url)), env: { ...process.env, SPARK_CANVAS_STATE_PATH: join(root, "test-state/projects.json") }, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let output = "";
      child.stdout.on("data", data => { output += data; const match = /Spark Canvas: (http:\/\/127\.0\.0\.1:\d+)/.exec(output); if (match) resolve(match[1]); });
      child.stderr.on("data", data => { output += data; });
      child.on("error", reject); child.on("exit", () => reject(new Error(output)));
    });
    const { id } = await (await fetch(`${url}/api/workspace`)).json() as { id: string };
    const base = `${url}/api/projects/${id}/design/resource/`;
    for (const [file, mime] of [["image.webp", "image/webp"], ["font.woff2", "font/woff2"], ["logo.svg", "image/svg+xml"]]) {
      const response = await fetch(`${base}assets/${file}`, { headers: { Origin: "null" } });
      assert.equal(response.status, 200); assert.equal(await response.text(), file);
      assert.equal(response.headers.get("content-type"), mime);
      assert.equal(response.headers.get("access-control-allow-origin"), "null");
      assert.equal(response.headers.get("cache-control"), "private, no-cache");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.match(response.headers.get("content-security-policy")!, /sandbox/);
      const etag = response.headers.get("etag")!;
      const cached = await fetch(`${base}assets/${file}`, { headers: { Origin: "null", "If-None-Match": etag } });
      assert.equal(cached.status, 304); assert.equal(await cached.text(), "");
      assert.equal(cached.headers.get("etag"), etag);
      assert.equal(cached.headers.get("access-control-allow-origin"), "null");
      await writeFile(join(root, `design/assets/${file}`), `${file}-changed`);
      const changed = await fetch(`${base}assets/${file}`, { headers: { Origin: "null", "If-None-Match": etag } });
      assert.equal(changed.status, 200); assert.equal(await changed.text(), `${file}-changed`);
      assert.notEqual(changed.headers.get("etag"), etag);
    }
    assert.equal((await fetch(`${base}assets/image.webp`, { headers: { Origin: url } })).status, 200);
    assert.equal((await fetch(`${base}assets/image.webp`)).status, 200);
    assert.equal((await fetch(`${base}assets/image.webp`, { headers: { Origin: "https://foreign.example" } })).status, 403);
    const hostStatus = await new Promise<number | undefined>((resolve, reject) => {
      get(`${base}assets/image.webp`, { headers: { Host: "foreign.example" } }, response => { response.resume(); resolve(response.statusCode); }).on("error", reject);
    });
    assert.equal(hostStatus, 403);
    for (const path of ["assets/unsafe.html", "secret.png", "assets/escape.png", "assets/%2e%2e%2fsecret.png", "assets/%252e%252e%252fsecret.png", "assets/%5csecret.png", "assets/%00secret.png", "assets/%zz"])
      assert.equal((await fetch(base + path, { headers: { Origin: "null" } })).status, 400, path);
    assert.equal((await fetch(`${base}assets/missing.png`, { headers: { Origin: "null" } })).status, 404);
    assert.equal((await fetch(`${url}/api/projects/other/design/resource/assets/image.webp`, { headers: { Origin: "null" } })).status, 403);
    assert.equal((await fetch(`${url}/api/workspace`, { headers: { Origin: "null" } })).status, 403);
    assert.equal((await fetch(`${base}assets/image.webp`, { method: "POST", headers: { Origin: "null" } })).status, 403);
    assert.equal((await fetch(`${url}/api/context`, { method: "PUT", headers: { Origin: "null", "Content-Type": "application/json", "X-Spark-Canvas": "local" }, body: '{"prompt":"blocked"}' })).status, 403);
  } finally {
    if (child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
    await rm(root, { recursive: true, force: true });
  }
});
