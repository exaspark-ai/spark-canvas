// Git for the Git panel, history and sync. Runs `git` with argument arrays, never through a shell, serializes work
// per repository, and reports status, diffs and commits for the canvas directory.
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readlink, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_DIFF = 512 * 1024;
const MAX_REVISION_BYTES = 256 * 1024 * 1024;

export class GitError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export interface GitChange {
  path: string;
  originalPath?: string;
  index: string;
  worktree: string;
  canvas: boolean;
}

export interface ProjectGitStatus {
  available: boolean;
  root?: string;
  branch?: string;
  upstream?: string;
  detached?: boolean;
  conflicted?: boolean;
  ahead: number;
  behind: number;
  changes: GitChange[];
  revision: string;
}

export interface ProjectRepository {
  commonDirectory: string;
  root: string;
  name: string;
  checkoutRoot: string;
  worktree: boolean;
  branch?: string;
  detached: boolean;
}

/** Display metadata only. Opening a canvas still authorizes its explicitly selected folder. */
export async function projectRepository(root: string): Promise<ProjectRepository | undefined> {
  try {
    const checkoutRoot = await realpath((await git(root, ["rev-parse", "--show-toplevel"])).trim());
    const commonDirectory = await realpath((await git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).trim());
    let worktrees: string[];
    try { worktrees = (await git(root, ["worktree", "list", "--porcelain", "-z"])).split("\0"); }
    catch (error) {
      if (!(error instanceof GitError) || !/unknown (?:switch|option).*z/i.test(error.message)) throw error;
      // Git 2.34 (Ubuntu 22.04) lacks the NUL option. Its porcelain paths use
      // Git's C quoting; decode those escapes without splitting a path on spaces.
      const lines = (await git(root, ["worktree", "list", "--porcelain"])).split("\n");
      worktrees = lines.map(line => {
        if (!line.startsWith('worktree "') || !line.endsWith('"')) return line;
        const escapes: Record<string,string> = { a: "\x07", b: "\b", t: "\t", n: "\n", v: "\v", f: "\f", r: "\r", '"': '"', '\\': '\\' };
        return "worktree " + line.slice(10,-1).replace(/\\([0-7]{1,3}|[abtnvfr"\\])/g, (_, value: string) => /^[0-7]/.test(value) ? String.fromCharCode(parseInt(value,8)) : escapes[value]);
      });
    }
    const primary = worktrees.find(value => value.startsWith("worktree "))?.slice(9);
    if (!primary) return undefined;
    const repositoryRoot = await realpath(primary).catch(() => resolve(primary));
    let branch: string | undefined;
    try { branch = (await git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"])).trim() || undefined; }
    catch { /* A detached checkout has no branch name. */ }
    return { commonDirectory, root: repositoryRoot, name: repositoryRoot.split(/[\\/]/).at(-1) || repositoryRoot,
      checkoutRoot, worktree: checkoutRoot !== repositoryRoot, branch, detached: !branch };
  } catch { return undefined; } // Plain folders remain first-class canvases when Git is unavailable.
}

function within(root: string, path: string) {
  const rel = relative(root, path);
  return !!rel && !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}

function outputMessage(value: string) {
  return value.replace(/(https?:\/\/)[^/@\s]+@/g, "$1[redacted]@").trim().slice(0, 4000);
}

async function git(root: string, args: string[], remote = false, truncateOutput = false) {
  try {
    // The selected project, not the parent process's Git environment, owns the
    // repository and index. Keep normal user Git config, hooks and credentials.
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
    return (await execute("git", ["--no-pager", "--literal-pathspecs", "-c", "core.quotepath=false", ...args], {
      cwd: root,
      encoding: "utf8",
      timeout: remote ? 60_000 : 20_000,
      maxBuffer: MAX_OUTPUT,
      env: { ...env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_OPTIONAL_LOCKS: "0" },
    })).stdout;
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { stderr?: string; stdout?: string; killed?: boolean };
    if (truncateOutput && failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" && failure.stdout) return failure.stdout;
    if (failure.code === "ENOENT") throw new GitError("Git is not installed.", 503);
    if (failure.killed) throw new GitError("Git timed out. Refresh repository status before retrying.", 504);
    throw new GitError(outputMessage(failure.stderr || failure.stdout || failure.message) || "Git failed.", 409);
  }
}

/** One Git operation at a time per checkout, whether the person's (the Git panel) or the canvas sync's. */
const repositoryLocks = new Map<string, Promise<unknown>>();
export function withRepositoryLock<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = repositoryLocks.get(key) ?? Promise.resolve();
  const next = previous.then(operation, operation);
  const settled = next.catch(() => {});
  repositoryLocks.set(key, settled);
  void settled.then(() => { if (repositoryLocks.get(key) === settled) repositoryLocks.delete(key); });
  return next;
}

/** The same sanitized Git as `git`, with standard input, extra environment and the exit code for commands such as
 * `merge-tree` whose non-zero exit is an answer rather than a failure. */
export function runGit(root: string, args: string[], options: { remote?: boolean; input?: string | Buffer; env?: Record<string, string>; codes?: number[] } = {}): Promise<{ stdout: string; code: number }> {
  return new Promise((resolvePromise, reject) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
    const child = spawn("git", ["--no-pager", "--literal-pathspecs", "-c", "core.quotepath=false", ...args], {
      cwd: root,
      env: { ...env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_OPTIONAL_LOCKS: "0", ...options.env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [], err: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => child.kill("SIGTERM"), options.remote ? 60_000 : 20_000);
    child.stdout.on("data", (chunk: Buffer) => { size += chunk.length; if (size <= MAX_OUTPUT) out.push(chunk); });
    child.stderr.on("data", (chunk: Buffer) => { if (err.reduce((total, part) => total + part.length, 0) < 65_536) err.push(chunk); });
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(error.code === "ENOENT" ? new GitError("Git is not installed.", 503) : error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const stdout = Buffer.concat(out).toString("utf8");
      if (signal) return reject(new GitError("Git timed out. Refresh repository status before retrying.", 504));
      if (code === 0 || options.codes?.includes(code ?? -1)) return resolvePromise({ stdout, code: code ?? 0 });
      reject(new GitError(outputMessage(Buffer.concat(err).toString("utf8") || stdout) || "Git failed.", 409));
    });
    child.stdin.on("error", () => { /* The command may exit before reading its input. */ });
    child.stdin.end(options.input ?? "");
  });
}

async function canonical(path: string): Promise<string> {
  try { return await realpath(path); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return resolve(await canonical(dirname(path)), relative(dirname(path), path));
  }
}

/** A project may live inside a larger repository; public file paths are repository-relative. */
export function createProjectGit(root: string, canvasDirectory: string) {
  let mutation: Promise<unknown> = Promise.resolve();

  async function location() {
    const project = await realpath(root);
    let repository: string;
    try { repository = await realpath((await git(project, ["rev-parse", "--show-toplevel"])).trim()); }
    catch (error) {
      if (error instanceof GitError && /not a git repository/i.test(error.message)) return undefined;
      throw error;
    }
    const canvas = await canonical(resolve(project, canvasDirectory));
    if (!within(repository, canvas)) throw new GitError("The canvas directory must be inside the Git repository.", 403);
    return { repository, canvas };
  }

  function validPath(repository: string, path: string) {
    if (typeof path !== "string" || !path || path.includes("\0") || path.includes("\\") || isAbsolute(path) || path.split("/").some(part => !part || part === "." || part === ".."))
      throw new GitError("Invalid repository file path.");
    const full = resolve(repository, path);
    if (!within(repository, full)) throw new GitError("The file is outside the repository.", 403);
    return full;
  }

  async function noSymlinkParents(repository: string, path: string, includeFile = false) {
    const full = validPath(repository, path);
    let current = includeFile ? full : dirname(full);
    while (current !== repository) {
      try {
        if ((await lstat(current)).isSymbolicLink()) throw new GitError("Git canvas actions do not follow symbolic links.", 403);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      current = dirname(current);
    }
    return full;
  }

  async function snapshot(): Promise<ProjectGitStatus> {
    const place = await location();
    if (!place) return { available: false, ahead: 0, behind: 0, changes: [], revision: "" };
    const { repository, canvas } = place;
    const raw = await git(repository, ["status", "--porcelain=v2", "-z", "--branch", "--untracked-files=all", "--ignore-submodules=none"]);
    const hash = createHash("sha256").update(raw);
    const result: ProjectGitStatus = { available: true, root: repository, ahead: 0, behind: 0, changes: [], revision: "" };
    const records = raw.split("\0");
    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      if (record.startsWith("# branch.head ")) {
        result.branch = record.slice(14);
        result.detached = result.branch === "(detached)";
      } else if (record.startsWith("# branch.upstream ")) result.upstream = record.slice(18);
      else if (record.startsWith("# branch.ab ")) {
        const match = /^# branch.ab \+(\d+) -(\d+)$/.exec(record);
        if (match) { result.ahead = Number(match[1]); result.behind = Number(match[2]); }
      } else if (record[0] === "?" || ["1", "2", "u"].includes(record[0])) {
        const fields = record.split(" ");
        const count = record[0] === "?" ? 1 : record[0] === "1" ? 8 : record[0] === "2" ? 9 : 10;
        const path = fields.slice(count).join(" ");
        const originalPath = record[0] === "2" ? records[++i] : undefined;
        const xy = record[0] === "?" ? "??" : fields[1];
        let canvasFile = within(canvas, validPath(repository, path)) && (!originalPath || within(canvas, validPath(repository, originalPath)));
        if (canvasFile) {
          try {
            await noSymlinkParents(repository, path, true);
            if (originalPath) await noSymlinkParents(repository, originalPath, true);
          } catch (error) {
            if (!(error instanceof GitError)) throw error;
            canvasFile = false;
          }
        }
        result.changes.push({ path, ...(originalPath ? { originalPath } : {}), index: xy[0].replace(".", " "), worktree: xy[1].replace(".", " "), canvas: canvasFile });
        if (record[0] === "u") result.conflicted = true;
      }
    }
    // Porcelain includes index object IDs, but an unstaged edit can retain the same
    // status letters. Hash actual bytes so a reviewed diff cannot be committed stale.
    let remaining = MAX_REVISION_BYTES;
    for (const path of [...new Set(result.changes.flatMap(change => [change.path, ...(change.originalPath ? [change.originalPath] : [])]))].sort()) {
      hash.update("\0").update(path).update("\0");
      let full: string;
      try { full = await noSymlinkParents(repository, path); }
      catch (error) {
        if (!(error instanceof GitError)) throw error;
        hash.update("symbolic-parent");
        continue;
      }
      try {
        const info = await lstat(full);
        hash.update(`${info.mode}\0`);
        if (info.isSymbolicLink()) hash.update(await readlink(full));
        else if (info.isFile()) {
          if (info.size > remaining) throw new GitError("Changed files exceed the 256 MiB Git review limit.", 413);
          for await (const bytes of createReadStream(full)) {
            remaining -= bytes.length;
            if (remaining < 0) throw new GitError("Changed files exceed the 256 MiB Git review limit.", 413);
            hash.update(bytes);
          }
        } else hash.update(`directory:${info.mtimeMs}`);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        hash.update("missing");
      }
    }
    result.revision = hash.digest("hex");
    return result;
  }

  async function checked(expectedRevision: string) {
    const state = await snapshot();
    if (!state.available || !state.root) throw new GitError("This project is not a Git repository.", 409);
    if (!expectedRevision || state.revision !== expectedRevision) throw new GitError("Repository files changed. Refresh and review the diff before retrying.", 409);
    if (state.conflicted) throw new GitError("Resolve Git conflicts before continuing.", 409);
    return state as ProjectGitStatus & { root: string };
  }

  function serial<T>(operation: () => Promise<T>): Promise<T> {
    // Keyed by the checkout, so the canvas sync never runs between a reviewed diff and its commit.
    const next = mutation.then(async () => {
      const place = await location().catch(() => undefined);
      return place ? withRepositoryLock(place.repository, operation) : operation();
    });
    mutation = next.catch(() => {});
    return next;
  }

  async function upstream(state: ProjectGitStatus & { root: string }) {
    if (!state.upstream || state.detached || !state.branch) throw new GitError("Set an upstream branch before pulling or pushing.", 409);
    const details = (await git(state.root, ["for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)", `refs/heads/${state.branch}`])).trim().split("\0");
    if (!details[0] || !details[1]?.startsWith("refs/heads/")) throw new GitError("The upstream branch is unavailable.", 409);
    return { remote: details[0], ref: details[1] };
  }

  return {
    status: snapshot,
    async diff(path: string) {
      const state = await snapshot();
      if (!state.root) throw new GitError("This project is not a Git repository.", 409);
      validPath(state.root, path);
      const change = state.changes.find(item => item.path === path);
      if (!change) throw new GitError("The file has no changes. Refresh repository status.", 404);
      const paths = [path, ...(change.originalPath ? [change.originalPath] : [])];
      let text: string;
      if (change.index === "?" && change.worktree === "?") {
        const full = await noSymlinkParents(state.root, path);
        const info = await lstat(full);
        if (info.isSymbolicLink()) text = `New symbolic link: ${path}\n+${await readlink(full)}\n`;
        else if (!info.isFile()) text = `New directory: ${path}\n`;
        else if (info.size > MAX_DIFF) return { path, text: `New file: ${path}\nPreview omitted: file exceeds 512 KiB.`, truncated: true };
        else {
          const bytes = await readFile(full);
          text = bytes.includes(0) ? `New binary file: ${path} (${bytes.length} bytes)\n` : `--- /dev/null\n+++ b/${path}\n${bytes.toString("utf8").split("\n").map(line => `+${line}`).join("\n")}`;
        }
      } else {
        const options = ["--no-ext-diff", "--no-textconv", "--no-color", "--find-renames"];
        const staged = await git(state.root, ["diff", "--cached", ...options, "--", ...paths], false, true);
        const unstaged = await git(state.root, ["diff", ...options, "--", ...paths], false, true);
        text = `${staged ? `Staged changes\n${staged}` : ""}${unstaged ? `${staged ? "\n" : ""}Working tree changes\n${unstaged}` : ""}` || "No textual diff (the file may be a submodule).";
      }
      return { path, text: text.slice(0, MAX_DIFF), ...(text.length > MAX_DIFF ? { truncated: true } : {}) };
    },
    commit(input: { message: string; paths: string[]; expectedRevision: string }) {
      return serial(async () => {
        if (typeof input.message !== "string" || !input.message.trim() || input.message.length > 10_000 || input.message.includes("\0")) throw new GitError("Enter a commit message of at most 10,000 characters.");
        if (!Array.isArray(input.paths) || !input.paths.length || input.paths.length > 1000) throw new GitError("Select between 1 and 1,000 canvas files to commit.");
        const state = await checked(input.expectedRevision);
        const selected = new Set<string>();
        for (const path of new Set(input.paths)) {
          validPath(state.root, path);
          const change = state.changes.find(item => item.path === path);
          if (!change?.canvas) throw new GitError("Only changed files inside the bound canvas directory can be committed.", 403);
          selected.add(path);
          if (change.originalPath) selected.add(change.originalPath);
          const full = await noSymlinkParents(state.root, path, true);
          try { if ((await lstat(full)).isDirectory()) throw new GitError("Submodules cannot be committed from the canvas.", 403); }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
        }
        if (state.changes.some(change => change.index !== " " && change.index !== "?" && (!selected.has(change.path) || (change.originalPath && !selected.has(change.originalPath)))))
          throw new GitError("Other files are already staged. Commit or unstage them outside Canvas first; their staging has been preserved.", 409);
        // A staged rename's source no longer exists in the index. Do not pass it
        // to add, but retain it in commit --only to include the deletion.
        const tracked = new Set((await git(state.root, ["ls-files", "-z"])).split("\0"));
        const toStage: string[] = [];
        for (const path of selected) {
          if (tracked.has(path)) toStage.push(path);
          else { try { await lstat(validPath(state.root, path)); toStage.push(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } }
        }
        if (toStage.length) await git(state.root, ["add", "--all", "--", ...toStage]);
        const output = await git(state.root, ["commit", "--only", "-m", input.message.trim(), "--", ...selected]);
        return { ...(await snapshot()), output: outputMessage(output) };
      });
    },
    pull(input: { expectedRevision: string }) {
      return serial(async () => {
        const state = await checked(input.expectedRevision);
        if (state.changes.length) throw new GitError("Pull requires a clean repository, including files outside the canvas.", 409);
        const target = await upstream(state);
        const output = await git(state.root, ["pull", "--ff-only", "--no-rebase", "--no-autostash", "--no-recurse-submodules", "--", target.remote, target.ref], true);
        return { ...(await snapshot()), output: outputMessage(output) };
      });
    },
    push(input: { expectedRevision: string }) {
      return serial(async () => {
        const state = await checked(input.expectedRevision);
        const target = await upstream(state);
        const output = await git(state.root, ["push", "--porcelain", "--no-follow-tags", "--recurse-submodules=no", "--", target.remote, `HEAD:${target.ref}`], true);
        return { ...(await snapshot()), output: outputMessage(output) };
      });
    },
  };
}
