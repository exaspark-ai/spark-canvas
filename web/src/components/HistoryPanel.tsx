import { Fragment, useEffect, useState } from "react";
import { IconArrowBackUp, IconX } from "@tabler/icons-react";
import { useLocale } from "../locale";
import { jsonMutation, jsonRequest } from "../lib/spark";
import type { HistoryEntry, WorkspaceInfo } from "../lib/projectTypes";
import "./sync.css";

const dayKey = (value: string) => { const date = new Date(value); return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`; };

/** The canvas's changes by time — who, when, which boards — and one board put back as it was. */
export function HistoryPanel({ workspace, onClose, onRestored }: { workspace: WorkspaceInfo; onClose: () => void; onRestored: () => void }) {
  const { text, locale } = useLocale();
  const intl = locale === "zh" ? "zh-CN" : "en";
  const [entries, setEntries] = useState<HistoryEntry[]>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<string>();
  const [restoring, setRestoring] = useState<string>();
  const [restored, setRestored] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    setEntries(undefined);
    setError(undefined);
    jsonRequest<{ entries: HistoryEntry[] }>(`/api/projects/${workspace.id}/history?limit=60`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setEntries(result.entries); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure)); });
    return () => controller.abort();
  }, [workspace.id]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  async function restore(entry: HistoryEntry, file: string) {
    const key = `${entry.commit}:${file}`;
    setRestoring(key);
    setError(undefined);
    try {
      await jsonMutation(`/api/projects/${workspace.id}/history/restore`, "POST", { commit: entry.commit, file });
      setRestored(key);
      onRestored();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally { setRestoring(undefined); }
  }
  const today = dayKey(new Date().toISOString()), yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const dayLabel = (value: string) => dayKey(value) === today ? text("今天", "Today") : dayKey(value) === yesterday ? text("昨天", "Yesterday")
    : new Date(value).toLocaleDateString(intl, { month: "short", day: "numeric" });
  const summary = (entry: HistoryEntry) => {
    const added = entry.boards.filter((board) => board.change === "added").length, removed = entry.boards.filter((board) => board.change === "removed").length;
    const changed = entry.boards.length - added - removed;
    const parts = [
      added ? text(`新增 ${added} 个画板`, `${added} board${added > 1 ? "s" : ""} added`) : "",
      changed ? text(`改了 ${changed} 个画板`, `${changed} board${changed > 1 ? "s" : ""} changed`) : "",
      removed ? text(`删了 ${removed} 个画板`, `${removed} board${removed > 1 ? "s" : ""} removed`) : "",
    ].filter(Boolean);
    return parts.length ? parts.join(text("，", ", ")) : entry.layout ? text("调整了位置或页面", "Layout changed") : entry.subject;
  };
  const name = (board: HistoryEntry["boards"][number]) => board.title ?? board.file.replace(/\.dc\.html$/, "");
  let lastDay = "";
  return <aside className="canvas-history" aria-label={text("历史", "History")}>
    <header>
      <h2>{text("历史", "History")}</h2>
      <button type="button" className="canvas-sync-close" aria-label={text("关闭历史", "Close history")} onClick={onClose}><IconX size={16} /></button>
    </header>
    <div className="canvas-history-list">
      {error && <p className="canvas-history-empty canvas-sync-error" role="alert">{error}</p>}
      {!entries && !error && <p className="canvas-history-empty" role="status">{text("正在读取历史…", "Loading history…")}</p>}
      {entries && !entries.length && <p className="canvas-history-empty">{text("这个画布还没有历史。改动保存后会出现在这里。", "No history yet. Changes appear here once they are saved.")}</p>}
      {entries?.map((entry) => {
        const day = dayKey(entry.at), showDay = day !== lastDay;
        lastDay = day;
        const expanded = open === entry.commit;
        const where = entry.boards.length ? entry.boards.slice(0, 2).map(name).join(text("、", ", ")) + (entry.boards.length > 2 ? text(" 等", "…") : "") : entry.subject;
        return <Fragment key={entry.commit}>
          {showDay && <p className="canvas-history-day">{dayLabel(entry.at)}</p>}
          <button type="button" className="canvas-history-entry" aria-expanded={expanded} disabled={!entry.boards.length} onClick={() => setOpen(expanded ? undefined : entry.commit)}>
            <time dateTime={entry.at}>{new Date(entry.at).toLocaleTimeString(intl, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</time>
            <span><b>{where}</b><small>{entry.author} · {summary(entry)}</small></span>
          </button>
          {expanded && entry.boards.map((board) => {
            const key = `${entry.commit}:${board.file}`;
            return <div className="canvas-history-board" key={key}>
              <span>{name(board)}</span>
              {board.change !== "removed" && (restored === key
                ? <small role="status">{text("已恢复", "Restored")}</small>
                : <button type="button" disabled={!!restoring} aria-label={text(`把「${name(board)}」恢复成这时的样子`, `Restore ${name(board)} as it was then`)} onClick={() => void restore(entry, board.file)}>
                    <IconArrowBackUp size={13} aria-hidden="true" />{restoring === key ? text("正在恢复…", "Restoring…") : text("恢复", "Restore")}
                  </button>)}
            </div>;
          })}
        </Fragment>;
      })}
    </div>
  </aside>;
}
