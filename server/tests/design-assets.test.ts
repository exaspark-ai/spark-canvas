import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, realpath, rm, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createDesignAssetReader, DesignAssetError, DESIGN_ASSET_MAX_BYTES } from "../design-assets";

test("asset reader confines file, directory and root symlinks while preserving internal asset aliases", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "spark-assets-")));
  try {
    await mkdir(join(root, "design/assets"), { recursive: true });
    await mkdir(join(root, "private"));
    await writeFile(join(root, "design/assets/image.webp"), "image");
    await writeFile(join(root, "private/secret.png"), "private");
    await symlink("image.webp", join(root, "design/assets/alias.webp"));
    await symlink(join(root, "private/secret.png"), join(root, "design/assets/escape.png"));
    await symlink(join(root, "private"), join(root, "design/assets/external"));
    await symlink("missing.png", join(root, "design/assets/dangling.png"));
    const read = createDesignAssetReader(root);
    assert.equal((await read("assets/alias.webp")).bytes.toString(), "image");
    for (const path of ["assets/escape.png", "assets/external/secret.png", "assets/../private.png", "assets/%2e%2e/private.png"])
      await assert.rejects(read(path), (error: unknown) => error instanceof DesignAssetError && error.status === 400, path);
    await assert.rejects(read("assets/dangling.png"), (error: unknown) => error instanceof DesignAssetError && error.status === 404);
    await mkdir(join(root, "other/design"), { recursive: true });
    await symlink(join(root, "private"), join(root, "other/design/assets"));
    await assert.rejects(createDesignAssetReader(join(root, "other"))("assets/secret.png"), (error: unknown) => error instanceof DesignAssetError && error.status === 400);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("asset reader rejects directories and oversized files before returning bytes", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "spark-assets-size-")));
  try {
    await mkdir(join(root, "design/assets/folder.png"), { recursive: true });
    const handle = await open(join(root, "design/assets/large.png"), "w");
    await handle.truncate(DESIGN_ASSET_MAX_BYTES + 1); await handle.close();
    const read = createDesignAssetReader(root);
    await assert.rejects(read("assets/folder.png"), (error: unknown) => error instanceof DesignAssetError && error.status === 404);
    await assert.rejects(read("assets/large.png"), (error: unknown) => error instanceof DesignAssetError && error.status === 413);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test("asset reader follows a canvas binding without exposing its sibling canvas assets", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "spark-assets-binding-")));
  try {
    await mkdir(join(root, "design/project/assets"), { recursive: true });
    await mkdir(join(root, "design/assets"), { recursive: true });
    await writeFile(join(root, "design/project/assets/image.png"), "bound image");
    await writeFile(join(root, "design/assets/sibling.png"), "sibling image");
    const read = createDesignAssetReader(root, "design/project");
    assert.equal((await read("assets/image.png")).bytes.toString(), "bound image");
    await assert.rejects(read("assets/sibling.png"), (error: unknown) => error instanceof DesignAssetError && error.status === 404);
    await symlink(join(root, "design/assets/sibling.png"), join(root, "design/project/assets/escape.png"));
    await assert.rejects(read("assets/escape.png"), (error: unknown) => error instanceof DesignAssetError && error.status === 400);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("asset reader rejects named pipes without waiting for a writer", { skip: process.platform === "win32", timeout: 5000 }, async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "spark-assets-pipe-")));
  try {
    await mkdir(join(root, "design/assets"), { recursive: true });
    await promisify(execFile)("mkfifo", [join(root, "design/assets/pipe.png")]);
    await assert.rejects(createDesignAssetReader(root)("assets/pipe.png"), (error: unknown) => error instanceof DesignAssetError && error.status === 404);
  } finally { await rm(root, { recursive: true, force: true }); }
});
