import { DesignPageDirectory } from "./DesignPageDirectory";
import { designEditorCanSave, designProjectionNeedsRead, designReloadStep } from "../core/designEditorSync";
import { createDesignNoteMeasurement } from "./designNoteMeasurement";
import { designNoteId, designNoteToolbarStyles, designToolNote } from "../core/designNoteModel";
import { designNoteBoxStyle, designNoteIsTitle, designNoteTextStyle } from "../core/designNoteTypography";
import { designLineHeads, designPenViewBox } from "../core/designNoteShapes";
import type { DesignNoteLayout } from "../core/designNoteLayout";
import { readSparkStorage } from "../../lib/sparkStorage";
import { createDesignCameraUpdates } from "../core/designCameraUpdates";
import { designAnchorCamera, resolveDesignNavigation } from "../core/designNavigation";
import { useLatestCallbacks } from "./useLatestCallbacks";
import { createDesignSceneProjectionSelector } from "../core/designSceneProjection";
import { DesignTooltip } from "./DesignTooltip";
import { DesignPageThemeControl } from "./DesignPageThemeControl";
import { DesignMediaControls } from "./DesignMediaControls";
import { DesignFontResourcePool } from "../core/designFontResourcePool";
import { DesignMediaResourcePool } from "../core/designMediaResourcePool";
import { createDesignFrameMountSelector } from "../core/designFrameMounts";
import { designPresentationGeometry } from "../core/designPresentation";
import { createDesignFrameBudgetSelector } from "../core/designFrameBudget";
import { useDesignFrameAdmission } from "./useDesignFrameAdmission";
import { GenerationPopover } from "../components/CreativeGenerationForm";
import { finishDesignMediaConnection, type DesignMediaConnection } from "../core/designMediaConnection";
import { designMediaCreationPosition, revealDesignMedia } from "../core/designMediaLayout";
import { designMediaLineageRole } from "../core/designMediaLineage";
import { designMediaDropTarget } from "../core/designMediaDrop";
import { copyDesignClipboardSelection, designClipboardIntent, readDesignClipboardMenuIntent } from "../core/designClipboard";
import { designSceneIntersectsViewport, designConnectionIntersectsViewport, designSceneMediaPreviews, mountedDesignSceneGroups } from "../core/designSceneViewport";
import { sceneSelectionMembers } from "../core/designSceneGroups";
import { DesignSceneGroup } from "./DesignSceneGroup";
import { DesignSceneMinimap } from "./DesignSceneMinimap";
import { layoutDesignSceneMedia } from "../core/designSceneLayout";
import { normalizeDesignSceneMedia } from "../core/designSceneMedia";
import { designExportFiles, prepareDesignExportArchive, prepareDesignExportEmbeds, prepareDesignExportRequest } from "./designMediaExports";
import { createDesignPdfExport } from "./designPdfExports";
import { createDesignSceneState, designSceneReducer, sceneObject, sceneKeys, sceneBounds, sceneSnapMove, type DesignSceneState, type DesignSceneMedia, type DesignSceneAction } from "../core/designScene";
import type { CreativeCanvasBridge } from "./creativeCanvasBridge";
import { DesignSceneMediaCard, DesignSceneConnections, type DesignSceneReference } from "./DesignSceneMedia";
import { CreativeMediaInspector, creativeMediaInspectorTitle } from "../components/CreativeMediaInspector";
import { canConnectSparkCreativeReference } from "../core/creativeWorkspace";
import { applyDesignMediaAsset, DESIGN_MEDIA_DRAG_TYPE } from "./designMedia";
import type { SparkCreativeAssetDto } from "@spark-canvas/contracts";
import "./design-scene.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { IconArrowAutofitHeight, IconPointer, IconHandStop, IconTypography, IconFrame, IconNote, IconPencil, IconSquare, IconCircle, IconLine, IconArrowUpRight, IconChevronDown, IconLayoutSidebarRight, IconPlus, IconCheck, IconArrowBackUp, IconArrowForwardUp, IconLoader2, IconX, IconDots, IconTrash, IconMaximize, IconMinus, IconPlayerPlay, IconArrowLeft, IconDownload, IconMessageCircle, IconCopy, IconLock, IconEyeOff, IconPhoto, IconMovie, IconUpload, IconLibrary, IconLink, IconEye, IconLockOpen } from "@tabler/icons-react";
import { encodeCanvasFileManifest, serializeCanvasFile, type SparkDesignCanvasDocument, type SparkDesignCanvasManifest, type SparkDesignCanvasNote } from "@spark-canvas/contracts";
import { jsonRequest, jsonMutation, canvasFetch, SPARK_API } from "../../lib/spark";
import { SparkApiError } from "../../lib/apiFailure";
import { useLocale } from "../../locale";
import { DESIGN_CANVAS_MAX_NOTES, DESIGN_CANVAS_MAX_PAGES, createDesignEditorState, designEditorReducer, designNoteCapacity, designObject, designObjectPage, fitDesignCamera, getDesignSelectionBounds, zoomDesignCamera, designSnapMove, designGridStep, type DesignViewport, type DesignEditorState, type DesignEditorTool, type DesignBounds, type DesignCamera } from "../core/designEditor";
import { createDesignSource, nextDesignArtboardFile, updateDesignElement, removeDesignElement, duplicateDesignElement, moveDesignElement, copyDesignElement, pasteDesignElement, getDesignLayers, getDesignElement, getDesignElementContext } from "./designDocument";
import { readDesignTokenSystems, designTokenCss } from "./designSystemTokens";
import { designBoardProps, remainingDesignBoardProps, unsavedDesignTweaks, writeDesignTweakDefaults } from "../core/designTweaks";
import { resolveDesignLocalAsset } from "../core/designLocalAsset";
import { DESIGN_EXPORT_ASSET_BASE } from "../core/designExportAssets";
import { designVendorScripts } from "./designVendor";
import { createDesignFrameHtml, type DesignFrameRect } from "./designRuntime";
import { designEditorWithDraftReducer, hasDesignDraftChanges, type DesignEditorDraft } from "../core/designEditorDraft";
import { readDesignEditorDraft, writeDesignEditorDraft, removeDesignEditorDraft, readDesignCanvasCopy, writeDesignCanvasCopy } from "./designDraftStorage";
import { designCodeDraftReducer, canApplyDesignCodeDraft } from "../core/designCodeDrafts";
import type { PreviewSelectionAction } from "../core/previewInspect";
import { useDesignProjection } from "./useDesignProjection";
import { DesignInspector, type DesignElementSelection, type DesignInspectorTab } from "./DesignInspector";
import { DesignArtboard, DesignFrame, type DesignFrameHandle, type DesignFrameMeasurement, type DesignResizeHandle, type DesignElementMove } from "./DesignArtboard";
import { downloadDesignFile, downloadDesignDataUrl, designFilesZip } from "./designEditorExports";
import { DesignSelectionToolbar } from "./DesignSelectionToolbar";
import { DesignErrorPill, DesignErrorPopover } from "./DesignErrors";
import { designFitEligibility, designFitSettle, designFitStep, designFitSummary, type DesignFitOutcome, type DesignFrameMeasure } from "../core/designFitToContent";
import { useDesignErrors } from "./useDesignErrors";
import { useDesignViewContext } from "./useDesignViewContext";
import { DesignFindBar } from "./DesignFindBar";
import { useDesignFind } from "./useDesignFind";
import type { DesignFindMatch } from "../core/designFind";
import { createDesignElementDragToolkit } from "../core/designElementDrag";
import { DEFAULT_CANVAS_PREFERENCES, canvasWheelCamera, type CanvasPreferences } from "../core/canvasPreferences";
import { getDesignElementCapabilities, designElementResizePatch, designSelectionScreenBounds, designToolbarPosition, type DesignSelectionCapabilities, type DesignStylePatch } from "../core/designSelection";
import { formatPreviewSelections, type PreviewSelection } from "../core/previewInspect";
import "./design-editor.css";

type WorkspaceController = { state: { gateway: { phase: "online" | "offline" } } };
type Menu = { kind: "pages" | "shapes" | "add" | "zoom" | "context" | "board" | "errors"; x?: number; y?: number; boardId?: string };
type Dialog = { kind: "page-add" | "page-rename" | "page-delete" | "object-rename"; id?: string; value: string };
interface UiState { inspector: boolean; inspectorWidth: number; tab: DesignInspectorTab; menu?: Menu; dialog?: Dialog; element?: DesignElementSelection; notice?: string; exporting?: string; fullscreen?: string; fullScale: "fit" | "fill"; loaded: string[]; editingNote?: string; editingGroup?: string; marquee?: DesignBounds; createBounds?: DesignBounds; snapGuides: { axis: "x" | "y"; value: number }[]; size: DesignViewport; dragging: boolean; elementDragging: boolean; anchorRequest?: { file: string; fragment: string } }
const initialUi: UiState = { inspector: false, inspectorWidth: 312, tab: "properties", fullScale: "fit", loaded: [], snapGuides: [], size: { width: 900, height: 700 }, dragging: false, elementDragging: false };
function uiReducer(state: UiState, patch: Partial<UiState>): UiState { return { ...state, ...patch }; }
interface Gesture { kind: "pan" | "move" | "resize" | "rotate" | "marquee" | "create" | "endpoint"; endpoint?: 0 | 1; objectId?: string; pointerId: number; start: { x: number; y: number }; world: { x: number; y: number }; original: DesignSceneState; bounds: DesignBounds | null; handle?: DesignResizeHandle; previous: { dx: number; dy: number }; points: [number, number][]; additive?: boolean }
interface Pinch { distance: number; center: { x: number; y: number }; camera: DesignCamera }
const suffix = () => crypto.randomUUID().slice(0, 8);
const editableTarget = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable='true'], .cm-editor");
const objectKeys = (manifest: SparkDesignCanvasManifest) => [...manifest.order.map((id) => `board:${id}`), ...Object.keys(manifest.notes).map((id) => `note:${id}`)];
function pageKeys(state: DesignSceneState) { return sceneKeys(state).filter((id) => { const object = sceneObject(state, id); return object && !object.hidden && designObjectPage(state.document.manifest, object) === state.page; }); }
function canvasRect(start: { x: number; y: number }, end: { x: number; y: number }): DesignBounds { return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) }; }

export function DesignEditor({ projectId, workspace, sessionId, visible = true, boardFocusRequest, reloadRequest, exportRequest, inspectorRequest, onInspectorChange, media, onPreviewSelectionAction, onRequestAgent, requestAgentMode = "copy", preferences: suppliedPreferences, onPreferencesChange, interactionsBlocked: externallyBlocked = false, readOnly: hostedReadOnly = false, persistence = "auto", onDesignSystems, onRegisterSwitchGuard, onRegisterSaveGuard }: { projectId: string; sessionId?: string; workspace: WorkspaceController; visible?: boolean; boardFocusRequest?: { file: string; requestId: string }; reloadRequest?: { requestId: string }; exportRequest?: { kind: "project" | "page"; requestId: string }; /** The host shows the inspector toggle and Export itself: a request toggles the inspector, and every change is reported. */ inspectorRequest?: { requestId: string }; onInspectorChange?: (open: boolean) => void; media?: CreativeCanvasBridge; onPreviewSelectionAction?: (action: PreviewSelectionAction) => void; onRequestAgent?: (prompt: string, mode?: "chat" | "copy") => Promise<"copied" | "opened" | "sent" | "queued">; requestAgentMode?: "chat" | "copy"; preferences?: CanvasPreferences; onPreferencesChange?: (patch: Partial<CanvasPreferences>) => void; interactionsBlocked?: boolean; readOnly?: boolean; persistence?: "auto" | "memory"; onDesignSystems?: () => void; onRegisterSwitchGuard?: (guard: (() => Promise<void>) | undefined) => void; onRegisterSaveGuard?: (guard: (() => Promise<void>) | undefined) => void }) {
  const { text } = useLocale();
  const memoryOnly = persistence === "memory";
  const [state, dispatchScene] = useReducer(designSceneReducer, undefined, () => createDesignSceneState());
  const readOnly = hostedReadOnly || !!state.localCopy || state.load.status !== "idle" && !state.document.revision;
  const interactionsBlocked = externallyBlocked || readOnly;
  const [localPreferences, updateLocalPreferences] = useReducer((state: CanvasPreferences, patch: Partial<CanvasPreferences>) => ({ ...state, ...patch }), { ...DEFAULT_CANVAS_PREFERENCES });
  const preferences = suppliedPreferences ?? localPreferences;
  const preferencesRef = useRef(preferences); preferencesRef.current = preferences;
  const blockedRef = useRef(interactionsBlocked); blockedRef.current = interactionsBlocked;
  const hostedReadOnlyRef = useRef(hostedReadOnly); hostedReadOnlyRef.current = hostedReadOnly;
  // Viewport navigation does not modify the source document. Dialogs still block it.
  const navigationBlocked = externallyBlocked || !state.document.revision;
  const navigationBlockedRef = useRef(navigationBlocked); navigationBlockedRef.current = navigationBlocked;
  const updatePreferences = onPreferencesChange ?? updateLocalPreferences;
  const showMinimap = preferences.showMinimap;
  const previewTheme = preferences.pageTheme === "original" ? undefined : preferences.pageTheme;
  const fontResources = useMemo(() => new DesignFontResourcePool(`${location.origin}${SPARK_API}/api/projects/${encodeURIComponent(projectId)}/design/font`), [projectId]);
  useEffect(() => () => fontResources.clear(), [fontResources]);
  const mediaResources = useMemo(() => new DesignMediaResourcePool(), [projectId, media?.canvasId]);
  useEffect(() => () => mediaResources.clear(), [mediaResources]);
  useEffect(() => { if (!visible) mediaResources.clear(); }, [visible, mediaResources]);
  const [codeDrafts, dispatchCode] = useReducer(designCodeDraftReducer, undefined, () => { if (memoryOnly) return {}; try { return designCodeDraftReducer({}, { type: "restore", drafts: JSON.parse(readSparkStorage(sessionStorage, `spark:design-code-drafts:${projectId}`) ?? "{}") }); } catch { return {}; } });
  const codeDraftsRef = useRef(codeDrafts); codeDraftsRef.current = codeDrafts;
  // Tweak values stay in this tab until "Save as defaults" writes them into the board file.
  const [tweakValues, setTweakValues] = useReducer((values: Record<string, Record<string, unknown>>, change: { file: string; values?: Record<string, unknown> }) => {
    const next = { ...values };
    if (change.values && Object.keys(change.values).length) next[change.file] = change.values; else delete next[change.file];
    return next;
  }, {});
  const tweakValuesRef = useRef(tweakValues); tweakValuesRef.current = tweakValues;
  const boardProps = (document: SparkDesignCanvasDocument, file: string) => designBoardProps(document.files[file] ?? "", document.manifest.boards[file]?.props, tweakValuesRef.current[file]);
  const noteAssetBase = useMemo(() => new URL(`${SPARK_API}/api/projects/${encodeURIComponent(projectId)}/design/resource/`, window.location.origin).href, [projectId]);
  const boardTheme = (document: SparkDesignCanvasDocument, file: string) => { const theme = boardProps(document, file).theme; return typeof theme === "string" ? theme : undefined; };
  const [wheelMoving, setWheelMoving] = useReducer((_previous: boolean, next: boolean) => next, false);
  const wheelSettling = useRef<number>();
  useEffect(() => () => window.clearTimeout(wheelSettling.current), []);
  const [ui, setUi] = useReducer(uiReducer, initialUi);
  const [toolbarSize, setToolbarSize] = useReducer((state: {width:number;height:number}, next: {width:number;height:number}) => state.width === next.width && state.height === next.height ? state : next, {width:420,height:46});
  const [reviewConflict, setReviewConflict] = useReducer((_: boolean, next: boolean) => next, false);
  const [comment, setComment] = useReducer((state: {selection?:PreviewSelection; context?:string; text:string; pending:boolean; error?:string}, patch: Partial<typeof state>) => ({...state,...patch}), {text:"",pending:false});
  const errors = useDesignErrors({ manifest: state.document.manifest, page: state.page, projectId, onRequestAgent, mode: requestAgentMode, notify: notice => setUi({ notice }) });
  useDesignViewContext({ projectId, enabled: visible && !state.localCopy && state.document.revision !== "", manifest: state.document.manifest, files: state.document.files, page: state.page, camera: state.camera, viewport: ui.size, selection: state.selection, element: ui.element, fullscreen: ui.fullscreen, dirty: state.dirty || Object.keys(codeDrafts).length > 0 || state.save.status === "conflict", errors: errors.summary.entries });
  const find = useDesignFind({ manifest: state.document.manifest, files: state.document.files, onReveal: revealFind });
  const elementResize = useRef<{pointerId:number; handle:string; start:{x:number;y:number}; element:DesignElementSelection; patch:DesignStylePatch}>();
  const root = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), world = useRef<HTMLDivElement>(null), toolbarRow = useRef<HTMLDivElement>(null);
  const lastCameraSync = useRef(0);
  const current = useRef(state); current.current = state;
  const noteMeasurement = useMemo(createDesignNoteMeasurement, []);
  const [noteFonts, refreshNoteFonts] = useReducer((version: number) => version + 1, 0);
  useEffect(() => {
    const refresh = () => { noteMeasurement.clear(); refreshNoteFonts(); };
    document.fonts.addEventListener("loadingdone", refresh);
    return () => document.fonts.removeEventListener("loadingdone", refresh);
  }, [noteMeasurement]);
  useLayoutEffect(() => {
    const family = root.current ? getComputedStyle(root.current).fontFamily : "sans-serif";
    const layouts = Object.fromEntries(Object.entries(state.document.manifest.notes).flatMap(([id, note]) => {
      const layout = noteMeasurement.measure(note, family);
      return layout ? [[id, layout]] : [];
    }));
    dispatchScene({ type: "notes.layout", layouts });
  }, [state.document.manifest.notes, noteMeasurement, noteFonts]);
  const paintCamera = useCallback((camera: DesignCamera) => {
    if (stage.current && preferencesRef.current.showGrid) {
      const size = designGridStep(camera.scale);
      stage.current.style.setProperty("--spark-dc-grid-size", `${size}px`);
      stage.current.style.setProperty("--spark-dc-grid-x", `${camera.x % size}px`);
      stage.current.style.setProperty("--spark-dc-grid-y", `${camera.y % size}px`);
    }
    const element = world.current;
    if (element) {
      element.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
      element.style.setProperty("--spark-dc-scale", String(camera.scale));
    }
  }, []);
  const cameraUpdates = useMemo(() => createDesignCameraUpdates(
    camera => { current.current = { ...current.current, camera }; dispatchScene({type:"camera.set",camera}); },
    callback => window.requestAnimationFrame(callback), id => window.cancelAnimationFrame(id),
    camera => {
      paintCamera(camera);
      // Pan transforms run every frame. Refresh viewport culling at most 10 Hz;
      // zoom keeps scale-dependent controls in sync with each animation frame.
      const now = performance.now();
      if (camera.scale !== current.current.camera.scale || now - lastCameraSync.current >= 100) {
        lastCameraSync.current = now;
        current.current = {...current.current,camera}; dispatchScene({type:"camera.set",camera});
      }
    }, setWheelMoving), [paintCamera]);
  // An unrelated UI update must not snap the world back to a throttled camera.
  useLayoutEffect(() => { paintCamera(cameraUpdates.read(state.camera)); });
  const dispatch = useCallback((action: DesignSceneAction) => {
    if (hostedReadOnlyRef.current && !(action.type === "document.replace" || action.type.startsWith("load.") || action.type.startsWith("save.") || ["camera.set", "page.set", "selection.set", "space.set", "notes.layout", "media.sync", "gesture.cancel"].includes(action.type) || action.type === "tool.set" && ["select", "hand"].includes(action.tool))) return;
    if (action.type === "camera.set") { window.clearTimeout(wheelSettling.current); cameraUpdates.cancel(); current.current = { ...current.current, camera: action.camera }; } dispatchScene(action); }, [cameraUpdates]);
  useEffect(() => () => cameraUpdates.cancel(), [cameraUpdates]);
  useEffect(() => {
    if (!interactionsBlocked) return;
    cameraUpdates.flush();
    dispatch({ type: "space.set", held: false });
    setUi({ menu: undefined });
  }, [interactionsBlocked, cameraUpdates, dispatch]);
  const currentUi = useRef(ui); currentUi.current = ui;
  const groupEditingChanged = useCallback((id: string, editing: boolean) => { if (editing && currentUi.current.editingGroup !== id) setUi({ editingGroup: id }); else if (!editing && currentUi.current.editingGroup === id) setUi({ editingGroup: undefined }); }, []);
  const mediaRef = useRef(media); mediaRef.current = media;
  const mediaById = useMemo(() => new Map((media?.media ?? []).map(item => [`media:${item.source.id}`, item])), [media?.media]);
  const draftsById = useMemo(() => new Map((media?.drafts ?? []).map(item => [`draft:${item.source.id}`, item])), [media?.drafts]);
  const assetsById = useMemo(() => new Map((media?.assets ?? []).map(asset => [asset.id, asset])), [media?.assets]);
  const boardThemeCss = useMemo(() => {
    const cache = new Map<string | undefined, string>();
    return (theme?: string) => {
      if (!cache.has(theme)) cache.set(theme, designTokenCss(readDesignTokenSystems(state.document, theme)));
      return cache.get(theme)!;
    };
  }, [state.document.files, state.document.manifest.designSystems]);
  const [connection, setConnection] = useReducer((_: DesignMediaConnection | undefined, next: DesignMediaConnection | undefined) => next, undefined);
  const [connectionMenu, setConnectionMenu] = useReducer((_: {assetId:string;objectId?:string;point:{x:number;y:number};position?:{x:number;y:number}} | undefined, next: {assetId:string;objectId?:string;point:{x:number;y:number};position?:{x:number;y:number}} | undefined) => next, undefined);
  const connectionRef = useRef(connection); connectionRef.current = connection;
  const [selectedConnection, selectConnection] = useReducer((_:string|undefined,next:string|undefined)=>next,undefined);
  const dragAsset = useRef<string>();
  const [activeMediaDrag,setActiveMediaDrag]=useReducer((_:string|undefined,value:string|undefined)=>value,undefined);
  const [placementTarget,setPlacementTarget] = useReducer((_: {boardId:string;nodeId?:string}|undefined,next:{boardId:string;nodeId?:string}|undefined)=>next,undefined);
  const uploadInput = useRef<HTMLInputElement>(null);
  const acknowledgedMedia = useRef(0);
  const normalizedMedia = useMemo(()=>normalizeDesignSceneMedia((media?.media??[]).map(data=>data.source),(media?.drafts??[]).map(data=>data.source),media?.groups,media?.operations),[media?.media,media?.drafts,media?.groups,media?.operations]);
  const [referenceDropTarget, setReferenceDropTarget] = useReducer((_: string | undefined, next: string | undefined) => next, undefined);
  const [showConnections, setShowConnections] = useReducer((_: boolean, value: boolean) => value, true);
  const [openingStoryboard, setOpeningStoryboard] = useReducer((_: boolean, next: boolean) => next, false);
  const mediaScope=useRef(media?.canvasId);
  const recordedPlacements=useRef(new Set<string>());
  useEffect(()=>{dispatch({type:"media.sync",media:normalizedMedia});for(const id of media?.createdPlacementIds??[]){if(normalizedMedia[id]&&!recordedPlacements.current.has(id)){recordedPlacements.current.add(id);dispatch({type:"media.record",id});}}},[normalizedMedia,media?.createdPlacementIds]);
  useEffect(()=>{
    const changes=state.mediaChanges.filter(change=>change.sequence>acknowledgedMedia.current), bridge=mediaRef.current;
    if(!changes.length||!bridge||mediaScope.current!==bridge.canvasId)return;
    const acceptedMedia=bridge.onChanges(changes);
    if(mediaScope.current!==bridge.canvasId||mediaRef.current?.canvasId!==bridge.canvasId)return;
    acknowledgedMedia.current=changes[changes.length-1].sequence;
    dispatch({type:"media.ack",through:acknowledgedMedia.current,media:acceptedMedia});
  },[state.mediaChanges]);
  const seenFocus=useRef<string>();
  useEffect(()=>{if(!media?.focusId||seenFocus.current===media.focusId||!state.media[media.focusId]||ui.size.width<=0||ui.size.height<=0)return;seenFocus.current=media.focusId;const object=state.media[media.focusId];if(object.page&&object.page!==state.page)dispatch({type:"page.set",page:object.page});dispatch({type:"selection.set",selection:[media.focusId]});dispatch({type:"camera.set",camera:revealDesignMedia(state.camera,object,ui.size)});setUi({element:undefined,tab:"properties"});},[media?.focusId,state.media,ui.size]);

  const seenFocusRequest=useRef<string>();
  useEffect(()=>{
    const request=media?.focusRequest;if(!request||seenFocusRequest.current===request.requestId||ui.size.width<=0||ui.size.height<=0)return;
    const object=state.media[request.objectId];if(!object)return;
    seenFocusRequest.current=request.requestId;
    dispatch({type:"page.set",page:designObjectPage(state.document.manifest,object)});
    dispatch({type:"selection.set",selection:[object.id]});
    dispatch({type:"camera.set",camera:fitDesignCamera(sceneBounds(state,[object.id]),ui.size)});
    setUi({element:undefined,tab:"properties"});
  },[media?.focusRequest,state.media,ui.size]);

  const project = useRef(projectId); project.current = projectId;
  const conversation = useRef(sessionId); conversation.current = sessionId;
  const gesture = useRef<Gesture>(), pinch = useRef<Pinch>();
  const menuTrigger = useRef<HTMLElement>();
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const frames = useRef(new Map<string, DesignFrameHandle>());
  const clipboard = useRef<{ document: SparkDesignCanvasDocument; selection: string[]; media: Record<string, DesignSceneMedia> } | {markup:string;boardId:string;nodeId:string}>();
  const clipboardText = useRef<string>();
  const copying = useRef(false);
  const cameras = useRef(new Map<string, DesignCamera>());
  const saving = useRef<Promise<SparkDesignCanvasDocument | undefined>>();
  const exportAbort = useRef<AbortController>();
  const saveTicket = useRef<string>();
  const editedProposal = useRef<string>();
  const draftOwner = useRef<string>();
  const localDraft = useRef<DesignEditorDraft>();
  const recoveryAvailable = useRef(false);
  const mountedEditor = useRef(true);
  if (!memoryOnly && draftOwner.current === projectId && state.dirty && (localDraft.current?.document !== state.document || localDraft.current.baseline !== state.baseline || localDraft.current.conflicts !== state.conflicts)) localDraft.current = { version: 1, projectId, token: crypto.randomUUID(), baselineRevision: state.baseline?.revision ?? state.document.revision, baseline: state.baseline, conflicts: state.conflicts, document: state.document, updatedAt: Date.now() };
  const recoveryFailure = useCallback(() => { recoveryAvailable.current = false; if (mountedEditor.current) setUi({ notice: text("浏览器暂时无法保存恢复草稿。离开前请保存设计，或导出恢复副本。", "Your browser cannot save a recovery draft right now. Save the design or export a recovery copy before leaving.") }); }, [text]);
  const persistRecovery = useCallback((draft: DesignEditorDraft) => { if (memoryOnly || !recoveryAvailable.current) return; const draftProjectId = draft.projectId; void writeDesignEditorDraft(draft).catch(() => { if (project.current === draftProjectId) recoveryFailure(); }); }, [recoveryFailure, memoryOnly]);
  const clearRecovery = useCallback((draft: DesignEditorDraft) => { if (memoryOnly) return; const draftProjectId = draft.projectId; void removeDesignEditorDraft(draftProjectId, draft.token, draft.baselineRevision).catch(() => { if (project.current === draftProjectId) recoveryFailure(); }); }, [recoveryFailure, memoryOnly]);
  const initialized = useRef(false), openingViewShown = useRef(false), readTicket = useRef<string>(), observedRevision = useRef<string>();
  const design = useDesignProjection(projectId, workspace.state);
  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/design/canvas`;
  const designEnabled = media?.designEnabled !== false;
  const viewKey = `spark:design-view:${projectId}${media?.canvasId ? `:${media.canvasId}` : ""}`;
  const showOpeningView = useCallback((document: SparkDesignCanvasDocument) => {
    if (openingViewShown.current) return;
    openingViewShown.current = true;
    let camera: DesignCamera | undefined, restoredView = false;
    let pageId = document.manifest.launch?.view === "canvas" ? document.manifest.launch.page ?? document.manifest.pages[0]?.id ?? "" : document.manifest.pages[0]?.id ?? "";
    try { const saved = JSON.parse(readSparkStorage(sessionStorage, viewKey) ?? "null") as { page?: string; camera?: DesignCamera } | null; if (saved?.page && document.manifest.pages.some((page) => page.id === saved.page)) { pageId = saved.page; restoredView = true; } if (saved?.camera && Object.values(saved.camera).every(Number.isFinite)) { camera = saved.camera; restoredView = true; } } catch { /* Session storage is optional. */ }
    if (!restoredView && document.manifest.launch?.view === "focused") { const file = document.manifest.launch.file, board = document.manifest.boards[file]; if (board) { pageId = designObjectPage(document.manifest, board); dispatch({ type: "selection.set", selection: [`board:${file}`] }); setUi({ fullscreen: file }); } }
    dispatch({ type: "page.set", page: pageId });
    const initialScene = {...current.current,document,page:pageId,media:normalizeDesignSceneMedia((mediaRef.current?.media??[]).map(item=>item.source),(mediaRef.current?.drafts??[]).map(item=>item.source),mediaRef.current?.groups)};
    const bounds = sceneBounds(initialScene,pageKeys(initialScene));
    dispatch({ type: "camera.set", camera: camera ?? fitDesignCamera(bounds, { width: stage.current?.clientWidth ?? 900, height: stage.current?.clientHeight ?? 700, top: toolbarRow.current?.offsetHeight ?? 0 }) });
  }, [viewKey, dispatch]);
  /** True once this read's document is on the canvas; a read that failed, waited or was overtaken is not. */
  const load = useCallback(async (): Promise<boolean> => {
    if (memoryOnly && initialized.current) return false;
    // Keep a refresh that arrives during another read, a save, or an active edit.
    if (readTicket.current || saving.current || current.current.gesture || currentUi.current.editingNote || currentUi.current.editingGroup || currentUi.current.elementDragging) {
      dispatch({ type: "load.queue" }); return false;
    }
    const requestId = crypto.randomUUID(), recovering = !initialized.current;
    readTicket.current = requestId;
    dispatch({ type: "load.begin", requestId, background: !recovering });
    if (recovering && designEnabled && !memoryOnly) void readDesignCanvasCopy(projectId).then(copy => {
      if (!copy || project.current !== projectId || (readTicket.current ?? current.current.load.requestId) !== requestId || initialized.current) return;
      flushSync(() => dispatch({ type: "load.local", requestId, document: copy }));
      if (current.current.localCopy) showOpeningView(copy);
    }).catch(() => undefined); // Optional copies never prevent a filesystem read or draft recovery.
    try {
      const [document, draft] = await Promise.all([
        designEnabled ? jsonRequest<SparkDesignCanvasDocument>(endpoint) : Promise.resolve(createDesignEditorState().document),
        recovering && designEnabled && !memoryOnly ? readDesignEditorDraft(projectId).then(value => { if (project.current === projectId) recoveryAvailable.current = true; return value; }).catch(() => { if (project.current === projectId) recoveryFailure(); return undefined; }) : Promise.resolve(undefined),
      ]);
      if (project.current !== projectId || readTicket.current !== requestId) return false;
      readTicket.current = undefined;
      // The person may have started editing after this read began. Read again once it settles.
      if (current.current.gesture || currentUi.current.editingNote || currentUi.current.editingGroup || currentUi.current.elementDragging) {
        dispatch({ type: "load.defer", requestId }); return false;
      }
      draftOwner.current = projectId;
      initialized.current = true;
      if (draft && hasDesignDraftChanges(draft, document)) {
        localDraft.current = draft;
        flushSync(() => dispatch({ type: "draft.restore", requestId, draft, remote: document }));
        setUi({ notice: text("已恢复上次未保存的设计修改。", "Your unsaved design edits have been restored.") });
      } else { flushSync(() => dispatch({ type: "load.success", requestId, document })); if (draft) clearRecovery(draft); }
      showOpeningView(current.current.document);
      if (designEnabled && !memoryOnly) void writeDesignCanvasCopy(projectId, document).catch(() => undefined);
      return true;
    } catch (error) {
      if (project.current === projectId && readTicket.current === requestId) {
        readTicket.current = undefined;
        dispatch({ type: "load.error", requestId, error: error instanceof Error ? error.message : text("无法加载设计", "Could not load the design") });
      }
      return false;
    }
  }, [endpoint, projectId, text, clearRecovery, recoveryFailure, designEnabled, showOpeningView, memoryOnly]);
  // The header's refresh: save or settle local edits first, then read every file of the canvas again from disk.
  const seenReload = useRef<string>();
  useEffect(() => {
    const request = reloadRequest;
    if (!request || seenReload.current === request.requestId) return;
    seenReload.current = request.requestId;
    // Each refresh speaks for itself: an earlier one's notice would hide this one's error.
    setUi({ notice: undefined });
    void (async () => {
      const snapshot = current.current, view = currentUi.current;
      const step = designReloadStep({ opened: initialized.current, reading: readTicket.current !== undefined,
        editing: !!snapshot.gesture || !!view.editingNote || !!view.editingGroup || view.elementDragging,
        dirty: snapshot.dirty, conflict: snapshot.save.status === "conflict" || !!snapshot.conflicts?.length });
      if (step === "skip") return;
      // A canvas whose first read failed is opened again, as reloading the window would.
      if (step === "open") { await Promise.all([design.refresh(), load()]); return; }
      if (memoryOnly) { setUi({ notice: text("本页修改仅用于临时预览；重新打开会加载仓库最新版本。", "Edits here are temporary. Reopen the canvas to load the latest repository version.") }); return; }
      if (step === "wait") { setUi({ notice: text("请先完成当前编辑，再刷新。", "Finish the current edit, then refresh.") }); return; }
      if (step === "resolve") { await resolveConflict(); return; }
      if (step === "save" && (!await save() || current.current.dirty)) {
        setUi({ notice: text("修改还没保存，所以没有刷新。请检查保存状态后重试。", "Your edits are not saved yet, so the canvas was not refreshed. Check the save status and retry.") });
        return;
      }
      // Only a read that put the files on the canvas says so; a failed one leaves its own error showing.
      const [, read] = await Promise.all([design.refresh(), load()]);
      if (read) setUi({ notice: text("已载入磁盘上的最新版本。", "Loaded the latest version from disk.") });
    })();
  }, [reloadRequest?.requestId]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per request; reads refs
  useEffect(() => { if (inspectorRequest) setUi({ inspector: !currentUi.current.inspector }); }, [inspectorRequest?.requestId]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per request
  const reportInspector = useRef(onInspectorChange); reportInspector.current = onInspectorChange;
  useEffect(() => { reportInspector.current?.(ui.inspector); }, [ui.inspector]);
  // Export from the top bar: every design as a ZIP, or the shown page's artboards as one PDF, top to bottom.
  useEffect(() => {
    if (!exportRequest) return;
    if (exportRequest.kind === "project") { void exportProject(); return; }
    const manifest = current.current.document.manifest;
    const files = Object.keys(manifest.boards).filter(file => !manifest.boards[file].hidden && designObjectPage(manifest, manifest.boards[file]) === current.current.page);
    if (!files.length) { setUi({ notice: text("这一页没有可导出的画板。", "This page has no artboards to export.") }); return; }
    void exportManyPdf(files.sort((a, b) => manifest.boards[a].y - manifest.boards[b].y || manifest.boards[a].x - manifest.boards[b].x));
  }, [exportRequest?.requestId]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per request; reads refs
  const seenBoardFocus = useRef<string>();
  useEffect(() => { if (boardFocusRequest) void load(); }, [boardFocusRequest?.requestId, load]);
  useEffect(() => {
    const request = boardFocusRequest;
    if (!visible || !request || seenBoardFocus.current === request.requestId) return;
    const board = state.document.manifest.boards[request.file];
    if (!board || ui.size.width <= 0 || ui.size.height <= 0) return;
    seenBoardFocus.current = request.requestId;
    dispatch({ type: "page.set", page: designObjectPage(state.document.manifest, board) });
    dispatch({ type: "selection.set", selection: [`board:${request.file}`] });
    dispatch({ type: "camera.set", camera: fitDesignCamera(getDesignSelectionBounds(state.document.manifest, [`board:${request.file}`]), ui.size) });
    setUi({ inspector: false, element: undefined, menu: undefined, fullscreen: undefined, anchorRequest: undefined });
  }, [boardFocusRequest, visible, state.document, ui.size, dispatch]);
  const save = useCallback(async (): Promise<SparkDesignCanvasDocument | undefined> => {
    if (memoryOnly) { setUi({ notice: text("本页修改仅用于临时预览，不会保存。重新打开会加载仓库最新版本。", "Edits are temporary and will not be saved. Reopen to load the latest repository version.") }); return undefined; }
    if (hostedReadOnlyRef.current) return current.current.dirty ? undefined : current.current.document;
    if (saving.current && !await saving.current) return undefined;
    if (mediaRef.current && !await mediaRef.current.onFlush()) return undefined;
    const snapshot = current.current;
    const savedDraft = localDraft.current?.projectId === projectId && localDraft.current.document === snapshot.document ? localDraft.current : undefined;
    if (snapshot.localCopy || snapshot.load.status === "pending" || snapshot.load.queued) return undefined;
    if (!snapshot.dirty) return snapshot.document;
    if (snapshot.gesture || snapshot.save.status === "conflict") return undefined;
    const requestId = crypto.randomUUID(); saveTicket.current = requestId; dispatch({ type: "save.begin", requestId, document: snapshot.document });
    const operation = (async () => {
      try {
        const document = await jsonMutation<SparkDesignCanvasDocument>(endpoint, "PUT", { expectedRevision: snapshot.document.revision, manifest: snapshot.document.manifest, files: snapshot.document.files });
        if (project.current === projectId) flushSync(() => dispatch({ type: "save.success", requestId, revision: document.revision, document }));
        if (savedDraft) { if (localDraft.current?.token === savedDraft.token) localDraft.current = undefined; clearRecovery(savedDraft); }
        void writeDesignCanvasCopy(projectId, document).catch(() => undefined);
        return document;
      } catch (error) {
        const message = error instanceof Error ? error.message : text("未能保存设计，请重试。", "Could not save the design. Try again.");
        if (project.current !== projectId) return undefined;
        if (error instanceof SparkApiError && error.status === 409) {
          let remote: SparkDesignCanvasDocument | undefined;
          try { remote = await jsonRequest<SparkDesignCanvasDocument>(endpoint); } catch { /* Preserve the local document when the remote cannot be read. */ }
          if (remote && remote.revision === snapshot.document.revision) dispatch({ type: "save.error", requestId, error: message });
          else if (remote) {
            flushSync(() => {
              dispatch({ type: "save.conflict", requestId, error: message, remote });
              if (current.current.gesture || currentUi.current.editingNote || currentUi.current.editingGroup || currentUi.current.elementDragging) dispatch({ type: "load.queue" });
              else {
                dispatch({ type: "load.begin", requestId, background: true });
                dispatch({ type: "load.success", requestId, document: remote });
              }
            });
          } else dispatch({ type: "save.conflict", requestId, error: message });
        } else dispatch({ type: "save.error", requestId, error: message });
        return undefined;
      } finally { if (saveTicket.current === requestId) { saving.current = undefined; saveTicket.current = undefined; } }
    })();
    saving.current = operation;
    return operation;
  }, [endpoint, projectId, text, clearRecovery, memoryOnly]);
  useEffect(() => {
    if (!onRegisterSwitchGuard) return;
    onRegisterSwitchGuard(async () => {
      cameraUpdates.flush();
      if (saving.current) await saving.current;
      if (comment.pending || comment.text.trim()) throw new Error(text("请先发送或关闭当前画布评论，再切换项目。", "Send or close the current canvas comment before switching projects."));
      const snapshot = current.current;
      if (snapshot.gesture) throw new Error(text("请先完成当前编辑，再切换项目。", "Finish the current edit before switching projects."));
      if (memoryOnly) return;
      const draft = localDraft.current;
      if (snapshot.dirty) {
        if (!draft || draft.projectId !== projectId) throw new Error(text("草稿仍在准备中，请稍后重试。", "Your draft is still preparing. Try again shortly."));
        // Switching may unmount this editor; wait for durable recovery instead
        // of relying on an asynchronous cleanup or saving into another project.
        await writeDesignEditorDraft(draft);
      }
      try {
        sessionStorage.setItem(`spark:design-code-drafts:${projectId}`, JSON.stringify(codeDraftsRef.current));
        sessionStorage.setItem(viewKey, JSON.stringify({ page: snapshot.page, camera: cameraUpdates.read(snapshot.camera) }));
      } catch {
        if (Object.keys(codeDraftsRef.current).length) throw new Error(text("无法保留代码草稿，请先应用或下载草稿再切换。", "Could not preserve code drafts. Apply or download them before switching."));
      }
    });
    return () => onRegisterSwitchGuard(undefined);
  }, [onRegisterSwitchGuard, projectId, cameraUpdates, viewKey, text, comment.pending, comment.text, memoryOnly]);
  useEffect(() => {
    if (!onRegisterSaveGuard) return;
    onRegisterSaveGuard(async () => {
      if (current.current.gesture || currentUi.current.editingNote || currentUi.current.editingGroup || currentUi.current.elementDragging || Object.keys(codeDraftsRef.current).length || current.current.save.status === "conflict") throw new Error(text("请先完成当前编辑、应用代码草稿并解决保存冲突。", "Finish editing, apply code drafts and resolve save conflicts first."));
      const document = await save();
      if (!document || current.current.dirty) throw new Error(text("设计尚未保存到云端，请检查保存状态后重试。", "The design has not been saved to the cloud. Check its save status and retry."));
    });
    return () => onRegisterSaveGuard(undefined);
  }, [onRegisterSaveGuard, save, text]);
  useEffect(() => { window.clearTimeout(wheelSettling.current); cameraUpdates.cancel(); exportAbort.current?.abort(); exportAbort.current = undefined; initialized.current = false; openingViewShown.current = false; readTicket.current = undefined; draftOwner.current = undefined; recoveryAvailable.current = false; observedRevision.current = undefined; saving.current = undefined; saveTicket.current = undefined; editedProposal.current = undefined; cancelElementResize(); setComment({selection:undefined,context:undefined,text:"",pending:false,error:undefined}); setReviewConflict(false); frames.current.clear(); cameras.current.clear(); dispatch({ type: "document.replace", document: createDesignEditorState().document }); setUi(initialUi); setPlacementTarget(undefined);dragAsset.current=undefined;setActiveMediaDrag(undefined);setConnection(undefined);selectConnection(undefined); acknowledgedMedia.current=0; dispatch({type:"media.sync",media:normalizedMedia}); void load(); }, [projectId, media?.canvasId, designEnabled]);
  useEffect(() => { mountedEditor.current = true; return () => { mountedEditor.current = false; }; }, []);
  useEffect(() => () => { const draft = localDraft.current; if (draft?.projectId === projectId) persistRecovery(draft); }, [projectId, persistRecovery]);
  useEffect(() => {
    const draft = localDraft.current;
    if (draftOwner.current !== projectId || !draft || draft.projectId !== projectId) return;
    if (state.dirty) { if (!state.gesture) persistRecovery(draft); }
    else { localDraft.current = undefined; clearRecovery(draft); }
  }, [projectId, state.document, state.baseline, state.conflicts, state.dirty, state.gesture, persistRecovery, clearRecovery]);
  useEffect(() => { if (workspace.state.gateway.phase === "online" && current.current.load.status === "error") void load(); }, [workspace.state.gateway.phase, load]);
  useEffect(() => {
    const revision = design.projection?.canvas?.revision;
    if (!designProjectionNeedsRead({ projectionRevision: revision, documentRevision: state.document.revision,
      observedRevision: observedRevision.current, initialized: initialized.current,
      loading: state.load.status === "pending", saving: state.save.status === "pending" })) return;
    observedRevision.current = revision;
    void load();
  }, [design.projection?.canvas?.revision, state.document.revision, state.load.status, state.save.status, load]);
  useEffect(() => {
    if (state.load.queued && state.load.status !== "pending" && state.save.status !== "pending" && !state.gesture && !ui.editingNote && !ui.editingGroup && !ui.elementDragging) void load();
  }, [state.load.queued, state.load.status, state.save.status, state.gesture, ui.editingNote, ui.editingGroup, ui.elementDragging, load]);
  useEffect(() => { if (state.dirty && !state.gesture && design.projection?.session.proposal?.id) editedProposal.current = design.projection.session.proposal.id; }, [state.epoch, state.dirty, state.gesture]);
  useEffect(() => { if (memoryOnly || interactionsBlocked || state.conflicts?.length || !designEditorCanSave({ dirty: state.dirty, editing: !!state.gesture || !!ui.editingNote || !!ui.editingGroup || ui.elementDragging, saveStatus: state.save.status, loadStatus: state.load.status, refreshQueued: state.load.queued })) return; const timeout = window.setTimeout(() => void save(), 800); return () => window.clearTimeout(timeout); }, [state.epoch, state.dirty, state.gesture, state.save.status, state.load.status, save, interactionsBlocked, state.load.queued, state.conflicts, ui.editingNote, ui.editingGroup, ui.elementDragging, memoryOnly]);
  useEffect(() => { if (memoryOnly) { dispatchCode({ type: "restore", drafts: {} }); return; } try { dispatchCode({ type: "restore", drafts: JSON.parse(readSparkStorage(sessionStorage, `spark:design-code-drafts:${projectId}`) ?? "{}") }); } catch { dispatchCode({ type: "restore", drafts: {} }); } }, [projectId, memoryOnly]);
  useEffect(() => { if (memoryOnly) return; try { sessionStorage.setItem(`spark:design-code-drafts:${projectId}`, JSON.stringify(codeDrafts)); } catch { /* Drafts remain in memory and can be downloaded. */ } }, [codeDrafts, memoryOnly]);
  useEffect(() => () => { exportAbort.current?.abort(); }, []);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      try { if (initialized.current) sessionStorage.setItem(viewKey, JSON.stringify({ page: current.current.page, camera: cameraUpdates.read(current.current.camera) })); } catch { /* Session storage is optional. */ }
      if (!memoryOnly && (current.current.dirty || Object.keys(codeDraftsRef.current).length)) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [viewKey, cameraUpdates, memoryOnly]);
  useEffect(() => { if (!initialized.current || ui.dragging || wheelMoving) return; const timeout = window.setTimeout(() => { try { sessionStorage.setItem(viewKey, JSON.stringify({ page: state.page, camera: state.camera })); } catch { /* Private browsing may disable storage. */ } }, 180); return () => window.clearTimeout(timeout); }, [viewKey, state.page, state.camera, ui.dragging, wheelMoving]);
  useEffect(() => { const element = stage.current, bar = toolbarRow.current; if (!element) return; const measure = () => { const top = bar?.offsetHeight ?? 0; root.current?.style.setProperty("--spark-dc-bar", `${top}px`); setUi({ size: { width: element.clientWidth, height: element.clientHeight, top } }); }; const observer = new ResizeObserver(measure); observer.observe(element); if (bar) observer.observe(bar); measure(); return () => observer.disconnect(); }, []);
  useEffect(() => { if (ui.menu) { if (document.activeElement instanceof HTMLElement) menuTrigger.current = document.activeElement; } else if (menuTrigger.current) { const trigger = menuTrigger.current; menuTrigger.current = undefined; if (trigger.isConnected) trigger.focus({ preventScroll: true }); } }, [ui.menu?.kind]);
  useEffect(() => { const blur = () => { window.clearTimeout(wheelSettling.current); setWheelMoving(false); cameraUpdates.flush(); setReferenceDropTarget(undefined);setConnection(undefined);cancelElementResize(); pointers.current.clear(); pinch.current = undefined; if (gesture.current) dispatch({ type: "gesture.cancel" }); gesture.current = undefined; dispatch({ type: "space.set", held: false }); setUi({ dragging: false, marquee: undefined, createBounds: undefined, snapGuides: [] }); }; window.addEventListener("blur", blur); return () => window.removeEventListener("blur", blur); }, []);

  const select = useCallback((selection: string[], nodeId?: string, tab: DesignInspectorTab = "properties") => {
    selectConnection(undefined);
    for (const frame of frames.current.values()) frame.window.postMessage({type:"spark:design-command",channel:frame.channel,boardId:frame.boardId,command:"clear-selection"},"*");
    dispatch({ type: "selection.set", selection }); setUi({ element: undefined, editingNote: undefined, tab });
    const boardId=selection.find(id=>id.startsWith("board:"))?.slice(6);if(boardId)setPlacementTarget({boardId,nodeId});
    if (nodeId && selection[0]?.startsWith("board:")) { const id = selection[0].slice(6); const frame = frames.current.get(id); frame?.window.postMessage({ type: "spark:design-command", channel: frame.channel, boardId: id, command: "select", nodeId }, "*"); }
  }, []);
  const selectElement = useCallback((element: DesignElementSelection) => {
    try { const source = current.current.document.files[element.boardId]; if (source) { const node = getDesignElement(source, element.nodeId); if (node) element = {...element, authoredStyles:node.styles, attributes:node.attributes, textEditable:node.textEditable && element.textEditable !== false, editable:node.editable && element.editable !== false}; } } catch { /* Keep rendering metadata while an Agent is writing the source. */ }
    dispatch({ type: "selection.set", selection: [`board:${element.boardId}`] }); setUi({ element, editingNote: undefined, tab:currentUi.current.tab === "outline" ? "outline" : "properties" }); setPlacementTarget({boardId:element.boardId,nodeId:element.nodeId});
  }, []);
  const patchElement = useCallback((patch: { styles?: Record<string, string | null>; text?: string; attributes?: Record<string, string | null> }) => {
    const element = currentUi.current.element; if (!element) return;
    try {
      const source = current.current.document.files[element.boardId]; if (source === undefined) return;
      const updated = updateDesignElement(source, element.nodeId, patch);
      dispatch({ type: "document.edit", files: { [element.boardId]: updated }, label: text("编辑元素", "Edit element"), mergeKey: `element:${element.boardId}:${element.nodeId}:${Object.keys(patch.styles ?? {}).join(",")}:${patch.text === undefined ? "" : "text"}` });
      setUi({ element: { ...element, authoredStyles: Object.fromEntries(Object.entries({ ...element.authoredStyles, ...patch.styles }).filter((entry): entry is [string,string] => typeof entry[1] === "string" && entry[1] !== "")), ...(patch.attributes ? {attributes: Object.fromEntries(Object.entries({...element.attributes,...patch.attributes}).filter((entry): entry is [string,string] => typeof entry[1] === "string"))} : {}), ...(patch.text === undefined ? {} : { text: patch.text }), styles: { ...element.styles, ...Object.fromEntries(Object.entries(patch.styles ?? {}).map(([name, value]) => [name, value ?? ""])) } } });
    } catch (error) { setUi({ notice: error instanceof Error ? error.message : text("无法编辑这个元素", "Could not edit this element") }); }
  }, [text]);
  const onElementMove = useCallback((boardId: string, move: DesignElementMove) => {
    try {
      const source = current.current.document.files[boardId]; if (source === undefined) return;
      const updated = move.targetId && move.position ? moveDesignElement(source, move.nodeId, move.targetId, move.position) : move.styles ? updateDesignElement(source, move.nodeId, {styles:move.styles}) : source;
      if (updated !== source) dispatch({type:"document.edit", files:{[boardId]:updated},label:text("移动元素","Move element")});
      setUi({elementDragging:false});
    } catch (error) { setUi({elementDragging:false,notice:error instanceof Error?error.message:String(error)}); }
  }, [text]);
  const onElementGesture = useCallback((active:boolean) => setUi({elementDragging:active}), []);
  const onText = useCallback((boardId: string, nodeId: string, value: string) => { try { const source = current.current.document.files[boardId]; if (source === undefined) return; dispatch({ type: "document.edit", files: { [boardId]: updateDesignElement(source, nodeId, { text: value }) }, label: text("修改文字", "Edit text") }); if (currentUi.current.element?.boardId === boardId && currentUi.current.element.nodeId === nodeId) setUi({ element: { ...currentUi.current.element, text: value } }); } catch (error) { setUi({ notice: error instanceof Error ? error.message : String(error) }); } }, [text]);
  const registerFrame = useCallback((id: string, handle: DesignFrameHandle | undefined) => { if (handle) { frames.current.set(id, handle); const selected = currentUi.current.element; if (selected?.boardId === id) handle.window.postMessage({ type: "spark:design-command", channel: handle.channel, boardId: id, command: "select", nodeId: selected.nodeId }, "*"); } else frames.current.delete(id); }, []);
  const canvasKey = useCallback((key: "space" | "escape" | "zoom-in" | "zoom-out" | "fit", held?: boolean) => {
    if (key === "space") dispatch({ type: "space.set", held: !!held });
    else if (key === "escape") { setUi({ menu: undefined, element: undefined, fullscreen: undefined, anchorRequest: undefined, editingNote: undefined }); dispatch({ type: "tool.set", tool: "select" }); }
    else { const active = current.current, camera = cameraUpdates.read(active.camera), size = currentUi.current.size; dispatch({ type: "camera.set", camera: key === "fit" ? fitDesignCamera(sceneBounds(active, pageKeys(active)), size) : zoomDesignCamera(camera, camera.scale * (key === "zoom-in" ? 1.25 : .8), { x: size.width / 2, y: size.height / 2 }) }); }
  }, []);
  /** "Fit to content": ask a frame for its size, one request at a time per token, and give up if it never answers. */
  const measureRequests = useRef(new Map<string, (measurement: DesignFrameMeasurement) => void>()), fitting = useRef(false);
  function answerMeasure(_file: string, measurement: DesignFrameMeasurement) { measureRequests.current.get(measurement.token)?.(measurement); }
  function measureFrame(file: string): Promise<DesignFrameMeasure | undefined> {
    const frame = frames.current.get(file);
    if (!frame) return Promise.resolve(undefined);
    return new Promise(resolve => {
      const token = `${suffix()}${suffix()}`, finish = (measurement?: DesignFrameMeasurement) => { window.clearTimeout(timeout); measureRequests.current.delete(token); resolve(measurement && { height: measurement.height, settled: measurement.settled, ...(measurement.content === undefined ? {} : { content: measurement.content }) }); };
      const timeout = window.setTimeout(finish, 6000);
      measureRequests.current.set(token, finish);
      frame.window.postMessage({ type: "spark:design-command", channel: frame.channel, boardId: frame.boardId, command: "measure", token }, "*");
    });
  }
  async function fitToContent(files: string[]) {
    if (fitting.current) return;
    fitting.current = true; setUi({ menu: undefined, notice: text("正在测量画板…", "Measuring artboards…") });
    const mergeKey = `fit:${suffix()}`, results: { title: string; outcome: DesignFitOutcome }[] = [];
    const layout = () => new Promise(resolve => window.setTimeout(resolve, 60));
    try {
      for (const file of files) {
        const board = current.current.document.manifest.boards[file];
        if (!board) continue;
        const title = board.title ?? file.replace(/\.dc\.html$/, ""), eligibility = designFitEligibility(board);
        if (eligibility !== "ok") { results.push({ title, outcome: { kind: eligibility } }); continue; }
        const measured = await measureFrame(file);
        if (!measured) { results.push({ title, outcome: { kind: "unmeasured" } }); continue; }
        const step = designFitStep(board, measured);
        if (step.kind !== "grow" && step.kind !== "shrink") { results.push({ title, outcome: { kind: step.kind } }); continue; }
        dispatch({ type: "board.patch", file, patch: { h: step.height }, mergeKey });
        let height = step.height;
        if (step.kind === "shrink") {
          // A page may need more room than its painted content (a fixed-height container, a minimum height): measure again at the new size.
          await layout();
          const again = await measureFrame(file);
          if (again) height = designFitSettle(step.height, again);
          if (height >= Math.round(board.h) - 4) { dispatch({ type: "board.patch", file, patch: { h: board.h }, mergeKey }); results.push({ title, outcome: { kind: "fits" } }); continue; }
          if (height !== step.height) dispatch({ type: "board.patch", file, patch: { h: height }, mergeKey });
        }
        results.push({ title, outcome: { kind: step.kind === "grow" ? "grown" : "shrunk", height } });
      }
    } finally { fitting.current = false; }
    setUi({ notice: text(...designFitSummary(results)) });
  }
  /** Bring a find match into view: its page, selected, and centred (or fitted if it is bigger than the view). */
  function revealFind(match: DesignFindMatch) {
    const active = current.current, object = match.kind === "note" ? active.document.manifest.notes[match.id] : active.document.manifest.boards[match.id];
    if (!object) return;
    const layout = match.kind === "note" ? active.noteLayouts?.[match.id] : undefined, size = currentUi.current.size, scale = active.camera.scale;
    const bounds = { x: object.x, y: object.y, w: layout?.w ?? object.w, h: layout?.h ?? object.h ?? 160 };
    dispatch({ type: "page.set", page: match.page });
    dispatch({ type: "selection.set", selection: [match.kind === "note" ? `note:${match.id}` : `board:${match.id}`] });
    dispatch({ type: "camera.set", camera: bounds.w * scale <= size.width - 96 && bounds.h * scale <= size.height - 160 ? { x: size.width / 2 - (bounds.x + bounds.w / 2) * scale, y: size.height / 2 - (bounds.y + bounds.h / 2) * scale, scale } : fitDesignCamera(bounds, size) });
    setUi({ menu: undefined, element: undefined });
  }
  function revealBoard(file: string) { const manifest = current.current.document.manifest; if (!manifest.boards[file]) return; dispatch({ type: "selection.set", selection: [`board:${file}`] }); dispatch({ type: "camera.set", camera: fitDesignCamera(getDesignSelectionBounds(manifest, [`board:${file}`]), currentUi.current.size) }); setUi({ menu: undefined }); }
  function fit(selectionOnly = false) { const active = current.current; dispatch({ type: "camera.set", camera: fitDesignCamera(sceneBounds(active, selectionOnly && active.selection.length ? active.selection : pageKeys(active)), currentUi.current.size) }); setUi({ menu: undefined }); }
  function zoom(scale: number, point = { x: ui.size.width / 2, y: ui.size.height / 2 }) { dispatch({ type: "camera.set", camera: zoomDesignCamera(cameraUpdates.read(current.current.camera), scale, point) }); }
  function changePage(id: string) { cameraUpdates.flush(); cameras.current.set(state.page, current.current.camera); dispatch({ type: "page.set", page: id }); const camera = cameras.current.get(id); const next = { ...current.current, page: id }; dispatch({ type: "camera.set", camera: camera ?? fitDesignCamera(sceneBounds(next, pageKeys(next)), ui.size) }); setUi({ menu: undefined, element: undefined, fullscreen: undefined, anchorRequest: undefined }); }
  function showContext(x: number, y: number, boardId?: string) { const bounds = root.current?.getBoundingClientRect(); setUi({ menu: { kind: boardId ? "board" : "context", x: Math.min(x - (bounds?.left ?? 0), (bounds?.width ?? 900) - 240), y: Math.min(y - (bounds?.top ?? 0), (bounds?.height ?? 700) - 340), boardId } }); if (boardId && !current.current.selection.includes(`board:${boardId}`)) select([`board:${boardId}`]); }
  function layerAction(file: string, nodeId: string, action: "up" | "down" | "hide") {
    try {
      const source = current.current.document.files[file]; if (source === undefined) return;
      let siblings: ReturnType<typeof getDesignLayers> | undefined;
      const visit = (nodes: ReturnType<typeof getDesignLayers>) => { if (nodes.some((node) => node.id === nodeId)) siblings = nodes; else nodes.forEach((node) => visit(node.children)); };
      visit(getDesignLayers(source)); if (!siblings) return;
      const list: ReturnType<typeof getDesignLayers> = siblings; const index = list.findIndex((node) => node.id === nodeId), node = list[index];
      let updated: string;
      if (action === "hide") updated = updateDesignElement(source, nodeId, { styles: { display: node.hidden ? null : "none" }, ...(node.hidden ? { attributes: { hidden: null } } : {}) });
      else { const target = list[index + (action === "up" ? -1 : 1)]; if (!target) return; updated = moveDesignElement(source, nodeId, target.id, action === "up" ? "before" : "after"); }
      dispatch({ type: "document.edit", files: { [file]: updated }, label: text("调整图层", "Adjust layer") });
    } catch (error) { setUi({ notice: error instanceof Error ? error.message : String(error) }); }
  }
  function renameObject(id: string) { const object = sceneObject(current.current, id); if (object) setUi({ dialog: { kind: "object-rename", id, value: String(id.startsWith("board:") ? object.title ?? id.slice(6) : "text" in object ? object.text ?? "" : object.title ?? "") }, menu: undefined }); }
  const navigate = useCallback((from: string, target: string) => {
    try { const url = new URL(target); if (url.protocol === "https:" || url.protocol === "http:") { window.open(url.href, "_blank", "noopener,noreferrer"); return; } } catch { /* A relative path is a prototype link. */ }
    const document = current.current.document;
    const path = target.split("#", 1)[0];
    const destination = resolveDesignNavigation(document.manifest.boards[path] ? "" : from, target);
    const file = destination?.file;
    if (!file || !document.manifest.boards[file]) { setUi({ notice: text("找不到链接对应的画板。", "The linked artboard is not available.") }); return; }
    const board = document.manifest.boards[file]; dispatch({ type: "page.set", page: designObjectPage(document.manifest, board) });
    dispatch({ type: "selection.set", selection: [`board:${file}`] });
    const fragment = destination?.fragment;
    const anchorRequest = fragment === undefined ? undefined : { file, fragment };
    if (currentUi.current.fullscreen) setUi({ fullscreen: file, element: undefined, anchorRequest });
    else {
      setUi({ loaded: [...new Set([...currentUi.current.loaded, file])], element: undefined, anchorRequest });
      setPlaying((playing) => [...new Set([...playing.filter((id) => id !== from), file])]);
      const camera = fragment === undefined ? fitDesignCamera(getDesignSelectionBounds(document.manifest, [`board:${file}`]), currentUi.current.size) : designAnchorCamera(board, { x: 0, y: 0, w: board.w, h: 0 }, currentUi.current.size, cameraUpdates.read(current.current.camera));
      cameraUpdates.cancel();
      if (camera) dispatch({ type: "camera.set", camera });
    }
  }, [text]);
  const revealAnchor = useCallback((id: string, fragment: string, rect?: DesignFrameRect, error?: string) => {
    const active = current.current, view = currentUi.current, board = active.document.manifest.boards[id];
    if (!board || view.anchorRequest && (view.anchorRequest.file !== id || view.anchorRequest.fragment !== fragment)) return;
    if (view.anchorRequest) setUi({ anchorRequest: undefined });
    if (error) { setUi({ notice: text("找不到链接对应的页面段落。", "The linked section is not available.") }); return; }
    if (!rect) return;
    if (view.fullscreen || designObjectPage(active.document.manifest, board) !== active.page) return;
    const camera = designAnchorCamera(board, rect, view.size, cameraUpdates.read(active.camera));
    cameraUpdates.cancel();
    if (camera) dispatch({ type: "camera.set", camera });
  }, [text]);
  const [playing, setPlaying] = useReducer((state: string[], action: string[] | ((previous: string[]) => string[])) => typeof action === "function" ? action(state) : action, []);
  function play(id: string, fullscreen = false) { setUi({ menu: undefined, element: undefined, loaded: [...new Set([...ui.loaded, id])], ...(fullscreen ? { fullscreen: id } : {}) }); if (!fullscreen) setPlaying((active) => active.includes(id) ? active.filter((file) => file !== id) : [...active, id]); }
  function remove() {
    if(selectedConnection){const edge=referenceEdges.find(edge=>edge.id===selectedConnection);if(edge?.editable)media?.onDisconnect(edge.assetId,edge.to.id.slice(6));selectConnection(undefined);return;}
    const element = currentUi.current.element;
    if (element) { try { dispatch({ type: "document.edit", files: { [element.boardId]: removeDesignElement(current.current.document.files[element.boardId] ?? "", element.nodeId) }, label: text("删除元素", "Delete element") }); setUi({ element: undefined, menu: undefined }); } catch (error) { setUi({ notice: String(error) }); } }
    else { dispatch({ type: "selection.delete" }); setUi({ menu: undefined }); }
  }
  /** Notes and shapes past the canvas limit are refused with a message. */
  function noteRoom(document: SparkDesignCanvasDocument, selection: string[]): boolean {
    const notes = selection.filter((id) => id.startsWith("note:") && Object.prototype.hasOwnProperty.call(document.manifest.notes, id.slice(5))).length;
    if (notes <= designNoteCapacity(current.current.document.manifest)) return true;
    noteLimitNotice();
    return false;
  }
  function noteLimitNotice() { setUi({ notice: text(`这张画布已达到 ${DESIGN_CANVAS_MAX_NOTES} 个便签和图形的上限。`, `This canvas is at its limit for notes and shapes (${DESIGN_CANVAS_MAX_NOTES}).`) }); }
  function duplicate() {
    const element = currentUi.current.element;
    if (element) { try { dispatch({ type: "document.edit", files: { [element.boardId]: duplicateDesignElement(current.current.document.files[element.boardId] ?? "", element.nodeId) }, label: text("复制元素", "Duplicate element") }); } catch (error) { setUi({ notice: String(error) }); } }
    else if (noteRoom(current.current.document, current.current.selection)) dispatch({ type: "selection.duplicate", suffix: suffix() });
    setUi({ menu: undefined });
  }
  async function copy() {
    if (copying.current) return;
    copying.current = true;
    setUi({menu:undefined,notice:text("正在复制…","Copying…")});
    try {
      const element=currentUi.current.element;
      const copied=element?{markup:copyDesignElement(current.current.document.files[element.boardId]??"",element.nodeId),boardId:element.boardId,nodeId:element.nodeId}:{document:current.current.document,selection:[...current.current.selection],media:current.current.media};
      clipboardText.current=undefined;
      clipboardText.current=await copyDesignClipboardSelection(copied,selection=>{clipboard.current=selection;},navigator.clipboard);
      setUi({menu:undefined,notice:clipboardText.current?text("已复制所选对象","Selection copied"):text("已复制，可通过画布菜单粘贴。","Copied. Use the canvas menu to paste.")});
    } catch(error){setUi({notice:error instanceof Error?error.message:text("无法复制所选对象。","Could not copy the selection.")});}
    finally { copying.current = false; }
  }
  async function pasteClipboard() {
    if(!clipboard.current)return;
    setUi({menu:undefined,notice:text("正在粘贴…","Pasting…")});
    if ((await readDesignClipboardMenuIntent(navigator.clipboard,clipboardText.current)).kind === "selection") { setUi({notice:undefined}); paste(); }
    else setUi({notice:text("请使用 ⌘/Ctrl V 粘贴当前剪贴板内容。","Use ⌘/Ctrl V to paste the current clipboard content.")});
  }
  function paste() {
    const copied=clipboard.current;if(!copied)return;
    try {
      if("markup" in copied){
        const element=currentUi.current.element, document=current.current.document;
        const file=element?.boardId??current.current.selection.find(id=>id.startsWith("board:"))?.slice(6)??copied.boardId;
        const source=document.files[file];if(source===undefined)throw new Error(text("请选择一个画板以粘贴元素。","Select an artboard to paste the element."));
        let target=element?.nodeId;
        if(!target && file===copied.boardId && getDesignElement(source,copied.nodeId))target=copied.nodeId;
        if(!target){const roots=getDesignLayers(source);if(roots.length===1 && roots[0].editable && !["img","input","br","x-import","dc-import"].includes(roots[0].tagName))target=roots[0].id;}
        const position=target && (element || target===copied.nodeId)?"after":"inside";
        dispatch({type:"document.edit",files:{[file]:pasteDesignElement(source,copied.markup,target,position)},label:text("粘贴元素","Paste element")});
      }else if(noteRoom(copied.document,copied.selection))dispatch({type:"selection.paste",...copied,suffix:suffix()});
      setUi({menu:undefined,element:undefined});
    } catch(error){setUi({notice:error instanceof Error?error.message:String(error)});}
  }
  function selectedContext(): PreviewSelection | undefined {
    const element = currentUi.current.element, selected = current.current.selection[0], doc = current.current.document;
    if (!selected) return;
    const mediaObject=current.current.media[selected];
    if(mediaObject){const data=mediaRef.current?.media.find(item=>`media:${item.source.id}`===selected),asset=data?.asset??data?.outputAsset;return {id:`media-${suffix()}`,tag:"media",text:[mediaObject.title,asset?.title,asset?.id,data?.operation?.id].filter(Boolean).join(" · "),path:`canvas:${mediaRef.current?.canvasId}`,node:selected,nodetype:mediaObject.kind};}
    const noteId = selected.startsWith("note:") ? selected.slice(5) : undefined, note = noteId ? doc.manifest.notes[noteId] : undefined;
    const file = element?.boardId ?? (selected.startsWith("board:") ? selected.slice(6) : undefined), board = file ? doc.manifest.boards[file] : undefined;
    const page = doc.manifest.pages.find(item => item.id === (note?.page ?? board?.page ?? doc.manifest.pages[0]?.id));
    return {id:`design-${suffix()}`, tag:element?.tagName ?? "canvas-node", text:[page?.name, board?.title, note?.text ?? element?.text ?? file].filter(Boolean).join(" · "), path:file ? `/design/${file}` : "/design/canvas.json", document:file ? `design/${file}` : "design/canvas.json", ...(file ? {screen:file} : {}), ...(element ? {fragment:element.nodeId} : noteId ? {node:noteId,fragment:noteId} : {}), nodetype:note ? `design-${note.type ?? "note"}` : element ? "design-element" : "design-artboard", environment:design.projection?.environmentId};
  }
  function askAgent() {
    const selection = selectedContext();
    if (!selection) return;
    let context = "";
    if (selection.screen && selection.fragment && currentUi.current.element) {
      try { context = getDesignElementContext(current.current.document.files[selection.screen] ?? "", selection.fragment); }
      catch { context = "Selection comes from the current preview; verify the latest source before editing."; }
    }
    setComment({selection,context,text:"",pending:false,error:undefined}); setUi({menu:undefined});
  }
  async function submitComment(send: boolean, mode = requestAgentMode) {
    if (!comment.selection || comment.pending) return;
    setComment({pending:true,error:undefined});
    const originProject=projectId, originSession=sessionId;
    const snapshot = current.current;
    const draftNotice = snapshot.dirty || snapshot.save.status === "conflict" || Object.keys(codeDraftsRef.current).length
      ? "This selection is a local preview snapshot with unsaved edits or an external update. Read the latest file, compare this snapshot and preserve local edits before modifying it. Asking does not save or resolve the design." : "";
    try {
      if (send && onRequestAgent) {
        const prompt = [formatPreviewSelections([comment.selection]), comment.context, draftNotice, comment.text.trim()].filter(Boolean).join("\n\n");
        const result = await onRequestAgent(prompt, mode);
        if(!mountedEditor.current || project.current!==originProject || conversation.current!==originSession)return;
        const messages = {
          copied: ["已复制，可粘贴到 Codex", "Copied. Paste it into Codex"],
          opened: ["已带入当前 Codex 对话，请在输入框点击发送", "Added to the current Codex composer. Click Send there"],
          sent: ["修改要求已发送到当前对话", "Request sent to the conversation"],
          queued: ["修改要求已加入对话队列", "Request queued in the conversation"],
        } as const;
        setUi({notice:text(messages[result][0], messages[result][1])});
      } else if (onPreviewSelectionAction) {
        onPreviewSelectionAction({type:"add",selection:{...comment.selection,text:[comment.selection.text,comment.context,comment.text.trim()].filter(Boolean).join("\n\n")}});
        setUi({notice:text("已将选择添加到对话","Selection added to conversation")});
      }
      setComment({selection:undefined,pending:false});
    } catch(error) {setComment({pending:false,error:error instanceof Error ? error.message : String(error)});}
  }

  /** Move a board's unsaved tweak values into its file's data-props defaults, dropping the canvas.json copies. */
  function tweakedDocument(file: string, source: string, save: boolean): { files?: Record<string, string>; manifest: SparkDesignCanvasManifest } | undefined {
    const document = current.current.document, board = document.manifest.boards[file];
    if (!board) return undefined;
    const saved = save ? writeDesignTweakDefaults(source, unsavedDesignTweaks(source, board.props, tweakValuesRef.current[file])) : source;
    if (saved === undefined) return undefined;
    const { props: legacy, ...rest } = board, remaining = remainingDesignBoardProps(source, legacy);
    const manifest = legacy === undefined || remaining === legacy ? document.manifest : { ...document.manifest, boards: { ...document.manifest.boards, [file]: remaining ? { ...rest, props: remaining } : rest } };
    return { ...(saved === source ? {} : { files: { [file]: saved } }), manifest };
  }
  function saveTweakDefaults(file: string) {
    const source = current.current.document.files[file];
    if (source === undefined) return;
    if (codeDraftsRef.current[file]) { setUi({ notice: text("这个画板有未应用的代码草稿。请先应用或放弃草稿，再保存默认值。", "This artboard has an unapplied code draft. Apply or discard it before saving defaults.") }); return; }
    const edit = tweakedDocument(file, source, true);
    if (!edit) { setUi({ notice: text("这个画板没有可写入默认值的调节项。", "This artboard has no tweaks to save as defaults.") }); return; }
    dispatch({ type: "document.edit", ...edit, label: text("保存调节默认值", "Save tweak defaults") });
    setTweakValues({ file });
  }
  function resetTweaks(file: string) {
    setTweakValues({ file });
    const edit = tweakedDocument(file, current.current.document.files[file] ?? "", false);
    if (edit && edit.manifest !== current.current.document.manifest) dispatch({ type: "document.edit", manifest: edit.manifest, label: text("还原调节", "Reset tweaks") });
  }
  async function exportBoard(file: string, format: "png" | "jpeg" | "pdf" | "html", scale = 1) {
    const document = current.current.document, board = document.manifest.boards[file]; if (!board || exportAbort.current || ui.exporting) return;
    const controller = new AbortController(); exportAbort.current = controller;
    setUi({ exporting: format, menu: undefined, notice: undefined });
    try {
      const files = designExportFiles(document.files, file, format === "html"), channel = crypto.randomUUID(), editToken = crypto.randomUUID();
      const options = { apiBase: SPARK_API, signal: controller.signal, fetch: (url: string, init: RequestInit) => canvasFetch(url, init, { timeoutMs: 60000 }) };
      const render = (embeddedMedia: Record<string, string>, embeddedAssets?: Record<string, string>) => createDesignFrameHtml(document.files[file] ?? "", { channel, editToken, boardId: file, editing: false, standalone: true, previewTheme, embeddedMedia, ...(embeddedAssets ? { embeddedAssets } : { assetBaseUrl: DESIGN_EXPORT_ASSET_BASE }), files, vendorScripts: designVendorScripts, designSystemCss: designTokenCss(readDesignTokenSystems(document, previewTheme ?? boardTheme(document, file))), props: boardProps(document, file), background: board.background });
      if (format === "html") { const embeds = await prepareDesignExportEmbeds(projectId, files, options); downloadDesignFile(file.replace(/\.dc\.html$/, ".html"), render(embeds.media, embeds.assets), "text/html;charset=utf-8"); }
      else {
        const request = await prepareDesignExportRequest(projectId, files, embeddedMedia => ({ html: render(embeddedMedia), format, width: Math.ceil(board.w), height: Math.ceil(board.h), scale, ...(board.print === "flow" ? { print: "flow", paper: board.paper === "letter" ? "letter" : "a4" } : {}) }), options);
        const result = await jsonMutation<{ dataUrl: string }>(`/api/projects/${encodeURIComponent(projectId)}/design/export`, "POST", request, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]) });
        controller.signal.throwIfAborted();
        await downloadDesignDataUrl(`${(board.title ?? file).replace(/[^\p{L}\p{N}_. -]/gu, "_")}.${format === "jpeg" ? "jpg" : format}`, result.dataUrl);
      }
      if (!controller.signal.aborted && project.current === projectId) setUi({ notice: text("导出完成", "Export complete") });
    } catch (error) { if (!controller.signal.aborted && project.current === projectId) setUi({ notice: error instanceof Error ? error.message : text("导出失败，请重试", "Export failed. Try again") }); }
    finally { if (exportAbort.current === controller) { exportAbort.current = undefined; if (project.current === projectId) setUi({ exporting: undefined }); } }
  }
  async function exportManyPdf(files: string[]) {
    if (!files.length || exportAbort.current || currentUi.current.exporting) return;
    const document = current.current.document, controller = new AbortController(); exportAbort.current = controller;
    setUi({ exporting: "PDF", menu: undefined, notice: undefined });
    try {
      const combined = await createDesignPdfExport({ signal: controller.signal });
      for (let index = 0; index < files.length; index++) {
        if (controller.signal.aborted || project.current !== projectId) return;
        const file = files[index], board = document.manifest.boards[file]; if (!board) continue;
        setUi({ exporting: `PDF ${index + 1}/${files.length}` });
        const scopedFiles = designExportFiles(document.files, file), channel = crypto.randomUUID(), editToken = crypto.randomUUID();
        const request = await prepareDesignExportRequest(projectId, scopedFiles, embeddedMedia => ({ html: createDesignFrameHtml(document.files[file] ?? "", { channel, editToken, boardId: file, editing: false, standalone: true, previewTheme, embeddedMedia, assetBaseUrl: DESIGN_EXPORT_ASSET_BASE, files: scopedFiles, vendorScripts: designVendorScripts, designSystemCss: designTokenCss(readDesignTokenSystems(document, previewTheme ?? boardTheme(document, file))), props: boardProps(document, file), background: board.background }), format: "pdf", width: Math.ceil(board.w), height: Math.ceil(board.h), ...(board.print === "flow" ? { print: "flow", paper: board.paper === "letter" ? "letter" : "a4" } : {}) }), { apiBase: SPARK_API, signal: controller.signal, fetch: (url, init) => canvasFetch(url, init, { timeoutMs: 60000 }) });
        const result = await jsonMutation<{ dataUrl: string }>(`/api/projects/${encodeURIComponent(projectId)}/design/export`, "POST", request, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]) });
        await combined.append(result.dataUrl);
      }
      if (controller.signal.aborted || project.current !== projectId) return;
      const bytes = await combined.save(); downloadDesignFile(`${document.manifest.title || "design"}.pdf`, new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
      setUi({ notice: text("PDF 导出完成", "PDF export complete") });
    } catch (error) { if (!controller.signal.aborted && project.current === projectId) setUi({ notice: error instanceof Error ? error.message : text("导出失败", "Export failed") }); }
    finally { if (exportAbort.current === controller) { exportAbort.current = undefined; if (project.current === projectId) setUi({ exporting: undefined }); } }
  }
  async function exportProject(recovery = false) {
    if (exportAbort.current || currentUi.current.exporting) return false;
    const controller = new AbortController(); exportAbort.current = controller;
    setUi({ exporting: "ZIP", menu: undefined, notice: undefined });
    try {
    const document = current.current.document;
    const files: Record<string, string> = { "canvas.json": serializeCanvasFile(encodeCanvasFileManifest(document.manifest as unknown as Record<string, unknown>)) };
    for (const [file, source] of Object.entries(document.files)) files[file] = source;
    for (const [file, draft] of Object.entries(codeDraftsRef.current)) files[`unapplied-code/${file}`] = draft.value;
    const previews = recovery ? [] : document.manifest.order.map(file => {
      const board = document.manifest.boards[file], scopedFiles = designExportFiles(document.files, file, true), channel = crypto.randomUUID(), editToken = crypto.randomUUID();
      return { path: `preview/${file.replace(/\.dc\.html$/, ".html")}`, files: scopedFiles, render: (embeddedMedia: Record<string, string>, embeddedAssets: Record<string, string>) => createDesignFrameHtml(document.files[file] ?? "", { channel, editToken, boardId: file, editing: false, standalone: true, previewTheme, embeddedMedia, embeddedAssets, files: scopedFiles, vendorScripts: designVendorScripts, designSystemCss: designTokenCss(readDesignTokenSystems(document, previewTheme ?? boardTheme(document, file))), props: boardProps(document, file), background: board?.background }) };
    });
    const archive = await prepareDesignExportArchive(projectId, files, previews, { apiBase: SPARK_API, signal: controller.signal, assets: !recovery, fetch: (url, init) => canvasFetch(url, init, { timeoutMs: 60000 }) });
    controller.signal.throwIfAborted();
    downloadDesignFile(`${document.manifest.title || "design"}${recovery ? "-recovery" : ""}.zip`, designFilesZip(archive));
    setUi({ notice: text("导出完成", "Export complete") }); return true;
    } catch (error) { if (!controller.signal.aborted && project.current === projectId) setUi({ notice: error instanceof Error ? error.message : String(error) }); return false; }
    finally { if (exportAbort.current === controller) { exportAbort.current = undefined; if (project.current === projectId) setUi({ exporting: undefined }); } }
  }
  async function resolveConflict() { if(!await exportProject(true))return; let remote = state.save.remote; if (!remote) { try { remote = await jsonRequest<SparkDesignCanvasDocument>(endpoint); } catch (error) { setUi({ notice: error instanceof Error ? error.message : String(error) }); return; } } dispatch({ type: "conflict.accept", document: remote }); setUi({ element: undefined, notice: text("已下载当前修改的恢复副本，并载入最新设计。", "Your edits were downloaded as a recovery copy. The latest design is now loaded.") }); }

  function cancelElementResize() {
    const resize=elementResize.current; elementResize.current=undefined;
    if(resize){setUi({element:resize.element});const frame=frames.current.get(resize.element.boardId);frame?.window.postMessage({type:"spark:design-command",channel:frame.channel,boardId:frame.boardId,command:"preview-end"},"*");}
  }
  function beginElementResize(event: ReactPointerEvent, handle: string) {
    const element = currentUi.current.element; if (!element?.rect || element.editable === false) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    elementResize.current = {pointerId:event.pointerId,handle,start:{x:event.clientX,y:event.clientY},element,patch:{}};
  }
  function moveElementResize(event: ReactPointerEvent) {
    const gesture = elementResize.current; if (!gesture || gesture.pointerId !== event.pointerId || !gesture.element.rect) return;
    event.stopPropagation(); const rect=gesture.element.rect, scale=current.current.camera.scale;
    const angle=-(current.current.document.manifest.boards[gesture.element.boardId]?.rotation??0)*Math.PI/180;
    const screenX=(event.clientX-gesture.start.x)/scale, screenY=(event.clientY-gesture.start.y)/scale;
    const dx=screenX*Math.cos(angle)-screenY*Math.sin(angle), dy=screenX*Math.sin(angle)+screenY*Math.cos(angle);
    const patch=designElementResizePatch(gesture.element,gesture.handle,{dx,dy},event.shiftKey);
    gesture.patch=patch; const frame=frames.current.get(gesture.element.boardId);
    frame?.window.postMessage({type:"spark:design-command",channel:frame.channel,boardId:frame.boardId,command:"preview-style",nodeId:gesture.element.nodeId,styles:patch},"*");
  }
  function endElementResize(event: ReactPointerEvent, cancel=false) {
    const gesture=elementResize.current; if (!gesture || gesture.pointerId!==event.pointerId)return;
    elementResize.current=undefined;event.stopPropagation();
    const frame=frames.current.get(gesture.element.boardId);frame?.window.postMessage({type:"spark:design-command",channel:frame.channel,boardId:frame.boardId,command:"preview-end"},"*");
    if (!cancel && Object.keys(gesture.patch).length) onElementMove(gesture.element.boardId,{nodeId:gesture.element.nodeId,styles:gesture.patch});
    else setUi({element:gesture.element});
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function worldPoint(clientX: number, clientY: number, camera = current.current.camera) { const rect = stage.current!.getBoundingClientRect(); return { x: (clientX - rect.left - camera.x) / camera.scale, y: (clientY - rect.top - camera.y) / camera.scale }; }
  function beginPointer(event: ReactPointerEvent, id?: string, handle?: DesignResizeHandle | "rotate") {
    cameraUpdates.flush();
    if (navigationBlockedRef.current || !initialized.current || event.button === 2 || editableTarget(event.target)) return;
    if (connectionRef.current) {
      event.preventDefault(); event.stopPropagation();
      stage.current?.setPointerCapture(event.pointerId);
      return;
    }
    dragAsset.current=undefined;
    selectConnection(undefined);
    event.stopPropagation(); stage.current?.focus({ preventScroll: true });
    setUi({ menu: undefined, notice: undefined }); setConnectionMenu(undefined);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    // Keep clicks on notes so pointer capture does not retarget their double-click to the stage.
    const captureTarget = id && !id.startsWith("board:") && !handle ? event.currentTarget : stage.current;
    captureTarget?.setPointerCapture(event.pointerId);
    const active = current.current;
    if (pointers.current.size === 2) {
      if (gesture.current) dispatch({ type: "gesture.cancel" }); gesture.current = undefined;
      const [a, b] = [...pointers.current.values()]; pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, camera: active.camera }; setUi({ dragging: true }); return;
    }
    const panning = blockedRef.current || active.tool === "hand" || active.spaceHeld || event.button === 1 || event.pointerType === "touch" && !id && active.tool === "select";
    let selection = active.selection;
    if (id && !panning) {
      const object = sceneObject(active, id); if (!object) return;
      const members = sceneSelectionMembers(active, id);
      selection = event.shiftKey ? members.every((member) => selection.includes(member)) ? selection.filter((member) => !members.includes(member)) : [...new Set([...selection, ...members])] : selection.includes(id) ? selection : members;
      dispatch({ type: "selection.set", selection }); setUi({ element: undefined, editingNote: undefined, tab:"properties" });
      if(id.startsWith("board:"))setPlacementTarget({boardId:id.slice(6)});
      if (object.locked || !selection.length) return;
    }
    let original = { ...active, selection };
    const world = worldPoint(event.clientX, event.clientY);
    const kind: Gesture["kind"] = panning ? "pan" : handle === "rotate" ? "rotate" : handle ? "resize" : id ? "move" : active.tool === "select" ? "marquee" : "create";
    if (["move", "resize", "rotate"].includes(kind)) {
      dispatch({ type: "gesture.begin", label: text("调整设计", "Adjust design") });
      if (event.altKey && kind === "move" && noteRoom(original.document, original.selection)) {
        const action = { type: "selection.duplicate" as const, suffix: suffix(), dx: 0, dy: 0 };
        original = designSceneReducer(original, action); dispatch(action);
      }
    }
    if (kind === "marquee" && !event.shiftKey) { dispatch({ type: "selection.set", selection: [] }); setUi({ element: undefined, editingNote: undefined }); }
    gesture.current = { kind, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, world, original, bounds: sceneBounds(original, original.selection), handle: handle === "rotate" ? undefined : handle, previous: { dx: 0, dy: 0 }, points: [[world.x, world.y]], additive: event.shiftKey };
    setUi({ dragging: kind !== "marquee" && kind !== "create" });
  }
  function beginEndpoint(event: ReactPointerEvent, id: string, endpoint: 0 | 1) {
    event.preventDefault(); event.stopPropagation(); stage.current?.focus({ preventScroll: true }); stage.current?.setPointerCapture(event.pointerId);
    const original = current.current; dispatch({ type: "selection.set", selection: [`note:${id}`] }); dispatch({ type: "gesture.begin", label: text("移动端点", "Move endpoint") });
    gesture.current = { kind: "endpoint", endpoint, objectId: id, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, world: worldPoint(event.clientX, event.clientY), original, bounds: null, previous: { dx: 0, dy: 0 }, points: [] };
    setUi({ dragging: true });
  }
  function movePointer(event: ReactPointerEvent) {
    if(connectionRef.current){const link=connectionRef.current;setConnection({...link,[link.reconnect?.endpoint === "source" ? "start" : "end"]:worldPoint(event.clientX,event.clientY)});return;}
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()], start = pinch.current, rect = stage.current!.getBoundingClientRect();
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ratio = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, start.distance);
      const camera = zoomDesignCamera(start.camera, start.camera.scale * ratio, { x: start.center.x - rect.left, y: start.center.y - rect.top });
      cameraUpdates.schedule({ ...camera, x: camera.x + center.x - start.center.x, y: camera.y + center.y - start.center.y }); return;
    }
    const active = gesture.current; if (!active || active.pointerId !== event.pointerId) return;
    // Transfer capture before moving a virtualized object. A click stays on its
    // original target so note and group-name double-click editing still works.
    if (active.kind === "move" && !stage.current?.hasPointerCapture(event.pointerId)) {
      if (Math.hypot(event.clientX - active.start.x, event.clientY - active.start.y) < 4) return;
      stage.current?.setPointerCapture(event.pointerId);
    }
    const end = worldPoint(event.clientX, event.clientY, active.original.camera);
    const dx = end.x - active.world.x, dy = end.y - active.world.y;
    if (active.kind === "endpoint" && active.objectId) {
      const note = active.original.document.manifest.notes[active.objectId];
      if (note) {
        const points: [number, number][] = (note.points?.length === 2 ? note.points : [[0, 0], [note.w, note.h ?? 1]]).map(([x, y]) => [x + note.x, y + note.y]);
        points[active.endpoint ?? 0] = [end.x, end.y];
        if (event.shiftKey) { const fixed = points[active.endpoint === 0 ? 1 : 0]; const moving = points[active.endpoint ?? 0]; const distance = Math.hypot(moving[0] - fixed[0], moving[1] - fixed[1]); const angle = Math.round(Math.atan2(moving[1] - fixed[1], moving[0] - fixed[0]) / (Math.PI / 12)) * Math.PI / 12; points[active.endpoint ?? 0] = [fixed[0] + Math.cos(angle) * distance, fixed[1] + Math.sin(angle) * distance]; }
        const x = Math.min(points[0][0], points[1][0]), y = Math.min(points[0][1], points[1][1]);
        dispatch({ type: "note.patch", id: active.objectId, patch: { x, y, w: Math.max(1, Math.abs(points[1][0] - points[0][0])), h: Math.max(1, Math.abs(points[1][1] - points[0][1])), points: points.map(([px, py]) => [px - x, py - y]) } });
      }
    }
    else if (active.kind === "pan") cameraUpdates.schedule({ ...active.original.camera, x: active.original.camera.x + event.clientX - active.start.x, y: active.original.camera.y + event.clientY - active.start.y });
    else if (active.kind === "move") {
      setReferenceDropTarget(dragReferenceTarget(active, end));
      const snapped = sceneSnapMove(active.original, active.original.selection, { dx, dy }, state.camera.scale, !preferencesRef.current.snapToObjects || event.metaKey || event.ctrlKey);
      const constrained = event.shiftKey ? Math.abs(snapped.dx) > Math.abs(snapped.dy) ? { ...snapped, dy: 0 } : { ...snapped, dx: 0 } : snapped;
      dispatch({ type: "selection.move", dx: constrained.dx - active.previous.dx, dy: constrained.dy - active.previous.dy }); active.previous = constrained; setUi({ snapGuides: snapped.guides });
    } else if (active.kind === "resize" && active.bounds) {
      const original = active.bounds, handle = active.handle ?? "se";
      let x = original.x, y = original.y, w = original.w, h = original.h;
      if (handle.includes("e")) w = Math.max(1, original.w + dx); if (handle.includes("s")) h = Math.max(1, original.h + dy);
      if (handle.includes("w")) { w = Math.max(1, original.w - dx); x = original.x + original.w - w; } if (handle.includes("n")) { h = Math.max(1, original.h - dy); y = original.y + original.h - h; }
      if (event.shiftKey) { const ratio = original.w / Math.max(1, original.h); if (Math.abs(dx) > Math.abs(dy)) h = w / ratio; else w = h * ratio; }
      dispatch({ type: "selection.resize", bounds: { x, y, w, h }, origin: original });
    } else if (active.kind === "rotate" && active.bounds) {
      const center = { x: active.bounds.x + active.bounds.w / 2, y: active.bounds.y + active.bounds.h / 2 };
      const rotation = Math.atan2(end.y - center.y, end.x - center.x) * 180 / Math.PI + 90;
      dispatch({ type: "selection.rotate", rotation: event.shiftKey ? Math.round(rotation / 15) * 15 : rotation });
    } else if (active.kind === "marquee") setUi({ marquee: canvasRect(active.world, end) });
    else if (active.kind === "create") { active.points.push([end.x, end.y]); let bounds = canvasRect(active.world, end); if (event.shiftKey && ["rect", "ellipse", "artboard"].includes(active.original.tool)) bounds = { ...bounds, h: bounds.w }; setUi({ createBounds: bounds }); }
  }
  function endPointer(event: ReactPointerEvent, cancel = false) {
    cameraUpdates.flush();
    if(connectionRef.current){
      const link=connectionRef.current;
      const target=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>("[data-scene-id], [data-board-id], [data-note-id]");
      const targetId=target?.dataset.sceneId ?? (target?.dataset.boardId ? `board:${target.dataset.boardId}` : target?.dataset.noteId ? `note:${target.dataset.noteId}` : undefined);
      completeConnection(link,targetId,{x:event.clientX,y:event.clientY},cancel);
      if(stage.current?.hasPointerCapture(event.pointerId))stage.current.releasePointerCapture(event.pointerId);return;
    }
    pointers.current.delete(event.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = undefined; if (!pointers.current.size) setUi({ dragging: false }); return; }
    const active = gesture.current; if (!active || active.pointerId !== event.pointerId) return;
    gesture.current = undefined;
    const dropId = !cancel && active.kind === "move" && Math.hypot(event.clientX-active.start.x,event.clientY-active.start.y)>5 ? dragReferenceTarget(active, worldPoint(event.clientX,event.clientY)) : undefined;
    const source = mediaRef.current?.media.find(data=>`media:${data.source.id}`===active.original.selection[0]);
    const asset = source?.asset ?? source?.outputAsset;
    if (dropId && asset && mediaRef.current?.onConnect(asset.id, dropId.slice(6))) {
      dispatch({ type: "gesture.cancel" });
      select([dropId]);
    } else if (cancel) dispatch({ type: "gesture.cancel" });
    else if (["move", "resize", "rotate", "endpoint"].includes(active.kind)) dispatch({ type: "gesture.commit" });
    else if (active.kind === "marquee") {
      const bounds = currentUi.current.marquee;
      if (bounds) { const selected = pageKeys(active.original).filter((id) => { const object = sceneObject(active.original, id)!; return object.x < bounds.x + bounds.w && object.x + object.w > bounds.x && object.y < bounds.y + bounds.h && object.y + (object.h ?? 160) > bounds.y; }); dispatch({ type: "selection.set", selection: selected, mode: active.additive ? "add" : "replace" }); }
    } else if (active.kind === "create") createObject(active, currentUi.current.createBounds);
    setUi({ dragging: false, marquee: undefined, createBounds: undefined, snapGuides: [] });
    setReferenceDropTarget(undefined);
    if (stage.current?.hasPointerCapture(event.pointerId)) stage.current.releasePointerCapture(event.pointerId);
  }
  function createObject(active: Gesture, drawn?: DesignBounds) {
    if (!designEnabled) return;
    const tool = active.original.tool, meaningful = drawn && drawn.w * active.original.camera.scale > 4 && drawn.h * active.original.camera.scale > 4;
    const page = current.current.page;
    if (tool === "artboard") {
      const bounds = meaningful ? drawn : { ...active.world, w: 800, h: 600 };
      const canvas = current.current.document, number = Object.keys(canvas.manifest.boards).length + 1, title = text(`画板 ${number}`, `Artboard ${number}`), file = nextDesignArtboardFile([...Object.keys(canvas.files), ...Object.keys(canvas.manifest.boards)]);
      dispatch({ type: "board.add", file, board: { ...bounds, page, title }, source: createDesignSource() });
    } else {
      let bounds = drawn && (["line", "arrow"].includes(tool) ? (drawn.w + drawn.h) * active.original.camera.scale > 4 : meaningful) ? { ...drawn, w: Math.max(1, drawn.w), h: Math.max(1, drawn.h) } : { ...active.world, w: tool === "text" ? 240 : tool === "line" || tool === "arrow" ? 200 : 220, h: tool === "text" ? 44 : tool === "line" || tool === "arrow" ? 1 : 180 };
      if (tool === "draw") { const xs = active.points.map(([x]) => x), ys = active.points.map(([, y]) => y); bounds = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(1, Math.max(...xs) - Math.min(...xs)), h: Math.max(1, Math.max(...ys) - Math.min(...ys)) }; }
      const id = designNoteId();
      const note = designToolNote(tool as Parameters<typeof designToolNote>[0], bounds, active.points, page, { text: text("双击编辑文字", "Double-click to edit text"), note: text("写下你的想法…", "Write your ideas…") }, !!meaningful);
      if (!designNoteCapacity(current.current.document.manifest)) noteLimitNotice();
      else dispatch({ type: "note.add", id, note });
    }
    dispatch({ type: "tool.set", tool: "select" });
  }
  useEffect(() => {
    const element = stage.current; if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (navigationBlockedRef.current || editableTarget(event.target) || event.target instanceof Element && event.target.closest(".nowheel,.spark-scene-composer,.spark-scene-media-toolbar")) return;
      const noteContent = event.target instanceof Element ? event.target.closest<HTMLElement>(".spark-dc-note.is-selected .spark-dc-note-content") : null;
      if (!event.ctrlKey && !event.metaKey && noteContent && (noteContent.scrollHeight > noteContent.clientHeight || noteContent.scrollWidth > noteContent.clientWidth)) return;
      event.preventDefault();
      window.clearTimeout(wheelSettling.current);
      wheelSettling.current = window.setTimeout(() => { cameraUpdates.flush(); }, 120);
      const rect = element.getBoundingClientRect(), camera = cameraUpdates.read(current.current.camera);
      cameraUpdates.schedule(canvasWheelCamera(camera, { deltaX: event.deltaX, deltaY: event.deltaY, deltaMode: event.deltaMode, ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, point: { x: event.clientX - rect.left, y: event.clientY - rect.top } }, preferencesRef.current, rect.height));
    };
    element.addEventListener("wheel", wheel, { passive: false }); return () => element.removeEventListener("wheel", wheel);
  }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (navigationBlockedRef.current || !initialized.current || !visible || event.defaultPrevented || editableTarget(event.target) || event.isComposing || currentUi.current.dialog) return;
      if (document.activeElement !== document.body && !root.current?.contains(document.activeElement)) return;
      const menu = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[role=menu]") : null;
      if (menu && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) { event.preventDefault(); const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")], index = buttons.indexOf(document.activeElement as HTMLButtonElement); buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus(); return; }
      if (menu && event.key !== "Escape") return;
      const mod = event.metaKey || event.ctrlKey, key = event.key.toLowerCase();
      if (event.code === "Space") { event.preventDefault(); dispatch({ type: "space.set", held: true }); return; }
      if (event.key === "Escape") { cameraUpdates.flush(); setReferenceDropTarget(undefined); setConnectionMenu(undefined); setConnection(undefined);selectConnection(undefined); cancelElementResize(); if (gesture.current) dispatch({ type: "gesture.cancel" }); gesture.current = undefined; setUi({ menu: undefined, element: undefined, fullscreen: undefined, anchorRequest: undefined, editingNote: undefined, marquee: undefined, createBounds: undefined, snapGuides: [], dragging: false }); dispatch({ type: "tool.set", tool: "select" }); return; }
      if (!mod && event.shiftKey && event.code === "Digit1" || mod && key === "0") { event.preventDefault(); fit(); return; }
      if (!mod && event.shiftKey && event.code === "Digit2") { event.preventDefault(); fit(true); return; }
      if (!mod && event.shiftKey && event.code === "Digit0") { event.preventDefault(); zoom(1); return; }
      if (mod && ["+", "=", "-"].includes(key)) { event.preventDefault(); zoom(current.current.camera.scale * (key === "-" ? .8 : 1.25)); return; }
      if (!mod && key === "h") { event.preventDefault(); dispatch({ type: "tool.set", tool: "hand" }); return; }
      if (blockedRef.current) return;
      if (mod && key === "z") { event.preventDefault(); dispatch({ type: event.shiftKey ? "redo" : "undo" }); setUi({ element: undefined }); }
      else if (mod && key === "s") { event.preventDefault(); void save(); }
      else if (mod && key === "c") { event.preventDefault(); copy(); }
      else if (mod && key === "d") { event.preventDefault(); duplicate(); }
      else if (mod && key === "a") { event.preventDefault(); select(pageKeys(current.current)); }
      else if (mod && key === "g") { event.preventDefault(); dispatch({ type: "selection.group", group: event.shiftKey ? null : `group-${suffix()}` }); }
      else if (mod && key === "\\") { event.preventDefault(); setUi({ inspector: !currentUi.current.inspector }); }
      else if (mod && key === "f") { event.preventDefault(); find.open(); }
      else if (key === "delete" || key === "backspace") { event.preventDefault(); remove(); }
      else if (key.startsWith("arrow")) {
        event.preventDefault(); const step = event.shiftKey ? 10 : 1, dx=key === "arrowleft" ? -step : key === "arrowright" ? step : 0, dy=key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
        const element=currentUi.current.element;
        if(element?.rect){const drag={...element,id:element.nodeId,rect:element.rect};const toolkit=createDesignElementDragToolkit();if(toolkit.mode(drag)==="position")patchElement({styles:toolkit.movePatch(drag,{dx,dy})});else if(toolkit.mode(drag)==="reorder")layerAction(element.boardId,element.nodeId,dx<0||dy<0?"up":"down");}
        else dispatch({ type: "selection.move", dx, dy, mergeKey: "keyboard-nudge" });
      }
      else if (!mod && key === "g" && event.shiftKey) { event.preventDefault(); updatePreferences({ showGuides: !preferencesRef.current.showGuides }); }
      else if (!mod) { const tools: Record<string, DesignEditorTool> = { v: "select", h: "hand", t: "text", a: "artboard", n: "note", p: "draw", r: "rect", o: "ellipse", l: event.shiftKey ? "arrow" : "line" }; if (tools[key] && (designEnabled || ["select","hand"].includes(tools[key]))) { event.preventDefault(); dispatch({ type: "tool.set", tool: tools[key] }); } }
    };
    const keyup = (event: KeyboardEvent) => { if (event.code === "Space") dispatch({ type: "space.set", held: false }); };
    window.addEventListener("keydown", keydown); window.addEventListener("keyup", keyup); return () => { window.removeEventListener("keydown", keydown); window.removeEventListener("keyup", keyup); };
  });

  const projectScene = useMemo(createDesignSceneProjectionSelector, []);
  const { sceneMedia, selectedMediaId, sourceOnPage, assetSources, allReferenceEdges, lineage, referenceEdges, selectionIds, boardIds, notes, minimapObjects, groups } = projectScene(state, mediaById, draftsById, media?.groups, showMinimap);
  const selectedMedia=selectedMediaId ? mediaById.get(selectedMediaId) : undefined;
  const selectedDraft=selectedMediaId ? draftsById.get(selectedMediaId) : undefined;
  const mediaAsset=selectedMedia?.asset??selectedMedia?.outputAsset;
  const previewMediaIds = useMemo(() => designSceneMediaPreviews(sceneMedia,state.camera,ui.size,state.selection), [sceneMedia,state.camera,ui.size,state.selection]);
  const inViewport = (object: {x:number;y:number;w:number;h?:number;rotation?:number}) => visible && designSceneIntersectsViewport(object,state.camera,ui.size);
  function locateObjects(ids:string[]){
    const first=ids.map(id=>state.media[id]).find(Boolean);if(!first)return;
    const page=designObjectPage(state.document.manifest,first);
    const visibleIds=ids.filter(id=>state.media[id]&&!state.media[id].hidden&&designObjectPage(state.document.manifest,state.media[id])===page);
    dispatch({type:"page.set",page});select(visibleIds);dispatch({type:"camera.set",camera:fitDesignCamera(sceneBounds(state,visibleIds),ui.size)});
  }
  const selectedMediaData=selectedMedia?{...selectedMedia,onLocateSources:lineage.parents.length?()=>locateObjects(lineage.parents):undefined}:undefined;
  function completeConnection(link:DesignMediaConnection,targetId:string|undefined,point:{x:number;y:number},cancel=false){
    const result=finishDesignMediaConnection(link,targetId,point,cancel);
    let accepted:boolean|undefined;
    if(result.kind==="connect")accepted=mediaRef.current?.onConnect(link.assetId,result.draftId);
    else if(result.kind==="reconnect"){
      const source=mediaRef.current?.media.find(data=>`media:${data.source.id}`===result.sourceObjectId),asset=source?.asset??source?.outputAsset;
      accepted=!!asset&&(asset.id===result.previous.assetId&&result.draftId===result.previous.draftId||mediaRef.current?.onReconnect(result.previous.assetId,result.previous.draftId,asset.id,result.draftId));
    }else if(result.kind==="create")setConnectionMenu({assetId:link.assetId,objectId:link.objectId,point,...(targetId?{}:{position:worldPoint(point.x,point.y)})});
    if(accepted===false)setUi({notice:text("这个生成任务不能使用该参考素材。","This generation cannot use that reference.")});
    setConnection(undefined);
  }
  function reconnect(edge:DesignSceneReference,endpoint:"source"|"target",event?:ReactPointerEvent<SVGCircleElement>){
    if(!edge.editable)return;
    event?.preventDefault();event?.stopPropagation();
    setConnection({assetId:edge.assetId,objectId:edge.from.id,start:{x:edge.from.x+edge.from.w,y:edge.from.y+edge.from.h/2},end:{x:edge.to.x,y:edge.to.y+edge.to.h/2},reconnect:{endpoint,assetId:edge.assetId,draftId:edge.to.id.slice(6)}});
    setConnectionMenu(undefined);if(event)stage.current?.setPointerCapture(event.pointerId);
  }
  function selectMedia(id:string){
    const link=connectionRef.current;
    if(link){const rect=stage.current?.getBoundingClientRect();completeConnection(link,id,{x:rect?.left??0,y:rect?.top??0});}
    else select([id]);
  }
  function dragReferenceTarget(active:Gesture,point:{x:number;y:number}):string|undefined{
    if(active.original.selection.length!==1)return;
    const id=active.original.selection[0],object=active.original.media[id];
    // Group drags and Alt-duplicates remain layout operations.
    if(!object||object.kind==="draft"||object.group||!current.current.media[id]||!mediaRef.current?.media.some(data=>`media:${data.source.id}`===id))return;
    const source=mediaRef.current.media.find(data=>`media:${data.source.id}`===id),asset=source?.asset??source?.outputAsset;
    const candidates=Object.values(active.original.media).filter(item=>item.kind==="draft"&&designObjectPage(active.original.document.manifest,item)===active.original.page);
    const targetId=designMediaDropTarget(candidates,point),draft=mediaRef.current.drafts.find(data=>`draft:${data.source.id}`===targetId);
    return draft&&canConnectSparkCreativeReference(draft.source,asset)?targetId:undefined;
  }
  function mediaPatch(id:string,patch:Partial<DesignSceneMedia>){dispatch({type:"media.patch",id,patch});}
  function createMedia(kind:"image"|"video", referenceAssetId?:string, preferred?:{x:number;y:number}, sourceId?:string){
    const rect=stage.current?.getBoundingClientRect();if(!media||!rect)return;
    const origin=sourceId ? state.media[sourceId] : referenceAssetId ? assetSources.get(referenceAssetId) : undefined;
    const center=worldPoint(rect.left+rect.width/2,rect.top+rect.height/2);
    const start=preferred ?? (origin ? {x:origin.x+origin.w+100,y:origin.y} : {x:center.x-220,y:center.y-150});
    const occupied=pageKeys(state).map(id=>sceneObject(state,id)!).map(item=>({x:item.x,y:item.y,w:item.w,h:item.h??160}));
    const position=designMediaCreationPosition(occupied,start,{w:640,h:kind==="video"?360:640});
    media.onCreate(kind,position,state.page,referenceAssetId);setUi({menu:undefined,tab:"properties"});setConnectionMenu(undefined);
  }
  function startConnection(event:ReactPointerEvent,assetId:string,objectId:string){event.preventDefault();event.stopPropagation();const object=state.media[objectId];if(!object)return;const start={x:object.x+object.w,y:object.y+object.h/2};setConnection({assetId,objectId,start,end:worldPoint(event.clientX,event.clientY),pointerOrigin:{x:event.clientX,y:event.clientY}});setConnectionMenu(undefined);stage.current?.setPointerCapture(event.pointerId);selectConnection(undefined);}
  function finishConnection(event:ReactPointerEvent,draftId:string){const link=connectionRef.current;if(!link||link.reconnect?.endpoint==="source")return;event.stopPropagation();completeConnection(link,`draft:${draftId}`,{x:event.clientX,y:event.clientY});}
  const applyMedia=useCallback((asset:SparkCreativeAssetDto,target?:{boardId:string;nodeId?:string})=>{
    const destination=target??placementTarget;if(!destination)return;
    try{const source=current.current.document.files[destination.boardId];if(source===undefined)throw new Error(text("请选择一个画板。","Choose an artboard."));if(current.current.document.manifest.boards[destination.boardId]?.locked)throw new Error(text("请先解锁画板。","Unlock the artboard first."));const result=applyDesignMediaAsset(source,{projectId,asset,targetId:destination.nodeId,artboardSize:{width:current.current.document.manifest.boards[destination.boardId].w,height:current.current.document.manifest.boards[destination.boardId].h}});dispatch({type:"document.edit",files:{[destination.boardId]:result.source},label:text("放入素材","Place media")});select([`board:${destination.boardId}`],result.nodeId);setUi({notice:text("素材已放入设计稿，可撤销。","Media placed in the design. You can undo this change.")});}catch(error){setUi({notice:error instanceof Error?error.message:String(error)});}
  },[placementTarget,projectId,select,text]);
  const mediaDrop=useCallback((boardId:string,drop:{nodeId:string;assetId:string})=>{const asset=mediaRef.current?.assets.find(asset=>asset.id===drop.assetId);if(!asset||dragAsset.current!==drop.assetId)return;applyMedia(asset,{boardId,nodeId:drop.nodeId});dragAsset.current=undefined;},[applyMedia]);
  function dropOnStage(event:React.DragEvent){
    if(!media)return;
    const id=event.dataTransfer.getData(DESIGN_MEDIA_DRAG_TYPE);
    const url=event.dataTransfer.getData("text/uri-list").split("\n").find(line=>line.trim()&&!line.startsWith("#"))?.trim();
    if(!id&&!event.dataTransfer.files.length&&!url)return;
    event.preventDefault();event.stopPropagation();setReferenceDropTarget(undefined);
    const target=event.target instanceof Element?event.target.closest<HTMLElement>("[data-scene-id]"):undefined;
    const draft=media.drafts.find(item=>`draft:${item.source.id}`===target?.dataset.sceneId);
    if(draft){
      if(state.media[`draft:${draft.source.id}`]?.locked||["submitting","waiting_review"].includes(draft.source.phase)){setUi({notice:text("这个任务当前不能修改参考素材。","References cannot be changed for this generation right now.")});return;}
      if(id){if(!media.onConnect(id,draft.source.id))setUi({notice:text("这个生成任务不能使用该参考素材。","This generation cannot use that reference.")});}
      else if(event.dataTransfer.files.length)draft.onUpload(draft.source.id,event.dataTransfer.files);
      else if(url)draft.onImportUrl(draft.source.id,url);
      select([`draft:${draft.source.id}`]);
      return;
    }
    const position=worldPoint(event.clientX,event.clientY);
    if(event.dataTransfer.files.length)media.onUpload(event.dataTransfer.files,position,state.page);
    else if(id)media.onAddAsset(id,position,state.page);
  }
  function dragOverStage(event:React.DragEvent){
    if(!media)return;
    const types=event.dataTransfer.types;
    const target=event.target instanceof Element?event.target.closest<HTMLElement>("[data-scene-id]"):undefined;
    if(types.includes(DESIGN_MEDIA_DRAG_TYPE)||types.includes("Files")||types.includes("text/uri-list")&&target?.dataset.sceneId?.startsWith("draft:")){
      event.preventDefault();event.dataTransfer.dropEffect="copy";
      setReferenceDropTarget(target?.dataset.sceneId?.startsWith("draft:")?target.dataset.sceneId:undefined);
    }
  }
  useEffect(()=>{
    const onPaste=(event:ClipboardEvent)=>{
      const bridge=mediaRef.current,rect=stage.current?.getBoundingClientRect();
      if(!rect||!visible||event.defaultPrevented||editableTarget(event.target)||document.activeElement!==document.body&&!root.current?.contains(document.activeElement))return;
      const files=Array.from(event.clipboardData?.files??[]);
      const intent=designClipboardIntent(event.clipboardData?.getData("text/plain")??"",files.length,clipboardText.current);
      if(intent.kind==="selection"){event.preventDefault();paste();return;}
      if(!bridge||intent.kind==="none")return;
      const url=intent.kind==="url"?intent.url:undefined;
      event.preventDefault();
      const active=current.current,position=worldPoint(rect.left+rect.width/2,rect.top+rect.height/2);
      const draft=active.selection.length===1?bridge.drafts.find(item=>`draft:${item.source.id}`===active.selection[0]):undefined;
      if(draft){
        if(active.media[`draft:${draft.source.id}`]?.locked||["submitting","waiting_review"].includes(draft.source.phase)){setUi({notice:text("这个任务当前不能修改参考素材。","References cannot be changed for this generation right now.")});return;}
        if(files.length)draft.onUpload(draft.source.id,files);else if(url)draft.onImportUrl(draft.source.id,url);
      }else if(files.length)bridge.onUpload(files,position,active.page);else if(url)bridge.onImportUrl(url,position,active.page);
    };
    document.addEventListener("paste",onPaste);return()=>document.removeEventListener("paste",onPaste);
  },[visible,text]);
  async function openStoryboard(){
    if(openingStoryboard)return;
    setOpeningStoryboard(true);setUi({menu:undefined});
    try{if(await save()&&!current.current.dirty&&!current.current.gesture&&!Object.keys(codeDraftsRef.current).length)mediaRef.current?.onStoryboard();else setUi({notice:text("请先保存当前修改，再打开分镜。","Save your changes before opening the storyboard.")});}
    finally{setOpeningStoryboard(false);}
  }
  const mediaLayers=ui.inspector && ui.tab === "outline" ? <>{Object.values(state.media).filter(object=>designObjectPage(state.document.manifest,object)===state.page).map(object=><div key={object.id} className={`spark-dc-layer ${selectionIds.has(object.id)?"is-selected":""} ${object.hidden?"is-hidden":""}`}><button onClick={()=>select([object.id],undefined,"outline")} onDoubleClick={()=>renameObject(object.id)}><IconPhoto size={14}/><span>{object.title||mediaById.get(object.id)?.asset?.title||text(object.kind==="draft"?"生成任务":"素材",object.kind==="draft"?"Generation":"Media")}</span></button><button aria-label={text("锁定素材","Lock media")} aria-pressed={!!object.locked} onClick={()=>mediaPatch(object.id,{locked:!object.locked})}>{object.locked?<IconLock size={13}/>:<IconLockOpen size={13}/>}</button><button aria-label={text("隐藏素材","Hide media")} aria-pressed={!!object.hidden} onClick={()=>mediaPatch(object.id,{hidden:!object.hidden})}>{object.hidden?<IconEyeOff size={13}/>:<IconEye size={13}/>}</button></div>)}</> : null;
  const generation=selectedDraft?{draft:selectedDraft.source,models:selectedDraft.models,assets:selectedDraft.assets,brandKitName:selectedDraft.brandKitName,uploading:selectedDraft.uploading,onUpload:selectedDraft.onUpload,onImportUrl:selectedDraft.onImportUrl,onUpdate:selectedDraft.onUpdate,onSubmit:selectedDraft.onSubmit,onCancelReview:selectedDraft.onCancelReview,onPickReference:selectedDraft.onPickReference,onLoadAssets:selectedDraft.loadReferenceAssets}:undefined;
  const mediaProperties=selectedMediaId&&(selectedMedia||generation)?<>
    <CreativeMediaInspector showPreview={false} onEditDraft={()=>root.current?.querySelector<HTMLTextAreaElement>(".spark-scene-composer textarea")?.focus()} selection={generation?{kind:"draft",generation}:{kind:"media",data:{...selectedMediaData!,onCreateFromAsset:(kind,assetId)=>createMedia(kind,assetId,undefined,selectedMediaId),source:{...selectedMedia!.source,x:state.media[selectedMediaId].x,y:state.media[selectedMediaId].y,width:state.media[selectedMediaId].w,height:state.media[selectedMediaId].h},onRename:(_id,title)=>mediaPatch(selectedMediaId,{title}),onAction:(_id,action)=>action==="delete"?remove():action==="duplicate"?duplicate():dispatch({type:"selection.order",direction:"front"})}}} assets={media?.assets} onGeometryChange={(_id,patch)=>mediaPatch(selectedMediaId,{...(patch.x===undefined?{}:{x:patch.x}),...(patch.y===undefined?{}:{y:patch.y}),...(patch.width===undefined?{}:{w:patch.width}),...(patch.height===undefined?{}:{h:patch.height})})} onSelectReference={assetId=>{const object=sourceOnPage(assetId);if(object)locateObjects([object.id]);}}/>
    {mediaAsset?.status === "ready" && mediaAsset.kind !== "audio" && designEnabled && <details key={selectedMediaId} className="spark-scene-apply-target"><summary>{text("用于设计稿", "Use in design")}</summary><label><span>{text("画板", "Artboard")}</span><select aria-label={text("选择目标画板","Choose destination artboard")} value={placementTarget?.boardId??""} onChange={event=>setPlacementTarget(event.target.value?{boardId:event.target.value}:undefined)}><option value="">{text("选择画板…","Choose an artboard…")}</option>{state.document.manifest.order.map(file=><option key={file} value={file}>{state.document.manifest.boards[file]?.title??file}</option>)}</select></label><button className="spark-media-inspector-button" disabled={!placementTarget} onClick={()=>applyMedia(mediaAsset)}>{text("放入设计稿", "Place in design")}</button><button className="spark-media-inspector-button" draggable title={text("拖到设计稿内的图片或容器", "Drag to an image or container in a design")} onDragStart={event=>{event.dataTransfer.setData(DESIGN_MEDIA_DRAG_TYPE,mediaAsset.id);event.dataTransfer.effectAllowed="copy";dragAsset.current=mediaAsset.id;setActiveMediaDrag(mediaAsset.id);}} onDragEnd={()=>{dragAsset.current=undefined;setActiveMediaDrag(undefined);}}>{text("拖入指定位置", "Drag to a location")}</button></details>}

  </>:undefined;

  const artboardCallbacks = useLatestCallbacks({
    onPointerDown: beginPointer, onMenu: (file: string, x: number, y: number) => showContext(x, y, file), onRename: renameObject, onPlay: play,
    onLoad: (file: string) => { select([`board:${file}`]); setUi({ loaded: [...new Set([...currentUi.current.loaded, file])] }); },
    onSelect: selectElement, onElementMove, onElementGesture, onText, onNavigate: navigate, onAnchor: revealAnchor, onFrame: registerFrame, onCanvasKey: canvasKey, onMediaDrop: mediaDrop,
    onErrors: errors.report, onDismissErrors: errors.dismiss, onRestoreErrors: errors.restore, onMeasure: answerMeasure,
  });
  const selectMountedFrames = useMemo(createDesignFrameMountSelector, []);
  const selectFrameBudget = useMemo(createDesignFrameBudgetSelector, []);
  const frameScope = JSON.stringify([projectId, media?.canvasId, state.page]);
  const targetFrames = useMemo(() => {
    if (!visible) return new Set<string>();
    const limit = selectFrameBudget({ scope: frameScope, ids: boardIds, boards: state.document.manifest.boards, camera: state.camera, viewport: ui.size, selected: state.selection, playing, coarse: window.matchMedia("(pointer:coarse)").matches, screenWidth: window.innerWidth }, ui.dragging || wheelMoving);
    return selectMountedFrames({ page: frameScope, ids: boardIds, boards: state.document.manifest.boards, camera: state.camera, viewport: ui.size, selected: state.selection, playing, limit }, ui.dragging || wheelMoving);
  }, [boardIds, state.page, state.camera, state.document.manifest, state.selection, playing, ui.size, visible, ui.dragging, wheelMoving, selectMountedFrames, selectFrameBudget, frameScope]);
  const mounted = useDesignFrameAdmission(targetFrames, ui.dragging || wheelMoving, frameScope);
  const page = state.document.manifest.pages.find((item) => item.id === state.page);
  const tools: [DesignEditorTool, typeof IconPointer, readonly [string, string], string][] = [["select", IconPointer, ["选择", "Select"], "V"], ["hand", IconHandStop, ["手形工具", "Hand"], "H"], ["text", IconTypography, ["文字", "Text"], "T"], ["artboard", IconFrame, ["画板", "Artboard"], "A"], ["note", IconNote, ["便签", "Note"], "N"], ["draw", IconPencil, ["画笔", "Draw"], "P"]];
  const selectedFile = ui.menu?.boardId ?? ui.element?.boardId ?? state.selection.find((id) => id.startsWith("board:"))?.slice(6);
  const status = memoryOnly && state.document.revision && state.load.status !== "error" ? text(state.dirty || Object.keys(codeDrafts).length ? "临时修改 · 不保存" : "临时编辑 · 不保存", state.dirty || Object.keys(codeDrafts).length ? "Temporary changes · Not saved" : "Temporary edits · Not saved") : state.localCopy ? state.load.status === "error" ? text("同步失败，显示上次副本", "Sync failed; showing last copy") : text("尚未同步", "Not synced yet") : media?.savePhase === "error" || media?.savePhase === "conflict" ? text("素材排版保存失败","Media layout could not save") : media?.savePhase === "saving" || media?.savePhase === "dirty" ? text("正在保存素材排版…","Saving media layout…") : Object.keys(codeDrafts).length ? text("代码草稿未应用", "Unapplied code draft") : state.load.status === "pending" && !state.load.background ? text("正在加载…", "Loading…") : state.save.status === "pending" ? text("正在保存…", "Saving…") : state.save.status === "conflict" ? text("修改待合并", "Changes need review") : state.save.status === "error" ? text("保存失败", "Save failed") : state.load.status === "error" ? text("加载失败", "Load failed") : state.dirty ? text("未保存", "Unsaved") : text("已保存", "Saved");
  const fullBoard = ui.fullscreen ? state.document.manifest.boards[ui.fullscreen] : undefined;
  const fullRadius = Array.isArray(fullBoard?.radius) ? fullBoard.radius.map(radius => `${radius}px`).join(" ") : `${fullBoard?.radius ?? 0}px`;
  const fullPresentation = fullBoard ? designPresentationGeometry(fullBoard, { width: root.current?.clientWidth ?? ui.size.width, height: root.current?.clientHeight ?? ui.size.height }, ui.fullScale) : undefined;
  const fullWidth = fullPresentation?.width ?? 1;
  const fullHeight = fullPresentation?.height ?? 1;
  const fullScale = fullPresentation?.scale ?? 1;
  const selectedObject = state.selection.length === 1 ? sceneObject(state,state.selection[0]) : undefined;
  const selectedNoteId = state.selection.length === 1 && state.selection[0]?.startsWith("note:") ? state.selection[0].slice(5) : undefined;
  const selectedNote = selectedNoteId ? sceneObject(state, `note:${selectedNoteId}`) as SparkDesignCanvasNote : undefined;
  const elementBoard = ui.element ? state.document.manifest.boards[ui.element.boardId] : undefined;
  const elementBounds = ui.element?.rect && elementBoard ? designSelectionScreenBounds(ui.element.rect,elementBoard,state.camera) : undefined;
  const objectBounds = selectedObject ? designSelectionScreenBounds({x:0,y:0,width:selectedObject.w,height:selectedObject.h??160},{...selectedObject,h:selectedObject.h??160},state.camera) : undefined;
  const toolbarBounds = elementBounds ?? objectBounds;
  const noteText = selectedNote && [undefined,"note","text","title"].includes(selectedNote.type);
  const noteLine = selectedNote && ["line","arrow","pen"].includes(selectedNote.type??"");
  const capabilities:DesignSelectionCapabilities = ui.element ? getDesignElementCapabilities(ui.element) : {kind:selectedNote ? noteText ? "note" : noteLine ? "line" : selectedNote.type === "image" ? "image" : "shape" : "artboard",text:!!noteText,fill:!noteLine&&!(selectedNote&&designNoteIsTitle(selectedNote)),border:false,radius:!selectedNote || selectedNote.type==="rect",layout:false,stack:false,grid:false,image:selectedNote?.type==="image",stroke:!!selectedNote && !noteText,editable:!selectedObject?.locked};
  const toolbarStyles: Record<string,string> = ui.element ? {...ui.element.styles,...ui.element.authoredStyles} : selectedNote ? designNoteToolbarStyles(selectedNote) : {"background-color":String(selectedObject && "background" in selectedObject ? selectedObject.background??"#ffffff" : "#ffffff"),"border-radius":`${selectedObject && "radius" in selectedObject ? selectedObject.radius??0 : 0}px`};
  function toolbarPatch(patch:DesignStylePatch) {
    if(ui.element){patchElement({styles:patch});return;}
    if(selectedNote && selectedNoteId){const next:Partial<SparkDesignCanvasNote>={};const map:Record<string,string>={"font-family":"fontFamily","text-align":"textAlign","background-color":"fill",fill:"fill",color:"stroke",stroke:"stroke","object-fit":"objectFit"};for(const[key,value]of Object.entries(patch)){if(map[key])next[map[key]]=value??undefined;else if(key==="font-size")next.size=parseFloat(value??"")||18;else if(key==="font-weight")next.bold=Number(value)>=600;else if(key==="font-style")next.italic=value==="italic";else if(key==="stroke-width")next.strokeWidth=parseFloat(value??"")||0;else if(key==="border-radius")next.radius=parseFloat(value??"")||0;}dispatch({type:"note.patch",id:selectedNoteId,patch:next});}
    else if(selectedFile){dispatch({type:"board.patch",file:selectedFile,patch:{...(patch["background-color"]?{background:patch["background-color"]}:{}),...(patch["border-radius"]!==undefined?{radius:parseFloat(patch["border-radius"]??"")||0}:{})}});}
  }
  const toolbarPosition = toolbarBounds ? designToolbarPosition(toolbarBounds,ui.size,toolbarSize) : {x:12,y:70};
  return <div ref={root} className="spark-design-editor" data-host-inspector={onInspectorChange ? "true" : undefined} data-artboard-titles={preferences.showArtboardTitles} style={{ "--spark-dc-inspector-width": `${ui.inspectorWidth}px` } as CSSProperties} aria-label={text("设计画布", "Design canvas")}>
    <div ref={stage} data-grid={preferences.showGrid} className={`spark-dc-stage ${ui.inspector ? "has-inspector" : ""} ${ui.dragging ? "is-dragging" : ""} ${state.spaceHeld ? "is-space" : ""}`} tabIndex={0} data-tool={readOnly ? "hand" : state.tool === "draw" ? "pen" : state.tool} onPointerDown={(event) => beginPointer(event)} onPointerMove={movePointer} onPointerUp={(event) => endPointer(event)} onPointerCancel={(event) => endPointer(event, true)} onDragOver={dragOverStage} onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setReferenceDropTarget(undefined);}} onDrop={dropOnStage} onContextMenu={(event) => { event.preventDefault(); showContext(event.clientX, event.clientY); }}>
      <div ref={world} className="spark-dc-world" style={{ transform: `translate(${state.camera.x}px, ${state.camera.y}px) scale(${state.camera.scale})`, "--spark-dc-scale": state.camera.scale } as CSSProperties}>
        {mountedDesignSceneGroups(groups,state.camera,ui.size,ui.editingGroup,visible).map(group=><DesignSceneGroup key={group.id} group={group} scale={state.camera.scale} onEditingChange={groupEditingChanged} onPointerDown={beginPointer} onSelect={ids=>select(ids)} onRename={group.persisted?title=>dispatch({type:"group.patch",id:group.id,patch:{title}}):undefined} onColor={group.persisted?color=>dispatch({type:"group.patch",id:group.id,patch:{color}}):undefined} onKind={group.persisted?kind=>dispatch({type:"group.patch",id:group.id,patch:{kind}}):undefined} onResize={group.resizable?bounds=>dispatch({type:"group.patch",id:group.id,patch:bounds}):undefined} onUngroup={()=>{dispatch({type:"selection.set",selection:group.memberIds});dispatch({type:"selection.group",group:null});}} onDownloadAll={group.visibleMemberIds.some(id=>{const item=mediaById.get(id);return(item?.asset??item?.outputAsset)?.status==="ready";})?()=>{for(const id of group.visibleMemberIds){const item=mediaById.get(id),asset=item?.asset??item?.outputAsset;if(asset?.status==="ready")item?.onDownload?.(asset);}}:undefined}/>)}
        <DesignSceneConnections edges={showConnections&&visible?referenceEdges.filter(edge=>edge.id===selectedConnection||designConnectionIntersectsViewport(edge.from,edge.to,state.camera,ui.size)):[]} scale={state.camera.scale} selected={selectedConnection} onSelect={id=>{select([]);selectConnection(id);}} onReconnectStart={(event,edge,endpoint)=>reconnect(edge,endpoint,event)} onKeyboardReconnect={(edge,endpoint)=>reconnect(edge,endpoint)} pending={connection}/>
        {sceneMedia.filter(inViewport).map(object=>{const data=mediaById.get(object.id),draft=draftsById.get(object.id);return <DesignSceneMediaCard key={object.id} showPreview={previewMediaIds.has(object.id)} object={object} data={data} draft={draft} selected={selectionIds.has(object.id)} scale={state.camera.scale} lineage={designMediaLineageRole(object.id,selectedMediaId,lineage)} linking={!!connection||!!referenceDropTarget} validTarget={referenceDropTarget===object.id||!!draft&&!!connection&&connection.reconnect?.endpoint!=="source"&&canConnectSparkCreativeReference(draft.source,assetsById.get(connection.assetId),connection.reconnect?.draftId===draft.source.id?connection.reconnect.assetId:undefined)||!!data&&connection?.reconnect?.endpoint==="source"&&(data.asset??data.outputAsset)?.status==="ready"} onPointerDown={beginPointer} onSelect={()=>selectMedia(object.id)} onOpen={()=>{if(data?.onOpenMedia)data.onOpenMedia(data.source.id);else select([object.id]);}} onReference={media?.referencePicker&&data&&(data.asset??data.outputAsset)?point=>media.onReferencePick((data.asset??data.outputAsset)!.id,point):undefined} onPortStart={startConnection} onKeyboardConnect={(assetId,point)=>setConnectionMenu({assetId,objectId:object.id,point})} onPortEnd={finishConnection}/>;})}
        {boardIds.filter(id=>inViewport(state.document.manifest.boards[id])||mounted.has(id)).map((id) => <DesignArtboard {...artboardCallbacks} previewTheme={previewTheme} mediaResources={mediaResources} fontResources={fontResources} projectId={projectId} key={id} id={id} errorsDismissed={errors.isDismissed(id)} errorsPending={errors.pending} onAskFix={errors.canAsk ? errors.askFile : undefined} anchorRequest={!ui.fullscreen && ui.anchorRequest?.file === id ? ui.anchorRequest : undefined} board={state.document.manifest.boards[id]} source={state.document.files[id] ?? ""} files={state.document.files} designSystemCss={boardThemeCss(previewTheme ?? boardTheme(state.document, id))} tweakValues={tweakValues[id]} scale={state.camera.scale} selected={selectionIds.has(`board:${id}`) && !ui.element} playing={playing.includes(id)} editing={!interactionsBlocked && (selectionIds.has(`board:${id}`)||!!activeMediaDrag) && !state.document.manifest.boards[id].locked && state.tool === "select" && !state.spaceHeld} mounted={mounted.has(id)} queued={targetFrames.has(id) && !mounted.has(id)} guides={preferences.showGuides} snapToObjects={preferences.snapToObjects} dragging={ui.dragging || state.spaceHeld} />)}
        {notes.filter(([id,note])=>inViewport(note)||ui.editingNote===id).map(([id, note]) => <CanvasNote key={id} id={id} note={note} layout={state.noteLayouts?.[id]} assetBase={noteAssetBase} selected={selectionIds.has(`note:${id}`)} editing={ui.editingNote === id} scale={state.camera.scale} onPointerDown={beginPointer} onEndpoint={beginEndpoint} onEdit={() => { select([`note:${id}`]); setUi({ editingNote: id }); }} onText={(value) => { dispatch({ type: "note.patch", id, patch: { text: value } }); setUi({ editingNote: undefined }); }} />)}
        {ui.createBounds && <div style={{ position: "absolute", ...{ left: ui.createBounds.x, top: ui.createBounds.y, width: ui.createBounds.w, height: ui.createBounds.h }, border: `${1 / state.camera.scale}px solid #4b9aef`, background: "#4b9aef15", pointerEvents: "none" }} />}
      </div>
      {showMinimap&&<DesignSceneMinimap objects={minimapObjects} camera={state.camera} viewport={ui.size} onCamera={camera=>dispatch({type:"camera.set",camera})}/>}
      {ui.marquee && <div className="spark-dc-selection-box" style={{ left: ui.marquee.x * state.camera.scale + state.camera.x, top: ui.marquee.y * state.camera.scale + state.camera.y, width: ui.marquee.w * state.camera.scale, height: ui.marquee.h * state.camera.scale }} />}
      {ui.snapGuides.map((guide, index) => <div key={index} className="spark-dc-guide" data-axis={guide.axis} style={guide.axis === "x" ? { left: guide.value * state.camera.scale + state.camera.x } : { top: guide.value * state.camera.scale + state.camera.y }} />)}
      {!boardIds.length && !notes.length && !sceneMedia.length && state.load.status !== "pending" && <div className="spark-dc-empty"><IconFrame size={35} stroke={1} /><h3>{text("把想法铺在画布上", "Give your ideas room")}</h3><p>{designEnabled ? text("让 Agent 设计页面，或按 A 添加第一块画板。", "Ask the Agent to design your pages, or press A to add your first artboard.") : text("点击左上角 +，上传素材或开始生成。", "Use + in the toolbar to upload media or start generating.")}</p></div>}
      {elementBounds && ui.element?.editable !== false && !ui.dragging && !wheelMoving && !ui.elementDragging && !state.spaceHeld && !playing.includes(ui.element!.boardId) && <div className="spark-dc-element-bounds" style={{left:elementBounds.x,top:elementBounds.y,width:elementBounds.width,height:elementBounds.height}}>{["nw","ne","se","sw"].map(handle=><button key={handle} className="spark-dc-element-handle" data-handle={handle} aria-label={`${text("调整元素大小","Resize element")} ${handle}`} onPointerDown={event=>beginElementResize(event,handle)} onPointerMove={moveElementResize} onPointerUp={event=>endElementResize(event)} onPointerCancel={event=>endElementResize(event,true)} />)}</div>}
      {selectedMediaId && objectBounds && !ui.dragging && !wheelMoving && !state.spaceHeld && !ui.menu && !media?.referencePicker && <DesignMediaControls key={selectedMediaId} bounds={objectBounds} viewport={ui.size} data={selectedMediaData} draft={selectedDraft} onLocateSources={lineage.parents.length?()=>locateObjects(lineage.parents):undefined} onDragReference={id=>{dragAsset.current=id;setActiveMediaDrag(id);if(!id)setReferenceDropTarget(undefined);}} onConnect={(assetId,point)=>setConnectionMenu({assetId,objectId:selectedMediaId,point})} onMore={()=>setUi({inspector:true,tab:"properties"})} onCreate={(kind,assetId)=>createMedia(kind,assetId,undefined,selectedMediaId)} onAction={action=>action==="delete"?remove():action==="duplicate"?duplicate():dispatch({type:"selection.order",direction:"front"})}/>}
      {toolbarBounds && !selectedMediaId && !(selectedFile && playing.includes(selectedFile)) && !ui.dragging && !wheelMoving && !ui.elementDragging && !state.spaceHeld && !ui.editingNote && !ui.fullscreen && !ui.menu && <DesignSelectionToolbar selectionKey={ui.element ? `${ui.element.boardId}:${ui.element.nodeId}` : state.selection.join("|")} position={toolbarPosition} onSize={setToolbarSize} styles={toolbarStyles} capabilities={capabilities} element={ui.element} disabled={readOnly || !capabilities.editable} showMore={!ui.inspector} onStyles={toolbarPatch} onMore={()=>setUi({inspector:true,tab:"properties"})} onAddToChat={onPreviewSelectionAction || onRequestAgent ? askAgent : undefined} />}
      <div ref={toolbarRow} className="spark-dc-toolbar-row" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}>
      <div className="spark-dc-page-group">
        <button className="spark-dc-page-button" aria-label={text("选择页面", "Choose page")} aria-expanded={ui.menu?.kind === "pages"} onClick={() => setUi({ menu: ui.menu?.kind === "pages" ? undefined : { kind: "pages" } })}><span className="spark-dc-page-count">{state.document.manifest.pages.length || 1}</span><span>{page?.name || text("页面 1", "Page 1")}</span><IconChevronDown size={13} /></button>
      </div>
      <div className="spark-dc-view-tools" onPointerDown={(event) => event.stopPropagation()}>{errors.summary.total > 0 && <><DesignErrorPill total={errors.summary.total} artboards={errors.summary.entries.length} open={ui.menu?.kind === "errors"} onToggle={() => setUi({ menu: ui.menu?.kind === "errors" ? undefined : { kind: "errors" } })} /><span className="spark-dc-divider" /></>}<DesignPageThemeControl value={preferences.pageTheme} onChange={pageTheme => updatePreferences({ pageTheme })} />{!onInspectorChange && <><span className="spark-dc-divider" /><DesignTooltip label={["切换属性面板", "Toggle inspector"]} shortcut="⌘\"><button title={text("属性面板 (⌘\\)", "Inspector (⌘\\)")} aria-label={text("切换属性面板", "Toggle inspector")} aria-pressed={ui.inspector} onClick={() => setUi({ inspector: !ui.inspector })}><IconLayoutSidebarRight /></button></DesignTooltip></>}</div>
      </div>
      <div className="spark-dc-zoom-group" onPointerDown={(event) => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}><DesignTooltip label={["缩小", "Zoom out"]} shortcut="⌘-"><button aria-label={text("缩小", "Zoom out")} onClick={() => zoom(state.camera.scale * .8)}><IconMinus /></button></DesignTooltip><DesignTooltip label={["缩放选项", "Zoom options"]}><button className="spark-dc-zoom-value" aria-label={text("缩放选项", "Zoom options")} aria-expanded={ui.menu?.kind === "zoom"} onClick={() => setUi({ menu: ui.menu?.kind === "zoom" ? undefined : { kind: "zoom" } })}>{Math.round(state.camera.scale * 100)}%</button></DesignTooltip><DesignTooltip label={["放大", "Zoom in"]} shortcut="⌘+"><button aria-label={text("放大", "Zoom in")} onClick={() => zoom(state.camera.scale * 1.25)}><IconPlus /></button></DesignTooltip><DesignTooltip label={["适合画布", "Zoom to fit"]} shortcut="⌘0"><button aria-label={text("适合画布", "Zoom to fit")} onClick={() => fit()}><IconMaximize /></button></DesignTooltip></div>
      <div className="spark-dc-tools spark-dc-dock" role="toolbar" aria-label={text("画布工具", "Canvas tools")} onPointerDown={(event) => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }} onKeyDown={(event) => { if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")]; const i = buttons.indexOf(document.activeElement as HTMLButtonElement); event.preventDefault(); buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (i + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length]?.focus(); }}>

        {media?.navigation}
        {tools.map(([tool, Icon, label, shortcut]) => <DesignTooltip key={tool} label={label} shortcut={shortcut}><button disabled={readOnly && tool !== "hand" || !designEnabled&&!["select","hand"].includes(tool)} aria-label={text(...label)} aria-keyshortcuts={shortcut} aria-pressed={readOnly ? tool === "hand" : state.tool === tool} onClick={() => { dispatch({ type: "tool.set", tool: state.tool === tool && tool !== "select" ? "select" : tool }); setUi({ menu: undefined }); }}><Icon /></button></DesignTooltip>)}
        <DesignTooltip label={["形状", "Shapes"]}><button disabled={readOnly || !designEnabled} title={text("形状", "Shapes")} aria-label={text("形状", "Shapes")} aria-expanded={ui.menu?.kind === "shapes"} aria-pressed={["rect", "ellipse", "line", "arrow"].includes(state.tool)} onClick={() => setUi({ menu: ui.menu?.kind === "shapes" ? undefined : { kind: "shapes" } })}><IconSquare /><IconChevronDown style={{ width: 10 }} /></button></DesignTooltip>
        {media&&<><span className="spark-dc-divider"/><DesignTooltip label={["添加素材", "Add media"]}><button aria-label={text("添加素材","Add media")} aria-expanded={ui.menu?.kind==="add"} onClick={()=>setUi({menu:ui.menu?.kind==="add"?undefined:{kind:"add"}})}><IconPlus/></button></DesignTooltip></>}
      </div>
      {ui.menu?.kind==="add"&&media&&<div className="spark-dc-menu spark-scene-add-menu" role="menu" onPointerDown={event=>event.stopPropagation()}><button role="menuitem" onClick={()=>createMedia("image")}><IconPhoto size={16}/><span>{text("生成图片","Generate image")}</span></button><button role="menuitem" onClick={()=>createMedia("video")}><IconMovie size={16}/><span>{text("生成视频","Generate video")}</span></button><hr/><button role="menuitem" onClick={()=>{uploadInput.current?.click();setUi({menu:undefined});}}><IconUpload size={16}/><span>{text("上传素材","Upload media")}</span></button><button role="menuitem" onClick={()=>{media.onLibrary();setUi({menu:undefined});}}><IconLibrary size={16}/><span>{text("素材库","Asset library")}</span></button><button role="menuitem" onClick={()=>{media.onBrandKit();setUi({menu:undefined});}}><span>{text("品牌套件","Brand kit")}</span></button><button role="menuitem" disabled={openingStoryboard} onClick={()=>void openStoryboard()}><span>{openingStoryboard?text("正在保存…","Saving…"):text("分镜","Storyboard")}</span></button><button role="menuitem" onClick={()=>{media.onJobs();setUi({menu:undefined});}}><span>{text("生成任务","Generations")}</span></button></div>}
      {media?.onUpload && <input ref={uploadInput} hidden type="file" multiple accept="image/*,video/*,audio/*" aria-label={text("上传素材到画布","Upload media to canvas")} onChange={event=>{const rect=stage.current?.getBoundingClientRect();if(event.target.files&&rect)media?.onUpload(event.target.files,worldPoint(rect.left+rect.width/2,rect.top+rect.height/2),state.page);event.target.value="";}}/>}
      {media?.referencePicker&&<div className="spark-scene-reference-prompt" onPointerDown={event=>event.stopPropagation()} role="status"><IconLink size={14}/><span>{text(media.referencePicker.mark?"点击图片中的参考位置":"点击素材，添加为生成参考",media.referencePicker.mark?"Click a point in an image":"Click media to use as a reference")}</span><button onClick={media.onCancelReference}>{text("完成","Done")}</button></div>}
      {selectedConnection&&!connection&&<div className="spark-scene-reference-prompt" onPointerDown={event=>event.stopPropagation()}><button onClick={remove}><IconTrash size={14}/>{text("移除参考连接","Remove reference connection")}</button></div>}
      {connection&&<div className="spark-scene-reference-prompt" role="status" onPointerDown={event=>event.stopPropagation()}><span>{text(connection.reconnect?.endpoint==="source"?"选择新的参考素材":"选择生成卡片",connection.reconnect?.endpoint==="source"?"Choose a new reference":"Choose a generation card")}</span><button onClick={()=>setConnection(undefined)}>{text("取消","Cancel")}</button></div>}
      {media?.pendingUi}

      {ui.menu?.kind === "pages" && <div className="spark-dc-menu spark-dc-page-menu nowheel" role="menu" onPointerDown={event => event.stopPropagation()}>
        <DesignPageDirectory counts={Object.values(state.document.manifest.boards).reduce<Record<string, number>>((counts, board) => { const id = designObjectPage(state.document.manifest, board); counts[id] = (counts[id] ?? 0) + 1; return counts; }, {})} pages={state.document.manifest.pages} page={state.page} systemPage={false} pending={false} editable={designEnabled && !readOnly}
          canExportPage={!!boardIds.length && !ui.exporting} onPage={changePage}
          onSystem={onDesignSystems ? () => { setUi({ menu: undefined }); onDesignSystems(); } : undefined}
          onRename={(id, name) => setUi({ dialog: { kind: "page-rename", id, value: name }, menu: undefined })}
          onAdopt={(id, adopted) => dispatch({ type: "page.adopt", id, adopted })}
          onDelete={(id, name) => setUi({ dialog: { kind: "page-delete", id, value: name }, menu: undefined })}
          onAdd={() => setUi({ dialog: { kind: "page-add", value: text(`页面 ${state.document.manifest.pages.length + 1}`, `Page ${state.document.manifest.pages.length + 1}`) }, menu: undefined })}
          onExport={onInspectorChange ? undefined : exportProject} onExportPage={onInspectorChange ? undefined : () => void exportManyPdf([...boardIds].sort((a, b) => state.document.manifest.boards[a].y - state.document.manifest.boards[b].y || state.document.manifest.boards[a].x - state.document.manifest.boards[b].x))} />
      </div>}

      {ui.menu?.kind === "shapes" && <div className="spark-dc-menu spark-dc-shapes-menu" role="menu" onPointerDown={(event) => event.stopPropagation()}>{([["rect", IconSquare, text("矩形", "Rectangle"), "R"], ["ellipse", IconCircle, text("椭圆", "Ellipse"), "O"], ["line", IconLine, text("线条", "Line"), "L"], ["arrow", IconArrowUpRight, text("箭头", "Arrow"), "⇧L"]] as const).map(([tool, Icon, label, shortcut]) => <button key={tool} onClick={() => { dispatch({ type: "tool.set", tool }); setUi({ menu: undefined }); }}><Icon size={16} /><span>{label}</span><kbd>{shortcut}</kbd></button>)}</div>}
      {ui.menu?.kind === "errors" && errors.summary.total > 0 && <DesignErrorPopover entries={errors.summary.entries} pending={errors.pending} onAsk={errors.canAsk ? errors.askPage : undefined} onReveal={revealBoard} />}
      {find.state.open && <DesignFindBar query={find.state.query} status={find.status} focus={find.state.focus} onQuery={find.setQuery} onStep={find.step} onClose={() => { find.close(); stage.current?.focus({ preventScroll: true }); }} />}{find.css && <style>{find.css}</style>}
      {ui.menu?.kind === "zoom" && <div className="spark-dc-menu spark-dc-zoom-menu" role="menu" onPointerDown={(event) => event.stopPropagation()}><button onClick={() => fit()}><span>{text("适合画布", "Zoom to fit")}</span><kbd>⌘0</kbd></button><button disabled={!state.selection.length} onClick={() => fit(true)}><span>{text("缩放到所选", "Zoom to selection")}</span></button><hr />{[25, 50, 75, 100, 150, 200].map((percent) => <button key={percent} onClick={() => { zoom(percent / 100); setUi({ menu: undefined }); }}><span>{percent}%</span>{Math.round(state.camera.scale * 100) === percent && <IconCheck size={14} />}</button>)}<hr />{media&&<><button onClick={()=>{setShowConnections(!showConnections);selectConnection(undefined);}}><span>{text("显示素材连线","Show media connections")}</span>{showConnections&&<IconCheck size={14}/>}</button><button onClick={()=>{const patches=layoutDesignSceneMedia(state,{groups:media.groups,references:allReferenceEdges.map(edge=>({source:edge.from.id,target:edge.to.id}))});if(patches.length){flushSync(()=>{dispatch({type:"gesture.begin",label:text("排列素材","Arrange media")});for(const {id,patch} of patches)dispatch({type:"media.patch",id,patch});dispatch({type:"gesture.commit"});});}dispatch({type:"camera.set",camera:fitDesignCamera(sceneBounds(current.current,sceneMedia.map(item=>item.id)),currentUi.current.size)});setUi({menu:undefined});}}><span>{text("排列当前页素材","Arrange media on this page")}</span></button></>}<button onClick={()=>updatePreferences({ showMinimap: !showMinimap })}><span>{text("显示小地图","Show minimap")}</span>{showMinimap&&<IconCheck size={14}/>}</button><button onClick={() => updatePreferences({ showGuides: !preferences.showGuides })}><span>{text("显示辅助线", "Show guides")}</span>{preferences.showGuides && <IconCheck size={14} />}<kbd>⇧G</kbd></button></div>}
      <div className="spark-dc-status" data-error={state.save.status === "error" || state.save.status === "conflict" || state.load.status === "error"} onPointerDown={(event) => event.stopPropagation()}>{state.save.status === "pending" || state.load.status === "pending" ? <IconLoader2 size={12} className="spark-dc-spin" /> : <span className={`spark-dc-save-dot ${!memoryOnly && !state.localCopy && !state.dirty && state.load.status !== "error" ? "is-saved" : ""}`} />}<span className="spark-dc-status-text" title={state.save.error ?? state.load.error}>{status}</span>{state.save.status === "conflict" && <button aria-expanded={reviewConflict} onClick={() => setReviewConflict(!reviewConflict)}>{text("查看更新", "Review update")}</button>}{state.save.status === "error" && <button onClick={() => void save()}>{text("重试", "Retry")}</button>}{state.load.status === "error" && <button onClick={() => void load()}>{text("重试", "Retry")}</button>}<span className="spark-dc-divider" /><DesignTooltip label={["撤销", "Undo"]} shortcut="⌘Z"><button disabled={!state.past.length} aria-label={text("撤销", "Undo")} title="⌘Z" onClick={() => { dispatch({ type: "undo" }); setUi({ element: undefined }); }}><IconArrowBackUp size={14} /></button></DesignTooltip><DesignTooltip label={["重做", "Redo"]} shortcut="⇧⌘Z"><button disabled={!state.future.length} aria-label={text("重做", "Redo")} title="⇧⌘Z" onClick={() => { dispatch({ type: "redo" }); setUi({ element: undefined }); }}><IconArrowForwardUp size={14} /></button></DesignTooltip></div>
    </div>
    {connectionMenu && <GenerationPopover anchor={null} point={connectionMenu.point} label={text("创建关联节点", "Create connected node")} menu onClose={()=>setConnectionMenu(undefined)}>
      {media?.assets.find(asset=>asset.id===connectionMenu.assetId)?.kind === "image" && <button type="button" role="menuitem" className="spark-creative-mode-row" onClick={()=>createMedia("image",connectionMenu.assetId,connectionMenu.position,connectionMenu.objectId)}><IconPhoto size={18}/>{text("生成图片", "Generate image")}</button>}
      <button type="button" role="menuitem" className="spark-creative-mode-row" onClick={()=>createMedia("video",connectionMenu.assetId,connectionMenu.position,connectionMenu.objectId)}><IconMovie size={18}/>{text("生成视频", "Generate video")}</button>
      <button type="button" role="menuitem" className="spark-creative-mode-row" onClick={()=>{const object=connectionMenu.objectId?state.media[connectionMenu.objectId]:assetSources.get(connectionMenu.assetId);if(object)setConnection({assetId:connectionMenu.assetId,objectId:object.id,start:{x:object.x+object.w,y:object.y+object.h/2},end:{x:object.x+object.w+80,y:object.y+object.h/2}});setConnectionMenu(undefined);}}><IconLink size={18}/>{text("连接已有生成卡片", "Connect existing generation")}</button>
    </GenerationPopover>}
    {ui.inspector && <DesignInspector readOnly={readOnly} noteLayouts={state.noteLayouts} mediaLayers={mediaLayers} mediaProperties={mediaProperties} codeDrafts={codeDrafts} onCodeDraft={(file, source, value) => dispatchCode({ type: "edit", file, source, value })} onCodeDiscard={(file) => dispatchCode({ type: "discard", file })} document={state.document} page={state.page} selection={state.selection} element={ui.element} tab={ui.tab} onTab={(tab) => setUi({ tab })} onClose={() => setUi({ inspector: false })} width={ui.inspectorWidth} compact={(root.current?.clientWidth ?? 900) < 900} onWidthChange={(width) => setUi({ inspectorWidth: Math.min(Math.max(260, width), Math.max(312, (root.current?.clientWidth ?? 900) - 340)) })} onSelect={(selection,nodeId)=>select(selection,nodeId,"outline")} onBoard={(file, patch) => dispatch({ type: "board.patch", file, patch, mergeKey: `board:${file}:${Object.keys(patch).join(",")}` })} onNote={(id, patch) => dispatch({ type: "note.patch", id, patch: "w" in patch || "h" in patch ? { ...patch, textSizing: "fixed" } : patch, mergeKey: `note:${id}:${Object.keys(patch).join(",")}` })} onElement={patchElement} onSource={(file, source) => { const draft = codeDraftsRef.current[file]; if (draft && !canApplyDesignCodeDraft(draft, current.current.document.files[file])) { setUi({ notice: text("文件已变化，代码草稿已保留。请下载草稿后与最新代码合并。", "The file changed. Your draft is preserved; download it and merge with the latest code.") }); return; } dispatchCode({ type: "discard", file }); dispatch({ type: "document.edit", files: { [file]: source }, label: text("编辑代码", "Edit code") }); setUi({ element: undefined }); }} onDelete={remove} onDuplicate={duplicate} onLayerAction={layerAction} onOrder={(direction) => dispatch({ type: "selection.order", direction })} onRename={renameObject} tweakValues={tweakValues} onTweak={(file, name, value) => setTweakValues({ file, values: { ...tweakValuesRef.current[file], [name]: value } })} onTweakSave={saveTweakDefaults} onTweakReset={resetTweaks} />}
    {(ui.menu?.kind === "context" || ui.menu?.kind === "board") && <div className="spark-dc-menu" role="menu" style={{ left: Math.max(8, ui.menu.x ?? 12), top: Math.max(8, ui.menu.y ?? 65), maxHeight: "calc(100% - 24px)", overflow: "auto" }} onPointerDown={(event) => event.stopPropagation()}>{selectedFile && <><button onClick={() => setUi({inspector:true,tab:"properties",menu:undefined})}><IconDots size={15}/><span>{text("查看详情", "Show details")}</span></button><button onClick={() => play(selectedFile, true)}><IconPlayerPlay size={15} /><span>{text("全屏预览", "Present full screen")}</span></button><button disabled={fitting.current} onClick={() => { const boards = state.selection.filter(id => id.startsWith("board:")).map(id => id.slice(6)); void fitToContent(boards.includes(selectedFile) ? boards : [selectedFile]); }}><IconArrowAutofitHeight size={15} /><span>{text("适应内容高度", "Fit height to content")}</span></button>{(onPreviewSelectionAction || onRequestAgent) && <button onClick={() => void askAgent()}><IconMessageCircle size={15} /><span>{text("添加选择到对话", "Ask Agent about selection")}</span></button>}<hr /></>}<button disabled={!state.selection.length} onClick={copy}><IconCopy size={14} /><span>{text("复制", "Copy")}</span><kbd>⌘C</kbd></button><button disabled={!clipboard.current} onClick={pasteClipboard}><span>{text("粘贴", "Paste")}</span><kbd>⌘V</kbd></button><button disabled={!state.selection.length} onClick={duplicate}><span>{text("创建副本", "Duplicate")}</span><kbd>⌘D</kbd></button><button disabled={!state.selection.length} onClick={remove}><IconTrash size={14} /><span>{text("删除", "Delete")}</span><kbd>⌫</kbd></button>{state.selection.length > 1 && <><hr /><button onClick={() => { dispatch({ type: "selection.group", group: `group-${suffix()}` }); setUi({ menu: undefined }); }}><span>{text("组合", "Group")}</span><kbd>⌘G</kbd></button><button onClick={() => { dispatch({ type: "selection.group", group: null }); setUi({ menu: undefined }); }}><span>{text("取消组合", "Ungroup")}</span><kbd>⇧⌘G</kbd></button><button onClick={() => { dispatch({ type: "selection.align", alignment: "top" }); setUi({ menu: undefined }); }}><span>{text("顶部对齐", "Align top")}</span></button><button onClick={() => { dispatch({ type: "selection.distribute", axis: "x" }); setUi({ menu: undefined }); }}><span>{text("水平均匀分布", "Distribute horizontally")}</span></button></>}{state.selection.length > 0 && !ui.element && <><hr /><button onClick={() => { dispatch({ type: "selection.flags", locked: !state.selection.every((id) => sceneObject(state, id)?.locked) }); setUi({ menu: undefined }); }}><IconLock size={14} /><span>{text("锁定 / 解锁", "Lock / unlock")}</span></button><button onClick={() => { dispatch({ type: "selection.flags", hidden: true }); setUi({ menu: undefined }); }}><IconEyeOff size={14} /><span>{text("隐藏", "Hide")}</span></button></>}{selectedFile && <><hr /><div className="spark-dc-menu-label">{text("导出画板", "Export artboard")}</div>{state.selection.filter((id) => id.startsWith("board:")).length > 1 && <button disabled={!!ui.exporting} onClick={() => void exportManyPdf(state.selection.filter((id) => id.startsWith("board:")).map((id) => id.slice(6)).sort((a, b) => state.document.manifest.boards[a].y - state.document.manifest.boards[b].y || state.document.manifest.boards[a].x - state.document.manifest.boards[b].x))}><span>{text("所选画板 · PDF", "Selected artboards · PDF")}</span></button>}<button disabled={!!ui.exporting} onClick={() => void exportBoard(selectedFile, "png", 1)}><span>PNG · 1×</span></button><button disabled={!!ui.exporting} onClick={() => void exportBoard(selectedFile, "png", 2)}><span>PNG · 2×</span></button><button disabled={!!ui.exporting} onClick={() => void exportBoard(selectedFile, "jpeg")}><span>JPEG</span></button><button disabled={!!ui.exporting} onClick={() => void exportBoard(selectedFile, "pdf")}><span>PDF</span></button><button onClick={() => void exportBoard(selectedFile, "html")}><span>HTML</span></button></>}</div>}
    {state.save.status === "conflict" && reviewConflict && !state.conflicts?.length && <div className="spark-dc-conflict-review" role="dialog" aria-label={text("查看设计更新", "Review design update")}><span>{text("文件已更新，本地修改仍保留。你可以继续浏览、向 Codex 提问。", "The file was updated. Your local edits are preserved; you can keep browsing and asking Codex.")}</span><button onClick={() => void resolveConflict()}>{text("保留副本并载入最新", "Keep a copy & load latest")}</button><button aria-label={text("关闭更新提示", "Close update review")} onClick={() => setReviewConflict(false)}><IconX size={14}/></button></div>}
    {reviewConflict && !!state.conflicts?.length && <div className="spark-dc-conflict-review" role="region" aria-label={text("处理设计冲突", "Resolve design conflicts")} onPointerDown={event => event.stopPropagation()}>
      <p>{text("以下修改需要你选择保留的版本。其他文件的更新已经合并。", "Choose which version to keep below. Updates to other files have been merged.")}</p>
      {state.conflicts.map(conflict => <div key={conflict.id}><strong>{conflict.board?.file ?? conflict.path.join(" / ")}</strong>
        <button onClick={() => dispatch({ type: "conflict.resolve", id: conflict.id, choice: "mine" })}>{text("保留我的版本", "Keep mine")}</button>
        <button onClick={() => dispatch({ type: "conflict.resolve", id: conflict.id, choice: "theirs" })}>{text("使用文件中的版本", "Use file version")}</button>
      </div>)}
      <button onClick={() => setReviewConflict(false)}>{text("关闭", "Close")}</button>
    </div>}

    {(ui.notice || ui.exporting || state.load.error || state.save.status === "error" && state.save.error) && <div className="spark-dc-notice" role="status">{ui.exporting && <IconLoader2 size={15} className="spark-dc-spin" />}<span>{ui.exporting ? text(`正在导出 ${ui.exporting.toUpperCase()}…`, `Exporting ${ui.exporting.toUpperCase()}…`) : ui.notice ?? state.load.error ?? state.save.error}</span>{ui.exporting && exportAbort.current && <button onClick={() => { exportAbort.current?.abort(); setUi({ exporting: undefined }); }}>{text("取消", "Cancel")}</button>}{ui.notice && <button aria-label={text("关闭提示", "Dismiss notice")} onClick={() => setUi({ notice: undefined })}><IconX size={13} /></button>}</div>}
    {comment.selection && <form className="spark-dc-comment" role="dialog" aria-label={text("交给 Codex","Ask Codex")} style={{left:Math.max(12,Math.min(ui.size.width-360,toolbarPosition.x)),top:Math.max(70,Math.min(ui.size.height-230,toolbarPosition.y+56))}} onPointerDown={event=>event.stopPropagation()} onKeyDown={event=>{event.stopPropagation();if(event.key==="Escape"&&!comment.pending)setComment({selection:undefined});}} onSubmit={event=>{event.preventDefault();void submitComment(true);}}><div><span>{comment.selection.text.slice(0,120)}</span><button type="button" disabled={comment.pending} aria-label={text("关闭提问","Close request")} onClick={()=>setComment({selection:undefined})}><IconX size={16}/></button></div><textarea autoFocus aria-label={text("修改要求","Requested changes")} placeholder={text("描述你想让 Codex 修改的内容…","Describe your changes for Codex…")} value={comment.text} onChange={event=>setComment({text:event.target.value})} disabled={comment.pending}/>{comment.error&&<p role="alert">{comment.error}</p>}<footer>{onPreviewSelectionAction&&<button type="button" disabled={comment.pending} onClick={()=>void submitComment(false)}>{text("添加选择到对话","Add selection to chat")}</button>}{requestAgentMode==="chat"&&<button type="button" disabled={comment.pending||!comment.text.trim()} onClick={()=>void submitComment(true,"copy")}>{text("复制", "Copy")}</button>}<button type="submit" disabled={comment.pending||!comment.text.trim()||!onRequestAgent}>{comment.pending?text("正在处理…","Preparing…"):requestAgentMode==="chat"?"Chat for Codex ↑":text("复制给 Codex ↑","Copy for Codex ↑")}</button></footer>{requestAgentMode==="chat"&&<small>{text("带入当前 Codex 对话的输入框，由你点击发送。", "Opens the current Codex composer. You choose when to send.")}</small>}{!onRequestAgent&&<small>{text("当前预览未连接 Agent，可先将选择添加到对话。","This preview has no Agent connection. You can add this selection to the conversation.")}</small>}</form>}
    {ui.dialog && <DesignDialog dialog={ui.dialog} onClose={() => setUi({ dialog: undefined })} onConfirm={(value) => { if (!initialized.current) return; const dialog = ui.dialog!; if (dialog.kind === "page-add") { if (state.document.manifest.pages.length >= DESIGN_CANVAS_MAX_PAGES) setUi({ notice: text(`这张画布已达到 ${DESIGN_CANVAS_MAX_PAGES} 个页面的上限。`, `This canvas is at its page limit (${DESIGN_CANVAS_MAX_PAGES}).`) }); else dispatch({ type: "page.add", id: `page-${suffix()}`, name: value }); } else if (dialog.kind === "page-rename") dispatch({ type: "page.rename", id: dialog.id!, name: value }); else if (dialog.kind === "page-delete") dispatch({ type: "page.delete", id: dialog.id! }); else if (dialog.id?.startsWith("board:")) dispatch({ type: "board.patch", file: dialog.id.slice(6), patch: { title: value } }); else if(dialog.id&&state.media[dialog.id])mediaPatch(dialog.id,{title:value}); else if (dialog.id?.startsWith("note:")) dispatch({ type: "note.patch", id: dialog.id.slice(5), patch: { text: value } }); setUi({ dialog: undefined }); }} />}
    {visible && ui.fullscreen && fullBoard && <div className="spark-dc-focus"><div className="spark-dc-focus-toolbar"><button onClick={() => setUi({ fullscreen: undefined, anchorRequest: undefined })}><IconArrowLeft size={15} />{text("返回画布", "Back to canvas")}</button>{!fullPresentation?.scrolling && <button onClick={() => setUi({ fullScale: ui.fullScale === "fit" ? "fill" : "fit" })}>{ui.fullScale === "fit" ? text("适应", "Fit") : text("填满", "Fill")}<IconMaximize size={13} /></button>}<span>{fullBoard.title ?? ui.fullscreen}</span><DesignPageThemeControl value={preferences.pageTheme} onChange={pageTheme => updatePreferences({ pageTheme })} /></div><div className="spark-dc-focus-frame" style={{ width: fullWidth, height: fullHeight, transform: `scale(${fullScale})`, borderRadius: fullRadius, "--spark-dc-board-radius": fullRadius } as CSSProperties}><div className="spark-dc-board-content"><DesignFrame previewTheme={previewTheme} mediaResources={mediaResources} fontResources={fontResources} projectId={projectId} key={`full:${ui.fullscreen}`} id={ui.fullscreen} source={state.document.files[ui.fullscreen] ?? ""} files={state.document.files} designSystemCss={designTokenCss(readDesignTokenSystems(state.document, previewTheme ?? boardTheme(state.document, ui.fullscreen)))} editing={false} scrollAnchors anchorRequest={ui.anchorRequest?.file === ui.fullscreen ? ui.anchorRequest : undefined} onAnchor={revealAnchor} propsValues={boardProps(state.document, ui.fullscreen)} background={fullBoard.background} onSelect={selectElement} onText={onText} onNavigate={navigate} onFrame={() => undefined} onCanvasKey={canvasKey} /></div></div></div>}
  </div>;
}

/** Image notes show web and data images, and `assets/` files the way artboards load them. */
function designNoteImageSource(src: unknown, assetBase?: string): string | undefined {
  if (typeof src !== "string" || !src) return undefined;
  if (/^(https?:|data:image\/)/i.test(src)) return src;
  const local = assetBase ? resolveDesignLocalAsset("canvas.json", src) : undefined;
  return local ? assetBase + local.split("/").map(encodeURIComponent).join("/") : undefined;
}
function CanvasNote({ id, note, layout, selected, editing, scale, assetBase, onPointerDown, onEndpoint, onEdit, onText }: { id: string; note: SparkDesignCanvasNote; layout?: DesignNoteLayout; assetBase?: string; selected: boolean; editing: boolean; scale: number; onPointerDown: (event: ReactPointerEvent, id: string, handle?: DesignResizeHandle | "rotate") => void; onEndpoint: (event: ReactPointerEvent, id: string, endpoint: 0 | 1) => void; onEdit: () => void; onText: (text: string) => void }) {
  const { text } = useLocale();
  const type = note.type ?? "note", height = note.h ?? (note.type === "title" ? Math.ceil((note.size ?? 72) * 1.25) : 160), textRef = useRef<HTMLDivElement>(null);
  const isText = ["note", "text", "title"].includes(type);
  const heads = designLineHeads(note);
  useEffect(() => { if (editing && textRef.current) { textRef.current.focus(); const range = document.createRange(); range.selectNodeContents(textRef.current); range.collapse(false); const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range); } }, [editing]);
  return <div className={`spark-dc-note ${selected ? "is-selected" : ""}`} data-kind={type} data-scene-id={`note:${id}`} role="group" aria-label={note.text || type} style={{ left: note.x, top: note.y, width: note.w, height, zIndex: typeof note.zIndex === "number" && Number.isFinite(note.zIndex) ? Math.trunc(note.zIndex) : 0, transform: `rotate(${note.rotation ?? 0}deg)`, "--spark-dc-scale": scale, ...(isText ? designNoteBoxStyle(note) : {}) } as CSSProperties} onPointerDown={(event) => { if (!editing) onPointerDown(event, `note:${id}`); else event.stopPropagation(); }} onDoubleClick={(event) => { event.stopPropagation(); if (isText && !note.locked && !editing) onEdit(); }} tabIndex={isText && !note.locked ? 0 : undefined} onKeyDown={(event) => { if (!editing && isText && !note.locked && (event.key === "Enter" || event.key === "F2")) { event.preventDefault(); event.stopPropagation(); onEdit(); } }}>
    {isText ? <div ref={textRef} className="spark-dc-note-content" role={editing ? "textbox" : undefined} aria-label={editing ? text("备注文字", "Note text") : undefined} aria-multiline={editing ? true : undefined} style={designNoteTextStyle(note, layout) as CSSProperties} contentEditable={editing} suppressContentEditableWarning onBlur={(event) => { if (editing) onText(event.currentTarget.innerText); }} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") event.currentTarget.blur(); }}>{note.text}</div> : type === "image" ? <img src={designNoteImageSource(note.src, assetBase)} alt={note.text ?? ""} style={{ width: "100%", height: "100%", objectFit: (typeof note.objectFit === "string" ? note.objectFit : "cover") as CSSProperties["objectFit"] }} draggable={false} /> : <svg viewBox={type === "pen" && typeof note.d === "string" ? designPenViewBox(note.d) : `0 0 ${note.w} ${height}`} preserveAspectRatio={type === "pen" && typeof note.d === "string" ? "none" : undefined}><defs>{(["start", "end"] as const).map((side) => heads[side] !== "none" && <marker key={side} id={`spark-head-${side}-${id}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient={side === "start" ? "auto-start-reverse" : "auto"}>{heads[side] === "filled" ? <path d="M0,0 L8,4 L0,8 z" fill={note.stroke ?? "#858c99"} stroke="none" /> : <path d="M0,0 L8,4 L0,8" fill="none" stroke={note.stroke ?? "#858c99"} strokeWidth="1.3" />}</marker>)}</defs>{type === "ellipse" ? <ellipse cx={note.w / 2} cy={height / 2} rx={Math.max(0, note.w / 2 - (note.strokeWidth ?? 1))} ry={Math.max(0, height / 2 - (note.strokeWidth ?? 1))} fill={note.fill ?? "#b5ccea"} stroke={note.stroke} strokeWidth={note.strokeWidth ?? 1} /> : type === "rect" ? <rect x="0" y="0" rx={typeof note.radius === "number" ? note.radius : 0} width={note.w} height={height} fill={note.fill ?? "#b5ccea"} stroke={note.stroke} strokeWidth={note.strokeWidth ?? 1} /> : type === "pen" && typeof note.d === "string" ? <path d={note.d} fill="none" stroke={note.stroke ?? "#858c99"} strokeWidth={note.strokeWidth ?? 2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /> : type === "pen" ? <polyline points={note.points?.map((point) => point.join(",")).join(" ")} fill="none" stroke={note.stroke ?? "#858c99"} strokeWidth={note.strokeWidth ?? 2} strokeLinecap="round" strokeLinejoin="round" /> : <line x1={note.points?.[0]?.[0] ?? 0} y1={note.points?.[0]?.[1] ?? 0} x2={note.points?.[1]?.[0] ?? note.w} y2={note.points?.[1]?.[1] ?? height} stroke={note.stroke ?? "#858c99"} strokeWidth={note.strokeWidth ?? 2} strokeLinecap="round" markerStart={heads.start !== "none" ? `url(#spark-head-start-${id})` : undefined} markerEnd={heads.end !== "none" ? `url(#spark-head-end-${id})` : undefined} />}</svg>}
    {selected && !note.locked && !editing && ["line", "arrow"].includes(type) && ([0, 1] as const).map((endpoint) => <button key={endpoint} className="spark-dc-resize spark-dc-endpoint" style={{ left: note.points?.[endpoint]?.[0] ?? (endpoint ? note.w : 0), top: note.points?.[endpoint]?.[1] ?? (endpoint ? height : 0), borderRadius: "50%", cursor: "crosshair" }} aria-label={endpoint ? "Move end point" : "Move start point"} onPointerDown={(event) => onEndpoint(event, id, endpoint)} />)}
    {selected && !note.locked && !editing && !["line", "arrow"].includes(type) && ["nw", "ne", "se", "sw"].map((handle) => <button key={handle} className="spark-dc-resize" data-handle={handle} aria-label={`Resize ${handle}`} onPointerDown={(event) => onPointerDown(event, `note:${id}`, handle as DesignResizeHandle)} />)}
  </div>;
}
function DesignDialog({ dialog, onClose, onConfirm }: { dialog: Dialog; onClose: () => void; onConfirm: (value: string) => void }) {
  const { text } = useLocale(); const [value, update] = useReducer((_: string, next: string) => next, dialog.value); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.select(); }, []);
  const title = dialog.kind === "page-add" ? text("添加页面", "Add page") : dialog.kind === "page-delete" ? text("删除页面", "Delete page") : text("重命名", "Rename");
  return <div className="spark-dc-dialog-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form role="dialog" aria-modal="true" aria-label={title} className="spark-dc-dialog" onSubmit={(event) => { event.preventDefault(); if (value.trim()) onConfirm(value.trim()); }} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") onClose(); if (event.key === "Tab") { const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>("input, button:not(:disabled)")]; if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1)?.focus(); } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0]?.focus(); } } }}><h3>{title}</h3>{dialog.kind === "page-delete" ? <p>{text(`删除“${dialog.value}”及其中的画板和对象？进行中的生成任务会移到保留页面。你可以通过撤销恢复。`, `Delete “${dialog.value}” and its artboards and objects? Active generations move to a remaining page. You can restore the page with Undo.`)}</p> : <input ref={input} autoFocus aria-label={title} value={value} onChange={(event) => update(event.target.value)} />}<div className="spark-dc-dialog-actions"><button type="button" onClick={onClose}>{text("取消", "Cancel")}</button><button type="submit" disabled={!value.trim()} autoFocus={dialog.kind === "page-delete"}>{dialog.kind === "page-delete" ? text("删除", "Delete") : text("确定", "Done")}</button></div></form></div>;
}
