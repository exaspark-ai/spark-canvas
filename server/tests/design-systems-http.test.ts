import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { designSystemStarter } from "@spark-canvas/contracts";
test(
  "isolated system previews load local resources while rejecting document access and cross-origin writes",
  { timeout: 15000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "spark-system-http-"));
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "server/local.ts",
        "--dev",
        "--workspace",
        root,
        "--port",
        "0",
      ],
      {
        cwd: fileURLToPath(new URL("../..", import.meta.url)),
        env: { ...process.env, SPARK_CANVAS_STATE_PATH: join(root, "test-state/projects.json") },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    try {
      const url = await new Promise<string>((resolve, reject) => {
        let output = "";
        child.stdout.on("data", (data) => {
          output += data;
          const match = /Spark Canvas: (http:\/\/127.0.0.1:\d+)/.exec(output);
          if (match) resolve(match[1]);
        });
        child.stderr.on("data", (data) => (output += data));
        child.on("error", reject);
        child.on("exit", () => reject(new Error(output)));
      });
      const { id } = (await (await fetch(`${url}/api/workspace`)).json()) as {
        id: string;
      };
      const base = `${url}/api/projects/${id}/design-systems`;
      const response = await fetch(`${base}/ember`, {
        method: "PUT",
        headers: {
          Origin: url,
          "Content-Type": "application/json",
          "X-Spark-Canvas": "local",
        },
        body: JSON.stringify({
          expectedRevision: null,
          files: designSystemStarter("Ember"),
          compile: true,
        }),
      });
      assert.equal(response.status, 200, await response.clone().text());
      const preview = await fetch(
        `${base}/ember/resource/components/Button/preview.html?theme=dark`,
        { headers: { Origin: "null" } },
      );
      assert.equal(preview.status, 200);
      assert.match(
        preview.headers.get("content-security-policy")!,
        /sandbox allow-scripts/,
      );
      assert.doesNotMatch(
        preview.headers.get("content-security-policy")!,
        /allow-same-origin/,
      );
      assert.match(await preview.text(), /data-theme="dark"/);
      assert.equal(preview.headers.get("access-control-allow-origin"), "null");
      assert.equal(
        (await fetch(`${base}/ember`, { headers: { Origin: "null" } })).status,
        403,
      );
      assert.equal(
        (
          await fetch(`${base}/ember/resource/tokens.json`, {
            headers: { Origin: "https://foreign.example" },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await fetch(`${base}/ember`, {
            method: "PUT",
            headers: {
              Origin: "null",
              "Content-Type": "application/json",
              "X-Spark-Canvas": "local",
            },
            body: "{}",
          })
        ).status,
        403,
      );
      const resource = await fetch(
        `${base}/ember/resource/components/Button/preview.html?raw=1`,
      );
      assert.doesNotMatch(await resource.text(), /react.production/);
    } finally {
      if (child.exitCode === null) {
        child.kill("SIGTERM");
        await once(child, "exit");
      }
      await rm(root, { recursive: true, force: true });
    }
  },
);
