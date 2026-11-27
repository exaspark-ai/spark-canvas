import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createProjectGit, GitError } from "../git";

const execute = promisify(execFile);
async function git(root: string, ...args: string[]) {
  return (await execute("git", args, { cwd: root, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } })).stdout;
}
async function repository() {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-git-"));
  await git(root, "init", "-b", "main");
  await git(root, "config", "user.email", "canvas@example.invalid");
  await git(root, "config", "user.name", "Canvas Test");
  await git(root, "config", "commit.gpgSign", "false");
  await git(root, "config", "core.hooksPath", ".git/hooks");
  await mkdir(join(root, "design/project"), { recursive: true });
  await writeFile(join(root, "design/project/Home.dc.html"), "<h1>Initial</h1>\n");
  await writeFile(join(root, "README.md"), "Synthetic project\n");
  await git(root, "add", ".");
  await git(root, "commit", "-m", "Initial");
  return root;
}

test("Git status detects a parent repository and revisions cover unstaged and staged content", async () => {
  const root = await repository();
  try {
    const api = createProjectGit(join(root, "design"), "project");
    const clean = await api.status();
    assert.equal(clean.available, true);
    assert.equal(clean.branch, "main");
    assert.deepEqual(clean.changes, []);
    await writeFile(join(root, "design/project/Home.dc.html"), "<h1>Changed</h1>\n");
    const first = await api.status();
    assert.deepEqual(first.changes.map(({ path, index, worktree, canvas }) => ({ path, index, worktree, canvas })), [{ path: "design/project/Home.dc.html", index: " ", worktree: "M", canvas: true }]);
    await writeFile(join(root, "design/project/Home.dc.html"), "<h1>Updated</h1>\n");
    const second = await api.status();
    assert.notEqual(first.revision, second.revision);
    await assert.rejects(() => api.commit({ message: "Stale", paths: ["design/project/Home.dc.html"], expectedRevision: first.revision }), /Refresh and review/);
    assert.equal((await git(root, "diff", "--cached", "--name-only")).trim(), "");
    await git(root, "add", ".");
    const staged = await api.status();
    await writeFile(join(root, "design/project/Home.dc.html"), "<h1>Another</h1>\n");
    await git(root, "add", ".");
    assert.notEqual((await api.status()).revision, staged.revision);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git diff includes both index and working edits, untracked text and binary files", async () => {
  const root = await repository();
  try {
    const api = createProjectGit(root, "design/project");
    await writeFile(join(root, "design/project/Home.dc.html"), "Staged line\n");
    await git(root, "add", ".");
    await writeFile(join(root, "design/project/Home.dc.html"), "Working line\n");
    const diff = await api.diff("design/project/Home.dc.html");
    assert.match(diff.text, /Staged changes[\s\S]*\+Staged line/);
    assert.match(diff.text, /Working tree changes[\s\S]*\+Working line/);
    await writeFile(join(root, "design/project/New page.dc.html"), "New page\n");
    assert.match((await api.diff("design/project/New page.dc.html")).text, /\+New page/);
    await writeFile(join(root, "design/project/image.bin"), Buffer.from([0, 1, 2]));
    assert.match((await api.diff("design/project/image.bin")).text, /New binary file/);
    await assert.rejects(() => api.diff("../README.md"), GitError);
    await assert.rejects(() => api.diff(":(glob)**"), /no changes/);
    await assert.rejects(() => api.diff("README.md"), /no changes/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git diff previews stay bounded even when a tracked diff exceeds the command buffer", async () => {
  const root = await repository();
  try {
    const api = createProjectGit(root, "design/project");
    await writeFile(join(root, "design/project/Home.dc.html"), "x".repeat(9 * 1024 * 1024));
    const diff = await api.diff("design/project/Home.dc.html");
    assert.equal(diff.truncated, true);
    assert.ok(diff.text.length <= 512 * 1024);
    assert.match(diff.text, /Working tree changes/);
    await writeFile(join(root, "design/project/large.dc.html"), "x".repeat(513 * 1024));
    const untracked = await api.diff("design/project/large.dc.html");
    assert.equal(untracked.truncated, true);
    assert.match(untracked.text, /Preview omitted/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git commit includes only selected canvas files and preserves unrelated working changes", async () => {
  const root = await repository();
  try {
    const api = createProjectGit(root, "design/project");
    await writeFile(join(root, "design/project/Home.dc.html"), "Selected change\n");
    await writeFile(join(root, "design/project/Other.dc.html"), "Unselected page\n");
    await writeFile(join(root, "README.md"), "Unrelated edit\n");
    const state = await api.status();
    const after = await api.commit({ message: "Update canvas", paths: ["design/project/Home.dc.html"], expectedRevision: state.revision });
    assert.deepEqual((await git(root, "show", "--pretty=", "--name-only", "HEAD")).trim().split("\n"), ["design/project/Home.dc.html"]);
    assert.deepEqual(after.changes.map(change => change.path).sort(), ["README.md", "design/project/Other.dc.html"]);
    assert.equal(await readFile(join(root, "README.md"), "utf8"), "Unrelated edit\n");
    await assert.rejects(() => api.commit({ message: "Forbidden", paths: ["README.md"], expectedRevision: after.revision }), /Only changed files inside/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git commit refuses unrelated staged changes without altering the index", async () => {
  const root = await repository();
  try {
    const api = createProjectGit(root, "design/project");
    await writeFile(join(root, "README.md"), "Staged outside\n");
    await git(root, "add", "README.md");
    await writeFile(join(root, "design/project/Home.dc.html"), "Canvas edit\n");
    const before = await git(root, "diff", "--cached");
    const state = await api.status();
    await assert.rejects(() => api.commit({ message: "Canvas", paths: ["design/project/Home.dc.html"], expectedRevision: state.revision }), /Other files are already staged/);
    assert.equal(await git(root, "diff", "--cached"), before);
    assert.equal((await git(root, "log", "-1", "--format=%s")).trim(), "Initial");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git staged renames include the old path and cannot cross the canvas boundary", async () => {
  const root = await repository();
  try {
    const api = createProjectGit(root, "design/project");
    await rename(join(root, "design/project/Home.dc.html"), join(root, "design/project/New name.dc.html"));
    await git(root, "add", "--all");
    let state = await api.status();
    assert.equal(state.changes[0].originalPath, "design/project/Home.dc.html");
    assert.equal(state.changes[0].canvas, true);
    assert.match((await api.diff("design/project/New name.dc.html")).text, /rename from design\/project\/Home/);
    state = await api.commit({ message: "Rename page", paths: ["design/project/New name.dc.html"], expectedRevision: state.revision });
    assert.deepEqual(state.changes, []);
    assert.match(await git(root, "show", "--pretty=", "--name-status", "HEAD"), /R100\s+design\/project\/Home.dc.html\s+design\/project\/New name.dc.html/);
    await rename(join(root, "README.md"), join(root, "design/project/README.md"));
    await git(root, "add", "--all");
    state = await api.status();
    assert.equal(state.changes[0].canvas, false);
    await assert.rejects(() => api.commit({ message: "Move outside file", paths: ["design/project/README.md"], expectedRevision: state.revision }), /Only changed files inside/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git symlinks never expose outside file contents or become commit candidates", async () => {
  const root = await repository();
  const outside = await mkdtemp(join(tmpdir(), "spark-canvas-git-outside-"));
  try {
    await writeFile(join(outside, "secret.txt"), "Outside secret contents");
    await symlink(join(outside, "secret.txt"), join(root, "design/project/link.txt"));
    await symlink(outside, join(root, "design/project/external"));
    const api = createProjectGit(root, "design/project");
    const state = await api.status();
    assert.equal(state.changes.every(change => !change.canvas), true);
    const diff = await api.diff("design/project/link.txt");
    assert.match(diff.text, /New symbolic link/);
    assert.doesNotMatch(diff.text, /Outside secret contents/);
    await assert.rejects(() => api.diff("design/project/external/secret.txt"), /no changes/);
    await assert.rejects(() => api.commit({ message: "Link", paths: ["design/project/link.txt"], expectedRevision: state.revision }), /Only changed files inside/);
    await assert.rejects(() => createProjectGit(root, outside).status(), /inside the Git repository/);
  } finally { await Promise.all([rm(root, { recursive: true, force: true }), rm(outside, { recursive: true, force: true })]); }
});

test("Git commits honor repository hooks and report their rejection without committing", async () => {
  const root = await repository();
  try {
    await writeFile(join(root, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'Synthetic commit policy rejected this change' >&2\nexit 1\n");
    await chmod(join(root, ".git/hooks/pre-commit"), 0o700);
    const api = createProjectGit(root, "design/project");
    await writeFile(join(root, "design/project/Home.dc.html"), "Requires hook approval\n");
    const state = await api.status();
    const head = await git(root, "rev-parse", "HEAD");
    await assert.rejects(() => api.commit({ message: "Hook applies", paths: ["design/project/Home.dc.html"], expectedRevision: state.revision }), /Synthetic commit policy rejected/);
    assert.equal(await git(root, "rev-parse", "HEAD"), head);
    assert.equal(await readFile(join(root, "design/project/Home.dc.html"), "utf8"), "Requires hook approval\n");
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git status supports a directory without Git and an unborn branch's first commit", async () => {
  const root = await mkdtemp(join(tmpdir(), "spark-canvas-no-git-"));
  try {
    const api = createProjectGit(root, "design");
    assert.equal((await api.status()).available, false);
    await git(root, "init", "-b", "main");
    await git(root, "config", "user.email", "canvas@example.invalid");
    await git(root, "config", "user.name", "Canvas Test");
    await git(root, "config", "commit.gpgSign", "false");
    await git(root, "config", "core.hooksPath", ".git/hooks");
    await mkdir(join(root, "design"));
    await writeFile(join(root, "design/First.dc.html"), "First canvas\n");
    const state = await api.status();
    const after = await api.commit({ message: "First canvas", paths: ["design/First.dc.html"], expectedRevision: state.revision });
    assert.deepEqual(after.changes, []);
    await assert.rejects(() => api.push({ expectedRevision: after.revision }), /upstream/);
    await assert.rejects(() => api.pull({ expectedRevision: after.revision }), /upstream/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Git pull and push target only the configured upstream using synthetic local remotes", async () => {
  const root = await repository();
  const remote = await mkdtemp(join(tmpdir(), "spark-canvas-git-bare-"));
  const peer = await mkdtemp(join(tmpdir(), "spark-canvas-git-peer-"));
  try {
    await git(remote, "init", "--bare", "-b", "main");
    await git(root, "remote", "add", "origin", remote);
    await git(root, "push", "-u", "origin", "main");
    await git(peer, "clone", remote, ".");
    await git(peer, "config", "user.email", "peer@example.invalid");
    await git(peer, "config", "user.name", "Peer Test");
    await git(peer, "config", "commit.gpgSign", "false");
    const api = createProjectGit(root, "design/project");
    await writeFile(join(root, "design/project/Home.dc.html"), "Local canvas change\n");
    let state = await api.status();
    state = await api.commit({ message: "Canvas update", paths: ["design/project/Home.dc.html"], expectedRevision: state.revision });
    assert.equal(state.ahead, 1);
    await git(root, "config", "push.followTags", "true");
    await git(root, "tag", "-a", "unrelated-tag", "-m", "Unrelated release tag");
    state = await api.push({ expectedRevision: state.revision });
    assert.equal(state.ahead, 0);
    assert.equal((await git(remote, "rev-parse", "main")).trim(), (await git(root, "rev-parse", "HEAD")).trim());
    assert.equal((await git(remote, "tag", "--list")).trim(), "");
    await git(peer, "pull", "--ff-only");
    await writeFile(join(peer, "README.md"), "Remote repository change\n");
    await git(peer, "add", "README.md");
    await git(peer, "commit", "-m", "Peer change");
    await git(peer, "push");
    await writeFile(join(root, "untracked-outside.txt"), "Unrelated draft");
    state = await api.status();
    await assert.rejects(() => api.pull({ expectedRevision: state.revision }), /clean repository/);
    await rm(join(root, "untracked-outside.txt"));
    state = await api.status();
    state = await api.pull({ expectedRevision: state.revision });
    assert.deepEqual(state.changes, []);
    assert.equal(await readFile(join(root, "README.md"), "utf8"), "Remote repository change\n");
    await writeFile(join(root, "design/project/Home.dc.html"), "Local divergence\n");
    state = await api.status();
    state = await api.commit({ message: "Local divergence", paths: ["design/project/Home.dc.html"], expectedRevision: state.revision });
    await writeFile(join(peer, "README.md"), "Peer divergence\n");
    await git(peer, "add", "README.md");
    await git(peer, "commit", "-m", "Peer divergence");
    await git(peer, "push");
    const localHead = await git(root, "rev-parse", "HEAD");
    const remoteHead = await git(remote, "rev-parse", "HEAD");
    await assert.rejects(() => api.pull({ expectedRevision: state.revision }), /fast-forward/i);
    assert.equal(await git(root, "rev-parse", "HEAD"), localHead);
    state = await api.status();
    await assert.rejects(() => api.push({ expectedRevision: state.revision }), /rejected|non-fast-forward/i);
    assert.equal(await git(remote, "rev-parse", "HEAD"), remoteHead);
  } finally { await Promise.all([root, remote, peer].map(path => rm(path, { recursive: true, force: true }))); }
});
