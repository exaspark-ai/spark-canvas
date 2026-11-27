import { useEffect, useState, type ReactNode } from "react";
import type { SparkCreativeAssetDto, SparkCreativeCanvasNode, SparkCreativeOperationDto } from "@spark-canvas/contracts";
import { IconArrowBackUp, IconArrowsMaximize, IconCopy, IconDownload, IconEdit, IconMovie, IconMusic, IconPhoto, IconPhotoEdit, IconRefresh, IconStackPush, IconStar, IconStarFilled, IconTrash, IconVideoPlus } from "@tabler/icons-react";
import { useLocale } from "../../locale";
import type { CreativeMediaSource } from "../core/creativeMediaSource";
import { sparkCreativeErrorMessage } from "../core/mediaGeneration";
import { creativeGenerationOptions } from "../core/creativeGeneration";
import type { CreativeGenerationFormProps } from "./CreativeGenerationForm";
import { SparkSpinner } from "./SparkSpinner";
import "./creative-media-inspector.css";

/** Structural subset of the existing canvas card data; no React Flow dependency. */
export interface CreativeMediaInspectorData {
  source: SparkCreativeCanvasNode;
  asset?: SparkCreativeAssetDto;
  outputAsset?: SparkCreativeAssetDto;
  operation?: SparkCreativeOperationDto;
  media?: CreativeMediaSource;
  posterMedia?: CreativeMediaSource;
  displayProgress?: number;
  modelName?: string;
  aspectLabel?: string;
  favorite?: boolean;
  favoritePending?: boolean;
  onRename?: (nodeId: string, title: string) => void;
  onAction?: (nodeId: string, action: "duplicate" | "front" | "delete") => void;
  onEditGeneration?: (operation: SparkCreativeOperationDto, nodeId?: string) => void;
  onCreateFromAsset?: (kind: "image" | "video", assetId: string) => void;
  onToggleFavorite?: (assetId: string) => void;
  onOpenMedia?: (nodeId: string) => void;
  onLocateSources?: () => void;
  onMediaLoadFailure?: () => void;
  onMediaLoadSuccess?: (naturalWidth?: number, naturalHeight?: number) => void;
  onMediaRetry?: () => void;
  onDownload?: (asset: SparkCreativeAssetDto) => void;
  downloadPhase?: "pending" | "success" | "error";
  downloadError?: string;
}
export type CreativeMediaInspectorSelection = { kind: "draft"; generation: CreativeGenerationFormProps } | { kind: "media"; data: CreativeMediaInspectorData };
export type CreativeMediaGeometryPatch = Partial<Pick<SparkCreativeCanvasNode, "x" | "y" | "width" | "height">>;
export interface CreativeMediaInspectorProps {
  selection: CreativeMediaInspectorSelection;
  /** Reference assets already held by the Workspace reducer. */
  assets?: SparkCreativeAssetDto[];
  onGeometryChange?: (nodeId: string, patch: CreativeMediaGeometryPatch) => void;
  onSelectReference?: (assetId: string) => void;
  onEditDraft?: (draftId: string) => void;
  /** A canvas host already displays the selected media at its full size. */
  showPreview?: boolean;
  applyToDesign?: {
    label: string;
    description?: string;
    pending?: boolean;
    disabled?: boolean;
    error?: string;
    onApply: (asset: SparkCreativeAssetDto) => void;
  };
}
type Text = (zh: string, en: string) => string;

export function creativeMediaInspectorTitle(asset: SparkCreativeAssetDto | undefined): string {
  const name = asset?.metadata.name;
  return asset?.title?.trim() || (typeof name === "string" ? name.trim() : "") || asset?.id || "";
}
export function creativeMediaOperationStatusLabel(status: SparkCreativeOperationDto["status"], text: Text): string {
  return status === "queued" ? text("排队中", "Queued") : status === "running" ? text("生成中", "Generating") : status === "succeeded" ? text("已完成", "Completed") : status === "cancelled" ? text("已取消", "Cancelled") : text("失败", "Failed");
}
function mediaSource(value: string | undefined): string | undefined {
  if (!value) return undefined;
  // Relative Builder content routes and cross-origin HTTP media both remain valid.
  if (/^\/api\//.test(value)) return value;
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? value : undefined; } catch { return undefined; }
}
function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) { return <section className="spark-media-inspector-section"><h3><span>{title}</span>{action}</h3>{children}</section>; }
function Row({ label, value }: { label: string; value: ReactNode }) { return <div className="spark-media-inspector-row"><dt>{label}</dt><dd>{value}</dd></div>; }
function NumericField({ label, value, dimension, onChange }: { label: string; value: number; dimension?: boolean; onChange: (value: number) => void }) {
  const formatted = String(Math.round(value * 100) / 100);
  const [draft, setDraft] = useState(formatted);
  useEffect(() => setDraft(formatted), [formatted]);
  const commit = () => { if (draft !== formatted && draft.trim() && Number.isFinite(Number(draft)) && (!dimension || Number(draft) > 0)) onChange(Number(draft)); };
  return <label className="spark-media-inspector-number"><span>{label}</span><input aria-label={label} type="number" value={draft} step="any" min={dimension ? 1 : undefined} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDraft(formatted); } }} /></label>;
}
function Geometry({ node, onChange }: { node: { id: string; x: number; y: number; width: number; height: number }; onChange: NonNullable<CreativeMediaInspectorProps["onGeometryChange"]> }) {
  const { text } = useLocale();
  return <Section title={text("尺寸与位置", "Size & position")}><div className="spark-media-inspector-pair"><NumericField label="X" value={node.x} onChange={(x) => onChange(node.id, { x })} /><NumericField label="Y" value={node.y} onChange={(y) => onChange(node.id, { y })} /><NumericField label={text("宽度", "Width")} value={node.width} dimension onChange={(width) => onChange(node.id, { width })} /><NumericField label={text("高度", "Height")} value={node.height} dimension onChange={(height) => onChange(node.id, { height })} /></div></Section>;
}
function MediaPreview({ data, asset, title }: { data: CreativeMediaInspectorData; asset?: SparkCreativeAssetDto; title: string }) {
  const { text } = useLocale();
  const url = asset?.status !== "ready" || data.media?.phase === "error" ? undefined : mediaSource(data.media?.url ?? asset?.contentUrl ?? asset?.publicUrl);
  const poster = data.posterMedia?.phase === "error" ? undefined : mediaSource(data.posterMedia?.url);
  const Icon = asset?.kind === "video" || data.operation?.kind === "creative_video" ? IconMovie : asset?.kind === "audio" ? IconMusic : IconPhoto;
  const running = data.operation?.status === "running" || data.operation?.status === "queued";
  return <div className="spark-media-inspector-preview">
    {url && asset?.kind === "image" ? <img src={url} alt={title} onError={data.onMediaLoadFailure} onLoad={(event) => data.onMediaLoadSuccess?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} /> : url && asset?.kind === "video" ? <video src={url} poster={poster} controls playsInline preload="metadata" aria-label={title} onError={data.onMediaLoadFailure} onLoadedMetadata={(event) => data.onMediaLoadSuccess?.(event.currentTarget.videoWidth, event.currentTarget.videoHeight)} /> : url && asset?.kind === "audio" ? <audio src={url} controls preload="none" aria-label={title} onError={data.onMediaLoadFailure} onCanPlay={() => data.onMediaLoadSuccess?.()} /> : <div className="spark-media-inspector-placeholder">{running ? <SparkSpinner size={24} /> : <Icon size={28} />}<span>{data.media?.phase === "error" ? text("预览加载失败", "Preview could not load") : running ? creativeMediaOperationStatusLabel(data.operation!.status, text) : text("暂无预览", "No preview")}</span>{data.media?.phase === "error" && data.onMediaRetry && <button onClick={data.onMediaRetry}><IconRefresh size={14} />{text("重试预览", "Retry preview")}</button>}</div>}
  </div>;
}
function AssetDetails({ data, assets, onSelectReference, showPreview }: { data: CreativeMediaInspectorData; assets: SparkCreativeAssetDto[]; onSelectReference?: (assetId: string) => void; showPreview: boolean }) {
  const { text } = useLocale();
  const { source, operation } = data, asset = data.asset ?? data.outputAsset;
  const title = source.title || creativeMediaInspectorTitle(asset) || data.modelName || text("素材", "Media");
  const running = operation?.status === "queued" || operation?.status === "running";
  const [name, setName] = useState(source.title ?? "");
  useEffect(() => setName(source.title ?? ""), [source.id, source.title]);
  const percent = Math.max(0, Math.min(100, data.displayProgress ?? operation?.progress.percent ?? 0));
  return <>
    <Section title={text("素材", "Media")} action={asset && data.onToggleFavorite && <button className="spark-media-inspector-icon" aria-label={data.favorite ? text("取消收藏", "Remove favorite") : text("收藏", "Favorite")} aria-pressed={!!data.favorite} disabled={data.favoritePending} onClick={() => data.onToggleFavorite?.(asset.id)}>{data.favoritePending ? <SparkSpinner size={15} /> : data.favorite ? <IconStarFilled size={15} /> : <IconStar size={15} />}</button>}>
      {showPreview && <MediaPreview data={data} asset={asset} title={title} />}
      {!showPreview && data.media?.phase === "error" && <div className="spark-media-inspector-preview-error" role="alert"><span>{text("预览加载失败", "Preview could not load")}</span>{data.onMediaRetry && <button className="spark-media-inspector-icon" aria-label={text("重试预览", "Retry preview")} onClick={data.onMediaRetry}><IconRefresh size={15} /></button>}</div>}
      <label className="spark-media-inspector-name"><span>{text("名称", "Name")}</span><input aria-label={text("素材名称", "Media name")} value={name} disabled={!data.onRename} placeholder={title} onChange={(event) => setName(event.target.value)} onBlur={() => { if (name !== (source.title ?? "")) data.onRename?.(source.id, name); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (name !== (source.title ?? "")) data.onRename?.(source.id, name); } if (event.key === "Escape") { event.stopPropagation(); setName(source.title ?? ""); } }} /></label>
      <dl><Row label={text("类型", "Type")} value={asset?.kind === "video" ? text("视频", "Video") : asset?.kind === "audio" ? text("音频", "Audio") : asset?.kind === "image" ? text("图片", "Image") : text("生成任务", "Generation")} />
        {asset?.width && asset?.height ? <Row label={text("原始尺寸", "Original size")} value={`${asset.width} × ${asset.height}`} /> : null}
        {data.aspectLabel && <Row label={text("画面比例", "Aspect ratio")} value={data.aspectLabel} />}
        {asset?.durationMs !== undefined && <Row label={text("时长", "Duration")} value={`${Math.round(asset.durationMs / 10) / 100}s`} />}
        {asset?.sizeBytes ? <Row label={text("文件大小", "File size")} value={asset.sizeBytes >= 1_048_576 ? `${(asset.sizeBytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(asset.sizeBytes / 1024))} KB`} /> : null}
        {operation && <Row label={text("状态", "Status")} value={<span className={`spark-media-inspector-status is-${operation.status}`}>{creativeMediaOperationStatusLabel(operation.status, text)}</span>} />}
      </dl>
      {running && <div className="spark-media-inspector-progress" role="status"><span>{operation.progress.message || text("正在生成素材…", "Generating media…")}</span><progress aria-label={text("生成进度", "Generation progress")} value={percent} max={100} /><small>{text(`预计进度 ${Math.round(percent)}%`, `Estimated progress ${Math.round(percent)}%`)}</small></div>}
      {operation?.status === "failed" && <p className="spark-media-inspector-error" role="alert">{sparkCreativeErrorMessage(operation.error, text) || operation.progress.message || text("生成失败，请修改后重试。", "Generation failed. Edit the request and retry.")}</p>}
    </Section>
    {operation && <Section title={text("生成详情", "Generation details")}>
      <dl>{data.modelName && <Row label={text("模型", "Model")} value={data.modelName} />}{operation.request.options.resolution && <Row label={text("分辨率", "Resolution")} value={String(operation.request.options.resolution)} />}{operation.request.options.durationSeconds && <Row label={text("生成时长", "Duration")} value={operation.request.options.durationSeconds === -1 ? text("自动", "Auto") : `${operation.request.options.durationSeconds}s`} />}</dl>
      <div className="spark-media-inspector-prompt"><span>{text("提示词", "Prompt")}</span><p>{operation.request.prompt}</p></div>
      {data.onEditGeneration && !running && <button className="spark-media-inspector-button" onClick={() => data.onEditGeneration?.(operation, source.id)}><IconRefresh size={15} />{operation.status === "succeeded" ? text("修改参数并重新生成", "Edit and regenerate") : text("修改后重试", "Edit and retry")}</button>}
    </Section>}
    {operation && operation.request.inputAssetIds.length > 0 && <Section title={text("参考素材", "References")} action={data.onLocateSources && <button className="spark-media-inspector-icon" aria-label={text("定位参考素材", "Locate references")} onClick={data.onLocateSources}><IconArrowBackUp size={15} /></button>}>
      <ul className="spark-media-inspector-references">{operation.request.inputAssetIds.map((id, index) => { const reference = assets.find((item) => item.id === id); const label = creativeMediaInspectorTitle(reference) || text(`参考 ${index + 1}`, `Reference ${index + 1}`); const url = mediaSource(reference?.publicUrl ?? reference?.contentUrl); return <li key={id}><button disabled={!onSelectReference} onClick={() => onSelectReference?.(id)}>{reference?.kind === "image" && url ? <img src={url} alt="" /> : reference?.kind === "video" ? <IconMovie size={22} /> : reference?.kind === "audio" ? <IconMusic size={22} /> : <IconPhoto size={22} />}<span>{label}</span></button></li>; })}</ul>
    </Section>}
  </>;
}

/** The host owns the unified inspector shell, selection and all persisted actions. */
export function CreativeMediaInspector({ selection, assets = [], onGeometryChange, onSelectReference, onEditDraft, showPreview = true, applyToDesign }: CreativeMediaInspectorProps) {
  const { text } = useLocale();
  if (selection.kind === "draft") {
    const { generation } = selection;
    const { draft } = generation;
    const model = generation.models.find((item) => item.id === draft.modelId) ?? generation.models[0];
    const hasVideoInput = generation.assets.some((asset) => draft.referenceAssetIds.includes(asset.id) && asset.kind === "video");
    const options = model ? creativeGenerationOptions(model, { ...draft.options, aspectRatio: draft.aspectRatio }, hasVideoInput) : { ...draft.options, aspectRatio: draft.aspectRatio };
    const ratio = String(options.aspectRatio ?? draft.aspectRatio);
    const resolution = options.resolution ?? options.size;
    const status = draft.phase === "submitting" ? text("提交中", "Submitting") : draft.phase === "waiting_review" ? text("审核参考素材中", "Reviewing references") : draft.phase === "error" ? text("提交失败", "Submission failed") : text("待生成", "Ready to generate");
    return <div className="spark-media-inspector" data-media-kind="draft">
      <Section title={draft.kind === "video" ? text("视频生成", "Video generation") : text("图片生成", "Image generation")}>
        <dl className="spark-media-inspector-draft-details">
          {model && <Row label={text("模型", "Model")} value={model.displayName} />}
          <Row label={text("画面比例", "Aspect ratio")} value={ratio === "adaptive" || ratio === "auto" ? text("自动", "Auto") : ratio} />
          {resolution != null && <Row label={text("分辨率", "Resolution")} value={String(resolution).toUpperCase()} />}
          {draft.kind === "video" && options.durationSeconds != null && <Row label={text("时长", "Duration")} value={options.durationSeconds === -1 ? text("自动", "Auto") : `${options.durationSeconds}s`} />}
          <Row label={text("参考素材", "References")} value={draft.referenceAssetIds.length} />
          {(draft.count ?? 1) > 1 && <Row label={text("数量", "Count")} value={draft.count} />}
          <Row label={text("状态", "Status")} value={<span className={`spark-media-inspector-status is-${draft.phase}`} role="status">{status}</span>} />
        </dl>
        {draft.phase === "error" && draft.message && <p className="spark-media-inspector-error" role="alert">{draft.message}</p>}
        {onEditDraft && <button className="spark-media-inspector-button" onClick={() => onEditDraft(draft.id)}><IconEdit size={15} />{text("编辑生成", "Edit generation")}</button>}
      </Section>
      {onGeometryChange && <Geometry node={draft} onChange={onGeometryChange} />}
    </div>;
  }
  const { data } = selection, asset = data.asset ?? data.outputAsset;
  const url = mediaSource(data.media?.url ?? asset?.contentUrl ?? asset?.publicUrl);
  const ready = asset?.status === "ready";
  return <div className="spark-media-inspector" data-media-kind={asset?.kind ?? "operation"}>
    <AssetDetails data={data} assets={assets} onSelectReference={onSelectReference} showPreview={showPreview} />
    {asset && applyToDesign && <Section title={text("应用到设计", "Use in design")}><button className="spark-media-inspector-apply" disabled={!ready || applyToDesign.pending || applyToDesign.disabled} onClick={() => applyToDesign.onApply(asset)}>{applyToDesign.pending ? <SparkSpinner size={16} /> : <IconPhotoEdit size={16} />}{applyToDesign.label}</button>{applyToDesign.description && <p className="spark-media-inspector-caption">{applyToDesign.description}</p>}{applyToDesign.error && <p className="spark-media-inspector-error" role="alert">{applyToDesign.error}</p>}</Section>}
    {onGeometryChange && <Geometry node={data.source} onChange={onGeometryChange} />}
    <Section title={text("操作", "Actions")}><div className="spark-media-inspector-actions">
      {ready && asset?.kind === "image" && data.onCreateFromAsset && <><button onClick={() => data.onCreateFromAsset?.("image", asset.id)}><IconPhotoEdit size={15} />{text("编辑图片", "Edit image")}</button><button onClick={() => data.onCreateFromAsset?.("video", asset.id)}><IconVideoPlus size={15} />{text("生成视频", "Create video")}</button></>}
      {ready && asset && (url || data.onDownload) && (data.onDownload ? <button disabled={data.downloadPhase === "pending"} onClick={() => data.onDownload?.(asset)}>{data.downloadPhase === "pending" ? <SparkSpinner size={15} /> : <IconDownload size={15} />}{data.downloadPhase === "pending" ? text("正在下载…", "Downloading…") : data.downloadPhase === "error" ? text("重试下载", "Retry download") : text("下载", "Download")}</button> : <a href={url} download={data.source.title || creativeMediaInspectorTitle(asset)} target="_blank" rel="noopener noreferrer"><IconDownload size={15} />{text("下载", "Download")}</a>)}
      {ready && asset?.kind !== "audio" && data.onOpenMedia && <button onClick={() => data.onOpenMedia?.(data.source.id)}><IconArrowsMaximize size={15} />{text("放大", "Enlarge")}</button>}
      {data.onAction && <><button onClick={() => data.onAction?.(data.source.id, "duplicate")}><IconCopy size={15} />{text("复制", "Duplicate")}</button><button onClick={() => data.onAction?.(data.source.id, "front")}><IconStackPush size={15} />{text("移到最前", "Bring to front")}</button><button onClick={() => data.onAction?.(data.source.id, "delete")}><IconTrash size={15} />{text("从画布移除", "Remove from canvas")}</button></>}
    </div>{data.downloadError && <p className="spark-media-inspector-error" role="alert">{data.downloadError}</p>}{data.downloadPhase === "success" && <p className="spark-media-inspector-caption" role="status">{text("已开始下载", "Download started")}</p>}</Section>
  </div>;
}
