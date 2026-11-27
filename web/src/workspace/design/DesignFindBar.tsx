import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { IconChevronDown, IconChevronUp, IconX } from "@tabler/icons-react";
import { useLocale } from "../../locale";
import { DESIGN_FIND_QUERY_LIMIT, type designFindStatus } from "../core/designFind";
import "./design-find.css";

/** The find bar: the query, where you are among the matches, previous and next, and close. Enter steps on, Shift+Enter back, Escape closes. */
export function DesignFindBar({ query, status, focus, onQuery, onStep, onClose }: {
  query: string; status: ReturnType<typeof designFindStatus>; focus: number;
  onQuery: (query: string) => void; onStep: (delta: 1 | -1) => void; onClose: () => void;
}) {
  const { text } = useLocale();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); field.current?.select(); }, [focus]);
  const label = text("在画布中查找", "Find in page");
  const shown = status.kind === "some" ? `${status.current}/${status.total}${status.capped ? "+" : ""}` : status.kind === "none" ? text("无匹配", "No matches") : "";
  const spoken = status.kind === "some" ? text(`第 ${status.current} 项，共 ${status.total} 项${status.capped ? "以上" : ""}`, `${status.current} of ${status.total}${status.capped ? " or more" : ""}`) : shown;
  const key = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") { event.preventDefault(); onStep(event.shiftKey ? -1 : 1); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
    else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") { event.preventDefault(); field.current?.select(); }
  };
  return <div className="spark-dc-find" role="search" aria-label={label} onPointerDown={event => event.stopPropagation()}>
    <input ref={field} value={query} maxLength={DESIGN_FIND_QUERY_LIMIT} placeholder={label} aria-label={label} autoComplete="off" spellCheck={false} onChange={event => onQuery(event.target.value)} onKeyDown={key} />
    <span className="spark-dc-find-count" role="status" aria-atomic="true"><span aria-hidden="true">{shown}</span><span className="spark-dc-find-spoken">{spoken}</span></span>
    <button type="button" aria-label={text("上一个匹配", "Previous match")} title={text("上一个 (Shift+Enter)", "Previous (Shift+Enter)")} disabled={status.kind !== "some"} onClick={() => onStep(-1)}><IconChevronUp size={16} /></button>
    <button type="button" aria-label={text("下一个匹配", "Next match")} title={text("下一个 (Enter)", "Next (Enter)")} disabled={status.kind !== "some"} onClick={() => onStep(1)}><IconChevronDown size={16} /></button>
    <button type="button" aria-label={text("关闭查找", "Close find bar")} title={text("关闭 (Esc)", "Close (Esc)")} onClick={onClose}><IconX size={16} /></button>
  </div>;
}
