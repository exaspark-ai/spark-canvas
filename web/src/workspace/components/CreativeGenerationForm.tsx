import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { SparkCreativeAssetDto, SparkCreativeModelDto } from "@spark-canvas/contracts";
import { IconArrowUp, IconArrowsMaximize, IconArrowsMinimize, IconArrowsExchange, IconAt, IconBolt, IconCamera, IconCheck, IconChevronDown, IconCube, IconLayersIntersect, IconMapPin, IconMovie, IconMusic, IconPhoto, IconPlus, IconSearch, IconShieldCheck, IconSparkles, IconTypography, IconUpload, IconVideo, IconVolume, IconVolumeOff, IconX } from "@tabler/icons-react";
import { useLocale } from "../../locale";
import { SparkSpinner } from "./SparkSpinner";
import type { SparkCreativeGenerationDraft } from "../core/creativeWorkspace";
import { creativeGenerationOptions, creativeGenerationEstimate, creativeOptionChoices, creativeOptionSchema, creativeReferenceActionNeedsVideo, creativeVideoMode, creativeFormUi, creativeReferenceLibrary, type CreativeGenerationPanel, type CreativeVideoMode } from "../core/creativeGeneration";
import { SPARK_CREATIVE_UPLOAD_ACCEPT, sparkCreativeTransferFiles, sparkCreativeTransferMediaUrl } from "../core/creativeUpload";
import { useAutoLoadMore } from "../../lib/useAutoLoadMore";
import "./creative-generation.css";

export type CreativeDraftPatch = Partial<Pick<SparkCreativeGenerationDraft, "prompt" | "modelId" | "aspectRatio" | "referenceAssetIds" | "options" | "applyBrandKit" | "count" | "imageReferencesOnly">>;

export function GenerationPopover({ anchor, point, label, menu = false, children, onClose }: {
  anchor: HTMLElement | null; point?: { x: number; y: number }; label: string; menu?: boolean; children: ReactNode; onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || (!anchor && !point)) return;
    const rect = anchor?.getBoundingClientRect() ?? { left: point!.x, top: point!.y, bottom: point!.y };
    const height = panel.offsetHeight;
    const below = window.innerHeight - rect.bottom;
    panel.style.left = `${Math.max(12, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 12))}px`;
    panel.style.top = `${Math.max(12, rect.top > height + 8 || rect.top > below ? rect.top - height - 8 : Math.min(rect.bottom + 8, window.innerHeight - height - 12))}px`;
  });
  useEffect(() => {
    const close = (event: Event) => {
      if (!(event.target instanceof Node) || ref.current?.contains(event.target) || anchor?.contains(event.target)) return;
      onClose();
      // Dismiss this layer before React Flow handles a canvas click as deselection.
      if (event.target instanceof Element && event.target.matches(".react-flow__pane,.spark-dc-stage")) event.stopPropagation();
    };
    // A point menu opens on pointerup; observing that same gesture's click
    // would immediately dismiss it. Anchored menus retain click dismissal.
    const dismissEvent = point ? "pointerdown" : "click";
    document.addEventListener(dismissEvent, close, true);
    window.addEventListener("resize", onClose);
    (ref.current?.querySelector<HTMLElement>(menu ? '[aria-checked="true"]' : 'input') ?? ref.current?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
    return () => { document.removeEventListener(dismissEvent, close, true); window.removeEventListener("resize", onClose); };
  }, [anchor, point, menu]);
  return createPortal(<div ref={ref} className={`spark-creative-popover${menu ? " is-menu" : ""} nodrag nopan nowheel`} role={menu ? "menu" : "dialog"} aria-label={label}
    onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); anchor?.focus(); }
      if (menu && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault(); const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        items[event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    }}>{children}</div>, document.body);
}

export function CreativeRatioIcon({ value }: { value: string }) {
  const parts = value.split(":").map(Number); const ratio = parts.length === 2 && parts.every((n) => n > 0) ? parts[0] / parts[1] : 1.4;
  return <span className="spark-creative-ratio-icon" aria-hidden="true" style={{ width: ratio >= 1 ? 19 : 19 * ratio, height: ratio >= 1 ? 19 / ratio : 19 }} />;
}

const presets = {
  style: [
    ["摄影写实", "Photographic", "真实摄影质感，自然光线，细腻纹理。", "Photorealistic imagery, natural light and fine textures."],
    ["电影质感", "Cinematic", "电影级构图，柔和的胶片颗粒与富有层次的光影。", "Cinematic composition, subtle film grain and layered lighting."],
    ["动漫", "Anime", "精致的动漫风格，清晰线条与赛璐璐上色。", "Refined anime style, clean linework and cel shading."],
    ["3D 渲染", "3D render", "精致的三维渲染，柔和的环境光与真实材质。", "Detailed 3D rendering, soft ambient lighting and realistic materials."],
    ["水彩", "Watercolor", "轻盈的水彩晕染，保留纸张质感。", "Delicate watercolor washes with visible paper texture."],
    ["极简设计", "Minimal", "极简构图，克制的配色，充足留白。", "Minimal composition, restrained colors and generous negative space."],
  ],
  camera: [
    ["固定镜头", "Static", "固定机位，保持镜头稳定。", "Static camera, keep the shot steady."],
    ["推进", "Dolly in", "镜头缓慢向主体推进。", "Slowly dolly the camera toward the subject."],
    ["拉远", "Dolly out", "镜头缓慢拉远，逐渐展现环境。", "Slowly dolly out to reveal the surroundings."],
    ["环绕", "Orbit", "镜头平滑环绕主体拍摄。", "Smoothly orbit the camera around the subject."],
    ["跟随", "Tracking", "镜头平稳跟随主体运动。", "Smooth tracking shot following the subject's movement."],
    ["俯拍", "Overhead", "从上方俯拍，镜头缓慢下降。", "Overhead shot, slowly descending toward the subject."],
  ],
  effects: [
    ["慢动作", "Slow motion", "用流畅的慢动作呈现细节。", "Show the details in smooth slow motion."],
    ["延时摄影", "Timelapse", "以延时摄影呈现时间流逝。", "Show time passing through timelapse photography."],
    ["光影变化", "Light shift", "光线缓慢变化，营造富有层次的氛围。", "Gradually changing light creates a layered atmosphere."],
    ["粒子", "Particles", "细微的发光粒子在空气中缓慢飘动。", "Subtle glowing particles drift slowly through the air."],
  ],
};

/** One page of the reference library. Paged assets are published through the
 *  Workspace asset state, so the picker only has to advance the cursor. */
export type CreativeReferencePage = (input: { query: string; kind?: "image" | "video" | "audio"; cursor?: string }) => Promise<{ nextCursor?: string }>;

export interface CreativeGenerationFormProps {
  draft: SparkCreativeGenerationDraft; models: SparkCreativeModelDto[]; assets: SparkCreativeAssetDto[]; brandKitName?: string; uploading: number;
  onUpdate: (id: string, patch: CreativeDraftPatch) => void; onUpload: (id: string, files: FileList | File[]) => void; onSubmit: (id: string) => void;
  onImportUrl: (id: string, sourceUrl: string) => void;
  onCancelReview: (id: string) => void;
  onPickReference?: (id: string, mark?: boolean) => void;
  onLoadAssets?: CreativeReferencePage;
  /** Inspector shares the generation contract and renders its parameters inline. */
  presentation?: "canvas" | "inspector";
  autoFocus?: boolean;
}

export function CreativeGenerationForm({ draft, models, assets, brandKitName, uploading, onUpdate, onUpload, onImportUrl, onSubmit, onCancelReview, onPickReference, onLoadAssets, presentation = "canvas", autoFocus }: CreativeGenerationFormProps) {
  const { text } = useLocale();
  const [ui, dispatch] = useReducer(creativeFormUi, { expanded: false, query: "" });
  const inspector = presentation === "inspector" && !ui.expanded;
  const fileInput = useRef<HTMLInputElement>(null); const textarea = useRef<HTMLTextAreaElement>(null); const formRef = useRef<HTMLFormElement>(null);
  const anchor = useRef<HTMLElement | null>(null); const selection = useRef({ start: draft.prompt.length, end: draft.prompt.length });
  const model = models.find((item) => item.id === draft.modelId) ?? models[0];
  const referenceAssets = draft.referenceAssetIds.map((assetId) => assets.find((asset) => asset.id === assetId));
  const hasVideoInput = referenceAssets.some((asset) => asset?.kind === "video");
  // The composer renders the same options it would submit, so a draft restored from an
  // image-only request cannot show a reference action the API would refuse.
  const options = model ? creativeGenerationOptions(model, { ...draft.options, aspectRatio: draft.aspectRatio }, hasVideoInput) : {};
  const pending = draft.phase === "submitting" || draft.phase === "waiting_review"; const count = draft.count ?? 1;
  const mode = creativeVideoMode(draft);
  const frames = mode === "first_frame" || mode === "first_last_frames";
  // The picker pages the same asset set the Workspace snapshot publishes, so a
  // long library keeps loading as it is scrolled instead of stopping at the
  // first snapshot page.
  const [library, libraryDispatch] = useReducer(creativeReferenceLibrary, { phase: "idle" });
  const libraryRequestRef = useRef(0); const libraryQueryRef = useRef("");
  const libraryKind = draft.kind === "video" && !draft.imageReferencesOnly && ui.panel !== "characters" ? undefined : "image" as const;
  const loadLibraryPage = useCallback(async (cursor?: string) => {
    if (!onLoadAssets) return;
    const requestId = ++libraryRequestRef.current;
    libraryDispatch({ type: cursor ? "more" : "start" });
    try {
      const page = await onLoadAssets({ query: libraryQueryRef.current, kind: libraryKind, cursor });
      if (requestId !== libraryRequestRef.current) return;
      libraryDispatch({ type: "page", nextCursor: page.nextCursor });
    } catch (error) {
      if (requestId !== libraryRequestRef.current) return;
      libraryDispatch({ type: "error", message: error instanceof Error ? error.message : text("无法加载素材", "Could not load assets") });
    }
  }, [libraryKind, onLoadAssets, text]);
  const libraryOpen = ui.panel === "references" || ui.panel === "mentions" || ui.panel === "characters";
  useEffect(() => {
    if (!onLoadAssets || !libraryOpen) return undefined;
    // A query change supersedes the page in flight; debouncing keystrokes keeps
    // one search per pause rather than one per character.
    libraryRequestRef.current += 1;
    libraryDispatch({ type: "start" });
    const handle = window.setTimeout(() => { libraryQueryRef.current = ui.query; void loadLibraryPage(); }, ui.query ? 250 : 0);
    return () => window.clearTimeout(handle);
  }, [libraryOpen, loadLibraryPage, onLoadAssets, ui.query]);
  const libraryMore = useAutoLoadMore<HTMLButtonElement>(
    () => { if (library.phase !== "loading-more" && library.nextCursor) void loadLibraryPage(library.nextCursor); },
    Boolean(onLoadAssets && library.nextCursor && library.phase !== "loading-more"),
  );
  const setOption = (key: string, value: string | number | boolean) => onUpdate(draft.id, { options: { ...options, [key]: value } });
  const close = () => dispatch({ type: "panel" });
  const open = (panel: CreativeGenerationPanel, element?: HTMLElement) => { anchor.current = element ?? textarea.current; dispatch({ type: "panel", panel }); };
  const pickOnCanvas = (mark = false) => { close(); if (ui.expanded) dispatch({ type: "expand" }); onPickReference?.(draft.id, mark); };
  const failedReviewAssets = assets.filter((asset) => draft.reviewRequest?.inputAssetIds.includes(asset.id)
    && ["failed", "rejected", "deleted", "deleting"].includes(asset.review?.status ?? ""));
  const priceValue = creativeGenerationEstimate(model, options, hasVideoInput, count);
  const priceLabel = priceValue === undefined ? text("暂无估价", "Estimate unavailable") : `≤ ${priceValue.toLocaleString()}`;
  const duration = creativeOptionSchema(model, "durationSeconds");
  const adaptive = Boolean(model?.capabilities.firstFrameAdaptiveRatio && (frames || options.omniReferenceTaskType === "edit" || options.omniReferenceTaskType === "extend"));
  const modes: { value: CreativeVideoMode; label: string; Icon: typeof IconPhoto; task: string }[] = [
    { value: "text", label: text("文生视频", "Text to video"), Icon: IconTypography, task: "text_to_video" },
    { value: "references", label: text("全能参考", "Omni reference"), Icon: IconSparkles, task: "mixed_reference_video" },
    { value: "first_frame", label: text("图片生视频", "Image to video"), Icon: IconPhoto, task: "image_to_video" },
    { value: "first_last_frames", label: text("首尾帧", "First + last"), Icon: IconLayersIntersect, task: "mixed_reference_video" },
    { value: "image_references", label: text("图片参考", "Image reference"), Icon: IconPhoto, task: "reference_to_video" },
  ];
  const currentMode = modes.find((item) => item.value === mode)!;
  const chooseMode = (value: CreativeVideoMode) => {
    const nextOptions = { ...options }; delete nextOptions.referenceMode; delete nextOptions.omniReferenceTaskType;
    if (value !== "text") nextOptions.referenceMode = value === "first_frame" || value === "first_last_frames" ? value : "references";
    onUpdate(draft.id, { options: nextOptions,
      imageReferencesOnly: value === "image_references", ...(value === "text" ? { referenceAssetIds: [] } : {}) });
    close(); anchor.current?.focus();
  };
  const referenceLabel = (index: number) => {
    if (mode === "first_last_frames") return index === 0 ? text("首帧", "First frame") : index === 1 ? text("尾帧", "Last frame") : text("多余参考", "Extra reference");
    if (mode === "first_frame") return text("首帧", "First frame");
    const kind = referenceAssets[index]?.kind ?? "image";
    const ordinal = referenceAssets.slice(0, index + 1).filter((item) => (item?.kind ?? "image") === kind).length;
    return `@${kind === "image" ? "Image" : kind === "video" ? "Video" : "Audio"}${ordinal}`;
  };
  const insert = (value: string, replaceMention = false) => {
    const { start, end } = selection.current;
    const before = draft.prompt.slice(0, start).replace(replaceMention ? /@[^\s@]*$/u : /$^/u, "");
    const prompt = `${before}${value} ${draft.prompt.slice(end)}`;
    onUpdate(draft.id, { prompt }); close();
    requestAnimationFrame(() => { textarea.current?.focus(); textarea.current?.setSelectionRange(before.length + value.length + 1, before.length + value.length + 1); });
  };
  const addReference = (asset: SparkCreativeAssetDto) => {
    const selected = draft.referenceAssetIds.includes(asset.id);
    const referenceAssetIds = selected ? draft.referenceAssetIds.filter((value) => value !== asset.id) : [...draft.referenceAssetIds, asset.id];
    onUpdate(draft.id, { referenceAssetIds });
  };
  const availableAssets = assets.filter((asset) => asset.status === "ready" && !asset.parentAssetId &&
    (draft.kind === "video" && !draft.imageReferencesOnly && ui.panel !== "characters" || asset.kind === "image") &&
    String(asset.title ?? asset.metadata.name ?? asset.id).toLocaleLowerCase().includes(ui.query.toLocaleLowerCase()));
  const optionLabel = (value: string) => ({ adaptive: text("自动", "Auto"), auto: text("自动", "Auto"), opaque: text("保留背景", "Opaque"), transparent: text("透明背景", "Transparent"), reference: text("参考生成", "Reference"), edit: text("视频编辑", "Edit video"), extend: text("视频延长", "Extend video") }[value] ?? value.toUpperCase().replace("ADAPTIVE", "Auto"));
  const choices = (key: string, label: string, ratio = false, allow: (value: string) => boolean = () => true) => {
    const values = creativeOptionChoices(model, key).filter((value) => allow(value) && !(key === "size" && value === "auto" && !options.layerDecomposition));
    if (key === "background" && values.length && !values.includes("auto")) values.unshift("auto");
    if (ratio) { const order = draft.kind === "video" ? ["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16", "21:9"] : ["1:1", "1:2", "2:1", "9:16", "16:9", "3:4", "4:3", "3:2", "2:3", "5:4", "4:5", "21:9", "9:21"]; values.sort((a, b) => order.indexOf(a) - order.indexOf(b)); }
    return values.length ? <fieldset><legend>{label}</legend><div className={`spark-creative-choices${ratio ? " is-ratios" : ""}`}>
      {values.map((value) => <button type="button" key={value} aria-pressed={options[key] === value || key === "background" && value === "auto" && options.background == null} disabled={pending || ratio && adaptive} onClick={() => { if (key === "background" && value === "auto") { const next = { ...options }; delete next.background; onUpdate(draft.id, { options: next }); } else setOption(key, value); }}>
        {ratio && <CreativeRatioIcon value={value} />}<span>{optionLabel(value)}</span>
      </button>)}
    </div></fieldset> : null;
  };
  const trigger = (panel: CreativeGenerationPanel, label: string, children: ReactNode, pill = false) => <button type="button" className={pill ? "spark-creative-pill" : "spark-creative-setting-trigger"}
    aria-label={label} aria-haspopup={panel === "model" || panel === "mode" || panel === "reference-source" ? "menu" : "dialog"} aria-expanded={ui.panel === panel} disabled={pending || (panel === "model" || panel === "settings" || panel === "mode") && !model}
    onClick={(event) => open(panel, event.currentTarget)}>{children}</button>;
  const missingFrames = frames && referenceAssets.filter((asset) => asset?.kind === "image").length !== (mode === "first_frame" ? 1 : 2);
  const summary = [options.aspectRatio === "adaptive" ? text("自动", "Auto") : String(options.aspectRatio ?? "1:1"), String(options.resolution ?? options.size ?? "").toUpperCase(),
    ...(draft.kind === "video" && options.durationSeconds != null ? [Number(options.durationSeconds) === -1 ? text("自动时长", "Auto duration") : `${options.durationSeconds}s`] : []), text(`${count}${draft.kind === "image" ? "张" : "个"}`, `${count}`)].filter(Boolean).join(" · ");
  const parameterFields = <div className="spark-creative-parameters">
        {choices("quality", text("画质", "Quality"))}
        {draft.kind === "image" && <>{choices("size", text("清晰度", "Resolution"))}{choices("resolution", text("清晰度", "Resolution"))}{choices("background", text("背景", "Background"))}</>}
        {choices("aspectRatio", text("比例", "Aspect ratio"), true)}
        {adaptive && <p className="spark-creative-generation-hint">{text("沿用参考素材的比例", "Uses the reference aspect ratio")}</p>}
        {draft.kind === "video" && choices("resolution", text("清晰度", "Resolution"))}
        {model?.options?.durationSeconds && <fieldset><legend>{text("视频时长", "Duration")}</legend><div className="spark-creative-duration">
          <input type="range" aria-label={text("视频时长滑块", "Video duration slider")} min={Number(duration.minimum)} max={Number(duration.maximum)} step={1} disabled={pending || options.omniReferenceTaskType === "edit"} value={Math.max(Number(duration.minimum), Number(options.durationSeconds))} onChange={(event) => setOption("durationSeconds", Number(event.currentTarget.value))} />
          <input type="number" aria-label={text("视频时长秒数", "Video duration in seconds")} min={Number(duration.minimum)} max={Number(duration.maximum)} step={1} disabled={pending || options.omniReferenceTaskType === "edit" || options.durationSeconds === -1} value={Number(options.durationSeconds) === -1 ? "" : Number(options.durationSeconds)} placeholder="Auto" onChange={(event) => { if (event.currentTarget.value) setOption("durationSeconds", Number(event.currentTarget.value)); }} /><span>s</span>
          {Array.isArray(duration.specialValues) && duration.specialValues.includes(-1) && <button type="button" aria-pressed={options.durationSeconds === -1} disabled={pending || options.omniReferenceTaskType === "edit"} onClick={() => setOption("durationSeconds", options.durationSeconds === -1 ? Number(model.defaults.durationSeconds) : -1)}>{text("自动", "Auto")}</button>}
        </div></fieldset>}
        {model?.options?.generateAudio && <fieldset><legend>{text("生成音频", "Generate audio")}</legend><div className="spark-creative-choices">{[true, false].map((value) => <button type="button" key={String(value)} aria-pressed={options.generateAudio === value} disabled={pending} onClick={() => setOption("generateAudio", value)}>{value ? text("开启", "On") : text("关闭", "Off")}</button>)}</div></fieldset>}
        <fieldset><legend>{text("生成数量", "Quantity")}</legend><div className="spark-creative-choices">{[1, 2, 4].map((value) => <button key={value} type="button" aria-pressed={count === value} disabled={pending} onClick={() => onUpdate(draft.id, { count: value })}>{text(`${value}${draft.kind === "image" ? "张" : "个"}`, String(value))}</button>)}</div></fieldset>
        {!frames && referenceAssets.length > 0 && choices("omniReferenceTaskType", text("参考方式", "Reference action"), false, (value) => hasVideoInput || !creativeReferenceActionNeedsVideo(value))}
        {model?.options?.layerDecomposition && <label className="spark-creative-check"><input type="checkbox" disabled={pending} checked={options.layerDecomposition === true} onChange={(event) => setOption("layerDecomposition", event.currentTarget.checked)} />{text("拆分图层", "Separate layers")}</label>}
        {brandKitName && <label className="spark-creative-check"><input type="checkbox" disabled={pending} checked={draft.applyBrandKit !== false} onChange={(event) => onUpdate(draft.id, { applyBrandKit: event.currentTarget.checked })} />{brandKitName}</label>}
      </div>;
  // Expanded, the composer leaves the canvas scale behind and renders at 1:1;
  // otherwise it inherits the canvas zoom the viewport publishes.
  const content = <form ref={formRef} className={`spark-creative-draft-composer spark-creative-generation-form${ui.expanded ? " is-expanded" : inspector ? " is-inspector" : ""} nodrag nowheel nopan`} style={ui.expanded ? { "--spark-creative-zoom": 1 } as CSSProperties : undefined}
    aria-label={text(draft.kind === "video" ? "视频生成编辑器" : "图片生成编辑器", draft.kind === "video" ? "Video generation editor" : "Image generation editor")}
    onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape" && ui.expanded && !ui.panel) dispatch({ type: "expand" });
      if (event.key === "Tab" && ui.expanded && !ui.panel) {
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), textarea:not(:disabled), input:not([hidden]):not([type="file"]):not(:disabled)')];
        const first = items[0], last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }}
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation(); } }}
    onDrop={(event) => { if (event.dataTransfer.files.length) { event.preventDefault(); event.stopPropagation(); if (!pending) onUpload(draft.id, event.dataTransfer.files); } }}
    onPaste={(event) => {
      const files = sparkCreativeTransferFiles(event.clipboardData);
      if (files.length) { event.preventDefault(); event.stopPropagation(); if (!pending) onUpload(draft.id, files); return; }
      // A pasted media link becomes a reference instead of prompt text.
      const link = sparkCreativeTransferMediaUrl(event.clipboardData.getData("text/plain"));
      if (!link) return;
      event.preventDefault(); event.stopPropagation();
      if (!pending) onImportUrl(draft.id, link);
    }}
    onSubmit={(event) => { event.preventDefault(); if (!pending && !uploading && model && draft.prompt.trim() && !missingFrames) onSubmit(draft.id); }}>
    <div className="spark-creative-composer-top">
      {trigger("reference-source", text("参考素材", "References"), <><IconPlus size={18} />{text("参考", "Reference")}</>, true)}
      <button type="button" className="spark-creative-pill" disabled={pending || !onPickReference} onClick={() => pickOnCanvas(true)}><IconMapPin size={16} />{text("标记", "Mark")}</button>
      {draft.kind === "image" ? trigger("style", text("风格", "Style"), <><IconCube size={16} />{text("风格", "Style")}</>, true) : <>
        {!frames && trigger("effects", text("特效", "Effects"), <><IconCamera size={16} />{text("特效", "Effects")}</>, true)}
        {trigger("characters", text("角色库", "Characters"), <><IconShieldCheck size={16} />{text("角色库", "Characters")}</>, true)}
        {!frames && trigger("camera", text("运镜", "Camera"), <><IconVideo size={16} />{text("运镜", "Camera")}</>, true)}
      </>}
      <button type="button" className="spark-creative-expand" aria-label={ui.expanded ? text("收起编辑器", "Collapse editor") : text("展开编辑器", "Expand editor")} aria-pressed={ui.expanded} onClick={() => dispatch({ type: "expand" })}>
        {ui.expanded ? <IconArrowsMinimize size={20} /> : <IconArrowsMaximize size={20} />}
      </button>
    </div>
    <input ref={fileInput} type="file" hidden multiple accept={draft.kind === "image" || draft.imageReferencesOnly ? "image/jpeg,image/png,image/webp" : SPARK_CREATIVE_UPLOAD_ACCEPT}
      onChange={(event) => { if (event.currentTarget.files) onUpload(draft.id, event.currentTarget.files); event.currentTarget.value = ""; }} />
    {(referenceAssets.length > 0 || frames || uploading > 0) && <div className="spark-creative-reference-list">
      {referenceAssets.map((asset, index) => <div className="spark-creative-reference" key={draft.referenceAssetIds[index]}>
        <button type="button" disabled={pending} className="spark-creative-reference-preview" title={String(asset?.title ?? asset?.metadata.name ?? referenceLabel(index))} onClick={() => insert(referenceLabel(index))}>
          {asset?.kind === "image" && asset.publicUrl ? <img src={asset.publicUrl} alt={referenceLabel(index)} /> : asset?.kind === "video" ? <IconMovie size={24} /> : asset?.kind === "audio" ? <IconMusic size={24} /> : <IconPhoto size={24} />}
          <span>{referenceLabel(index)}</span><IconAt className="spark-creative-reference-mention" size={16} />
        </button>
        <button type="button" className="spark-creative-reference-remove" disabled={pending} aria-label={text(`移除 ${referenceLabel(index)}`, `Remove ${referenceLabel(index)}`)} onClick={() => onUpdate(draft.id, { referenceAssetIds: draft.referenceAssetIds.filter((_, i) => i !== index) })}><IconX size={12} /></button>
        {index > 0 && <button type="button" className="spark-creative-reference-reorder" disabled={pending} aria-label={text("前移参考素材", "Move reference earlier")} onClick={() => { const ids = [...draft.referenceAssetIds]; [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]]; onUpdate(draft.id, { referenceAssetIds: ids }); }}><IconArrowsExchange size={14} /></button>}
      </div>)}
      {frames && referenceAssets.length < (mode === "first_frame" ? 1 : 2) && <button type="button" className="spark-creative-frame-slot" disabled={pending} onClick={(event) => open("references", event.currentTarget)}><IconPlus size={20} /><span>{referenceAssets.length ? text("尾帧", "Last frame") : text("首帧", "First frame")}</span></button>}
      {uploading > 0 && <div className="spark-creative-frame-slot" role="status"><SparkSpinner size={20} /><span>{text(`上传中 ${uploading}`, `Uploading ${uploading}`)}</span></div>}
    </div>}
    <textarea ref={textarea} aria-label={text("描述想要创作的内容", "Describe what you want to create")} value={draft.prompt} disabled={pending} maxLength={8000} autoFocus={autoFocus ?? !inspector} rows={4}
      placeholder={draft.kind === "video" ? text("描述你想要生成的画面内容，@引用素材", "Describe your scene, @ to reference an asset") : text("可直接文字生图，或上传图片输入文字指令对图片进行编辑，如：将背景改为雪夜", "Describe an image, or upload a reference to edit — for example, change the background to a snowy night")}
      onSelect={(event) => { selection.current = { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd }; }}
      onChange={(event) => { onUpdate(draft.id, { prompt: event.currentTarget.value }); if (event.currentTarget.value.slice(0, event.currentTarget.selectionStart).endsWith("@")) open("mentions", event.currentTarget); }}
      onKeyDown={(event) => { event.stopPropagation(); if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } if (event.key === "Escape" && ui.expanded) dispatch({ type: "expand" }); }} />
    {inspector && <section className="spark-creative-inspector-parameters"><h3>{text("生成参数", "Generation settings")}</h3>{parameterFields}</section>}
    <footer>
      {trigger("model", text("生成模型", "Generation model"), <><span className="spark-creative-model-glyph">{draft.kind === "video" ? <IconMovie size={18} /> : <IconPhoto size={18} />}</span><span>{model?.displayName ?? text("暂无模型", "No model")}</span><IconChevronDown size={14} /></>)}
      {model && <>{draft.kind === "video" && trigger("mode", text("视频生成模式", "Video generation mode"), <><currentMode.Icon size={18} /><span>{currentMode.label}</span><IconChevronDown size={14} /></>)}
      <i className="spark-creative-toolbar-divider" aria-hidden="true" />
      {!inspector && trigger("settings", text("生成参数", "Generation settings"), <><CreativeRatioIcon value={String(options.aspectRatio ?? "16:9")} /><span>{summary}</span>{draft.kind === "video" && (options.generateAudio ? <IconVolume size={18} /> : <IconVolumeOff size={18} />)}<IconChevronDown size={14} /></>)}
      <span className="spark-creative-price" aria-live="polite" aria-label={text("预计积分上限", "Estimated maximum credits")} title={text("本次生成的预估积分上限，最终按生成结果结算", "Estimated maximum for this generation. Final credits depend on the generated output.")}><IconBolt size={14} />{priceLabel}</span></>}
      <button type="submit" className="spark-creative-draft-submit" disabled={pending || uploading > 0 || !model || !draft.prompt.trim() || missingFrames} aria-label={pending ? draft.reviewRequest ? text("参考素材审核中", "Reviewing references") : text("提交中", "Submitting") : text("生成", "Generate")} title={missingFrames ? text("请添加所需的首尾帧图片", "Add the required frame images") : text("生成 · ⌘/Ctrl Enter", "Generate · ⌘/Ctrl Enter")}>
        {pending ? <SparkSpinner size={20} /> : <IconArrowUp size={24} stroke={1.8} />}{inspector && <span>{pending ? draft.reviewRequest ? text("参考素材审核中", "Reviewing references") : text("提交中", "Submitting") : text("生成", "Generate")}</span>}
      </button>
    </footer>
    {missingFrames && <p className="spark-creative-generation-hint">{text(mode === "first_frame" ? "添加一张图片作为首帧" : "按顺序添加首帧和尾帧图片", mode === "first_frame" ? "Add one image as the first frame" : "Add the first and last frame images in order")}</p>}
    {pending && draft.reviewRequest && <div className="spark-creative-review-status" role="status">
      <span>{text("参考素材审核中，通过后将自动继续生成。", "References are in review. Generation will continue automatically once approved.")}</span>
      <button type="button" disabled={draft.phase === "submitting"} onClick={() => onCancelReview(draft.id)}>{text("取消等待", "Cancel wait")}</button>
    </div>}
    {draft.phase === "error" && draft.message && <div className="spark-creative-draft-error" role="alert">
      <span>{draft.message}</span>
      {draft.reviewErrorCode && failedReviewAssets.length > 0 && <ul>{failedReviewAssets.map((asset) => <li key={asset.id}>{asset.title || String(asset.metadata.name || asset.id)}</li>)}</ul>}
      {draft.reviewErrorCode === "creative_asset_review_failed" && <button type="button" onClick={() => onSubmit(draft.id)}>{text("重试审核并生成", "Retry review and generate")}</button>}
    </div>}
    {ui.panel && <GenerationPopover anchor={anchor.current ?? formRef.current} label={text("创作选项", "Creation options")} menu={ui.panel === "model" || ui.panel === "mode" || ui.panel === "reference-source"} onClose={close}>
      {ui.panel === "reference-source" && <>
        <button type="button" role="menuitem" className="spark-creative-mode-row" disabled={!onPickReference} onClick={() => pickOnCanvas()}><IconLayersIntersect size={18} />{text("画布", "Canvas")}</button>
        <button type="button" role="menuitem" className="spark-creative-mode-row" onClick={() => open("references", anchor.current ?? undefined)}><IconPhoto size={18} />{text("素材库", "Assets")}</button>
        <button type="button" role="menuitem" className="spark-creative-mode-row" onClick={() => { close(); fileInput.current?.click(); }}><IconUpload size={18} />{text("上传", "Upload")}</button>
      </>}
      {ui.panel === "model" && models.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === model?.id} className="spark-creative-model-row" onClick={() => { onUpdate(draft.id, { modelId: item.id }); close(); anchor.current?.focus(); }}>
        <span className="spark-creative-model-symbol">{item.kind === "video" ? <IconMovie size={24} /> : <IconPhoto size={24} />}</span><span><strong>{item.displayName}</strong><small>{creativeOptionChoices(item, item.options?.size ? "size" : "resolution").filter((value) => value !== "auto").join(" / ")}</small></span>{item.id === model?.id && <IconCheck size={16} />}
      </button>)}
      {ui.panel === "mode" && <><h3>{text("视频生成模式", "Video generation mode")}</h3>{modes.map((item) => <button key={item.value} type="button" role="menuitemradio" aria-checked={mode === item.value} disabled={!model?.taskTypes.includes(item.task as never)} className="spark-creative-mode-row" onClick={() => chooseMode(item.value)}><item.Icon size={20} />{item.label}</button>)}</>}
      {ui.panel === "settings" && parameterFields}
      {(ui.panel === "references" || ui.panel === "characters" || ui.panel === "mentions") && <>
        <div className="spark-creative-reference-actions"><button type="button" onClick={() => { close(); fileInput.current?.click(); }}><IconUpload size={16} />{text("上传素材", "Upload")}</button><button type="button" onClick={() => pickOnCanvas()}><IconPlus size={16} />{text("从画布选择", "Choose on canvas")}</button></div>
        <label className="spark-creative-reference-search"><IconSearch size={16} /><input aria-label={text("搜索素材", "Search assets")} placeholder={text("搜索素材", "Search assets")} value={ui.query} onChange={(event) => dispatch({ type: "query", query: event.currentTarget.value })} /></label>
        <div className="spark-creative-reference-library">{availableAssets.map((asset) => <button type="button" key={asset.id} aria-pressed={draft.referenceAssetIds.includes(asset.id)} onClick={() => {
          if (ui.panel === "mentions") { const index = draft.referenceAssetIds.indexOf(asset.id); if (index < 0) { onUpdate(draft.id, { referenceAssetIds: [...draft.referenceAssetIds, asset.id] }); insert(`@${asset.kind === "video" ? "Video" : asset.kind === "audio" ? "Audio" : "Image"}${referenceAssets.filter((item) => item?.kind === asset.kind).length + 1}`, true); } else insert(referenceLabel(index), true); }
          else addReference(asset);
        }}>{asset.kind === "image" && asset.publicUrl ? <img src={asset.publicUrl} alt="" /> : asset.kind === "video" ? <IconMovie size={28} /> : <IconMusic size={28} />}<span>{String(asset.title ?? asset.metadata.name ?? asset.id)}</span>{draft.referenceAssetIds.includes(asset.id) && <IconCheck className="spark-creative-reference-selected" size={14} />}</button>)}
          {library.nextCursor && <button ref={libraryMore} type="button" className="spark-creative-reference-more" disabled={library.phase === "loading-more"} onClick={() => void loadLibraryPage(library.nextCursor)}>
            {library.phase === "loading-more" ? <SparkSpinner size={14} /> : <IconPlus size={14} />}{text("加载更多", "Load more")}
          </button>}
        </div>
        {!availableAssets.length && library.phase === "loading" && <p className="spark-creative-empty-hint"><SparkSpinner size={16} label={text("正在加载素材", "Loading assets")} />{text("正在加载素材…", "Loading assets…")}</p>}
        {!availableAssets.length && library.phase === "error" && <p className="spark-creative-empty-hint" role="alert">{library.message ?? text("无法加载素材", "Could not load assets")} <button type="button" onClick={() => void loadLibraryPage(library.nextCursor)}>{text("重试", "Retry")}</button></p>}
        {!availableAssets.length && library.phase === "idle" && !library.nextCursor && <p className="spark-creative-empty-hint">{text("暂无可用素材，上传一张图片开始创作", "No matching assets. Upload an image to get started.")}</p>}
        <button type="button" className="spark-creative-popover-done" onClick={close}>{text("完成", "Done")}</button>
      </>}
      {(ui.panel === "style" || ui.panel === "effects" || ui.panel === "camera") && <><h3>{text(ui.panel === "style" ? "风格" : ui.panel === "effects" ? "特效" : "运镜", ui.panel === "style" ? "Style" : ui.panel === "effects" ? "Effects" : "Camera movement")}</h3><div className="spark-creative-preset-grid">{presets[ui.panel].map(([zh, en, zhPrompt, enPrompt]) => <button type="button" key={en} onClick={() => { onUpdate(draft.id, { prompt: [draft.prompt.trim(), text(zhPrompt, enPrompt)].filter(Boolean).join("\n") }); close(); textarea.current?.focus(); }}><IconSparkles size={20} /><span>{text(zh, en)}</span></button>)}</div></>}
    </GenerationPopover>}
  </form>;
  return ui.expanded ? createPortal(<div className="spark-creative-expanded-backdrop" role="dialog" aria-modal="true" aria-label={text("展开创作", "Expanded editor")} onPointerDown={(event) => { if (event.target === event.currentTarget) dispatch({ type: "expand" }); }}>{content}</div>, document.body) : content;
}
