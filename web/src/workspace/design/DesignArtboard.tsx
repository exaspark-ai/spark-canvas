import { memo, useEffect, useMemo, useRef, useReducer, useState, useId, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { IconDots, IconPlayerPlay, IconPlayerStop, IconRotate, IconLoader2, IconFrame } from "@tabler/icons-react";
import { type SparkDesignCanvasBoard } from "@spark-canvas/contracts";
import { createDesignPreviewDependencySelector } from "../core/designPreviewDependencies";
import { designVendorScripts } from "./designVendor";
import { createDesignFrameHtml, decodeDesignFrameMessage, type DesignFrameRect } from "./designRuntime";
import { useLocale } from "../../locale";
import { getDesignGuideGeometry } from "../core/designEditor";
import { designBoardProps } from "../core/designTweaks";
import type { DesignElementSelection } from "./DesignInspector";
import { getDesignLocalMediaReferences, getDesignMediaReferences } from "./designMedia";
import { designMediaLoadReducer, initialDesignMediaLoadState } from "../core/designMediaResources";
import type { DesignMediaResourcePool } from "../core/designMediaResourcePool";
import type { DesignFontResourcePool } from "../core/designFontResourcePool";
import { canvasFetch, SPARK_API } from "../../lib/spark";
import { cleanDesignErrors } from "../core/designErrors";
import { DesignErrorNotice } from "./DesignErrors";
export type DesignResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export interface DesignElementMove { nodeId: string; styles?: Record<string,string|null>; targetId?: string; position?: "before"|"after" }
export interface DesignFrameHandle { window: Window; channel: string; boardId: string }
export interface DesignMediaDrop { nodeId: string; assetId: string }
export interface DesignMediaTarget { nodeId: string; tagName: string; rect: { x: number; y: number; width: number; height: number } }
/** What a frame tells the editor about its render errors, and what the notice on it can ask for. */
interface ErrorHandlers { onErrors: (id: string, messages: readonly string[] | undefined) => void; onAskFix: (id: string) => void; onDismissErrors: (id: string) => void; onRestoreErrors: (id: string) => void }
/** A frame's answer to a `measure` request, for "Fit to content". */
export interface DesignFrameMeasurement { token: string; height: number; content?: number; settled: boolean }
interface Props {
  previewTheme?: "light" | "dark";
  anchorRequest?: { fragment: string };
  onAnchor?: (id: string, fragment: string, rect?: DesignFrameRect, error?: string) => void;
  projectId?: string;
  snapToObjects?: boolean;
  queued?: boolean;
  mediaResources: DesignMediaResourcePool;
  fontResources: DesignFontResourcePool;
  id: string; board: SparkDesignCanvasBoard; designSystemCss?: string; source: string; files: Record<string, string>; scale: number; selected: boolean; playing: boolean; editing: boolean; mounted: boolean; guides: boolean; dragging: boolean;
  /** This session's unsaved tweak values; the board file holds the saved defaults. */
  tweakValues?: Record<string, unknown>;
  onPointerDown: (event: ReactPointerEvent, id: string, handle?: DesignResizeHandle | "rotate") => void;
  onMenu: (id: string, x: number, y: number) => void; onRename: (id: string) => void; onPlay: (id: string, fullscreen?: boolean) => void; onLoad: (id: string) => void;
  onCanvasKey: (key: "space" | "escape" | "zoom-in" | "zoom-out" | "fit", held?: boolean) => void;
  onElementMove?: (boardId: string, move: DesignElementMove) => void; onElementGesture?: (active: boolean) => void;
  onMediaDrop?: (boardId: string, drop: DesignMediaDrop) => void; onMediaTarget?: (boardId: string, target: DesignMediaTarget | undefined) => void;
  onSelect: (value: DesignElementSelection) => void; onText: (boardId: string, nodeId: string, text: string) => void; onNavigate: (from: string, target: string) => void; onFrame: (id: string, handle: DesignFrameHandle | undefined) => void;
  /** The viewer dismissed the error notice for the messages this artboard shows now; a request to fix them is in flight. */
  errorsDismissed?: boolean; errorsPending?: boolean;
  onErrors?: ErrorHandlers["onErrors"]; onAskFix?: ErrorHandlers["onAskFix"]; onDismissErrors?: ErrorHandlers["onDismissErrors"]; onRestoreErrors?: ErrorHandlers["onRestoreErrors"];
  onMeasure?: (id: string, measurement: DesignFrameMeasurement) => void;
}
/** One read per local image or video for every artboard that shows it; a failed read is tried again next time. */
const localMediaReads = new Map<string, Promise<Blob>>();
function readLocalMedia(url: string): Promise<Blob> {
  let read = localMediaReads.get(url);
  if (!read) {
    read = canvasFetch(url, {}, { timeoutMs: 60_000 }).then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.blob(); });
    localMediaReads.set(url, read);
    read.catch(() => localMediaReads.delete(url));
  }
  return read;
}

export const DesignArtboard = memo(function DesignArtboard(props: Props) {
  const { text } = useLocale();
  const { id, board, source, scale, selected, playing, editing, mounted } = props;
  // Only the editing guest uses camera scale for outlines and drag thresholds.
  // Static previews and playing prototypes should not rerender or receive a
  // mode message for every zoom frame.
  const frameEditing = editing && !playing && !board.locked;
  const propsValues = useMemo(() => designBoardProps(source, board.props, props.tweakValues), [source, board.props, props.tweakValues]);
  const radius = Array.isArray(board.radius) ? board.radius.map((r) => `${r}px`).join(" ") : `${board.radius ?? 0}px`;
  const handles: DesignResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  return <div className={`spark-dc-board ${selected ? "is-selected" : ""} ${playing ? "is-playing" : ""}`} data-scene-id={`board:${id}`} role="group" aria-label={board.title ?? id} style={{ left: board.x, top: board.y, width: board.w, height: board.h, zIndex: typeof board.zIndex === "number" && Number.isFinite(board.zIndex) ? Math.trunc(board.zIndex) : 0, transform: `rotate(${board.rotation ?? 0}deg)`, "--spark-dc-scale": scale } as CSSProperties}>
    <div className="spark-dc-board-header" style={{ width: board.w * scale }} onPointerDown={(event) => props.onPointerDown(event, `board:${id}`)}>
      <button className="spark-dc-board-title" title={board.title ?? id} onDoubleClick={() => props.onRename(`board:${id}`)} onClick={(event) => { if (event.detail === 0) props.onLoad(id); }}>{board.title ?? id.replace(/\.dc\.html$/, "")}</button>
      {board.w * scale >= 240 && <span className="spark-dc-board-size" aria-hidden="true">{Math.round(board.w)} × {Math.round(board.h)}</span>}
      {board.is_interactive && <button className="spark-dc-play" title={text(playing ? "停止预览" : "播放交互原型", playing ? "Stop prototype" : "Play prototype")} onPointerDown={(event) => event.stopPropagation()} onClick={() => props.onPlay(id)}>{playing ? <IconPlayerStop /> : <IconPlayerPlay />}{playing ? text("编辑", "Edit") : text("播放", "Play")}</button>}
      <button className="spark-dc-board-more" aria-label={text("画板菜单", "Artboard menu")} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => props.onMenu(id, event.clientX, event.clientY)}><IconDots size={16} /></button>
    </div>
    <div className="spark-dc-board-face" style={{ "--spark-dc-board-radius": radius, borderRadius: radius, background: board.background ?? "white" } as CSSProperties}>
      <div className="spark-dc-board-content">
        {mounted ? <DesignFrame previewTheme={props.previewTheme} id={id} projectId={props.projectId} mediaResources={props.mediaResources} fontResources={props.fontResources} source={source} files={props.files} designSystemCss={props.designSystemCss} background={board.background} scale={frameEditing ? scale : undefined} snapToObjects={props.snapToObjects} editing={frameEditing} propsValues={propsValues} anchorRequest={props.anchorRequest} onAnchor={props.onAnchor} onSelect={props.onSelect} onElementMove={props.onElementMove} onElementGesture={props.onElementGesture} onMediaDrop={props.onMediaDrop} onMediaTarget={props.onMediaTarget} onText={props.onText} onNavigate={props.onNavigate} onFrame={props.onFrame} onCanvasKey={props.onCanvasKey} title={board.title ?? id} errorsDismissed={props.errorsDismissed} errorsPending={props.errorsPending} onErrors={props.onErrors} onAskFix={props.onAskFix} onDismissErrors={props.onDismissErrors} onRestoreErrors={props.onRestoreErrors} onMeasure={props.onMeasure} /> : <div className="spark-dc-board-placeholder" aria-busy={props.queued || undefined}>{props.queued ? <><IconLoader2 size={26} className="spark-spin" /><span role="status">{text("正在准备预览…", "Preparing preview…")}</span></> : <><IconFrame size={26} /><button onClick={() => props.onLoad(id)}>{text("点击加载画板", "Click to load artboard")}</button></>}</div>}
        {(!editing && !playing || props.dragging || board.locked) && <div className="spark-dc-board-shield" onPointerDown={(event) => props.onPointerDown(event, `board:${id}`)} onDoubleClick={() => props.onLoad(id)} />}
        {props.guides && !playing && <DesignGuides board={board} />}
      </div>
    </div>
    {selected && !board.locked && !playing && <>{handles.map((handle) => <button key={handle} className="spark-dc-resize" data-handle={handle} aria-label={`${text("调整画板大小", "Resize artboard")} ${handle}`} onPointerDown={(event) => props.onPointerDown(event, `board:${id}`, handle)} />)}<button className="spark-dc-rotate" aria-label={text("旋转画板", "Rotate artboard")} onPointerDown={(event) => props.onPointerDown(event, `board:${id}`, "rotate")}><IconRotate size={11} /></button></>}
  </div>;
});
interface FrameProps {
  previewTheme?: "light" | "dark";
  anchorRequest?: Props["anchorRequest"];
  onAnchor?: Props["onAnchor"];
  scrollAnchors?: boolean;
  projectId?: string;
  snapToObjects?: boolean;
  mediaResources: DesignMediaResourcePool;
  fontResources: DesignFontResourcePool;
  scale?: number;
  id: string; source: string; designSystemCss?: string; background?: string; files: Record<string, string>; editing: boolean; propsValues?: Record<string, unknown>;
  onElementMove?: Props["onElementMove"]; onElementGesture?: Props["onElementGesture"];
  onMediaDrop?: Props["onMediaDrop"]; onMediaTarget?: Props["onMediaTarget"];
  onCanvasKey: Props["onCanvasKey"]; onSelect: Props["onSelect"]; onText: Props["onText"]; onNavigate: Props["onNavigate"]; onFrame: Props["onFrame"];
  title?: string; errorsDismissed?: boolean; errorsPending?: boolean;
  onErrors?: Props["onErrors"]; onAskFix?: Props["onAskFix"]; onDismissErrors?: Props["onDismissErrors"]; onRestoreErrors?: Props["onRestoreErrors"]; onMeasure?: Props["onMeasure"];
}
export const DesignFrame = memo(function DesignFrame(props: FrameProps) {
  const { text } = useLocale();
  const currentText = useRef(text); currentText.current = text;
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(props); latest.current = props;
  const selectDependencies = useMemo(createDesignPreviewDependencySelector, []);
  const dependencySources = selectDependencies(props.id, props.source, props.files);
  const preparedRequest = useMemo(() => props.fontResources.prepare(dependencySources), [props.fontResources, dependencySources]);
  const [prepared, prepare] = useState<{ request?: typeof preparedRequest; files?: Record<string, string> }>({});
  useEffect(() => {
    if (!(preparedRequest instanceof Promise)) return;
    let active = true;
    void preparedRequest.then(files => { if (active) prepare({ request: preparedRequest, files }); }, () => { if (active) prepare({ request: preparedRequest, files: dependencySources }); });
    return () => { active = false; };
  }, [preparedRequest, dependencySources]);
  const preparedFiles = preparedRequest instanceof Promise ? prepared.request === preparedRequest ? prepared.files : undefined : preparedRequest;
  const mediaReferences = useMemo(() => getDesignMediaReferences(dependencySources), [dependencySources]);
  const localMedia = useMemo(() => getDesignLocalMediaReferences(dependencySources), [dependencySources]);
  // A queued message from the previous document must not edit its replacement,
  // even though the iframe keeps the same WindowProxy across srcdoc navigation.
  const channel = useMemo(() => crypto.randomUUID(), [props.id, dependencySources, props.background, props.scrollAnchors]);
  const editToken = useMemo(() => crypto.randomUUID(), [channel]);
  const initialProps = useRef(props.propsValues); initialProps.current = props.propsValues;
  const htmlSource = useMemo(() => preparedFiles ? createDesignFrameHtml(props.source, { channel, editToken, boardId: props.id, assetBaseUrl: props.projectId ? new URL(`${SPARK_API}/api/projects/${encodeURIComponent(props.projectId)}/design/resource/`, window.location.origin).href : undefined, editing: props.editing, scale: props.scale, snapToObjects: props.snapToObjects, files: preparedFiles, vendorScripts: designVendorScripts, designSystemCss: props.designSystemCss, previewTheme: props.previewTheme, background: props.background, props: initialProps.current, scrollAnchors: props.scrollAnchors }) : undefined, [props.source, channel, editToken, props.id, props.projectId, preparedFiles, props.background, props.scrollAnchors]);
  const [status, setStatus] = useReducer((current: { pending: boolean; error?: string }, next: { pending: boolean; error?: string } | ((previous: { pending: boolean; error?: string }) => { pending: boolean; error?: string })) => typeof next === "function" ? next(current) : next, { pending: true });
  const [readyChannel, markReady] = useReducer((_previous: string, next: string) => next, "");
  // The runtime lists its render errors itself; any other failure to show the artboard is one message about loading it.
  const [renderErrors, setRenderErrors] = useReducer((_previous: readonly string[], next: readonly string[]) => next, []);
  const messages = useMemo(() => cleanDesignErrors(renderErrors.length ? renderErrors : status.error ? [`Couldn't load this artboard: ${status.error}`] : []), [renderErrors, status.error]);
  useEffect(() => { latest.current.onErrors?.(props.id, messages); }, [messages, props.id]);
  useEffect(() => () => latest.current.onErrors?.(props.id, undefined), [props.id, channel]);
  const [mediaLoad, dispatchMediaLoad] = useReducer(designMediaLoadReducer, initialDesignMediaLoadState);
  const [mediaAttempt, retryMedia] = useReducer((value: number) => value + 1, 0);
  useEffect(() => {
    if (readyChannel !== channel) return;
    const key = `${channel}:${mediaAttempt}`, controller = new AbortController();
    dispatchMediaLoad({ type: "begin", key, total: mediaReferences.length });
    const projectId = props.projectId;
    if (!mediaReferences.length) return;
    if (!projectId) { dispatchMediaLoad({ type: "failure", key, error: currentText.current("请在项目中打开画板，以加载引用的素材。", "Open this artboard in its project to load its media.") }); return; }
    void (async () => {
      for (const reference of mediaReferences) {
        const lease = await props.mediaResources.acquire(projectId, reference, { signal: controller.signal, apiBase: SPARK_API, fetch: (url, init) => canvasFetch(url, init, { timeoutMs: 60_000 }) });
        if (controller.signal.aborted) return;
        const frameWindow = frame.current?.contentWindow; if (!frameWindow) return;
        frameWindow.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "media-resource", resource: lease.resource }, "*");
        dispatchMediaLoad({ type: "progress", key });
      }
    })().catch(reason => { if (!controller.signal.aborted) dispatchMediaLoad({ type: "failure", key, error: reason instanceof Error ? reason.message : currentText.current("素材加载失败，请重试。", "Media could not be loaded. Try again.") }); });
    return () => controller.abort();
  }, [channel, readyChannel, props.projectId, props.id, props.mediaResources, mediaReferences, mediaAttempt]);
  useEffect(() => {
    // A sandboxed frame may be refused requests to the local server, as with fonts below: read its images and videos here.
    if (readyChannel !== channel || !props.projectId || !localMedia.length) return;
    let active = true;
    const base = new URL(`${SPARK_API}/api/projects/${encodeURIComponent(props.projectId)}/design/resource/`, window.location.origin);
    for (const { reference, asset, mediaType } of localMedia) {
      void readLocalMedia(new URL(asset.split("/").map(encodeURIComponent).join("/"), base).href).then(blob => {
        const resource = { reference, blob, mediaType: blob.type || mediaType };
        if (active) frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "media-resource", resource }, "*");
      }, () => undefined);
    }
    return () => { active = false; };
  }, [channel, readyChannel, props.projectId, props.id, localMedia]);
  useEffect(() => {
    if (readyChannel !== channel || !preparedFiles) return;
    let active = true;
    const base = props.projectId ? new URL(`${SPARK_API}/api/projects/${encodeURIComponent(props.projectId)}/design/resource/`, window.location.origin).href : undefined;
    for (const face of [...props.fontResources.faces(preparedFiles), ...(base ? props.fontResources.localFaces(preparedFiles, props.source, base) : [])]) {
      void props.fontResources.read(face.url).then(blob => {
        if (active) frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "font-resource", font: { family: face.family, weight: face.weight, style: face.style, unicodeRange: face.unicodeRange, blob } }, "*");
      }, () => undefined);
    }
    return () => { active = false; };
  }, [channel, readyChannel, preparedFiles, props.id, props.source, props.projectId, props.fontResources]);
  useEffect(() => {
    setStatus({ pending: true }); setRenderErrors([]);
    const timeout = window.setTimeout(() => setStatus((current) => current.pending ? { pending: false, error: currentText.current("画板尚未加载完成。检查代码后重试。", "The artboard did not finish loading. Check its code and try again.") } : current), 15000);
    return () => window.clearTimeout(timeout);
  }, [htmlSource]);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const value = decodeDesignFrameMessage(event, frame.current?.contentWindow ?? null, channel, props.id, editToken);
      if (!value) return;
      const message = value as unknown as Record<string, unknown>;
      if (value.type === "spark:design-ready") {
        setStatus({ pending: false });
        markReady(channel);
        if (frame.current?.contentWindow) {
          latest.current.onFrame(props.id, { window: frame.current.contentWindow, channel, boardId: props.id });
        }
      }
      else if (value.type === "spark:design-wheel" && latest.current.editing && frame.current) {
        const rect = frame.current.getBoundingClientRect();
        frame.current.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: Number(message.deltaX ?? 0), deltaY: Number(message.deltaY ?? 0), ctrlKey: !!message.ctrlKey, metaKey: !!message.metaKey, shiftKey: !!message.shiftKey, clientX: rect.left + Number(message.clientX ?? 0) * rect.width / Math.max(1, frame.current.offsetWidth), clientY: rect.top + Number(message.clientY ?? 0) * rect.height / Math.max(1, frame.current.offsetHeight) }));
      }
      else if (value.type === "spark:design-key" && (latest.current.editing || message.code === "Space" && message.eventType === "keyup")) {
        if (message.code === "Space") latest.current.onCanvasKey("space", message.eventType !== "keyup");
        else if (message.key === "Escape") latest.current.onCanvasKey("escape");
        else if (message.eventType !== "keyup") frame.current?.dispatchEvent(new KeyboardEvent("keydown", {bubbles:true,cancelable:true,key:String(message.key ?? ""),code:String(message.code ?? ""),ctrlKey:!!message.ctrlKey,metaKey:!!message.metaKey,shiftKey:!!message.shiftKey,altKey:!!message.altKey}));
      }
      else if (value.type === "spark:design-errors") setRenderErrors(value.errors ?? []);
      else if (value.type === "spark:design-measure") latest.current.onMeasure?.(props.id, { token: value.token!, height: value.height!, ...(value.content === undefined ? {} : { content: value.content }), settled: value.settled! });
      else if (value.type === "spark:design-error") setStatus({ pending: false, error: String(message.message ?? message.error ?? "This artboard could not be rendered.") });
      else if (value.type === "spark:design-select" && latest.current.editing && typeof message.nodeId === "string") latest.current.onSelect({ boardId: props.id, nodeId: message.nodeId, tagName: String(message.tagName ?? "div"), text: String(message.text ?? ""), styles: (message.styles ?? {}) as Record<string, string>, rect: value.rect ? { x: value.rect.x, y: value.rect.y, width: value.rect.w, height: value.rect.h } : undefined, authoredStyles: value.authoredStyles, sizingStyles:value.sizingStyles, parentStyles: value.parentStyles, attributes: value.attributes, childCount: value.childCount, hasText: value.hasText, isRoot: value.isRoot, editable: message.editable !== false, textEditable: message.textEditable !== false });
      else if (value.type === "spark:design-move" && latest.current.editing && value.nodeId) latest.current.onElementMove?.(props.id, {nodeId:value.nodeId,styles:value.stylePatch,targetId:value.targetId,position:value.position});
      else if (value.type === "spark:design-gesture" && (latest.current.editing || value.active === false)) latest.current.onElementGesture?.(!!value.active);
      // Native dragend can turn editing off before the queued frame message arrives.
      // The runtime validated the trusted drop; the host consumes its active asset session.
      else if (value.type === "spark:design-media-drop" && value.nodeId && value.assetId) latest.current.onMediaDrop?.(props.id, { nodeId: value.nodeId, assetId: value.assetId });
      else if (value.type === "spark:design-media-target" && (latest.current.editing || !value.nodeId)) latest.current.onMediaTarget?.(props.id, value.nodeId && value.tagName && value.rect ? { nodeId: value.nodeId, tagName: value.tagName, rect: { x: value.rect.x, y: value.rect.y, width: value.rect.w, height: value.rect.h } } : undefined);
      else if (value.type === "spark:design-text" && latest.current.editing && typeof message.nodeId === "string" && typeof message.text === "string") latest.current.onText(props.id, message.nodeId, message.text);
      else if (value.type === "spark:design-anchor" && !latest.current.editing && value.fragment !== undefined) latest.current.onAnchor?.(props.id, value.fragment, value.rect, value.error);
      else if (value.type === "spark:design-navigate") latest.current.onNavigate(props.id, value.file ? `${value.file}${value.fragment === undefined ? "" : `#${value.fragment}`}` : String(message.href ?? message.url ?? ""));
    };
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("message", onMessage); latest.current.onFrame(props.id, undefined); latest.current.onElementGesture?.(false); latest.current.onMediaTarget?.(props.id, undefined); };
  }, [channel, editToken, props.id]);
  useEffect(() => { frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "mode", editing: props.editing, scale: props.scale, snapToObjects: props.snapToObjects }, "*"); }, [channel, props.id, props.editing, props.scale, props.snapToObjects]);
  useEffect(() => { frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "props", props: props.propsValues ?? {} }, "*"); }, [channel, props.id, props.propsValues]);
  useEffect(() => { frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "theme", previewTheme: props.previewTheme, designSystemCss: props.designSystemCss ?? "" }, "*"); }, [channel, props.id, props.previewTheme, props.designSystemCss]);
  // A destination may already be mounted; readiness alone is not a new navigation.
  useEffect(() => {
    if (readyChannel !== channel || props.editing || !props.anchorRequest) return;
    frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "anchor", fragment: props.anchorRequest.fragment }, "*");
  }, [channel, readyChannel, props.id, props.editing, props.anchorRequest]);
  return <>{htmlSource && <iframe ref={frame} title={props.id} srcDoc={htmlSource} onLoad={() => { frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "theme", previewTheme: latest.current.previewTheme, designSystemCss: latest.current.designSystemCss ?? "" }, "*"); frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "mode", editing: latest.current.editing, scale: latest.current.scale, snapToObjects: latest.current.snapToObjects }, "*"); frame.current?.contentWindow?.postMessage({ type: "spark:design-command", channel, boardId: props.id, command: "props", props: latest.current.propsValues ?? {} }, "*"); }} sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer" />}{status.pending && <div className="spark-dc-board-placeholder" aria-live="polite"><IconLoader2 className="spark-dc-spin" size={24} /><span>{text("正在绘制…", "Rendering…")}</span></div>}<DesignErrorNotice title={props.title ?? props.id} messages={messages} dismissed={props.errorsDismissed} pending={props.errorsPending} onAsk={props.onAskFix && (() => props.onAskFix!(props.id))} onDismiss={props.onDismissErrors && (() => props.onDismissErrors!(props.id))} onRestore={props.onRestoreErrors && (() => props.onRestoreErrors!(props.id))} />{!status.pending && !status.error && mediaLoad.key === `${channel}:${mediaAttempt}` && mediaLoad.phase === "loading" && <div className="spark-dc-runtime-error" style={{ background: "#242422e8", color: "#f5f5f0" }} role="status">{text("正在加载素材…", "Loading media…")} {mediaLoad.completed}/{mediaLoad.total}</div>}{!status.error && mediaLoad.key === `${channel}:${mediaAttempt}` && mediaLoad.phase === "error" && <div className="spark-dc-runtime-error" role="alert">{mediaLoad.error} <button onPointerDown={event => event.stopPropagation()} onClick={() => retryMedia()}>{text("重试", "Retry")}</button></div>}</>;
});
function DesignGuides({ board }: { board: SparkDesignCanvasBoard }) {
  const namespace = useId().replace(/:/g, "");
  return <svg width={board.w} height={board.h} style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }} aria-hidden="true">{board.guides?.map((guide, index) => {
    const geometry = getDesignGuideGeometry(board, guide);
    if (!geometry) return null;
    const pattern = `spark-grid-${namespace}-${index}`;
    const color = guide.color ?? "rgba(255, 0, 0, 0.1)";
    return <g key={index}><defs><pattern id={pattern} x={geometry.pattern.x} y={geometry.pattern.y} width={geometry.pattern.w} height={geometry.pattern.h} patternUnits="userSpaceOnUse">{geometry.kind === "grid" ? <path d={`M ${geometry.track} 0 L 0 0 0 ${geometry.track}`} fill="none" stroke={color} strokeWidth="1" /> : <rect width={geometry.tile.w} height={geometry.tile.h} fill={color} />}</pattern></defs><rect x={geometry.bounds.x} y={geometry.bounds.y} width={geometry.bounds.w} height={geometry.bounds.h} fill={`url(#${pattern})`} /></g>;
  })}</svg>;
}
