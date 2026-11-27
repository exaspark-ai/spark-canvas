import type { PointerEvent as ReactPointerEvent } from "react";
import { IconAlertTriangle, IconLoader2 } from "@tabler/icons-react";
import { useLocale } from "../../locale";
import type { DesignErrorEntry } from "../core/designErrors";
import { DesignTooltip } from "./DesignTooltip";
import "./design-errors.css";

const keep = (event: ReactPointerEvent) => event.stopPropagation();
const countLabel = (total: number, text: (zh: string, en: string) => string) => text(`${total} 个错误`, total === 1 ? "1 error" : `${total} errors`);

/** The toolbar's count of the messages on the current page. */
export function DesignErrorPill({ total, artboards, open, onToggle }: { total: number; artboards: number; open: boolean; onToggle: () => void }) {
  const { text } = useLocale();
  return <DesignTooltip label={[`查看 ${artboards} 个画板上的错误`, `Show errors on ${artboards} artboard${artboards === 1 ? "" : "s"}`]}>
    <button type="button" className="spark-dc-error-pill" aria-haspopup="dialog" aria-expanded={open} onClick={onToggle}><IconAlertTriangle /><span>{countLabel(total, text)}</span></button>
  </DesignTooltip>;
}

/** Every artboard of the page with its messages; one request covers them all. */
export function DesignErrorPopover({ entries, pending, onAsk, onReveal }: { entries: readonly DesignErrorEntry[]; pending: boolean; onAsk?: () => void; onReveal: (file: string) => void }) {
  const { text } = useLocale();
  const heading = text("有错误的画板", "Artboards with errors");
  return <div className="spark-dc-error-popover" role="dialog" aria-label={heading} onPointerDown={keep}>
    <div className="spark-dc-menu-label">{heading}</div>
    <ul>{entries.map(entry => <li key={entry.file}>
      <button type="button" className="spark-dc-error-artboard" title={text("在画布上定位", "Show on the canvas")} onClick={() => onReveal(entry.file)}>{entry.title}</button>
      {entry.messages.map((message, index) => <code key={index}>{message}</code>)}
    </li>)}</ul>
    {onAsk && <button type="button" className="spark-dc-error-ask" disabled={pending} onClick={onAsk}>{pending && <IconLoader2 size={14} className="spark-dc-spin" />}{text("让 Codex 修复", "Ask Codex to fix")}</button>}
  </div>;
}

/**
 * The notice on an artboard whose preview reported errors. It keeps its size on screen at any zoom. Dismissing it leaves a
 * small chip that brings it back; without handlers (a full-window preview) it only shows the messages.
 */
export function DesignErrorNotice({ title, messages, dismissed, pending, onAsk, onDismiss, onRestore }: {
  title: string; messages: readonly string[]; dismissed?: boolean; pending?: boolean; onAsk?: () => void; onDismiss?: () => void; onRestore?: () => void;
}) {
  const { text } = useLocale();
  if (!messages.length) return null;
  if (dismissed && onRestore) return <button type="button" className="spark-dc-error-chip" aria-label={text(`显示画板「${title}」的错误提示`, `Show error notice on artboard ${title}`)} title={countLabel(messages.length, text)} onPointerDown={keep} onClick={onRestore}><IconAlertTriangle size={14} /></button>;
  return <div className="spark-dc-error-notice" role="alert" onPointerDown={keep} onDoubleClick={event => event.stopPropagation()}>
    <div className="spark-dc-error-notice-head">
      <IconAlertTriangle size={14} /><strong>{countLabel(messages.length, text)}</strong>
      {onAsk && <button type="button" disabled={pending} onClick={onAsk}>{pending && <IconLoader2 size={12} className="spark-dc-spin" />}{text("让 Codex 修复", "Ask Codex to fix")}</button>}
      {onDismiss && <button type="button" onClick={onDismiss}>{text("忽略", "Dismiss")}</button>}
    </div>
    <ul>{messages.map((message, index) => <li key={index}><code>{message}</code></li>)}</ul>
  </div>;
}
