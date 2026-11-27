import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconGitBranch,
  IconGitCommit,
  IconRefresh,
} from "@tabler/icons-react";
import { useLocale } from "../locale";
import { jsonMutation, jsonRequest } from "../lib/spark";
import type { ProjectGitStatus, WorkspaceInfo } from "../lib/projectTypes";
import { ProjectDialog } from "./ProjectDialog";

type GitAction = "commit" | "pull" | "push";
interface GitDiff {
  path: string;
  text: string;
  truncated?: boolean;
}

export function GitPanel({
  workspace,
  onClose,
  onChanged,
}: {
  workspace: WorkspaceInfo;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { text } = useLocale();
  const prefix = useId();
  const endpoint = `/api/projects/${encodeURIComponent(workspace.id)}/git`;
  const [status, setStatus] = useState<ProjectGitStatus>();
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState<GitAction>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [selected, setSelected] = useState<string[]>([]);
  const [activePath, setActivePath] = useState<string>();
  const [diff, setDiff] = useState<GitDiff>();
  const [diffError, setDiffError] = useState<string>();
  const [diffLoading, setDiffLoading] = useState(false);
  const [message, setMessage] = useState("");
  const requestId = useRef(0);
  const mounted = useRef(true);

  const refresh = useCallback(
    async (signal?: AbortSignal, preserveError = false) => {
      const id = ++requestId.current;
      setLoading(true);
      if (!preserveError) setError(undefined);
      try {
        const next = await jsonRequest<ProjectGitStatus>(endpoint, { signal });
        if (signal?.aborted || !mounted.current || id !== requestId.current)
          return;
        setStatus(next);
        const changes = next.changes ?? [];
        setSelected((previous) =>
          previous.filter((path) =>
            changes.some((change) => change.canvas && change.path === path),
          ),
        );
        setActivePath((previous) =>
          changes.some((change) => change.path === previous)
            ? previous
            : changes[0]?.path,
        );
      } catch (error) {
        if (signal?.aborted || !mounted.current || id !== requestId.current)
          return;
        setStatus(undefined);
        setError((previous) =>
          preserveError && previous
            ? `${previous}\n${String(error)}`
            : String(error),
        );
      } finally {
        if (!signal?.aborted && mounted.current && id === requestId.current)
          setLoading(false);
      }
    },
    [endpoint],
  );

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => {
      mounted.current = false;
      controller.abort();
    };
  }, [refresh]);

  useEffect(() => {
    setDiff(undefined);
    setDiffError(undefined);
    if (!activePath || !status?.available) {
      setDiffLoading(false);
      return;
    }
    const controller = new AbortController();
    setDiffLoading(true);
    void jsonRequest<GitDiff>(
      `${endpoint}/diff?path=${encodeURIComponent(activePath)}`,
      { signal: controller.signal },
    )
      .then((result) => {
        if (!controller.signal.aborted) setDiff(result);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setDiffError(String(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDiffLoading(false);
      });
    return () => controller.abort();
  }, [activePath, endpoint, status?.available, status?.revision]);

  async function run(action: GitAction) {
    if (!status?.available || loading || working) return;
    setWorking(action);
    setError(undefined);
    setNotice(undefined);
    try {
      await jsonMutation(
        `${endpoint}/${action}`,
        "POST",
        action === "commit"
          ? {
              message: message.trim(),
              paths: selected,
              expectedRevision: status.revision,
            }
          : { expectedRevision: status.revision },
        { timeoutMs: 90_000 },
      );
      if (!mounted.current) return;
      if (action === "commit") {
        setMessage("");
        setSelected([]);
      }
      setNotice(
        action === "commit"
          ? text("已提交所选文件。", "Selected files committed.")
          : action === "pull"
            ? text("已完成快进拉取。", "Fast-forward pull completed.")
            : text("已推送到当前上游。", "Pushed to the current upstream."),
      );
      await refresh();
      onChanged?.();
    } catch (error) {
      if (mounted.current) {
        setError(String(error));
        await refresh(undefined, true);
      }
    } finally {
      if (mounted.current) setWorking(undefined);
    }
  }

  const changes = status?.changes ?? [];
  const canvasChanges = changes.filter((change) => change.canvas);
  const disabled = loading || !!working;
  const remoteUnavailable = !status?.upstream || !!status.detached;
  const activeChange = changes.find((change) => change.path === activePath);
  const commitReady =
    !!status?.available && !disabled && !!message.trim() && selected.length > 0;

  return (
    <ProjectDialog
      title={text("Git 更改", "Git changes")}
      icon={<IconGitBranch size={19} />}
      onClose={onClose}
      busy={!!working}
      wide
    >
      <div className="git-summary">
        <div>
          <strong>{workspace.name}</strong>
          <code>{status?.root ?? workspace.root}</code>
        </div>
        <button
          type="button"
          className="project-button"
          disabled={disabled}
          onClick={() => void refresh()}
        >
          <IconRefresh size={15} />
          {loading ? text("读取中…", "Loading…") : text("刷新", "Refresh")}
        </button>
      </div>
      {error && (
        <p role="alert" className="project-error git-message">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="project-success git-message">
          <IconCheck size={15} />
          {notice}
        </p>
      )}
      {loading && !status ? (
        <div className="project-dialog-body">
          <p className="project-description" role="status">
            {text(
              "正在读取分支和本地改动…",
              "Loading branch and local changes…",
            )}
          </p>
        </div>
      ) : status?.available ? (
        <>
          <div className="git-branch-row">
            <span>
              <IconGitBranch size={16} />
              <strong>
                {status.branch || text("未命名分支", "Unnamed branch")}
              </strong>
              {status.detached && (
                <small>{text("分离的 HEAD", "Detached HEAD")}</small>
              )}
            </span>
            <span className="project-description">
              {status.upstream ? (
                <>
                  <code>{status.upstream}</code>
                  <span>
                    ↑ {status.ahead ?? 0} · ↓ {status.behind ?? 0}
                  </span>
                </>
              ) : (
                text("未设置上游分支", "No upstream branch")
              )}
            </span>
          </div>
          {status.upstream && (
            <p className="git-tracking-note">
              {text(
                "↑ / ↓ 根据本机最近一次获取的远端记录计算。",
                "Ahead / behind uses the remote state from your last local fetch.",
              )}
            </p>
          )}
          <div className="git-content">
            <section className="git-files" aria-labelledby={`${prefix}-files`}>
              <div className="git-section-heading">
                <h3 id={`${prefix}-files`}>
                  {text("仓库改动", "Repository changes")}{" "}
                  <span>{changes.length}</span>
                </h3>
              </div>
              {changes.length ? (
                <div className="git-file-list">
                  {changes.map((change) => (
                    <div
                      className={`git-file${activePath === change.path ? " is-active" : ""}`}
                      key={change.path}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(change.path)}
                        disabled={disabled || !change.canvas}
                        aria-label={text(
                          `提交 ${change.path}`,
                          `Commit ${change.path}`,
                        )}
                        title={
                          change.canvas
                            ? text("选择此画布文件", "Select this canvas file")
                            : text(
                                "此文件不在绑定的画布目录内",
                                "This file is outside the connected canvas directory",
                              )
                        }
                        onChange={(event) => {
                          setSelected((previous) =>
                            event.target.checked
                              ? [...previous, change.path]
                              : previous.filter((path) => path !== change.path),
                          );
                          setActivePath(change.path);
                        }}
                      />
                      <button
                        type="button"
                        disabled={disabled}
                        aria-pressed={activePath === change.path}
                        onClick={() => setActivePath(change.path)}
                      >
                        <code
                          className="git-file-status"
                          aria-label={text(
                            `暂存区 ${change.index || "无"}，工作区 ${change.worktree || "无"}`,
                            `Index ${change.index || "none"}, worktree ${change.worktree || "none"}`,
                          )}
                        >{`${change.index?.trim() || "·"}${change.worktree?.trim() || "·"}`}</code>
                        <span
                          className="git-file-name"
                          title={
                            change.originalPath
                              ? `${change.originalPath} → ${change.path}`
                              : change.path
                          }
                        >
                          {change.path}
                          {change.originalPath && (
                            <small>← {change.originalPath}</small>
                          )}
                        </span>
                        <small className="git-file-scope">
                          {change.canvas
                            ? text("画布", "Canvas")
                            : text("其他", "Other")}
                        </small>
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="git-empty">
                  {text("工作区干净，暂无改动。", "Working tree is clean.")}
                </p>
              )}
              <p className="git-files-help">
                {text(
                  "可勾选画布目录内的文件进行提交。点击文件查看差异。",
                  "Select canvas files to commit. Click any file to inspect its diff.",
                )}
              </p>
            </section>
            <section className="git-diff" aria-labelledby={`${prefix}-diff`}>
              <div className="git-section-heading">
                <h3 id={`${prefix}-diff`}>{text("差异", "Diff")}</h3>
                {activeChange && (
                  <code title={activeChange.path}>{activeChange.path}</code>
                )}
              </div>
              {diffLoading ? (
                <p role="status" className="git-empty">
                  {text("读取差异…", "Loading diff…")}
                </p>
              ) : diffError ? (
                <p role="alert" className="project-error git-empty">
                  {diffError}
                </p>
              ) : diff ? (
                <>
                  <pre tabIndex={0} aria-label={text("文件差异", "File diff")}>
                    {diff.text ||
                      text(
                        "此文件没有可显示的文本差异。",
                        "No text diff is available for this file.",
                      )}
                  </pre>
                  {diff.truncated && (
                    <p className="git-files-help">
                      {text(
                        "差异过长，当前显示部分内容。",
                        "This large diff is partially displayed.",
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p className="git-empty">
                  {text(
                    "选择一个文件查看差异。",
                    "Select a file to view its diff.",
                  )}
                </p>
              )}
            </section>
          </div>
          <div className="git-commit">
            <label className="project-field" htmlFor={`${prefix}-message`}>
              {text("提交说明", "Commit message")}
            </label>
            <div className="project-input-row">
              <input
                id={`${prefix}-message`}
                value={message}
                disabled={disabled || !canvasChanges.length}
                placeholder={text(
                  "简述这次画布改动",
                  "Describe this canvas change",
                )}
                onChange={(event) => setMessage(event.target.value)}
              />
              <button
                type="button"
                className="project-button project-button-primary"
                disabled={!commitReady}
                onClick={() => void run("commit")}
              >
                <IconGitCommit size={16} />
                {working === "commit"
                  ? text("提交中…", "Committing…")
                  : text(
                      `提交所选 (${selected.length})`,
                      `Commit selected (${selected.length})`,
                    )}
              </button>
            </div>
            <p className="project-description">
              {text(
                "提交使用磁盘上已保存的内容；请先在画布中保存改动。",
                "Commits use saved files on disk. Save your canvas changes first.",
              )}
            </p>
          </div>
          <footer className="project-dialog-footer git-remote-footer">
            <div className="project-description">
              {remoteUnavailable
                ? text(
                    "拉取和推送需要先在 Git 中配置上游分支。",
                    "Configure an upstream branch in Git to pull and push.",
                  )
                : changes.length
                  ? text(
                      "拉取前请先处理仓库中的本地改动。",
                      "Resolve local repository changes before pulling.",
                    )
                  : text(
                      "拉取仅允许快进；推送使用当前上游分支。",
                      "Pull uses fast-forward only. Push uses the current upstream branch.",
                    )}
            </div>
            <div className="project-actions">
              <button
                type="button"
                className="project-button"
                disabled={disabled || remoteUnavailable || !!changes.length}
                onClick={() => void run("pull")}
              >
                <IconArrowDown size={16} />
                {working === "pull"
                  ? text("拉取中…", "Pulling…")
                  : text("快进拉取", "Pull · fast-forward")}
              </button>
              <button
                type="button"
                className="project-button"
                disabled={disabled || remoteUnavailable}
                onClick={() => void run("push")}
              >
                <IconArrowUp size={16} />
                {working === "push"
                  ? text("推送中…", "Pushing…")
                  : text("推送", "Push")}
              </button>
            </div>
          </footer>
        </>
      ) : (
        !loading &&
        status?.available === false && (
          <div className="project-dialog-body">
            <h3>
              {text("此项目未连接 Git", "This project is not connected to Git")}
            </h3>
            <p className="project-description">
              {status.message ||
                text(
                  "项目目录中没有可用的 Git 仓库。打开已有仓库目录后，即可查看分支、差异并提交画布。",
                  "No Git repository is available in this project. Open an existing repository to inspect branches, diffs and commit your canvas.",
                )}
            </p>
          </div>
        )
      )}
    </ProjectDialog>
  );
}
