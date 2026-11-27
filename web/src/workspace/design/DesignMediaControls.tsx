import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { IconArrowBackUp, IconArrowsMaximize, IconCheck, IconCopy, IconDots, IconDownload, IconGrid3x3, IconMovie, IconPhotoEdit, IconRefresh, IconRotate3d, IconStackPush, IconStar, IconStarFilled, IconTrash, IconLink } from "@tabler/icons-react";
import { DESIGN_MEDIA_DRAG_TYPE } from "./designMedia";
import { useLocale } from "../../locale";
import type { CreativeDraftNodeData, CreativeNodeData } from "../CreativeWorkspace";
import { CreativeGenerationForm } from "../components/CreativeGenerationForm";
import { SparkSpinner } from "../components/SparkSpinner";
import { designToolbarPosition } from "../core/designSelection";
import { DesignTooltip } from "./DesignTooltip";

interface Bounds { x: number; y: number; width: number; height: number }
function Action({ label, children, onClick, disabled, pressed }: { label: readonly [string, string]; children: ReactNode; onClick: (event: React.MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; pressed?: boolean }) {
  const { text } = useLocale();
  return <DesignTooltip label={label}><button type="button" aria-label={text(...label)} disabled={disabled} aria-pressed={pressed} onClick={onClick}>{children}</button></DesignTooltip>;
}

/** Same generation form and media commands as the original canvas, anchored in
 * screen coordinates so editing stays usable at every canvas zoom. */
export function DesignMediaControls({ bounds, viewport, data, draft, onMore, onCreate, onAction, onDragReference, onConnect, onLocateSources }: {
  bounds: Bounds; viewport: { width: number; height: number }; data?: CreativeNodeData; draft?: CreativeDraftNodeData;
  onLocateSources?: () => void;
  onMore: () => void; onCreate: (kind: "image" | "video", assetId: string) => void;
  onAction: (action: "duplicate" | "front" | "delete") => void;
  onDragReference: (assetId: string | undefined) => void;
  onConnect: (assetId: string, point: { x: number; y: number }) => void;
}) {
  const { text } = useLocale();
  const toolbar = useRef<HTMLDivElement>(null), composer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 320, height: 42 }), [composerHeight, setComposerHeight] = useState(250);
  useLayoutEffect(() => {
    const node = toolbar.current; if (!node) return;
    const observer = new ResizeObserver(() => setSize({ width: node.offsetWidth, height: node.offsetHeight })); observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const node = composer.current; if (!node) return;
    const observer = new ResizeObserver(() => setComposerHeight(node.offsetHeight)); observer.observe(node);
    return () => observer.disconnect();
  }, [draft?.source.id]);
  const asset = data?.asset ?? data?.outputAsset, operation = data?.operation;
  const ready = asset?.status === "ready", running = operation?.status === "queued" || operation?.status === "running";
  const position = designToolbarPosition({ ...bounds, y: bounds.y - 27, height: bounds.height + 27 }, viewport, size);
  const composerWidth = Math.min(560, Math.max(240, viewport.width - 24));
  const composerTop = position.y >= bounds.y + bounds.height ? position.y + size.height + 12 : bounds.y + bounds.height + 16;
  const composerPosition = { left: Math.max(12, Math.min(bounds.x + bounds.width / 2 - composerWidth / 2, viewport.width - composerWidth - 12)), top: Math.max(80, Math.min(composerTop, viewport.height - composerHeight - 46)), width: composerWidth, maxHeight: Math.max(160, viewport.height - 128) };
  return <>
    <div ref={toolbar} className="spark-scene-media-toolbar" role="toolbar" aria-label={text("素材操作", "Media actions")} style={{ left: position.x, top: position.y, maxWidth: viewport.width - 24 }} onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onKeyDown={event => {
      if (["Enter", " "].includes(event.key)) event.stopPropagation();
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation(); const buttons = [...event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled),a[href]")]; const index = buttons.indexOf(document.activeElement as HTMLElement);
        buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }
    }}>
      {onLocateSources && <Action label={["定位参考素材", "Locate references"]} onClick={onLocateSources}><IconArrowBackUp size={17}/></Action>}
      {ready && asset && <DesignTooltip label={["连接或拖动参考素材", "Connect or drag reference"]}><button type="button" draggable aria-label={text("连接或拖动参考素材", "Connect or drag reference")} title={text("点击连接，或拖到生成卡片及设计稿", "Connect, or drag to a generation card or design")} onDragStart={event=>{event.dataTransfer.setData(DESIGN_MEDIA_DRAG_TYPE,asset.id);event.dataTransfer.effectAllowed="copy";onDragReference(asset.id);}} onDragEnd={()=>onDragReference(undefined)} onClick={event=>{const rect=event.currentTarget.getBoundingClientRect();onConnect(asset.id,{x:rect.right,y:rect.bottom});}}><IconLink size={17}/></button></DesignTooltip>}
      {operation && !running && data?.onEditGeneration && <Action label={["重新生成", "Regenerate"]} onClick={() => data.onEditGeneration?.(operation, data.source.id)}><IconRefresh size={17}/></Action>}
      {ready && asset?.kind === "image" && <>
        <Action label={["图生图", "Edit image"]} onClick={() => onCreate("image", asset.id)}><IconPhotoEdit size={17}/></Action>
        <Action label={["生成视频", "Generate video"]} onClick={() => onCreate("video", asset.id)}><IconMovie size={17}/></Action>
        {data?.onOpenAngles && <><Action label={["多角度", "Angles"]} onClick={event => data.onOpenAngles?.("angles", { x: event.clientX, y: event.clientY })}><IconRotate3d size={17}/></Action><Action label={["九宫格", "Nine-grid"]} onClick={event => data.onOpenAngles?.("nine-grid", { x: event.clientX, y: event.clientY })}><IconGrid3x3 size={17}/></Action></>}
      </>}
      {ready && data?.onOpenMedia && asset?.kind !== "audio" && <Action label={["放大", "Enlarge"]} onClick={() => data.onOpenMedia?.(data.source.id)}><IconArrowsMaximize size={17}/></Action>}
      {ready && asset && data?.onDownload && <Action label={data.downloadPhase === "pending" ? ["正在下载…", "Downloading…"] : data.downloadPhase === "error" ? ["重试下载", "Retry download"] : ["下载", "Download"]} disabled={data.downloadPhase === "pending"} onClick={() => data.onDownload?.(asset)}>{data.downloadPhase === "pending" ? <SparkSpinner size={17}/> : data.downloadPhase === "success" ? <IconCheck size={17}/> : <IconDownload size={17}/>}</Action>}
      {ready && asset && data?.onToggleFavorite && <Action label={["收藏", "Favorite"]} disabled={data.favoritePending} pressed={!!data.favorite} onClick={() => data.onToggleFavorite?.(asset.id)}>{data.favorite ? <IconStarFilled size={17}/> : <IconStar size={17}/>}</Action>}
      <i aria-hidden="true"/>
      <Action label={["复制", "Duplicate"]} onClick={() => onAction("duplicate")}><IconCopy size={17}/></Action>
      <Action label={["置顶", "Bring to front"]} onClick={() => onAction("front")}><IconStackPush size={17}/></Action>
      <Action label={["删除", "Delete"]} onClick={() => onAction("delete")}><IconTrash size={17}/></Action>
      <i aria-hidden="true"/>
      <DesignTooltip label={["更多 · 属性", "More · Properties"]}><button type="button" aria-label={text("更多 · 属性", "More · Properties")} title={text("更多 · 属性", "More · Properties")} onClick={onMore}><IconDots size={17}/></button></DesignTooltip>
    </div>
    {data?.downloadError && asset && <div className="spark-dc-notice" role="alert" style={{ left: position.x, right: "auto", top: position.y + size.height + 6, maxWidth: viewport.width - 24 }}><span>{data.downloadError}</span><button type="button" onPointerDown={event => event.stopPropagation()} onClick={() => data.onDownload?.(asset)}>{text("重试", "Retry")}</button></div>}
    {draft && <div ref={composer} className="spark-scene-composer" data-scene-id={`draft:${draft.source.id}`} style={composerPosition as CSSProperties} onPointerDown={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}>
      <CreativeGenerationForm key={draft.source.id} draft={draft.source} models={draft.models} assets={draft.assets} brandKitName={draft.brandKitName} uploading={draft.uploading} onUpload={draft.onUpload} onImportUrl={draft.onImportUrl} onUpdate={draft.onUpdate} onSubmit={draft.onSubmit} onCancelReview={draft.onCancelReview} onPickReference={draft.onPickReference} onLoadAssets={draft.loadReferenceAssets} autoFocus={false}/>
    </div>}
  </>;
}
