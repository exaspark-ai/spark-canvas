import { useEffect, useReducer, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { IconBoxMultiple, IconBoxOff, IconDownload, IconEdit, IconLayoutColumns, IconPalette } from "@tabler/icons-react";
import type { SparkCreativeCanvasGroup } from "@spark-canvas/contracts";
import { useLocale } from "../../locale";
import { designSceneGroupResizeReducer, resizeDesignSceneGroupFrame, type DesignSceneGroupProjection, type DesignSceneGroupResizeHandle } from "../core/designSceneGroups";
import "./design-scene-group.css";
import { DesignTooltip } from "./DesignTooltip";

const colors = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#a855f7"];
export interface DesignSceneGroupProps {
  group: DesignSceneGroupProjection;
  scale: number;
  onPointerDown: (event: PointerEvent, id: string) => void;
  onSelect: (memberIds: string[]) => void;
  onRename?: (title: string) => void;
  onEditingChange?: (id: string, editing: boolean) => void;
  onColor?: (color: string) => void;
  onKind?: (kind: SparkCreativeCanvasGroup["kind"]) => void;
  onUngroup?: () => void;
  onDownloadAll?: () => void;
  onResize?: (bounds: Pick<SparkCreativeCanvasGroup, "x" | "y" | "width" | "height">) => void;
}

export function DesignSceneGroup({ group, scale, onPointerDown, onSelect, onRename, onEditingChange, onColor, onKind, onUngroup, onDownloadAll, onResize }: DesignSceneGroupProps) {
  const { text } = useLocale();
  const [ui, update] = useReducer((state: { rename?: string; palette: boolean }, patch: Partial<typeof state>) => ({ ...state, ...patch }), { palette: false });
  const [resize, dispatchResize] = useReducer(designSceneGroupResizeReducer, undefined);
  const renaming = ui.rename !== undefined;
  useEffect(() => { onEditingChange?.(group.id, renaming); return () => onEditingChange?.(group.id, false); }, [group.id, renaming, onEditingChange]);
  useEffect(() => {
    const cancel = () => dispatchResize({ type: "cancel" });
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  }, []);
  useEffect(() => { dispatchResize({ type: "cancel" }); }, [group.id, group.selected, group.locked, group.resizable, group.bounds.x, group.bounds.y, group.bounds.w, group.bounds.h, group.minimumBounds.x, group.minimumBounds.y, group.minimumBounds.w, group.minimumBounds.h, scale]);
  const title = group.title || text(group.kind === "storyboard" ? "分镜组" : "组合", group.kind === "storyboard" ? "Storyboard" : "Group");
  const rename = () => { if (ui.rename !== undefined) onRename?.(ui.rename.trim()); update({ rename: undefined }); };
  const action = (zh: string, en: string, icon: ReactNode, click: () => void) => <DesignTooltip label={[zh, en]}><button type="button" aria-label={text(zh, en)} onClick={click}>{icon}</button></DesignTooltip>;
  const bounds = resize?.preview ?? group.bounds;
  const style = { left: bounds.x, top: bounds.y, width: bounds.w, height: bounds.h, "--spark-dc-scale": scale, "--spark-group-color": group.color ?? "var(--spark-dc-muted)" } as CSSProperties;
  const commitResize = (next: typeof group.bounds) => {
    if (next.x !== group.bounds.x || next.y !== group.bounds.y || next.w !== group.bounds.w || next.h !== group.bounds.h) onResize?.({ x: next.x, y: next.y, width: next.w, height: next.h });
  };
  const handles: DesignSceneGroupResizeHandle[] = ["nw", "ne", "se", "sw"];
  const handleLabels = { nw: text("调整组合左上角", "Resize group top left"), ne: text("调整组合右上角", "Resize group top right"), se: text("调整组合右下角", "Resize group bottom right"), sw: text("调整组合左下角", "Resize group bottom left") };
  return <section className={`spark-scene-group${group.selected ? " is-selected" : ""}${group.locked ? " is-locked" : ""}`} style={style} data-scene-group={group.id} aria-label={title}>
    <div className="spark-scene-group-frame" aria-hidden="true" />
    {group.resizable && group.selected && !group.locked && onResize && handles.map((handle) => <button key={handle} type="button" className="spark-scene-group-resize" data-handle={handle} aria-label={handleLabels[handle]} title={handleLabels[handle]}
      onPointerDown={(event) => {
        event.stopPropagation(); if (event.button !== 0) return; event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); event.currentTarget.setPointerCapture(event.pointerId);
        dispatchResize({ type: "begin", gesture: { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, original: group.bounds, minimum: group.minimumBounds, handle, scale } });
      }}
      onPointerMove={(event) => { event.stopPropagation(); dispatchResize({ type: "move", pointerId: event.pointerId, x: event.clientX, y: event.clientY }); }}
      onPointerUp={(event) => {
        event.stopPropagation(); if (!resize || resize.pointerId !== event.pointerId) return;
        const final = designSceneGroupResizeReducer(resize, { type: "move", pointerId: event.pointerId, x: event.clientX, y: event.clientY })!;
        dispatchResize({ type: "cancel" }); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        commitResize(final.preview);
      }}
      onPointerCancel={(event) => { event.stopPropagation(); dispatchResize({ type: "cancel" }); }}
      onLostPointerCapture={() => dispatchResize({ type: "cancel" })}
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && ["z", "y"].includes(event.key.toLowerCase())) return;
        event.stopPropagation();
        if (event.key === "Escape") { event.preventDefault(); dispatchResize({ type: "cancel" }); return; }
        if (!event.key.startsWith("Arrow") || resize) return;
        event.preventDefault(); const step = event.shiftKey ? 10 : 1;
        commitResize(resizeDesignSceneGroupFrame(group.bounds, group.minimumBounds, handle, { dx: event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0, dy: event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0 }));
      }} />)}
    <div className="spark-scene-group-title" onDoubleClick={(event) => { event.stopPropagation(); if (ui.rename === undefined && onRename && !group.locked) update({ rename: group.title ?? "" }); }} onPointerDown={(event) => { if (ui.rename === undefined && (group.dragMemberId ?? group.visibleMemberIds[0])) onPointerDown(event, group.dragMemberId ?? group.visibleMemberIds[0]); else event.stopPropagation(); }}>
      {group.kind === "storyboard" && <IconLayoutColumns size={14} />}
      {ui.rename === undefined ? <button type="button" title={onRename ? text("双击重命名", "Double-click to rename") : undefined} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onSelect(group.visibleMemberIds); } else if (event.key === "F2" && onRename && !group.locked) { event.preventDefault(); event.stopPropagation(); update({ rename: group.title ?? "" }); } }}>{title}</button>
        : <input autoFocus aria-label={text("组合名称", "Group name")} value={ui.rename} placeholder={title} onChange={(event) => update({ rename: event.target.value })} onBlur={rename} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") rename(); else if (event.key === "Escape") update({ rename: undefined }); }} />}
      <span>{group.visibleMemberIds.length}</span>
    </div>
    {group.selected && !group.locked && (onRename || onColor || onKind || onUngroup || onDownloadAll) && <div className="spark-scene-group-tools" role="toolbar" aria-label={text("组合操作", "Group actions")} onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => { if (!((event.metaKey || event.ctrlKey) && ["z", "y"].includes(event.key.toLowerCase()))) event.stopPropagation(); }}>
      {onRename && action("重命名", "Rename", <IconEdit size={16} />, () => update({ rename: group.title ?? "" }))}
      {onColor && action("组颜色", "Group color", <IconPalette size={16} />, () => update({ palette: !ui.palette }))}
      {onKind && action(group.kind === "storyboard" ? "转普通组" : "转分镜组", group.kind === "storyboard" ? "Convert to group" : "Convert to storyboard", group.kind === "storyboard" ? <IconBoxMultiple size={16} /> : <IconLayoutColumns size={16} />, () => onKind(group.kind === "storyboard" ? "group" : "storyboard"))}
      {onDownloadAll && action("下载全部", "Download all", <IconDownload size={16} />, onDownloadAll)}
      {onUngroup && action("取消组合", "Ungroup", <IconBoxOff size={16} />, onUngroup)}
      {ui.palette && onColor && <div className="spark-scene-group-colors" role="group" aria-label={text("组颜色", "Group color")}>{colors.map((color) => <button type="button" key={color} aria-label={color} aria-pressed={group.color === color} style={{ background: color }} onClick={() => { onColor(color); update({ palette: false }); }} />)}</div>}
    </div>}
  </section>;
}
