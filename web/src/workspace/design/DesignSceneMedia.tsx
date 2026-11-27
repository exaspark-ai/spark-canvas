import type { DesignSceneReference } from "../core/designSceneProjection";
export type { DesignSceneReference } from "../core/designSceneProjection";
import { DesignTooltip } from "./DesignTooltip";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { IconPhoto, IconMovie, IconMusic, IconLoader2, IconLink, IconArrowsMaximize, IconPlus, IconRefresh, IconAlertTriangle, IconCheck, IconClock, IconPlayerStop } from "@tabler/icons-react";
import { useLocale } from "../../locale";
import { CreativeMedia, type CreativeNodeData, type CreativeDraftNodeData } from "../CreativeWorkspace";
import { creativeMediaInspectorTitle } from "../components/CreativeMediaInspector";
import { sparkCreativeErrorMessage } from "../core/mediaGeneration";
import type { DesignMediaLineageRole } from "../core/designMediaLineage";
import type { DesignSceneMedia } from "../core/designScene";
import type { DesignResizeHandle } from "./DesignArtboard";

export function DesignSceneMediaCard({ object, data, draft, selected, scale, showPreview = true, linking, validTarget, lineage, onPointerDown, onSelect, onOpen, onReference, onPortStart, onKeyboardConnect, onPortEnd }: {
  object: DesignSceneMedia; data?: CreativeNodeData; draft?: CreativeDraftNodeData; selected: boolean; scale: number; linking: boolean; validTarget: boolean;
  lineage?: DesignMediaLineageRole;
  showPreview?: boolean;
  onPointerDown: (event: ReactPointerEvent, id: string, handle?: DesignResizeHandle | "rotate") => void;
  onSelect: () => void; onOpen: () => void;
  onReference?: (point: { x: number; y: number }) => void;
  onPortStart: (event: ReactPointerEvent, assetId: string, objectId: string) => void;
  onKeyboardConnect: (assetId: string, point: { x: number; y: number }) => void;
  onPortEnd: (event: ReactPointerEvent, draftId: string) => void;
}) {
  const { text } = useLocale();
  const asset = data?.asset ?? data?.outputAsset;
  const operation = data?.operation;
  const kind = draft?.source.kind ?? asset?.kind ?? (operation?.kind === "creative_video" ? "video" : "image");
  const Icon = kind === "video" ? IconMovie : kind === "audio" ? IconMusic : IconPhoto;
  const title = object.title || (draft ? text(kind === "video" ? "生成视频" : "生成图片", kind === "video" ? "Generate video" : "Generate image") : creativeMediaInspectorTitle(asset) || data?.modelName || text("生成任务", "Generation"));
  const running = operation?.status === "queued" || operation?.status === "running" || draft?.source.phase === "submitting" || draft?.source.phase === "waiting_review";
  const retryable = operation?.status === "failed" || operation?.status === "cancelled";
  const failed = operation?.status === "failed" || draft?.source.phase === "error" || asset?.status === "failed";
  // Progress comes from the operation snapshot. Waiting never implies a new
  // server state or an estimated percentage.
  const percent = operation?.status === "running" && operation.progress.percent > 0 ? operation.progress.percent : undefined;
  const status = draft?.source.phase === "waiting_review" || asset?.status === "quarantined" ? text("审核中", "Under review")
    : draft?.source.phase === "submitting" ? text("提交中", "Submitting")
      : draft?.source.phase === "error" ? text("提交失败", "Submission failed")
        : operation?.status === "queued" ? text("排队中", "Queued")
          : operation?.status === "running" ? text("生成中", "Generating")
            : operation?.status === "failed" ? text("生成失败", "Generation failed")
              : operation?.status === "cancelled" ? text("已取消", "Cancelled")
                : asset?.status === "failed" ? text("处理失败", "Processing failed")
                  : asset?.status === "uploading" ? text("处理中", "Processing")
                    : operation?.status === "succeeded" && !asset ? text("已完成", "Completed") : undefined;
  const StatusIcon = failed ? IconAlertTriangle : operation?.status === "cancelled" ? IconPlayerStop : operation?.status === "queued" ? IconClock : operation?.status === "succeeded" ? IconCheck : IconLoader2;
  const error = failed ? sparkCreativeErrorMessage(operation?.error, text) || draft?.source.message : undefined;
  const placeholder = !asset && (operation || draft);
  const source = lineage === "source" || data?.isSourceOfSelection;

  return <article
    className={`spark-scene-media ${selected ? "is-selected" : ""} ${!selected && Math.min(object.w,object.h) * scale < 48 ? "is-overview" : ""} ${linking && validTarget ? "is-reference-target" : ""} ${lineage ? `is-lineage-${lineage}` : ""}`}
    data-scene-id={object.id} data-media-kind={kind} aria-label={title} tabIndex={0}
    style={{ left: object.x, top: object.y, width: object.w, height: object.h, transform: `rotate(${object.rotation ?? 0}deg)`, zIndex: object.zIndex ?? 0, "--spark-dc-scale": scale } as CSSProperties}
    onPointerDown={event => {
      if (event.target instanceof Element && event.target.closest("button,video,audio,[draggable=true]")) { event.stopPropagation(); return; }
      if (onReference) {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        onReference({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height });
      } else onPointerDown(event, object.id);
    }}
    onDoubleClick={event => { event.stopPropagation(); onOpen(); }}
    onKeyDown={event => {
      if (event.target !== event.currentTarget && ["Enter", " "].includes(event.key)) event.stopPropagation();
      if (event.target === event.currentTarget && ["Enter", " "].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        if (onReference) onReference({ x: .5, y: .5 }); else onSelect();
      }
    }}
  >
    <div className="spark-scene-media-caption">
      <Icon size={14} /><span className="spark-scene-media-title" title={title}>{title}</span>
      {source && <span className="spark-scene-media-source-badge">{text("母节点", "Source")}</span>}
      {asset?.status === "ready" && <DesignTooltip label={["预览素材", "Preview media"]}><button aria-label={text("预览素材", "Preview media")} onPointerDown={event => event.stopPropagation()} onClick={onOpen}><IconArrowsMaximize size={14} /></button></DesignTooltip>}
    </div>
    <div className="spark-scene-media-content">
      {!showPreview ? <div className="spark-scene-media-draft" aria-hidden="true"><Icon size={38} stroke={1.2} /></div> : placeholder ? <div className={`spark-scene-media-draft ${failed ? "is-error" : ""}`}>
        {status ? <>
          <StatusIcon className={running && operation?.status !== "queued" ? "spark-dc-spin" : undefined} size={24} stroke={1.5} />
          <strong role="status">{status}{percent !== undefined && ` · ${Math.round(percent)}%`}</strong>
          {percent !== undefined && <progress aria-label={text("生成进度", "Generation progress")} value={percent} max={100} />}
          {error && <span className="spark-scene-media-error" title={error}>{error}</span>}
          {retryable && data?.onEditGeneration && operation && <button className="spark-scene-media-retry" onClick={event => { event.stopPropagation(); data.onEditGeneration?.(operation, data.source.id); }}><IconRefresh size={14} />{text("修改后重试", "Edit and retry")}</button>}
        </> : <Icon size={38} stroke={1.2} />}
      </div> : data ? <CreativeMedia asset={asset} media={data.media} posterMedia={data.posterMedia} alt={title} canvas canvasSelected={selected} onCanvasActivate={onSelect} onLoadFailure={data.onMediaLoadFailure} onLoadSuccess={data.onMediaLoadSuccess} onRetry={data.onMediaRetry} /> : <div className="spark-scene-media-draft"><Icon size={38} stroke={1.2} /></div>}
      {!placeholder && status && <div className={`spark-scene-media-status ${failed ? "is-error" : ""}`} role="status"><StatusIcon className={running && operation?.status !== "queued" ? "spark-dc-spin" : undefined} size={14} />{status}{percent !== undefined && ` · ${Math.round(percent)}%`}</div>}
    </div>
    {asset?.status === "ready" && <DesignTooltip label={["连接素材或创建下一个节点", "Connect asset or create next node"]}><button className="spark-scene-port is-output" aria-label={text("连接素材或创建下一个节点", "Connect asset or create next node")} title={text("拖拽连线，或点击创建节点", "Drag to connect, or click to create a node")}
      onPointerDown={event => onPortStart(event, asset.id, object.id)}
      onClick={event => { event.stopPropagation(); if (event.detail === 0) { const rect = event.currentTarget.getBoundingClientRect(); onKeyboardConnect(asset.id, { x: rect.right, y: rect.bottom }); } }}><IconPlus size={12} /></button></DesignTooltip>}
    {draft && <DesignTooltip label={["添加参考素材", "Add reference"]}><button className="spark-scene-port is-input" aria-label={text("添加参考素材", "Add reference")} disabled={running}
      onPointerDown={event => { event.stopPropagation(); if (linking) onPortEnd(event, draft.source.id); else draft.onPickReference(draft.source.id); }}
      onPointerUp={event => onPortEnd(event, draft.source.id)}
      onClick={event => { event.stopPropagation(); if (event.detail === 0) { if (linking) onPortEnd(event as unknown as ReactPointerEvent, draft.source.id); else draft.onPickReference(draft.source.id); } }}><IconLink size={12} /></button></DesignTooltip>}
    {selected && !object.locked && ["nw", "ne", "se", "sw"].map(handle => <button key={handle} className="spark-dc-resize" data-handle={handle} aria-label={`Resize ${handle}`} onPointerDown={event => onPointerDown(event, object.id, handle as DesignResizeHandle)} />)}
  </article>;
}

export type DesignMediaConnectionEndpoint = "source" | "target";

export function DesignSceneConnections({ edges, scale, selected, onSelect, onReconnectStart, onKeyboardReconnect, pending }: {
  edges: DesignSceneReference[]; scale: number; selected?: string; onSelect: (id: string) => void;
  onReconnectStart?: (event: ReactPointerEvent<SVGCircleElement>, edge: DesignSceneReference, endpoint: DesignMediaConnectionEndpoint) => void;
  onKeyboardReconnect?: (edge: DesignSceneReference, endpoint: DesignMediaConnectionEndpoint) => void;
  pending?: { start: { x: number; y: number }; end: { x: number; y: number } };
}) {
  const { text } = useLocale();
  const path = (start: { x: number; y: number }, end: { x: number; y: number }) => {
    const gap = Math.max(60, Math.abs(end.x - start.x) * .45);
    return `M${start.x},${start.y} C${start.x + gap},${start.y} ${end.x - gap},${end.y} ${end.x},${end.y}`;
  };
  const reconnectEdge = (onReconnectStart || onKeyboardReconnect) ? edges.find(edge => edge.id === selected && edge.editable) : undefined;
  return <><svg className="spark-scene-connections" aria-label={text("素材参考连接", "Media reference connections")}>
    {edges.map(edge => {
      const start = { x: edge.from.x + edge.from.w, y: edge.from.y + edge.from.h / 2 };
      const end = { x: edge.to.x, y: edge.to.y + edge.to.h / 2 };
      const d = path(start, end);
      const isSelected = selected === edge.id;
      const failed = edge.failed || edge.status === "failed";
      const emphasized = isSelected || edge.lineage === "lit" || edge.status === "generating" || failed;
      return <g key={edge.id} className={`${isSelected ? "is-selected" : ""} ${edge.lineage ? `is-${edge.lineage}` : ""}`}>
        {edge.editable && <path d={d} strokeWidth={12 / scale} stroke="transparent" className="spark-scene-connection-hit" role="button" tabIndex={0}
          aria-label={text("选择参考连接", "Select reference connection")}
          onPointerDown={event => { event.stopPropagation(); onSelect(edge.id); }}
          onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onSelect(edge.id); } }} />}
        <path d={d} stroke={failed ? "#dd7a79" : emphasized ? "#a7cfff" : "#7ca2c6"} strokeWidth={(emphasized ? 2.5 : 1.5) / scale} />
      </g>;
    })}
    {pending && <path d={path(pending.start, pending.end)} stroke="#73a9e4" strokeWidth={2 / scale} strokeDasharray={`${5 / scale} ${4 / scale}`} />}
  </svg>
    {reconnectEdge && <svg className="spark-scene-connections spark-scene-connection-endpoint-overlay" aria-label={text("重新连接参考", "Reconnect reference")}>
      {(["source", "target"] as const).map(endpoint => {
        // At low zoom this screen-sized offset can overlap another card. The
        // separate overlay keeps handles reachable while edges stay behind cards.
        const point = endpoint === "source"
          ? { x: reconnectEdge.from.x + reconnectEdge.from.w + 20 / scale, y: reconnectEdge.from.y + reconnectEdge.from.h / 2 }
          : { x: reconnectEdge.to.x - 20 / scale, y: reconnectEdge.to.y + reconnectEdge.to.h / 2 };
        return <circle key={endpoint} className="spark-scene-connection-endpoint" cx={point.x} cy={point.y} r={6 / scale} strokeWidth={2 / scale} role="button" tabIndex={0}
          aria-label={endpoint === "source" ? text("重新连接参考来源", "Reconnect reference source") : text("重新连接生成任务", "Reconnect generation target")}
          onPointerDown={event => { event.stopPropagation(); event.preventDefault(); onReconnectStart?.(event, reconnectEdge, endpoint); }}
          onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); onKeyboardReconnect?.(reconnectEdge, endpoint); } }} />;
      })}
    </svg>}
  </>;
}
