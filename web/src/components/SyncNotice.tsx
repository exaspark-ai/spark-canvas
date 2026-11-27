import { useEffect, useState } from "react";
import { IconAlertCircle, IconCloudOff, IconCopy, IconLock, IconX } from "@tabler/icons-react";
import { useLocale } from "../locale";
import { jsonMutation, jsonRequest } from "../lib/spark";
import type { SyncNotice as Notice, SyncStatus, WorkspaceInfo } from "../lib/projectTypes";
import "./sync.css";

type Choice = "mine" | "other" | "both" | "dismiss" | "off";

/**
 * The canvas syncs by itself. Opening it and coming back to the window ask for the latest; the server
 * commits, fetches and sends on its own. Nothing shows unless a person must act, and then one notice says so once.
 */
export function SyncNotice({ workspace, onOpenGit, onChanged }: { workspace: WorkspaceInfo; onOpenGit: () => void; onChanged: () => void }) {
  const { text } = useLocale();
  const [status, setStatus] = useState<SyncStatus>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    const base = `/api/projects/${workspace.id}/sync`;
    const take = (next: SyncStatus) => { if (!controller.signal.aborted) setStatus(next); };
    const latest = () => jsonMutation<SyncStatus>(base, "POST", {}, { signal: controller.signal }).then(take).catch(() => {});
    const check = () => jsonRequest<SyncStatus>(base, { signal: controller.signal }).then(take).catch(() => {});
    void latest();
    const timer = window.setInterval(check, 20_000);
    const back = () => { if (document.visibilityState === "visible") void latest(); };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [workspace.id]);
  const notice = status?.notice;
  if (!notice) return null;

  async function answer(shown: Notice, choice: Choice) {
    setPending(true);
    setError(undefined);
    try {
      setStatus(await jsonMutation<SyncStatus>(`/api/projects/${workspace.id}/sync/resolve`, "POST", { id: shown.id, choice }));
      if (choice === "mine" || choice === "other") onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setPending(false); }
  }
  const boards = notice.boards ?? [];
  const first = boards[0]?.title ?? boards[0]?.file.replace(/\.dc\.html$/, "") ?? "";
  const branch = status?.follows ?? "main";
  const copy: Record<Notice["kind"], { icon: JSX.Element; title: string; line: string; actions: Array<{ label: string; choice: Choice | "git"; kind?: "primary" | "quiet" }> }> = {
    both: {
      icon: <IconCopy size={17} stroke={1.7} />,
      title: boards.length > 1
        ? text(`${boards.length} 个画板在这里和另一台电脑上都改过`, `${boards.length} boards were changed here and on another computer`)
        : text(`「${first}」在这里和另一台电脑上都改过`, `${first} was changed here and on another computer`),
      line: boards.length > 1
        ? text("两个版本都在画布上：你的，和旁边标着「另一版本」的那份。", "Both versions are on the canvas: yours, and the one marked “other version” beside it.")
        : text(`两个版本都在画布上：你的，和旁边的「${first} · other version」。`, `Both versions are on the canvas: yours, and “${first} · other version” beside it.`),
      actions: [
        { label: text("保留我的", "Keep mine"), choice: "mine", kind: "primary" },
        { label: text("保留另一个", "Keep the other"), choice: "other" },
        { label: text("都留着", "Keep both"), choice: "both", kind: "quiet" },
      ],
    },
    offline: {
      icon: <IconCloudOff size={17} stroke={1.7} />,
      title: text("离线有一会儿了", "Offline for a while"),
      line: text("修改都保存在这台电脑上，联网后会自己同步。", "Your changes are saved on this computer. They sync by themselves when you are back online."),
      actions: [{ label: text("知道了", "OK"), choice: "dismiss" }],
    },
    blocked: {
      icon: <IconAlertCircle size={17} stroke={1.7} />,
      title: text("这个画布暂时更新不了", "This canvas can’t update"),
      line: text("它所在的文件夹里有画布以外的改动。处理好或先放一边，它会自己更新。", "Its folder has other changes outside the canvas. Finish or put them aside, and it updates by itself."),
      actions: [{ label: text("打开 Git 面板", "Open the Git panel"), choice: "git" }],
    },
    denied: {
      icon: <IconLock size={17} stroke={1.7} />,
      title: text("修改发不出去", "Changes can’t be sent"),
      line: text(`这个仓库不允许你推送到 ${branch}，修改留在这台电脑上。`, `You can’t push to ${branch} in this repository. Your changes stay on this computer.`),
      actions: [
        { label: text("关掉这个画布的同步", "Turn off sync for this canvas"), choice: "off" },
        { label: text("打开 Git 面板", "Open the Git panel"), choice: "git", kind: "quiet" },
      ],
    },
  };
  const shown = copy[notice.kind];
  return <section className="canvas-sync-notice" role="status" aria-live="polite" aria-label={shown.title}>
    <span className="canvas-sync-icon" aria-hidden="true">{shown.icon}</span>
    <div>
      <strong>{shown.title}</strong>
      <p>{shown.line}</p>
      {error && <p className="canvas-sync-error" role="alert">{error}</p>}
      <div className="canvas-sync-actions">
        {shown.actions.map((action) => <button key={action.label} type="button" disabled={pending} className={action.kind ? `is-${action.kind}` : undefined}
          onClick={() => { if (action.choice === "git") { onOpenGit(); void answer(notice, "dismiss"); } else void answer(notice, action.choice); }}>{action.label}</button>)}
      </div>
    </div>
    <button type="button" className="canvas-sync-close" aria-label={text("关闭提示", "Close")} disabled={pending} onClick={() => void answer(notice, notice.kind === "both" ? "both" : "dismiss")}><IconX size={16} /></button>
  </section>;
}
