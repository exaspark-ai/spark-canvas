import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvasFilesystem } from "../filesystem";
import { canvasWorkspaceId } from "../workspace-id";

test("saved workspace identity preserves the original project after a folder move", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-identity-"));
  try {
    const before = join(root, "before"), after = join(root, "after");
    await mkdir(before);
    const original = await createCanvasFilesystem(before);
    const id = await canvasWorkspaceId(original);
    assert.equal(id, createHash("sha256").update(original.root).digest("hex").slice(0, 24));
    await mkdir(join(before, ".spark-canvas"));
    await writeFile(join(before, ".spark-canvas/workspace-id"), `${id}\n`);
    await rename(before, after);
    const moved = await createCanvasFilesystem(after);
    assert.equal(await canvasWorkspaceId(moved), id);
    assert.notEqual(id, createHash("sha256").update(moved.root).digest("hex").slice(0, 24));
    for (const invalid of ["", "short", "G".repeat(24), `${id}\n${id}`, "../outside"] ) {
      await writeFile(join(after, ".spark-canvas/workspace-id"), invalid);
      await assert.rejects(() => canvasWorkspaceId(moved), /24 lowercase hexadecimal/);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
