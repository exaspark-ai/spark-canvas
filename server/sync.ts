import { randomUUID } from "node:crypto";
import { appendFile, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { clearInterval, clearTimeout, setInterval, setTimeout } from "node:timers";
import { mergeSparkDesignManifest, serializeCanvasFile, type SparkDesignCanvasManifest } from "@spark-canvas/contracts";
import { GitError, runGit, withRepositoryLock } from "./git";

/**
 * A canvas is one, always-latest thing. Its edits are committed and sent by themselves, the latest is
 * fetched by itself, and nothing about this shows unless a person must act:
 *  - both: the same board changed here and elsewhere and could not be merged; both versions stay on the canvas;
 *  - offline: changes have waited unsent for a while;
 *  - blocked: the folder's other changes (outside the canvas) stop it updating;
 *  - denied: the repository refuses the push.
 * Only files in the canvas directory are ever committed. Local auto-commits that met newer remote work are replayed
 * onto it as one commit, merged board by board, so a conflict never reaches the person's checkout as markers.
 */
export type SyncNoticeKind = "both" | "offline" | "blocked" | "denied";
export interface SyncNoticeBoard { file: string; copy: string; title?: string }
export interface SyncNotice { id: string; kind: SyncNoticeKind; at: string; boards?: SyncNoticeBoard[] }
export interface SyncStatus {
  /** A Git checkout with an upstream branch: there is something to keep in sync with. */
  available: boolean;
  enabled: boolean;
  /** The branch this canvas reads and sends to. */
  follows?: string;
  syncing: boolean;
  lastSyncedAt?: string;
  offline: boolean;
  notice?: SyncNotice;
}
export interface HistoryEntry {
  commit: string;
  author: string;
  at: string;
  subject: string;
  /** Committed by Spark Canvas itself. */
  auto: boolean;
  boards: Array<{ file: string; title?: string; change: "added" | "changed" | "removed" }>;
  /** The canvas index (positions, pages) changed too. */
  layout: boolean;
}

export const AUTO_TRAILER = "Spark-Canvas-Sync: auto";
const DENIED = /permission denied|permission to .+ denied|authentication failed|access denied|returned error: 40[13]|protected branch|hook declined|not allowed to push|forbidden/i;
const NETWORK = /could not resolve host|unable to access|failed to connect|connection (?:refused|timed out|reset|closed)|network is unreachable|operation timed out|no route to host|could not read from remote repository|timed out/i;
const REJECTED = /\[rejected\]|non-fast-forward|fetch first|stale info|failed to push some refs/i;
const MAX_HISTORY = 100;
const BOARD = /\.dc\.html$/;

interface Upstream { branch: string; remote: string; ref: string }
interface Place { top: string; canvasRel: string; upstream?: Upstream }

function boardTitle(manifest: SparkDesignCanvasManifest | undefined, file: string): string | undefined {
  const title = (manifest?.boards as Record<string, { title?: unknown }> | undefined)?.[file]?.title;
  return typeof title === "string" && title.trim() ? title.trim() : undefined;
}

/** `home.dc.html` → `home.other.dc.html`, then `home.other-2.dc.html`… */
export function copyName(file: string, taken: (name: string) => boolean): string {
  const extension = BOARD.test(file) ? ".dc.html" : /\.[^./]+$/.exec(file)?.[0] ?? "";
  const stem = file.slice(0, file.length - extension.length);
  for (let index = 1; ; index++) {
    const candidate = `${stem}.other${index === 1 ? "" : `-${index}`}${extension}`;
    if (!taken(candidate)) return candidate;
  }
}

/** The canvas index after a board was kept in two versions: the other one sits beside it, named as such. */
export function withCopies(merged: SparkDesignCanvasManifest, other: SparkDesignCanvasManifest | undefined, copies: SyncNoticeBoard[], label = "other version"): SparkDesignCanvasManifest {
  if (!copies.length) return merged;
  const boards = { ...(merged.boards as Record<string, Record<string, unknown>> | undefined ?? {}) };
  let order = Array.isArray(merged.order) ? [...merged.order] : undefined;
  for (const { file, copy } of copies) {
    const source = (other?.boards as Record<string, Record<string, unknown>> | undefined)?.[file] ?? boards[file];
    if (!source) continue;
    const x = typeof source.x === "number" ? source.x : 0, w = typeof source.w === "number" ? source.w : 0;
    const title = typeof source.title === "string" && source.title.trim() ? source.title.trim() : file.replace(BOARD, "");
    boards[copy] = { ...source, x: x + w + 80, title: `${title} · ${label}` };
    if (order && !order.includes(copy)) {
      const at = order.indexOf(file);
      order = at < 0 ? [...order, copy] : [...order.slice(0, at + 1), copy, ...order.slice(at + 1)];
    }
  }
  return { ...merged, boards, ...(order ? { order } : {}) } as SparkDesignCanvasManifest;
}

/** The canvas index in the editor's own layout (keys sorted, `v` first), so a sync never reformats it. */
const manifestText = (manifest: SparkDesignCanvasManifest) => serializeCanvasFile(manifest as unknown as Parameters<typeof serializeCanvasFile>[0]);

export function createCanvasSync(options: {
  root: string;
  canvasRoot: string;
  enabled: () => boolean;
  /** Edits commit once the canvas has been quiet this long. */
  quietMs?: number;
  /** How often to get the latest without being asked. */
  intervalMs?: number;
  /** How long changes may wait unsent before saying so. */
  offlineNoticeMs?: number;
  /** Read and write canvas files the way the editor does. */
  files?: { read(path: string): Promise<string | undefined>; write(path: string, content: string): Promise<void>; remove(path: string): Promise<void> };
  timers?: boolean;
  now?: () => number;
}) {
  const quietMs = options.quietMs ?? 15_000, intervalMs = options.intervalMs ?? 120_000;
  const offlineNoticeMs = options.offlineNoticeMs ?? 30 * 60_000, now = options.now ?? Date.now;
  let lastChange = 0, syncing: Promise<SyncStatus> | undefined, again = false, closed = false;
  let lastSyncedAt: string | undefined, offlineSince: number | undefined, notice: SyncNotice | undefined;
  let place: Place | null | undefined;
  let quietTimer: ReturnType<typeof setTimeout> | undefined;
  const interval = options.timers === false ? undefined : setInterval(() => { void run(); }, intervalMs);
  interval?.unref?.();

  const raise = (kind: SyncNoticeKind, boards?: SyncNoticeBoard[]) => {
    // A notice already shown for the same thing stays as it is: it is said once.
    if (notice?.kind === kind && kind !== "both") return;
    notice = { id: randomUUID(), kind, at: new Date(now()).toISOString(), ...(boards ? { boards } : {}) };
  };
  const clearProblems = () => { if (notice && notice.kind !== "both") notice = undefined; };

  async function locate(): Promise<Place | null> {
    let top: string;
    try { top = await realpath((await runGit(options.root, ["rev-parse", "--show-toplevel"])).stdout.trim()); }
    catch { return null; }
    const canvas = await realpath(options.canvasRoot).catch(() => options.canvasRoot);
    const rel = relative(top, canvas);
    if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
    const common = await realpath((await runGit(top, ["rev-parse", "--path-format=absolute", "--git-common-dir"])).stdout.trim());
    await ensureExcluded(common);
    let upstream: Upstream | undefined;
    try {
      const branch = (await runGit(top, ["symbolic-ref", "--quiet", "--short", "HEAD"])).stdout.trim();
      const [remote, ref] = (await runGit(top, ["for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)", `refs/heads/${branch}`])).stdout.trim().split("\0");
      if (branch && remote && ref?.startsWith("refs/heads/")) upstream = { branch, remote, ref };
    } catch { /* Detached, or no upstream: nothing to keep in sync with. */ }
    return { top, canvasRel: rel.split(sep).join("/"), ...(upstream ? { upstream } : {}) };
  }

  async function changedCanvasFiles(found: Place): Promise<string[]> {
    const raw = (await runGit(found.top, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", found.canvasRel])).stdout.split("\0");
    const paths: string[] = [];
    for (let index = 0; index < raw.length; index++) {
      const record = raw[index]!;
      if (record.length < 4) continue;
      paths.push(record.slice(3));
      if (record[0] === "R" || record[0] === "C") paths.push(raw[++index]!);
    }
    return paths.filter((path) => path.startsWith(`${found.canvasRel}/`) && !/(^|\/)\.spark-canvas(\/|-)/.test(path.slice(found.canvasRel.length)));
  }

  async function title(found: Place, revision?: string): Promise<SparkDesignCanvasManifest | undefined> {
    try {
      const text = revision
        ? (await runGit(found.top, ["cat-file", "blob", `${revision}:${found.canvasRel}/canvas.json`])).stdout
        : await readFile(join(found.top, found.canvasRel, "canvas.json"), "utf8");
      return JSON.parse(text) as SparkDesignCanvasManifest;
    } catch { return undefined; }
  }

  async function message(found: Place, boards: string[], extra: string[] = []) {
    const manifest = await title(found);
    const name = typeof manifest?.title === "string" && manifest.title.trim() ? manifest.title.trim() : found.canvasRel;
    const named = [...new Set(boards.filter((path) => BOARD.test(path)).map((path) => boardTitle(manifest, path.slice(found.canvasRel.length + 1)) ?? path.slice(found.canvasRel.length + 1)))];
    const body = [named.length ? `Boards: ${named.slice(0, 12).join(", ")}${named.length > 12 ? ` and ${named.length - 12} more` : ""}` : "", ...extra].filter(Boolean).join("\n");
    return `Update ${name}\n\n${body ? `${body}\n\n` : ""}${AUTO_TRAILER}\n`;
  }

  /** Commit the canvas's own changed files and nothing else; the person's staged work elsewhere stays staged. */
  async function commitCanvas(found: Place): Promise<boolean> {
    const paths = await changedCanvasFiles(found);
    if (!paths.length) return false;
    await runGit(found.top, ["add", "-A", "--", ...paths]);
    try {
      await runGit(found.top, ["commit", "--no-verify", "--quiet", "-F", "-", "--", ...paths], { input: await message(found, paths) });
    } catch (error) {
      if (error instanceof GitError && /nothing (added )?to commit|no changes added/i.test(error.message)) return false;
      throw error;
    }
    return true;
  }

  /** Every commit HEAD would send touches only the canvas (merge commits against each parent). */
  async function outgoingOnlyCanvas(found: Place): Promise<boolean> {
    const files = (await runGit(found.top, ["log", "-m", "--format=", "--name-only", "-z", "@{u}..HEAD"])).stdout
      .split(/[\0\n]/).filter(Boolean);
    return files.every((path) => path.startsWith(`${found.canvasRel}/`));
  }

  async function counts(found: Place) {
    const [ahead, behind] = (await runGit(found.top, ["rev-list", "--left-right", "--count", "HEAD...@{u}"])).stdout.trim().split(/\s+/).map(Number);
    return { ahead: ahead ?? 0, behind: behind ?? 0 };
  }

  async function entry(found: Place, revision: string, path: string): Promise<{ mode: string; oid: string } | undefined> {
    const line = (await runGit(found.top, ["ls-tree", "-z", revision, "--", path])).stdout.split("\0")[0];
    const match = line ? /^(\d+) \w+ ([0-9a-f]+)\t/.exec(line) : null;
    return match ? { mode: match[1]!, oid: match[2]! } : undefined;
  }

  /**
   * Local canvas commits met newer remote ones: put the local changes on top of the remote as one commit. Boards
   * merge file by file; the canvas index merges entry by entry; a board changed on both sides keeps both versions,
   * the remote one beside the local one. Nothing touches the person's files until the result is whole.
   */
  async function integrate(found: Place): Promise<boolean> {
    const rev = async (name: string) => (await runGit(found.top, ["rev-parse", "--verify", name])).stdout.trim();
    const [local, remote] = [await rev("HEAD"), await rev("@{u}")];
    const base = (await runGit(found.top, ["merge-base", local, remote])).stdout.trim();
    const touched = (await runGit(found.top, ["diff", "--name-only", "-z", base, local])).stdout.split("\0").filter(Boolean);
    if (touched.some((path) => !path.startsWith(`${found.canvasRel}/`))) { raise("blocked"); return false; }
    let merged: { stdout: string; code: number };
    try { merged = await runGit(found.top, ["merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", `--merge-base=${base}`, remote, local], { codes: [1] }); }
    catch { raise("blocked"); return false; } // Git older than 2.38 cannot merge without a checkout.
    const [tree, ...rest] = merged.stdout.split("\0");
    const conflicted = [...new Set(rest.filter(Boolean))];
    const manifestPath = `${found.canvasRel}/canvas.json`;
    const scratch = await mkdtemp(join(tmpdir(), "spark-canvas-sync-"));
    const env = { GIT_INDEX_FILE: join(scratch, "index") };
    try {
      await runGit(found.top, ["read-tree", tree!], { env });
      const set = (path: string, value: { mode: string; oid: string }) => runGit(found.top, ["update-index", "--add", "--cacheinfo", `${value.mode},${value.oid},${path}`], { env });
      const [mineManifest, theirManifest, baseManifest] = [await title(found, local), await title(found, remote), await title(found, base)];
      const isBoard = (file: string) => BOARD.test(file) || !!(mineManifest?.boards as Record<string, unknown> | undefined)?.[file] || !!(theirManifest?.boards as Record<string, unknown> | undefined)?.[file];
      const taken = new Set<string>(Object.keys({ ...(mineManifest?.boards ?? {}), ...(theirManifest?.boards ?? {}) }));
      const copies: SyncNoticeBoard[] = [];
      for (const path of conflicted) {
        if (path === manifestPath) continue;
        if (!path.startsWith(`${found.canvasRel}/`)) { raise("blocked"); return false; }
        const file = path.slice(found.canvasRel.length + 1);
        const [mine, theirs] = [await entry(found, local, path), await entry(found, remote, path)];
        if (mine && theirs && isBoard(file)) {
          const copy = copyName(file, (name) => taken.has(name) || conflicted.includes(`${found.canvasRel}/${name}`));
          taken.add(copy);
          await set(path, mine);
          await set(`${found.canvasRel}/${copy}`, theirs);
          copies.push({ file, copy });
        } else if (mine) await set(path, mine);
        else if (theirs) await set(path, theirs);
        else await runGit(found.top, ["update-index", "--force-remove", "--", path], { env });
      }
      const changed = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
      if (copies.length || conflicted.includes(manifestPath) || (changed(mineManifest, baseManifest) && changed(theirManifest, baseManifest))) {
        const result = mineManifest && theirManifest
          ? mergeSparkDesignManifest((baseManifest ?? { v: 3, title: "", pages: [], boards: {} }) as SparkDesignCanvasManifest, mineManifest, theirManifest).manifest
          : (mineManifest ?? theirManifest);
        if (result) {
          const blob = (await runGit(found.top, ["hash-object", "-w", "--stdin"], { input: manifestText(withCopies(result, theirManifest, copies)) })).stdout.trim();
          await set(manifestPath, { mode: "100644", oid: blob });
        }
      }
      const resolved = (await runGit(found.top, ["write-tree"], { env })).stdout.trim();
      const subjects = (await runGit(found.top, ["log", "--format=%s", `${base}..${local}`])).stdout.trim().split("\n").filter(Boolean);
      const commit = (await runGit(found.top, ["commit-tree", resolved, "-p", remote, "-F", "-"], { input: await message(found, touched, subjects.length > 1 ? [`Replays: ${subjects.slice(0, 8).join("; ")}`] : []) })).stdout.trim();
      try { await runGit(found.top, ["reset", "--keep", commit]); }
      catch { return false; } // New edits arrived meanwhile: they commit and integrate on the next pass.
      if (copies.length) {
        const latest = await title(found);
        raise("both", copies.map((item) => ({ ...item, ...(boardTitle(latest, item.file) ? { title: boardTitle(latest, item.file) } : {}) })));
      }
      return true;
    } finally { await rm(scratch, { recursive: true, force: true }); }
  }

  function failed(error: unknown, step: "fetch" | "push", unsent: boolean) {
    const text = error instanceof Error ? error.message : String(error);
    if (DENIED.test(text)) { raise(step === "push" ? "denied" : "blocked"); return; }
    if (NETWORK.test(text) || (error instanceof GitError && error.status === 504)) {
      offlineSince ??= now();
      if (unsent && now() - offlineSince >= offlineNoticeMs) raise("offline");
      return;
    }
    raise("blocked");
  }

  /** One pass; true when another should follow at once (the remote moved during the push). */
  async function pass(found: Place): Promise<boolean> {
    if (now() - lastChange >= quietMs) await commitCanvas(found);
    const pending = (await changedCanvasFiles(found)).length > 0;
    let { ahead } = await counts(found).catch(() => ({ ahead: 0 }));
    try { await runGit(found.top, ["fetch", "--quiet", "--no-tags", found.upstream!.remote, found.upstream!.ref], { remote: true }); }
    catch (error) { failed(error, "fetch", pending || ahead > 0); return false; }
    offlineSince = undefined;
    if (notice?.kind === "offline") notice = undefined;
    // Edits still arriving commit first; their pass comes once the canvas is quiet.
    if (pending) return false;
    const state = await counts(found);
    ahead = state.ahead;
    if (state.behind && !ahead) {
      try { await runGit(found.top, ["merge", "--ff-only", "--quiet", "@{u}"]); }
      catch { raise("blocked"); return false; }
    } else if (state.behind && ahead) {
      if (!(await integrate(found))) return false;
      ahead = 1;
    }
    if (ahead) {
      // Only the canvas's own commits go out. A local commit that touches anything else (code committed in the same
      // checkout, another folder) is the person's to send, as integrate() says when it meets one.
      if (!(await outgoingOnlyCanvas(found))) { raise("blocked"); return false; }
      try { await runGit(found.top, ["push", "--porcelain", "--no-verify", "--no-follow-tags", "--recurse-submodules=no", found.upstream!.remote, `HEAD:${found.upstream!.ref}`], { remote: true }); }
      catch (error) {
        if (error instanceof Error && REJECTED.test(error.message)) return true;
        failed(error, "push", true);
        return false;
      }
    }
    lastSyncedAt = new Date(now()).toISOString();
    clearProblems();
    return false;
  }

  async function status(): Promise<SyncStatus> {
    place ??= await locate().catch(() => null);
    return {
      available: !!place?.upstream,
      enabled: options.enabled(),
      ...(place?.upstream ? { follows: place.upstream.branch } : {}),
      syncing: !!syncing,
      ...(lastSyncedAt ? { lastSyncedAt } : {}),
      offline: offlineSince !== undefined,
      ...(notice ? { notice } : {}),
    };
  }

  /** Sync now (opening, coming back to the window, a quiet canvas, the interval). Runs one at a time. */
  function run(): Promise<SyncStatus> {
    if (closed) return status();
    if (syncing) { again = true; return syncing; }
    syncing = (async () => {
      try {
        for (let round = 0; round < 3; round++) {
          again = false;
          place = await locate().catch(() => null);
          const found = place;
          if (!found?.upstream || !options.enabled()) break;
          const more = await withRepositoryLock(found.top, () => pass(found)).catch((error: unknown) => { failed(error, "push", false); return false; });
          if (!more && !again) break;
        }
      } finally { syncing = undefined; }
      return status();
    })();
    return syncing;
  }

  return {
    status,
    run,
    /** A canvas file changed (the editor saved, an agent wrote): commit once it has been quiet for a while. */
    noteChange() {
      lastChange = now();
      if (options.timers === false || closed) return;
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => { void run(); }, quietMs + 250);
      quietTimer.unref?.();
    },
    /** The person's answer to a notice. For both versions: keep mine, keep the other, or keep both. */
    async resolve(id: string, choice: "mine" | "other" | "both" | "dismiss"): Promise<SyncStatus> {
      if (!notice || notice.id !== id) return status();
      const shown = notice;
      notice = undefined;
      if (shown.kind === "both" && (choice === "mine" || choice === "other") && options.files) {
        const files = options.files;
        const manifest = JSON.parse(await files.read("design/canvas.json") ?? "{}") as SparkDesignCanvasManifest;
        const boards = { ...(manifest.boards as Record<string, unknown> | undefined ?? {}) };
        let order = Array.isArray(manifest.order) ? [...manifest.order] : undefined;
        for (const { file, copy } of shown.boards ?? []) {
          if (choice === "other") {
            const other = await files.read(`design/${copy}`);
            if (other !== undefined) await files.write(`design/${file}`, other);
          }
          await files.remove(`design/${copy}`).catch(() => {});
          delete boards[copy];
          order = order?.filter((name) => name !== copy);
        }
        await files.write("design/canvas.json", manifestText({ ...manifest, boards, ...(order ? { order } : {}) } as SparkDesignCanvasManifest));
        this.noteChange();
      }
      return status();
    },
    /** The canvas's changes, newest first: who, when, which boards. */
    async history(limit = 40): Promise<HistoryEntry[]> {
      const found = place ??= await locate().catch(() => null);
      if (!found) return [];
      let raw: string;
      try {
        raw = (await runGit(found.top, ["log", `-n${Math.max(1, Math.min(MAX_HISTORY, Math.trunc(limit) || 40))}`, "--date=iso-strict", "--name-status", "--no-renames", "--format=%x1e%H%x1f%an%x1f%ad%x1f%s%x1f%b", "--", found.canvasRel])).stdout;
      } catch { return []; } // A repository without commits has no history yet.
      const manifest = await title(found);
      return raw.split("\x1e").filter((record) => record.trim()).map((record) => {
        const [head, ...lines] = record.split("\n");
        const [commit = "", author = "", at = "", subject = "", firstBody = ""] = head!.split("\x1f");
        const bodyEnd = lines.findIndex((line) => /^[AMD]\t/.test(line));
        const body = [firstBody, ...lines.slice(0, Math.max(0, bodyEnd))].join("\n");
        const boards: HistoryEntry["boards"] = [];
        let layout = false;
        for (const line of lines.slice(Math.max(0, bodyEnd))) {
          const match = /^([AMD])\t(.+)$/.exec(line);
          if (!match || !match[2]!.startsWith(`${found.canvasRel}/`)) continue;
          const file = match[2]!.slice(found.canvasRel.length + 1);
          if (file === "canvas.json") { layout = true; continue; }
          if (!BOARD.test(file)) continue;
          const named = boardTitle(manifest, file);
          boards.push({ file, ...(named ? { title: named } : {}), change: match[1] === "A" ? "added" : match[1] === "D" ? "removed" : "changed" });
        }
        return { commit, author, at, subject, auto: body.includes(AUTO_TRAILER), boards, layout };
      });
    },
    /** Put one board back as it was in a commit of this canvas's history, as an ordinary edit. */
    async restore(commit: string, file: string): Promise<void> {
      if (!/^[0-9a-f]{40}$/.test(commit) || !BOARD.test(file) || file.split("/").some((part) => !part || part === "." || part === "..") || file.includes("\\"))
        throw new GitError("Choose a board and a change from the history.", 400);
      const found = place ??= await locate().catch(() => null);
      if (!found || !options.files) throw new GitError("This canvas has no history.", 409);
      let content: string;
      try { content = (await runGit(found.top, ["cat-file", "blob", `${commit}:${found.canvasRel}/${file}`])).stdout; }
      catch { throw new GitError("That board did not exist then.", 404); }
      await options.files.write(`design/${file}`, content);
      const manifest = JSON.parse(await options.files.read("design/canvas.json") ?? "{}") as SparkDesignCanvasManifest;
      const boards = manifest.boards as Record<string, unknown> | undefined;
      if (!boards?.[file]) {
        const then = (await title(found, commit))?.boards as Record<string, unknown> | undefined;
        if (then?.[file]) await options.files.write("design/canvas.json", manifestText({ ...manifest, boards: { ...boards, [file]: then[file] } } as SparkDesignCanvasManifest));
      }
      this.noteChange();
    },
    close() {
      closed = true;
      if (interval) clearInterval(interval);
      clearTimeout(quietTimer);
    },
  };
}
export type CanvasSync = ReturnType<typeof createCanvasSync>;

/** Keep Spark Canvas's own files (what the viewer looks at, copied requests) out of the repository's changes. */
export async function ensureExcluded(commonDirectory: string): Promise<void> {
  const file = join(commonDirectory, "info", "exclude");
  const current = await readFile(file, "utf8").catch(() => "");
  if (current.split(/\r?\n/).some((line) => line.trim() === ".spark-canvas/" || line.trim() === ".spark-canvas")) return;
  await mkdir(join(commonDirectory, "info"), { recursive: true });
  await appendFile(file, `${current && !current.endsWith("\n") ? "\n" : ""}# Spark Canvas: what the open canvas shows, for agents; never committed.\n.spark-canvas/\n`);
}
